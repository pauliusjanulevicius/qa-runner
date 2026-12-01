// Desktop-engine captures: Chrome, Edge, Firefox, WebKit (Safari's engine) at each size.
// Runs on ubuntu-latest in GitHub Actions. Writes <out>/<job>.json plus one PNG per shot.
import { chromium, firefox, webkit, devices } from 'playwright';
import path from 'node:path';
import { env, watch, loadAndPrepare, screenshot, writeResult, parseSize, publishNow } from './common.mjs';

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

for (const key of env.browsers.filter((b) => BROWSERS[b])) {
  const def = BROWSERS[key];
  let browser;
  try {
    browser = await def.launch();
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
    const context = await browser.newContext(contextOptions(key, size));
    const page = await context.newPage();
    const { consoleErrors, failedRequests } = watch(page);
    try {
      const m = await loadAndPrepare(page, env.url);
      shot.kind = await screenshot(page, path.join(env.out, shot.file), m.pageHeight, m.viewport);
      Object.assign(shot, m, { dpr: 1 });
    } catch (e) {
      shot.error = String(e.message || e).split('\n')[0];
      delete shot.file;
    }
    shot.consoleErrors = consoleErrors;
    shot.failedRequests = failedRequests;
    result.shots.push(shot);
    await context.close();
    await writeResult(result); // keep partial results if a later browser crashes
    console.log(`${def.label} ${size.key}: ${shot.error ? 'ERROR ' + shot.error : 'ok'}`);
  }
  await browser.close();
  publishNow(); // this browser's screenshots appear in the toolkit now, not when every browser is done
}
result.finishedAt = new Date().toISOString();
await writeResult(result);
