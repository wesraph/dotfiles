// Offline in-game captures of a level for the visual check.
// Usage: node shots.mjs <outDir> <baseUrl> <level> <views.json> [quality]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [outDir, base, level, viewsPath, quality = 'high'] = process.argv.slice(2);
if (!viewsPath) {
  console.error('usage: node shots.mjs <outDir> <baseUrl> <level> <views.json> [quality]');
  process.exit(2);
}
// Playwright's bundled headless shell may be missing; point CHROME at a full chromium build if needed.
const executablePath = process.env.CHROME || '/home/raph/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome';
mkdirSync(outDir, { recursive: true });

// [name, x, y, z, yawRad] - yaw 0 faces north (-z); forward = (-sin yaw, 0, -cos yaw)
const views = JSON.parse(readFileSync(viewsPath, 'utf8'));

const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const log = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') log.push(`[${m.type()}] ${m.text().slice(0, 300)}`);
});
page.on('pageerror', (e) => log.push(`[pageerror] ${String(e).slice(0, 300)}`));

const t0 = Date.now();
await page.goto(`${base}/?level=/levels/${level}.level.json&quality=${quality}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#btn-quick-join', { timeout: 90000 });
await page.click('#btn-quick-join');
await page.waitForSelector('.car-option[data-car="interceptor"]', { timeout: 30000 });
await page.click('.car-option[data-car="interceptor"]');
await page.waitForFunction(() => window.game && window.game.getLocalCar && window.game.getLocalCar(), null, { timeout: 180000, polling: 500 });
await page.waitForFunction(() => window.game.getLocalCar().grounded === true, null, { timeout: 180000, polling: 500 });
log.push(`car grounded after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await page.waitForTimeout(8000); // let GLBs, shaders and the camera settle (software WebGL is slow)

for (const [name, x, y, z, yaw] of views) {
  await page.evaluate(([x, y, z, yaw]) => {
    const car = window.game.getLocalCar();
    car.body.setTranslation({ x, y, z }, true);
    car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }, [x, y, z, yaw]);
  await page.waitForTimeout(10000);
  const file = `${outDir}/game_${name}.png`;
  await page.screenshot({ path: file });
  log.push(`shot ${name} at ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
writeFileSync(`${outDir}/console.log`, log.join('\n'));
console.log(log.join('\n'));
await browser.close();
