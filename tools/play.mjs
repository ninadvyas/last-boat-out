// node tools/play.mjs out.png : drives the live game headlessly with real key presses; reports frame rate and errors
import { launch } from 'puppeteer-core';
const [out, w = 1440, h = 900, dpr = 1] = process.argv.slice(2);
const browser = await launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio', `--window-size=${w},${h}`],
});
const page = await browser.newPage();
await page.setViewport({ width: +w, height: +h, deviceScaleFactor: +dpr });
const errs = new Set();
page.on('pageerror', (e) => errs.add(String(e)));
page.on('console', (m) => { if (['error', 'warn'].includes(m.type())) errs.add(m.text().slice(0, 500)); });
await page.goto('http://localhost:5174/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('document.getElementById("loading").hidden', { timeout: 120000 });
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
const knots = () => page.$eval('#speed', (e) => +e.textContent);
await page.keyboard.down('KeyW'); await wait(6);
const fps = await page.evaluate(() => new Promise((done) => {
  let n = 0; const t0 = performance.now();
  const f = () => { n++; performance.now() - t0 < 4000 ? requestAnimationFrame(f) : done(n / 4); };
  requestAnimationFrame(f);
}));
const top = await knots();
await page.keyboard.down('KeyD'); await wait(1.5); await page.keyboard.up('KeyD');
await page.keyboard.press('KeyC'); await page.keyboard.press('KeyL'); await page.keyboard.press('KeyM'); await wait(1.5);
await page.screenshot({ path: out });
const muted = await page.$eval('#mute', (e) => !e.hidden), gauge = await page.$eval('#gauge', (e) => !e.hidden);
await page.keyboard.up('KeyW'); await page.keyboard.down('KeyS'); await wait(5); const back = await knots();
console.log(JSON.stringify({ fps, top, muted, gauge, reversing: back, canvas: await page.$eval('canvas', (c) => [c.width, c.height]), errors: [...errs] }, null, 1));
await browser.close();
