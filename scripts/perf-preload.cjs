const { contextBridge } = require('electron');
const config = JSON.parse(process.env.NEBULA_PERF_LAUNCH);
require('../electron/preload.cjs');

contextBridge.executeInMainWorld({ args: [config.renderer], func: (settings) => {
  const set = (key, value) => localStorage.setItem(`music-nebula.${key}`, JSON.stringify(value));
  const read = (key) => {
    try { return JSON.parse(localStorage.getItem(`music-nebula.${key}`)) || {}; }
    catch { return {}; }
  };
  const lab = { ...read('stage-space.v3'), layout: 'chroma', stageMode: settings.stageMode, foyer: settings.foyer, open: false };
  set('stage-space.v3', lab);
  set('bg', { type: 'cover' });
  set('lyric-settings', { ...read('lyric-settings'), listenHandoff: settings.handoff, listenDelay: 3,
    listenStyle: settings.listenStyle, listenPin: false });
  set('player', { ...read('player'), muted: true, mode: 'sequential' });
  for (const key of ['perf-priority', 'ui-hide-cards', 'ui-hide-lyrics', 'lyric-translate']) localStorage.removeItem(`music-nebula.${key}`);
  localStorage.removeItem('music-nebula.constellation-seen.qq-daily');
  localStorage.setItem('music-nebula.recommendation-enabled', String(settings.recommendation));

  const timeOrigin = performance.timeOrigin;
  const startup = { frames: [] };
  let recording;
  let restoreStorage;
  const mark = (name) => {
    performance.mark(`perf:${name}`);
    if (recording) recording.events.push({ name, at: performance.now() });
  };
  const longTasks = new PerformanceObserver((entries) => {
    if (!recording) return;
    for (const entry of entries.getEntries()) recording.tasks.push({ at: entry.startTime, duration: entry.duration });
  });
  longTasks.observe({ type: 'longtask' });

  function measureStorage() {
    const stringify = JSON.stringify;
    const setItem = Storage.prototype.setItem;
    const time = (phase, length, action) => {
      const at = performance.now();
      try { return action(); }
      finally { recording.persistence.push({ phase, at, duration: performance.now() - at, length }); }
    };
    JSON.stringify = function (value, ...args) {
      if (!Array.isArray(value?.tracks)) return stringify(value, ...args);
      return time('serialize-tracks', value.tracks.length, () => stringify(value, ...args));
    };
    Storage.prototype.setItem = function (key, value) {
      if (key !== 'music-nebula.session') return setItem.call(this, key, value);
      return time('write-session', value.length, () => setItem.call(this, key, value));
    };
    return () => { JSON.stringify = stringify; Storage.prototype.setItem = setItem; };
  }

  window.Audio = new Proxy(window.Audio, {
    construct(target, args, self) {
      const audio = Reflect.construct(target, args, self);
      audio.addEventListener('playing', () => { if (recording) mark('media-playing'); });
      return audio;
    },
  });
  for (const type of ['transitionrun', 'transitioncancel', 'transitionend']) {
    document.addEventListener(type, (event) => {
      if (recording?.filters && event.propertyName === 'filter' && event.target.matches('.music-card')) recording.filters[type]++;
    }, true);
  }

  function frame(timestamp) {
    if (!recording) return;
    recording.frames.push(timestamp);
    if (recording.filters) {
      let nonNone = 0;
      let changed = 0;
      const cards = document.querySelectorAll('.stage-3d .music-card');
      for (const card of cards) {
        const filter = card.style.getPropertyValue('--card-filter') || 'none';
        if (filter !== 'none') nonNone++;
        const previous = recording.lastFilters.get(card);
        if (previous !== undefined && filter !== previous) changed++;
        recording.lastFilters.set(card, filter);
      }
      recording.filters.frames.push({ at: timestamp, cards: cards.length, nonNone, changed,
        panning: !!document.querySelector('.stage-3d.is-panning') });
    }
    recording.raf = requestAnimationFrame(frame);
  }

  window.__nebulaPerf = {
    startup, timeOrigin, mark,
    begin(name, filters) {
      if (recording) throw new Error('qa:perf already recording');
      recording = { name, started: performance.now(), frames: [], tasks: [], events: [], visibilityAtStart: document.visibilityState,
        perfLevelAtStart: document.documentElement.dataset.perf || null,
        filters: filters ? { frames: [], transitionrun: 0, transitioncancel: 0, transitionend: 0 } : null,
        lastFilters: filters ? new WeakMap() : null, persistence: [] };
      if (filters) restoreStorage = measureStorage();
      mark(`${name}-begin`);
      recording.raf = requestAnimationFrame(frame);
    },
    end() {
      const { raf, lastFilters, ...data } = recording;
      mark(`${data.name}-end`);
      cancelAnimationFrame(raf);
      restoreStorage?.();
      restoreStorage = undefined;
      recording = null;
      return { ...data, ended: performance.now(), visibilityAtEnd: document.visibilityState,
        perfLevelAtEnd: document.documentElement.dataset.perf || null };
    },
  };

  if (!settings.startup) return;
  const paintStart = performance.now();
  const visible = (node) => node?.getClientRects().length && getComputedStyle(node).visibility === 'visible';
  function check(timestamp) {
    if (performance.now() - paintStart > 15000) return;
    startup.frames.push(timestamp);
    const scene = settings.foyer ? document.querySelector('.foyer h1') : document.querySelector('.stage-3d .music-card');
    if (startup.scene === undefined && visible(scene)) {
      requestAnimationFrame(() => { startup.scene ??= performance.now(); });
    }
    const action = settings.foyer
      ? [...document.querySelectorAll('.foyer button')].find((button) => button.textContent.includes('进入星云'))
      : document.querySelector('.bp-cover:not([disabled])');
    if (startup.scene === undefined || !visible(action) || !visible(scene)) { requestAnimationFrame(check); return; }
    startup.input = performance.now();
    action.click();
    function feedback(timestamp) {
      if (performance.now() - paintStart > 15000) return;
      startup.frames.push(timestamp);
      const reacted = settings.foyer ? !!document.querySelector('.foyer[aria-hidden="true"]') : !!document.querySelector('.ls-root.is-shown');
      if (!reacted) { requestAnimationFrame(feedback); return; }
      requestAnimationFrame((timestamp) => { startup.frames.push(timestamp); startup.response = performance.now(); });
    }
    requestAnimationFrame(feedback);
  }
  requestAnimationFrame(check);
} });
