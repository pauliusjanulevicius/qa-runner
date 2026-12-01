import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// Shared helpers for the Playwright-based captures (desktop browsers + Android Chrome).
import fs from 'node:fs/promises';
import path from 'node:path';

export const env = {
  url: process.env.QA_URL,
  runId: process.env.QA_RUN_ID || 'local',
  out: process.env.QA_OUT || 'out',
  job: process.env.QA_JOB || 'browsers',
  sizes: (process.env.QA_SIZES || '1920x1080,768x1024,375x812').split(',').map((s) => s.trim()).filter(Boolean),
  browsers: (process.env.QA_BROWSERS || 'chrome').split(',').map((s) => s.trim()).filter(Boolean),
  fullPage: process.env.QA_FULL_PAGE !== 'false',
  hideBanners: process.env.QA_HIDE_BANNERS !== 'false',
};

export const MAX_HEIGHT = 15000; // cap very long pages so screenshots stay manageable
// Hard limit for one screenshot (load + prepare + capture). A browser that gets stuck on a page
// gives up on that size instead of blocking the whole job until GitHub cancels it.
export const SHOT_LIMIT_MS = (Number(process.env.QA_SHOT_TIMEOUT) || 150) * 1000;

/** Reject if `promise` doesn't settle within `ms`. */
export function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(`${what} took longer than ${Math.round(ms / 1000)}s`), { timeout: true })), ms); }),
  ]);
}

// Common cookie / consent banners (OneTrust, Cookiebot, Usercentrics, Didomi, Quantcast, Osano, Complianz, …).
export const BANNER_CSS = `
#onetrust-consent-sdk, #onetrust-banner-sdk, .onetrust-pc-dark-filter, #CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay,
#usercentrics-root, #usercentrics-cmp-ui, #didomi-host, .didomi-popup-open .didomi-popup-backdrop, .qc-cmp2-container, #qc-cmp2-container,
.osano-cm-window, .cmplz-cookiebanner, .cc-window, .cc-banner, .cookie-notice, #cookie-notice, #cookie-law-info-bar, .cky-consent-container,
#truste-consent-track, .truste_box_overlay, #sp_message_container, [id^="sp_message_container"], .fc-consent-root, #cmpbox, #cmpbox2,
[aria-label="cookieconsent"], [class*="cookie-banner" i], [id*="cookie-banner" i], [class*="consent-banner" i], [id*="consent-banner" i]
{ display: none !important; visibility: hidden !important; }`;

export const FREEZE_CSS = `*, *::before, *::after {
  animation-duration: 0s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
  transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }`;

/** Attach listeners that collect console errors and failed requests. */
export function watch(page) {
  const consoleErrors = [];
  const failedRequests = [];
  page.on('console', (m) => { if (m.type() === 'error' && consoleErrors.length < 50) consoleErrors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => { if (consoleErrors.length < 50) consoleErrors.push(String(e && e.message || e).slice(0, 500)); });
  page.on('requestfailed', (r) => { if (failedRequests.length < 50) failedRequests.push({ url: r.url().slice(0, 300), status: 0, error: (r.failure() || {}).errorText || 'failed' }); });
  page.on('response', (r) => { if (r.status() >= 400 && failedRequests.length < 50) failedRequests.push({ url: r.url().slice(0, 300), status: r.status() }); });
  return { consoleErrors, failedRequests };
}

/** Load the page, trigger lazy content, hide banners, freeze animations, then measure. */
export async function loadAndPrepare(page, url) {
  page.setDefaultTimeout(30000);
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  const loadMs = Date.now() - t0;
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  // addStyleTag waits for the style's load event, which some pages / engines never fire: cap it.
  if (env.hideBanners) await withTimeout(page.addStyleTag({ content: BANNER_CSS }), 5000, 'Hiding banners').catch(() => {});
  await withTimeout(page.addStyleTag({ content: FREEZE_CSS }), 5000, 'Freezing animations').catch(() => {});
  // Scroll through the page so lazy-loaded images/sections render, then back to the top.
  await withTimeout(page.evaluate(async (max) => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, max); y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  }, MAX_HEIGHT), 40000, 'Scrolling through the page').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  const m = await withTimeout(page.evaluate(() => ({
    viewport: { w: window.innerWidth, h: window.innerHeight },
    pageHeight: document.documentElement.scrollHeight,
    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  })), 15000, 'Measuring the page');
  return { loadMs, ...m };
}

export async function screenshot(page, file, pageHeight, viewport) {
  const full = env.fullPage;
  const opts = { path: file, animations: 'disabled', caret: 'hide', timeout: 60000 };
  opts.fullPage = full;
  if (full && pageHeight > MAX_HEIGHT) opts.clip = { x: 0, y: 0, width: viewport.w, height: MAX_HEIGHT };
  await page.screenshot(opts);
  return full ? 'full' : 'screen';
}

export async function writeResult(result) {
  await fs.mkdir(env.out, { recursive: true });
  await fs.writeFile(path.join(env.out, `${env.job}.json`), JSON.stringify(result, null, 2));
}

/**
 * Upload what this job has so far, so the toolkit shows it before the job ends.
 * Never fails the capture: the workflow's final "Publish results" step uploads everything anyway.
 */
export function publishNow() {
  if (!process.env.GITHUB_TOKEN && !process.env.QA_REMOTE) return;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const r = spawnSync('bash', [path.join(here, 'publish.sh'), env.job, env.out], { stdio: 'inherit', timeout: 120000 });
  if (r.status !== 0) console.log('Early publish skipped; results will be published at the end.');
}

export function parseSize(s) {
  const [w, h] = s.toLowerCase().split('x').map(Number);
  return { w, h, key: `${w}x${h}` };
}
