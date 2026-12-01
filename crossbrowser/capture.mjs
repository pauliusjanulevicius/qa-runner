// Desktop-engine captures: Chrome, Edge, Firefox, WebKit (Safari's engine) at each size.
// Runs on ubuntu-latest in GitHub Actions. Writes <out>/<job>.json plus one PNG per shot.
import { chromium, firefox, webkit, devices } from 'playwright';
import path from 'node:path';
import { env, watch, loadAndPrepare, screenshot, writeResult, parseSize, publishNow, withTimeout, SHOT_LIMIT_MS } from './common.mjs';

const BROWSERS = {
  chrome: { label: 'Chrome', engine: 'Blink', launch: () => chromium.launch({ channel: 'chrome' }) },
  edge: { label: 'Edge', engine: 'Blink', launch: () => chromium.launch({ channel: 'msedge' }) },
  firefox: { label: 'Firefox', engine: 'Gecko', launch: () => firefox.launch() },
  webkit: { label: 'WebKit', engine: 'WebKit', launch: () => webkit.launch() },
};

// Phone / tablet emulation (Firefox can't emulate mobile, so it only gets the window size).
const ua = (name) => (devices[name] || {}).userAgent;
function contextOptions(browser, size) {
  const opts = { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1, ignoreHTTPSErrors: true };
  const phone = size.w <= 480;
  const tablet = !phone && size.w <= 1024 && size.h > size.w;
  if ((phone || tablet) && browser !== 'firefox') {
    opts.isMobile = true;
    opts.hasTouch = true;
    const agent = browser === 'webkit'
      ? ua(phone ? 'iPhone 13 Mini' : 'iPad (gen 7)')
      : ua(phone ? 'Pixel 7' : 'Galaxy Tab S4');
    if (agent) opts.userAgent = agent;
  }
  return opts;
}

const result = { job: env.job, runId: env.runId, url: env.url, startedAt: new Date().toISOString(), shots: [] };

async function launch(def) {
  return withTimeout(def.launch(), 90000, `Starting ${def.label}`);
}

for (const key of env.browsers.filter((b) => BROWSERS[b])) {
  const def = BROWSERS[key];
  let browser;
  try {
    browser = await launch(def);
  } catch (e) {
    for (const s of env.sizes) result.shots.push({ browser: key, label: def.label, engine: def.engine, size: s, error: `Could not start ${def.label}: ${String(e.message || e).split('\n')[0]}` });
    await writeResult(result);
    publishNow();
    continue;
  }
  const version = browser.version();
  for (const s of env.sizes) {
    const size = parseSize(s);
    const shot = { browser: key, label: def.label, engine: def.engine, version, size: size.key, file: `${key}-${size.key}.png` };
    const started = Date.now();
    let context, stuck = false;
    let logs = { consoleErrors: [], failedRequests: [] };
    try {
      if (!browser) browser = await launch(def); // the previous size got stuck and the browser was restarted
      context = await withTimeout(browser.newContext(contextOptions(key, size)), 30000, 'Opening a browser tab');
      const page = await withTimeout(context.newPage(), 30000, 'Opening a browser tab');
      logs = watch(page);
      await withTimeout((async () => {
        const m = await loadAndPrepare(page, env.url);
        shot.kind = await screenshot(page, path.join(env.out, shot.file), m.pageHeight, m.viewport);
        Object.assign(shot, m, { dpr: 1 });
      })(), SHOT_LIMIT_MS, `${def.label} at ${size.key}`);
    } catch (e) {
      stuck = !!e.timeout;
      shot.error = stuck
        ? `${def.label} got stuck on this page and was stopped after ${Math.round((Date.now() - started) / 1000)}s (the page kept loading or rendering).`
        : String(e.message || e).split('\n')[0];
      delete shot.file;
    }
    shot.consoleErrors = logs.consoleErrors;
    shot.failedRequests = logs.failedRequests;
    result.shots.push(shot);
    // Close the tab; if even that hangs, restart the browser for the next size.
    const closed = context ? await withTimeout(context.close(), 15000, 'Closing the tab').then(() => true, () => false) : true;
    if (stuck || !closed) {
      await withTimeout(browser.close(), 15000, 'Closing the browser').catch(() => {});
      browser = null;
    }
    await writeResult(result); // keep partial results if a later browser crashes
    console.log(`${def.label} ${size.key}: ${shot.error ? 'ERROR ' + shot.error : 'ok'} (${Math.round((Date.now() - started) / 1000)}s)`);
  }
  if (browser) await withTimeout(browser.close(), 15000, 'Closing the browser').catch(() => {});
  publishNow(); // this browser's screenshots appear in the toolkit now, not when every browser is done
}
result.finishedAt = new Date().toISOString();
await writeResult(result);
process.exit(0); // don't wait for a stuck browser process
