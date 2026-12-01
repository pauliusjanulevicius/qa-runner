// Real Chrome for Android, inside the Android Emulator (driven by Playwright's Android support).
// The emulator screen is set to 375×812 CSS px (1125×2436 at 3×) by android.sh beforehand.
import { _android as android } from 'playwright';
import path from 'node:path';
import { env, watch, loadAndPrepare, screenshot, writeResult } from './common.mjs';

const result = { job: env.job, runId: env.runId, url: env.url, startedAt: new Date().toISOString(), shots: [] };
const shot = { browser: 'android', label: 'Android Chrome', engine: 'Blink', real: true, size: '375x812', file: 'android-375x812.png' };
try {
  const [device] = await android.devices();
  if (!device) throw new Error('No Android emulator found');
  shot.device = `${device.model()} (emulator)`;
  const context = await device.launchBrowser({ pkg: 'com.android.chrome' });
  const page = context.pages()[0] || await context.newPage();
  const { consoleErrors, failedRequests } = watch(page);
  shot.version = await page.evaluate(() => (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || '');
  const m = await loadAndPrepare(page, env.url);
  shot.kind = await screenshot(page, path.join(env.out, shot.file), m.pageHeight, m.viewport);
  Object.assign(shot, m, { consoleErrors, failedRequests });
  await context.close();
  await device.close();
} catch (e) {
  shot.error = String(e.message || e).split('\n')[0];
  delete shot.file;
}
result.shots.push(shot);
result.finishedAt = new Date().toISOString();
await writeResult(result);
console.log(shot.error ? `Android Chrome: ERROR ${shot.error}` : 'Android Chrome: ok');
