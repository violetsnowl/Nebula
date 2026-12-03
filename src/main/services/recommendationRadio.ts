import type { Track } from '../types';

/**
 * 星流里「一次读很多首」的来源（汽水车机推荐流、Spotify / YouTube Music 的单曲电台）的供曲包装。
 * 星流会话队列最多 12 首、低于 3 首才补货，所以每次 `pull` 只交一小批，剩下的留在这里等下一次。
 * 有状态：每开一个新会话（`reset`）就清空，迟到的旧读取不会写回新状态。
 */
export const FLOW_BATCH = 8;
/** 每次补货最多现读几个电台（Spotify 每个电台要两次请求）。 */
const RADIOS_PER_PULL = 2;

export type StatefulPull = { pull: () => Promise<Track[]>; reset: () => void };
export type BufferedFeed<Options = undefined> = { pull: (options?: Options) => Promise<Track[]>; reset: () => void };

/**
 * 一次读一大批、分次交出：读不到整批就让错误原样抛出（会话按冷却处理）。
 * `read` 收到本次拉取的模式选项（会话换模式前一定先 `reset`，所以余下的批次不会混进别的模式）。
 */
export function createBufferedFeed<Options = undefined>(read: (options?: Options) => Promise<Track[]>, batch = FLOW_BATCH): BufferedFeed<Options> {
  let generation = 0;
  let left: Track[] = [];
  return {
    pull: async options => {
      const mine = generation;
      if (!left.length) {
        const more = await read(options);
        if (mine !== generation) return [];
        left = more;
      }
      return left.splice(0, batch);
    },
    reset: () => { generation++; left = []; },
  };
}

export type SeedRadioReader = {
  /** 账号喜欢的歌（最新在前），用作电台种子。 */
  seeds: () => Promise<Track[]>;
  /** 一首歌的电台曲目（通常含种子本身）。 */
  radio: (seed: Track) => Promise<Track[]>;
};

type RadioState = {
  seeds: Track[]; known: Set<string>; hasLiked: boolean;
  radio: { seed: Track; songs: Track[] } | null; gone: Set<string>;
};
const freshState = (): RadioState => ({ seeds: [], known: new Set(), hasLiked: false, radio: null, gone: new Set() });

/**
 * 「喜欢的歌当种子拼单曲电台」（Folia 的 Spotify / YouTube Music 私人 FM 同一思路，代码自写）：
 * 每次从还没用过的种子里随机取一首，读它的电台，按顺序交歌；一首歌本次只交一次，种子本身不交；
 * 电台用完换下一个种子，种子和电台都用完时重读一次喜欢的歌（期间新点赞的成为新种子）。
 * 没有任何种子就交空表，不编造歌曲。
 */
export function createSeedRadio(reader: SeedRadioReader, options: { batch?: number; random?: () => number } = {}): StatefulPull {
  const batch = options.batch ?? FLOW_BATCH;
  const random = options.random ?? Math.random;
  let generation = 0;
  let state = freshState();
  let turn: Promise<unknown> = Promise.resolve();

  const run = async (): Promise<Track[]> => {
    const mine = generation;
    const current = state;
    const stale = () => mine !== generation;
    const hasSongsLeft = () => current.seeds.length > 0 || !!current.radio?.songs.length;
    if (!current.hasLiked || !hasSongsLeft()) {
      try {
        for (const seed of await reader.seeds()) {
          if (!seed.sourceId || current.known.has(seed.sourceId)) continue;
          current.known.add(seed.sourceId);
          current.seeds.push(seed);
        }
        current.hasLiked = true;
      } catch (error) {
        if (!hasSongsLeft()) throw error;
      }
    }
    if (stale()) return [];
    const songs: Track[] = [];
    let asked = 0;
    let failure: unknown;
    while (songs.length < batch && !stale()) {
      const radio = current.radio;
      if (radio?.songs.length) {
        const song = radio.songs.shift()!;
        if (song.sourceId === radio.seed.sourceId || current.gone.has(song.sourceId)) continue;
        current.gone.add(song.sourceId);
        songs.push(song);
        continue;
      }
      if (!current.seeds.length || asked >= RADIOS_PER_PULL) break;
      asked++;
      const [seed] = current.seeds.splice(Math.floor(random() * current.seeds.length), 1);
      try {
        const found = await reader.radio(seed!);
        if (!stale()) current.radio = { seed: seed!, songs: found.slice() };
      } catch (error) {
        failure = error;
        current.seeds.push(seed!); // 读失败的种子留着，以后再试；冷却由会话负责
      }
    }
    if (stale()) return [];
    if (!songs.length && failure) throw failure;
    return songs;
  };

  return {
    pull: () => {
      const task = turn.catch(() => undefined).then(run);
      turn = task;
      return task;
    },
    reset: () => { generation++; state = freshState(); turn = Promise.resolve(); },
  };
}
