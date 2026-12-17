// node tools/shot.mjs out.png "view=chase&t=8&throttle=1" [width] [height] : headless still from the running dev server
import { launch } from 'puppeteer-core';
const [out, query = '', w = 1440, h = 900] = process.argv.slice(2);
const browser = await launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true, args: ['--enable-unsafe-webgpu', '--hide-scrollbars', `--window-size=${w},${h}`],
});
const page = await browser.newPage();
await page.setViewport({ width: +w, height: +h });
const errs = new Set();
page.on('pageerror', (e) => errs.add(String(e).slice(0, 900)));
page.on('console', (m) => { if (['error', 'warn'].includes(m.type())) errs.add(m.text().slice(0, 900)); });
await page.goto(`http://localhost:5174/?shot&${query}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__state', { timeout: 150000 }).catch(() => errs.add('timeout'));
await new Promise((r) => setTimeout(r, 400));
if (query.includes('clean')) await page.addStyleTag({ content: '.hud { display: none !important }' });
await page.screenshot({ path: out, ...(out.endsWith('.jpg') && { type: 'jpeg', quality: 86 }) });
console.log(out, JSON.stringify(await page.evaluate('window.__state')), [...errs].slice(0, 6).join('\n---\n'));
await browser.close();
