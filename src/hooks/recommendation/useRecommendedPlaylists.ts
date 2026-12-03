import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AccountState } from '../../lib/accounts';
import type { DesktopTrack } from '../../lib/playlist/ipcClient';
import type {
  ConstellationResult,
  ConstellationSource,
  RecommendationPlatform,
} from '../../main/services/recommendationSnapshots';

export const PLATFORM_RECOMMENDATION_SOURCES: Partial<Record<string, readonly ConstellationSource[]>> = {
  netease: ['netease-daily', 'netease-style', 'netease-rank', 'netease-playlists', 'netease-home'],
  qq: ['qq-daily', 'qq-foryou', 'qq-rank', 'qq-radar', 'qq-playlists'],
  kugou: ['kugou-daily', 'kugou-rank', 'kugou-cards'],
  bodian: ['bodian-discover', 'bodian-featured'],
  spotify: ['spotify-made'],
  applemusic: ['applemusic-mixes'],
};

const DAILY_SOURCES = new Set<ConstellationSource>(['netease-daily', 'qq-daily', 'kugou-daily']);

/** 分组内的排序：日推类 → 个人排行类 → 个性化推荐歌单 → 编辑精选；同类保持平台与平台返回的顺序。 */
const SOURCE_CATEGORY: Record<ConstellationSource, 0 | 1 | 2 | 3> = {
  'netease-daily': 0, 'netease-style': 0, 'qq-daily': 0, 'qq-foryou': 0, 'kugou-daily': 0,
  'netease-rank': 1, 'qq-rank': 1, 'kugou-rank': 1,
  'netease-playlists': 2, 'netease-home': 2, 'qq-radar': 2, 'qq-playlists': 2, 'kugou-cards': 2,
  'bodian-discover': 2, 'spotify-made': 2, 'applemusic-mixes': 2,
  'bodian-featured': 3,
};

/** 歌单摘要没有曲目数时的副标题。 */
const PLAYLIST_FALLBACK_TAGS: Partial<Record<ConstellationSource, string>> = {
  'applemusic-mixes': '私人 Mix',
  'spotify-made': '为你制作',
  'bodian-featured': '平台精选',
};

const TRACK_SOURCE_NAMES: Partial<Record<ConstellationSource, string>> = {
  'netease-daily': '每日推荐',
  'qq-daily': '每日推荐',
  'qq-radar': '雷达歌单',
  'kugou-daily': '每日推荐',
};

export interface RecommendedPlaylistEntry {
  id: string;
  source: ConstellationSource;
  platform: RecommendationPlatform;
  name: string;
  cover: string;
  trackCount: number;
  subtitle: string;
  kind: 'tracks' | 'playlist';
  tracks?: DesktopTrack[];
  playbackHints?: (('needs-fallback' | 'unplayable') | null)[];
  remotePlaylistId?: string;
}

function accountFingerprint(acc?: AccountState): string {
  return JSON.stringify([!!acc?.loggedIn, acc?.nickname ?? '', acc?.avatarUrl ?? '', acc?.auth ?? '']);
}

function formatShortDate(date: string): string {
  return date.replace(/^\d{4}-0?(\d+)-0?(\d+)$/, '$1·$2');
}

function flattenSnapshot(source: ConstellationSource, result: ConstellationResult | undefined): RecommendedPlaylistEntry[] {
  if (!result || result.status !== 'ready') return [];
  const { snapshot } = result;
  const isDaily = DAILY_SOURCES.has(source);
  const shortDate = formatShortDate(snapshot.date);
  const dateTag = isDaily && shortDate ? `${snapshot.stale ? '上次 · ' : ''}${shortDate}` : snapshot.stale ? '上次缓存' : '';

  if (snapshot.kind === 'trackLists') {
    const note = snapshot.stale ? '上次缓存' : '';
    return snapshot.lists
      .filter((list) => list.tracks.length > 0)
      .map((list) => ({
        id: `recommend:${source}:${list.id}`,
        source,
        platform: snapshot.platform,
        name: list.name,
        cover: list.cover || (list.tracks.find((t) => t.cover)?.cover ?? ''),
        trackCount: list.tracks.length,
        subtitle: [`${list.tracks.length} 首`, note].filter(Boolean).join(' · '),
        kind: 'tracks' as const,
        tracks: list.tracks,
        playbackHints: list.tracks.map(() => null),
      }));
  }

  if (snapshot.kind === 'tracks') {
    const tracks = snapshot.tracks;
    if (!tracks.length) return [];
    const cover = tracks.find((t) => t.cover)?.cover ?? '';
    const subtitle = [
      dateTag,
      `${tracks.length} 首`,
      source === 'kugou-daily' ? '部分需换源' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return [
      {
        id: `recommend:${source}:${snapshot.date}`,
        source,
        platform: snapshot.platform,
        name: TRACK_SOURCE_NAMES[source] ?? '推荐歌单',
        cover,
        trackCount: tracks.length,
        subtitle,
        kind: 'tracks',
        tracks,
        playbackHints: tracks.map((t) => snapshot.playbackHints?.[t.id] ?? null),
      },
    ];
  }

  return snapshot.playlists.map((pl) => {
    const fallbackTag = PLAYLIST_FALLBACK_TAGS[source] ?? '个性推荐';
    const countOrTag =
      source === 'applemusic-mixes'
        ? '私人 Mix'
        : pl.trackCount > 0
          ? `${pl.trackCount.toLocaleString('en-US')} 首`
          : fallbackTag;
    const subtitle = [countOrTag, snapshot.stale ? '上次缓存' : ''].filter(Boolean).join(' · ');
    return {
      id: `recommend:${source}:${pl.id}`,
      source,
      platform: snapshot.platform,
      name: pl.name,
      cover: pl.cover,
      trackCount: pl.trackCount,
      subtitle,
      kind: 'playlist',
      remotePlaylistId: pl.id,
    };
  });
}

/**
 * 按平台拉取有界系统推荐歌单（日推 / 雷达 / 个性歌单 / Apple 私人 Mix）：
 *  - 实验开关关闭或面板未展开时零请求；
 *  - 打开歌单面板后按当前筛选平台静默拉取并复用后端当日快照；
 *  - 账号登出/变更或用户手动点刷新时重新拉取。
 */
export function useRecommendedPlaylists(
  enabled: boolean,
  active: boolean,
  platforms: string[],
  accounts: Record<string, AccountState>,
  refreshNonce: number,
) {
  const [results, setResults] = useState<Partial<Record<ConstellationSource, ConstellationResult>>>({});
  const [loadingMap, setLoadingMap] = useState<Partial<Record<ConstellationSource, boolean>>>({});
  const [retryNonce, setRetryNonce] = useState(0);
  const fetchedKeyRef = useRef<Partial<Record<ConstellationSource, string>>>({});
  const inFlightRef = useRef<Partial<Record<ConstellationSource, string>>>({});
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 开关关闭时彻底清空状态，不留缓存也不发请求
  useEffect(() => {
    if (enabled) return;
    fetchedKeyRef.current = {};
    inFlightRef.current = {};
    setResults({});
    setLoadingMap({});
  }, [enabled]);

  // 追踪支持推荐的 6 家平台登录指纹，账号登出或切换时立即清掉旧结果
  const neteaseSig = accountFingerprint(accounts.netease);
  const qqSig = accountFingerprint(accounts.qq);
  const kugouSig = accountFingerprint(accounts.kugou);
  const appleSig = accountFingerprint(accounts.applemusic);
  const bodianSig = accountFingerprint(accounts.bodian);
  const spotifySig = accountFingerprint(accounts.spotify);
  const sigByPlatform = useMemo<Record<string, string>>(
    () => ({ netease: neteaseSig, qq: qqSig, kugou: kugouSig, applemusic: appleSig, bodian: bodianSig, spotify: spotifySig }),
    [neteaseSig, qqSig, kugouSig, appleSig, bodianSig, spotifySig],
  );

  useEffect(() => {
    if (!enabled) return;
    setResults((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [pf, srcs] of Object.entries(PLATFORM_RECOMMENDATION_SOURCES)) {
        if (!srcs || accounts[pf]?.loggedIn) continue;
        for (const src of srcs) {
          if (src in next) {
            delete next[src];
            changed = true;
          }
          delete fetchedKeyRef.current[src];
          delete inFlightRef.current[src];
        }
      }
      return changed ? next : prev;
    });
  }, [enabled, accounts, neteaseSig, qqSig, kugouSig, appleSig, bodianSig, spotifySig]);

  // 面板展开时按需拉取当前筛选下已登录平台的系统推荐来源
  const platformKey = platforms.join(',');
  useEffect(() => {
    if (!enabled || !active || !window.nebulaAPI?.recommendConstellation) return;
    const targets: { source: ConstellationSource; key: string }[] = [];
    for (const pf of platforms) {
      if (!accounts[pf]?.loggedIn) continue;
      const srcs = PLATFORM_RECOMMENDATION_SOURCES[pf];
      if (!srcs) continue;
      const baseKey = `${sigByPlatform[pf] ?? ''}|${refreshNonce}|${retryNonce}`;
      for (const source of srcs) {
        if (fetchedKeyRef.current[source] === baseKey || inFlightRef.current[source] === baseKey) continue;
        targets.push({ source, key: baseKey });
      }
    }
    if (!targets.length) return;

    for (const { source, key } of targets) {
      inFlightRef.current[source] = key;
      setLoadingMap((prev) => (prev[source] ? prev : { ...prev, [source]: true }));
      void (async () => {
        let answer: ConstellationResult = { status: 'unavailable' };
        try {
          const response = await window.nebulaAPI?.recommendConstellation?.(source);
          if (response?.ok) answer = response.data;
        } catch {
          /* 单源独立回退 */
        }
        if (!aliveRef.current || inFlightRef.current[source] !== key) return;
        delete inFlightRef.current[source];
        fetchedKeyRef.current[source] = key;
        setLoadingMap((prev) => ({ ...prev, [source]: false }));
        setResults((prev) => ({ ...prev, [source]: answer }));
      })();
    }
  }, [enabled, active, platformKey, sigByPlatform, refreshNonce, retryNonce, accounts, platforms]);

  const activeSources = useMemo(() => {
    const out: ConstellationSource[] = [];
    for (const pf of platforms) {
      if (!accounts[pf]?.loggedIn) continue;
      const srcs = PLATFORM_RECOMMENDATION_SOURCES[pf];
      if (srcs) out.push(...srcs);
    }
    return out;
  }, [platforms, accounts]);

  const entries = useMemo(() => {
    if (!enabled) return [];
    const ranked: { entry: RecommendedPlaylistEntry; rank: number; order: number }[] = [];
    for (const src of activeSources) {
      for (const entry of flattenSnapshot(src, results[src])) {
        ranked.push({ entry, rank: SOURCE_CATEGORY[src], order: ranked.length });
      }
    }
    ranked.sort((a, b) => a.rank - b.rank || a.order - b.order);
    // 同一张远端歌单可能同时出现在几个来源里（如网易云首页货架与推荐歌单）：先到的类别保留
    const seen = new Set<string>();
    return ranked.flatMap(({ entry }) => {
      if (entry.kind !== 'playlist' || !entry.remotePlaylistId) return [entry];
      const key = `${entry.platform}:${entry.remotePlaylistId}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [entry];
    });
  }, [enabled, activeSources, results]);

  const loading = enabled && activeSources.some((src) => !!loadingMap[src]);
  const hasFailed =
    enabled &&
    activeSources.some((src) => {
      const st = results[src]?.status;
      return st === 'unavailable';
    });
  const hasSupportedPlatform = enabled && activeSources.length > 0;
  const retry = useCallback(() => setRetryNonce((n) => n + 1), []);

  return { entries, loading, hasFailed, hasSupportedPlatform, retry };
}
