import { Fragment, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useVisualAtmosphere } from '../../hooks/background/VisualAtmosphereContext';
import {
  flowLabels,
  flowLoginHints,
  flowSourcePlatform,
  type FlowSelection,
  type RecommendationFlowView,
  type StarflowChannel,
} from '../../hooks/recommendation/useRecommendationFlow';
import type { AccountState } from '../../lib/accounts';
import type { LyricLineUI } from '../../lib/lyrics';
import { useOverlayScrollbar } from '../../lib/overlayScrollbar';
import type { PlaylistMeta } from '../../lib/playlistTypes';
import {
  FLOW_MODE_LABELS,
  FLOW_MODES,
  NETEASE_SCENE_GROUPS,
  flowSelectionLabel,
  type FlowMode,
  type FlowSceneGroup,
} from '../../lib/recommendation/flowModes';
import type { FlowSource } from '../../main/services/recommendationFlow';
import { platformMeta } from '../platforms';
import { FlowAtmosphere } from './FlowAtmosphere';
import { FlowLyrics } from './FlowLyrics';
import { FlowRiver } from './FlowRiver';
import './recommendation.css';

type Props = {
  view: RecommendationFlowView;
  accounts: Record<string, AccountState>;
  currentPlaylist: PlaylistMeta | null;
  hasPlaylist: boolean;
  lyricLines: LyricLineUI[];
  songKey: string;
  hideLyrics: boolean;
  playing: boolean;
  hidden: boolean;
  blocked: boolean;
  failed: boolean;
  sharedAtmosphere?: boolean;
  move: (step: -1 | 1) => void;
  selectChannel: (channel: StarflowChannel, restart?: boolean, selection?: FlowSelection) => void;
  close: () => void;
};

const sources = Object.keys(flowLabels) as FlowSource[];

function modeHint(mode?: 'sequential' | 'random' | 'repeat-one'): string {
  if (mode === 'random') return '随机';
  if (mode === 'repeat-one') return '单曲';
  return '顺序';
}

/**
 * 弹层里的模式词、场景词是原生按钮，全局空格快捷键（播放 / 暂停）会接管按钮上的空格：
 * 这里自己在 keydown 里处理空格并 preventDefault（全局钩子见到已 preventDefault 的事件就跳过），空格 = 选中这一项。
 */
const activateOnSpace = (act: () => void) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
  if (event.key !== ' ' && event.code !== 'Space') return;
  event.preventDefault();
  if (!event.repeat) act();
};

function statusLine(view: RecommendationFlowView, failed: boolean): string {
  if (view.channel === 'playlist') {
    if (!view.current) return '当前歌单还没有歌曲。';
    return failed ? '这首歌暂不可播放，可手动切换。' : '';
  }
  const { state, alert } = view;
  if (alert === 'opening' || state?.status === 'loading') return '正在接上星流…';
  if (alert === 'login') return (view.source && flowLoginHints[view.source]) || '请先在右侧账号面板登录此来源。';
  if (alert === 'unavailable') return '连接未完成，星流暂歇。';
  if (state?.queue.length === 0) {
    if (state.endReason === 'empty') return '这一路的推荐已听完。';
    if (state.endReason === 'duplicate') return '没有未出现过的歌，星流已停。';
    if (state.endReason === 'upstream') return '来源未能继续提供推荐，星流已停。';
    if (state.retryAt) return '来源暂缓供给，稍后可重试。';
    if (state.status === 'unavailable') return '暂时取不到推荐，星流已停。';
    if (state.status === 'empty') return '暂时没有新推荐。';
  }
  return failed ? '这首歌暂不可播放，可手动切换。' : '';
}

export function RecommendationStage({
  view,
  accounts,
  currentPlaylist,
  hasPlaylist,
  lyricLines,
  songKey,
  hideLyrics,
  playing,
  hidden,
  blocked,
  failed,
  sharedAtmosphere,
  move,
  selectChannel,
  close,
}: Props) {
  const stage = useRef<HTMLElement>(null);
  const sourceMenuRef = useRef<HTMLDivElement>(null);
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const [qishuiCarReady, setQishuiCarReady] = useState(false);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [qishuiScenes, setQishuiScenes] = useState<FlowSceneGroup[]>([]);
  const sceneRef = useRef<HTMLDivElement>(null);
  const { isCoverBackground } = useVisualAtmosphere();
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const current = view.current;
  const isPlaylist = view.channel === 'playlist';
  const status = statusLine(view, failed);
  const loading = !isPlaylist && (view.alert === 'opening' || view.state?.status === 'loading');
  const needsLogin = !isPlaylist && view.alert === 'login';
  const hasNext = view.canNext;
  const restart = !isPlaylist && !hasNext && !loading && !needsLogin && (view.source === 'bodian-recommend' || !view.state);

  useEffect(() => {
    const change = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);

  useEffect(() => {
    if (hidden || blocked) setSourceMenuOpen(false);
  }, [hidden, blocked]);

  useEffect(() => {
    if (!sourceMenuOpen) return;
    const onDown = (event: PointerEvent) => {
      if (sourceMenuRef.current && !sourceMenuRef.current.contains(event.target as Node)) {
        setSourceMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSourceMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [sourceMenuOpen]);

  // 汽水星流用车机授权，不是 PC 扫码登录：打开来源弹层时读一次授权状态（已授权或授权已过期都能读推荐流）。
  useEffect(() => {
    if (!sourceMenuOpen) return;
    let live = true;
    void window.nebulaAPI?.qishuiCarLoginStatus?.().then(result => {
      if (live) setQishuiCarReady(!!result?.ok && result.data.state !== 'unauthorized');
    }).catch(() => {});
    return () => { live = false; };
  }, [sourceMenuOpen]);

  // 汽水的场景目录来自车机 `/feed/mode/`：开着汽水星流时，每次打开弹层读一次；读不到（或为空）就只隐藏「场景」。
  const activeSource = view.channel === 'playlist' ? undefined : view.channel;
  useEffect(() => {
    if (!sourceMenuOpen || activeSource !== 'qishui-fm') return;
    let live = true;
    void window.nebulaAPI?.recommendFlowScenes?.('qishui-fm').then(result => {
      if (live) setQishuiScenes(result?.ok && result.data.status === 'ok' ? result.data.groups : []);
    }).catch(() => { if (live) setQishuiScenes([]); });
    return () => { live = false; };
  }, [sourceMenuOpen, activeSource]);

  // 弹层收起或换了来源，场景区跟着收起
  useEffect(() => { setSceneOpen(false); }, [sourceMenuOpen, activeSource]);
  useOverlayScrollbar(sceneRef, sourceMenuOpen && sceneOpen);

  useEffect(() => {
    const node = stage.current;
    if (!node || hidden || blocked) return;
    let wheelAt = 0;
    let wheelDelta = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.altKey || (event.target as HTMLElement | null)?.closest('button, select, .flow-source-pop')) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
      const now = performance.now();
      if (now - wheelAt > 130 || Math.sign(delta) !== Math.sign(wheelDelta)) wheelDelta = 0;
      wheelAt = now;
      wheelDelta += delta;
      if (Math.abs(wheelDelta) >= 44) {
        move(wheelDelta > 0 ? 1 : -1);
        wheelDelta = 0;
      }
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || (event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('.side-dock [aria-expanded="true"], [role="dialog"], .flow-source-pop')) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        move(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Escape' && node.contains(event.target as Node)) close();
    };
    node.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', keyboard, true);
    return () => { node.removeEventListener('wheel', wheel); window.removeEventListener('keydown', keyboard, true); };
  }, [hidden, blocked, move, close]);

  const isLogged = (source: FlowSource) => source === 'qishui-fm' ? qishuiCarReady : !!accounts[flowSourcePlatform[source]]?.loggedIn;
  const orderedSources = [...sources].sort((a, b) => {
    const aLogged = isLogged(a);
    const bLogged = isLogged(b);
    if (aLogged !== bLogged) return aLogged ? -1 : 1;
    return sources.indexOf(a) - sources.indexOf(b);
  });

  const playlistPlatformMeta = currentPlaylist?.platform ? platformMeta(currentPlaylist.platform) : null;
  const activeLogo = isPlaylist
    ? playlistPlatformMeta?.logo || ''
    : view.source
      ? platformMeta(flowSourcePlatform[view.source]).logo || ''
      : '';
  const selection = view.selection;
  const modeLabel = isPlaylist ? '' : flowSelectionLabel(selection, selection?.sceneName);
  const activeLabel = isPlaylist
    ? currentPlaylist?.name || '当前歌单'
    : view.source
      ? modeLabel ? `${flowLabels[view.source]} · ${modeLabel}` : flowLabels[view.source]
      : '星流';

  const sceneGroups = (source: FlowSource): FlowSceneGroup[] =>
    source === 'netease-fm' ? [...NETEASE_SCENE_GROUPS] : source === 'qishui-fm' ? qishuiScenes : [];
  const chooseMode = (source: FlowSource, mode: FlowMode) => {
    if (mode === 'scene') { setSceneOpen(openNow => !openNow); return; }
    setSceneOpen(false);
    if ((selection?.mode ?? 'default') === mode) return;
    selectChannel(source, false, mode === 'default' ? {} : { mode });
  };
  const chooseScene = (source: FlowSource, id: string, name: string) => {
    if (selection?.mode === 'scene' && selection.scene === id) return;
    selectChannel(source, false, { mode: 'scene', scene: id, sceneName: name });
  };

  const canStepNext = isPlaylist ? hasNext : (!!view.state && !loading && !restart);

  return (
    <section className="flow-stage" ref={stage} hidden={hidden} aria-label="星流" tabIndex={-1}
      data-rest={!playing || !visible ? '' : undefined} data-direction={view.direction}>
      {!hidden && visible && !sharedAtmosphere && <FlowAtmosphere cover={current?.cover ?? ''} revealWallpaper={!isCoverBackground} paused={!playing} />}
      {!hidden && visible && current && (
        <FlowRiver key={view.riverKey} items={view.riverItems} target={view.riverTarget} active={playing} />
      )}
      {!hideLyrics && (
        <FlowLyrics lines={lyricLines} songKey={songKey} active={!hidden && visible} />
      )}
      <button className="flow-exit" type="button" onClick={close}>‹ 回主舞台</button>
      <div className="flow-current" aria-live="polite">
        <h2>{current?.title ?? '星流'}</h2>
        {current?.artist && <p>{current.artist}</p>}
      </div>
      <footer className="flow-footer">
        <p className="flow-status" role="status">{status}</p>
        <div className="flow-controls">
          <button type="button" aria-label="星流上一首" onClick={() => move(-1)} disabled={!view.canPrev}>↑</button>
          <div className="flow-source-wrap" ref={sourceMenuRef}>
            <button
              type="button"
              className={`flow-source-btn${sourceMenuOpen ? ' is-open' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={sourceMenuOpen}
              aria-label="星流来源"
              title={activeLabel}
              onClick={() => setSourceMenuOpen(openNow => !openNow)}
            >
              <span className="flow-source-prefix">星流</span>
              <span className="flow-source-sep" aria-hidden="true">·</span>
              {activeLogo ? <img src={activeLogo} alt="" className="flow-source-logo" /> : null}
              <span className="flow-source-label">{activeLabel}</span>
              <svg className="flow-source-caret" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
                <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {sourceMenuOpen && (
              <div className="flow-source-pop glass-g3" role="listbox" aria-label="切换星流来源"
                onKeyDown={(event) => {
                  // 弹层里的来源行按空格 = 选中这一行（全局空格快捷键会跳过已 preventDefault 的事件；模式 / 场景词自己处理过）
                  if ((event.key !== ' ' && event.code !== 'Space') || event.defaultPrevented) return;
                  if (!(event.target instanceof HTMLButtonElement)) return;
                  event.preventDefault();
                  if (!event.repeat) event.target.click();
                }}>
                {hasPlaylist && (
                  <>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isPlaylist}
                      className={`flow-source-item${isPlaylist ? ' is-current' : ''}`}
                      title={currentPlaylist?.name || '当前歌单'}
                      onClick={() => {
                        setSourceMenuOpen(false);
                        if (!isPlaylist) selectChannel('playlist');
                      }}
                    >
                      <span className="flow-source-item-main">
                        {playlistPlatformMeta?.logo ? (
                          <img src={playlistPlatformMeta.logo} alt="" className="flow-source-logo" />
                        ) : (
                          <svg className="flow-source-ic" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 6.5h16M4 11.5h16M4 16.5h7" />
                            <circle cx="17.5" cy="19.5" r="2" fill="currentColor" stroke="none" />
                            <path d="M19.5 19.5V14" />
                          </svg>
                        )}
                        <span className="flow-source-item-name">{currentPlaylist?.name || '当前歌单'}</span>
                      </span>
                      <span className="flow-source-item-meta">
                        {isPlaylist ? `当前 · ${modeHint(view.playlistMode)}` : '当前歌单'}
                      </span>
                    </button>
                    <span className="flow-source-divider" aria-hidden="true" />
                    <span className="flow-source-sec">平台推荐流</span>
                  </>
                )}
                {orderedSources.map(source => {
                  const platform = flowSourcePlatform[source];
                  const logged = isLogged(source);
                  const meta = platformMeta(platform);
                  const active = view.channel === source;
                  // 只有当前正在放的那条推荐流有模式行；其余行点一下仍是切来源
                  const groups = active ? sceneGroups(source) : [];
                  const modes = active ? (FLOW_MODES[source] ?? []).filter(mode => mode !== 'scene' || groups.length > 0) : [];
                  return (
                    <Fragment key={source}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`flow-source-item${active ? ' is-current' : ''}${!logged ? ' is-unlogged' : ''}`}
                        onClick={() => {
                          setSourceMenuOpen(false);
                          if (!active) selectChannel(source);
                        }}
                      >
                        <span className="flow-source-item-main">
                          {meta.logo ? <img src={meta.logo} alt="" className="flow-source-logo" /> : null}
                          <span className="flow-source-item-name">{flowLabels[source]}</span>
                        </span>
                        <span className="flow-source-item-meta">
                          {active ? '当前' : !logged ? (source === 'qishui-fm' ? '未授权' : '未登录') : ''}
                        </span>
                      </button>
                      {modes.length > 0 && (
                        <div className="flow-mode-row" role="group" aria-label="星流模式">
                          {modes.map(mode => {
                            const on = (selection?.mode ?? 'default') === mode;
                            const act = () => chooseMode(source, mode);
                            return (
                              <button
                                key={mode}
                                type="button"
                                className={`flow-mode${on ? ' is-on' : ''}${mode === 'scene' && sceneOpen ? ' is-open' : ''}`}
                                aria-pressed={on}
                                aria-expanded={mode === 'scene' ? sceneOpen : undefined}
                                onClick={act}
                                onKeyDown={activateOnSpace(act)}
                              >
                                {FLOW_MODE_LABELS[mode]}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {active && sceneOpen && groups.length > 0 && (
                        <div className="flow-scene-area" ref={sceneRef} role="group" aria-label="星流场景">
                          {groups.map(group => (
                            <div className="flow-scene-group" key={group.id}>
                              <span className="flow-scene-group-name">{group.name}</span>
                              <div className="flow-scene-words">
                                {group.scenes.map(scene => {
                                  const on = selection?.mode === 'scene' && selection.scene === scene.id;
                                  const act = () => chooseScene(source, scene.id, scene.name);
                                  return (
                                    <button
                                      key={scene.id}
                                      type="button"
                                      className={`flow-scene${on ? ' is-on' : ''}`}
                                      aria-pressed={on}
                                      onClick={act}
                                      onKeyDown={activateOnSpace(act)}
                                    >
                                      {scene.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            )}
          </div>
          <button type="button" aria-label="星流下一首" onClick={() => move(1)} disabled={!canStepNext}>↓</button>
        </div>
        {!isPlaylist && status && !hasNext && !loading && !needsLogin && (
          restart && view.source ? (
            <button className="flow-retry" type="button" onClick={() => selectChannel(view.source!, true)}>重新打开星流</button>
          ) : (
            <button className="flow-retry" type="button" onClick={() => move(1)}>重试</button>
          )
        )}
      </footer>
    </section>
  );
}
