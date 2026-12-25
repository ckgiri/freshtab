import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import * as playwright from 'playwright-core';

// BROWSER can be msedge, chrome, firefox or webkit.
const name = process.env.BROWSER ?? 'msedge';
const lib = readFileSync(new URL('../index.js', import.meta.url));

let browser;
before(async () => {
  browser = await (playwright[name]?.launch() ?? playwright.chromium.launch({ channel: name }));
});
after(() => browser?.close());

/** Starts a site whose files change when `site.build` changes. */
async function start(t, options = '{}', { html } = {}) {
  const site = { build: 1, down: false, login: false };
  const server = createServer((req, res) => {
    const send = (type, body, code = 200) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (site.down) return send('text/plain', 'down', 503);
    if (req.url === '/freshtab.js') return send('text/javascript', lib);
    if (req.url === `/app.${site.build}.js` || req.url === `/lazy.${site.build}.js`) return send('text/javascript', '');
    if (req.url === '/version.txt') return html ? send('text/html', 'home') : send('text/plain', `${site.build}\n`);
    if (req.url.endsWith('.js') || req.url === '/favicon.ico') return send('text/plain', 'gone', 404);
    if (site.login && req.url === '/page') { res.writeHead(302, { location: '/login' }); return res.end(); }
    send('text/html', `<!doctype html><script>sessionStorage.loads = Number(sessionStorage.loads ?? 0) + 1;</script><script src="/app.${site.build}.js"></script>
<form id="form"><input id="name"><input id="search" data-freshtab-ignore></form>
<script type="module">import { watchDeploys } from '/freshtab.js';
window.updates = []; window.uploading = false; window.build = '${site.build}';
window.watcher = watchDeploys({ interval: 100, ...${options} });
await watcher.check(); window.ready = true;</script>`);
  }).listen(0);
  const page = await browser.newPage();
  t.after(async () => { await page.close(); server.closeAllConnections(); server.close(); });
  await page.goto(`http://localhost:${server.address().port}/page`);
  await page.waitForFunction(() => window.ready);
  return { site, page };
}
const loads = (page) => page.evaluate(() => Number(sessionStorage.loads));
const visibility = (page, state) => page.evaluate((state) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);
const known = (page) => page.evaluate(async () => { while (!(await watcher.check())) await new Promise((r) => setTimeout(r, 20)); });
const loadOldFile = (page) => page.evaluate(() => {
  const s = document.createElement('script'); s.src = '/lazy.1.js'; document.head.append(s);
});
const reloaded = (page) => page.waitForFunction(() => window.ready && window.build === '2', null, { timeout: 8000 });

test('waits for the tab to be hidden, then reloads once', async (t) => {
  const { site, page } = await start(t);
  site.build = 2;
  await known(page);
  await page.waitForTimeout(1200);
  assert.equal(await loads(page), 1);
  await visibility(page, 'hidden');
  await reloaded(page);
  await page.waitForTimeout(400);
  assert.equal(await loads(page), 2);
});

test('reloads a visible tab when an old script fails to load', async (t) => {
  const { site, page } = await start(t, '{ interval: 1e6 }');
  site.build = 2;
  await loadOldFile(page);
  await reloaded(page);
});

// WebKit sends no event for this. loadFailed covers it.
test('reloads when a dynamic import fails', { skip: name === 'webkit' }, async (t) => {
  const { site, page } = await start(t, '{ interval: 1e6 }');
  site.build = 2;
  await page.evaluate(() => { import('/lazy.1.js'); });
  await reloaded(page);
});

test('loadFailed reports an import error the app caught', async (t) => {
  const { site, page } = await start(t, '{ interval: 1e6 }');
  site.build = 2;
  await page.evaluate(() => { import('/lazy.1.js').catch(() => watcher.loadFailed()); });
  await reloaded(page);
});

test('ignores a failed script when there was no deploy', async (t) => {
  const { page } = await start(t);
  await page.evaluate(() => { const s = document.createElement('script'); s.src = '/blocked.js'; document.head.append(s); });
  await page.waitForTimeout(1300);
  assert.equal(await loads(page), 1);
});

test('keeps typed text until it is saved', async (t) => {
  const { site, page } = await start(t);
  await page.fill('#name', 'Ada');
  site.build = 2;
  await loadOldFile(page);
  await page.waitForTimeout(1300);
  assert.equal(await loads(page), 1);
  assert.equal(await page.inputValue('#name'), 'Ada');
  await page.evaluate(() => watcher.saved());
  await reloaded(page);
});

test('ignored fields and reset forms do not block a reload', async (t) => {
  const { site, page } = await start(t);
  await page.fill('#search', 'shoes');
  await page.fill('#name', 'Ada');
  await page.evaluate(() => form.reset());
  site.build = 2;
  await loadOldFile(page);
  await reloaded(page);
});

test('isBusy holds back a reload', async (t) => {
  const { site, page } = await start(t, '{ isBusy: () => window.uploading }');
  await page.evaluate(() => { window.uploading = true; });
  site.build = 2;
  await loadOldFile(page);
  await page.waitForTimeout(1300);
  assert.equal(await loads(page), 1);
  await page.evaluate(() => { window.uploading = false; });
  await reloaded(page);
});

test('onUpdate is called once and turns automatic reloads off', async (t) => {
  const { site, page } = await start(t, '{ onUpdate: (u) => { updates.push(u.reason); window.go = u.reload; } }');
  site.build = 2;
  await known(page);
  await visibility(page, 'hidden');
  await page.waitForTimeout(1300);
  assert.equal(await loads(page), 1);
  assert.deepEqual(await page.evaluate(() => updates), ['deploy']);
  await page.evaluate(() => { setTimeout(go); });
  await reloaded(page);
});

test('version file: a page stuck on an old version reloads only once', async (t) => {
  const { site, page } = await start(t, "{ version: '1' }");
  site.build = 2;
  await known(page);
  await visibility(page, 'hidden');
  await reloaded(page);
  await visibility(page, 'hidden');
  await page.waitForTimeout(1300);
  assert.equal(await loads(page), 2);
});

test('version file: ignores a home page sent in its place', async (t) => {
  const { page } = await start(t, "{ version: '1' }", { html: true });
  assert.equal(await page.evaluate(() => watcher.check()), false);
});

test('server errors and login redirects are not updates', async (t) => {
  const { site, page } = await start(t);
  site.build = 2;
  site.down = true;
  assert.equal(await page.evaluate(() => watcher.check()), false);
  site.down = false;
  site.login = true;
  assert.equal(await page.evaluate(async () => { await watcher.check(); return watcher.check(); }), false);
});

test('stop ends all checks', async (t) => {
  const { site, page } = await start(t);
  await page.evaluate(() => watcher.stop());
  site.build = 2;
  await loadOldFile(page);
  await visibility(page, 'hidden');
  await page.waitForTimeout(1300);
  assert.equal(await loads(page), 1);
});
