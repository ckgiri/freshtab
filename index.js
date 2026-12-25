const STORE = 'freshtab';
const LOAD_ERROR = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|importing a module script/i;
const ASSETS = 'script[src], link[rel~="stylesheet"][href], link[rel="modulepreload"][href]';

/** Watches for a new deploy and reloads the tab when it is safe. */
export function watchDeploys({
  version,
  url = version === undefined ? location.href.split('#')[0] : '/version.txt',
  getVersion,
  interval = 300_000,
  isBusy,
  onUpdate,
} = {}) {
  let current = version;
  let latest; // set once a newer version is known
  let urgent = false; // a file failed to load, so the page is already broken
  let firstUrl;
  let checking;
  let checkedAt = 0;
  let waiting;
  let stopped = false;
  const edited = new Set();

  async function read() {
    if (getVersion) return getVersion();
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return;
    // A redirect that was not there before is usually a login page.
    firstUrl ??= res.url;
    if (res.url !== firstUrl) return;
    const isHtml = /html/.test(res.headers.get('content-type'));
    const text = await res.text();
    // Many servers answer a missing file with the home page.
    if (version !== undefined) return isHtml ? undefined : text.trim();
    if (!isHtml) return;
    const page = new DOMParser().parseFromString(text, 'text/html');
    return [...page.querySelectorAll(ASSETS)]
      .map((el) => el.getAttribute('src') ?? el.getAttribute('href'))
      .sort()
      .join('\n');
  }

  function check() {
    checking ??= (async () => {
      checkedAt = Date.now();
      try {
        const found = await read();
        if (stopped || !found) return latest !== undefined;
        current ??= found;
        if (found !== current && found !== latest) update(found);
      } catch { /* offline: try again later */ }
      return latest !== undefined;
    })().finally(() => { checking = undefined; });
    return checking;
  }

  function update(found) {
    latest = found;
    if (onUpdate) onUpdate({ version: found, reason: urgent ? 'load-error' : 'deploy', reload });
    else waiting ??= setInterval(reloadIfSafe, 1000);
  }

  function busy() {
    for (const el of edited) {
      if (!el.isConnected || !(el.value ?? el.textContent)) edited.delete(el);
    }
    const playing = [...document.querySelectorAll('video, audio')].some((el) => !el.paused && !el.ended);
    return edited.size > 0 || playing || !!isBusy?.();
  }

  function reloadIfSafe() {
    if (latest === undefined || onUpdate || stopped) return;
    if ((!urgent && document.visibilityState !== 'hidden') || busy()) return;
    try {
      // One reload per version, so a cached old page can't cause a loop.
      const done = JSON.parse(sessionStorage.getItem(STORE)) ?? [];
      if (done.includes(latest)) return;
      sessionStorage.setItem(STORE, JSON.stringify([...done, latest].slice(-20)));
    } catch { return; }
    reload();
  }

  function reload() {
    location.reload();
  }

  async function onFailure() {
    urgent = true;
    await checking; // it may have started before the deploy
    if (await check()) reloadIfSafe();
    else urgent = false;
  }

  const listeners = [
    [window, 'error', (e) => {
      const el = e.target;
      if (el?.tagName === 'SCRIPT' || (el?.tagName === 'LINK' && el.relList.contains('stylesheet'))) onFailure();
      else if (LOAD_ERROR.test(e.message)) onFailure();
    }],
    [window, 'unhandledrejection', (e) => {
      if (LOAD_ERROR.test(`${e.reason?.name} ${e.reason?.message}`)) onFailure();
    }],
    [window, 'vite:preloadError', onFailure],
    [document, 'input', (e) => {
      const el = e.composedPath()[0];
      if (!el.closest?.('[data-freshtab-ignore]')) edited.add(el);
    }],
    [document, 'reset', (e) => {
      for (const el of edited) if (e.target.contains(el)) edited.delete(el);
    }],
    [document, 'visibilitychange', () => {
      reloadIfSafe();
      // Timers may have been paused while the tab was in the background.
      if (Date.now() - checkedAt > interval) check();
    }],
  ];
  for (const [target, type, fn] of listeners) target.addEventListener(type, fn, true);
  const timer = setInterval(check, interval);
  check();

  return {
    check,
    reload,
    loadFailed: onFailure,
    saved: () => edited.clear(),
    stop() {
      stopped = true;
      clearInterval(timer);
      clearInterval(waiting);
      for (const [target, type, fn] of listeners) target.removeEventListener(type, fn, true);
    },
  };
}
