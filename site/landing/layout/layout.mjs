// Opens the built page on 26 screens in three browsers and names what looks broken there.
// Run it from a folder outside the repository that has Playwright: README.md, "Look at every screen".
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize, resolve } from 'node:path';

const browsers = createRequire(join(process.cwd(), 'layout.cjs'))('playwright');
const SCREENS = [
  '320x568', '360x640', '375x667', '390x664', '390x844', '412x915', '430x932',
  '568x320', '667x375', '844x390', '932x430',
  '600x960', '744x1133', '768x1024', '800x1280', '820x1180', '1024x1366',
  '1024x768', '1180x820', '1366x1024',
  '1280x800', '1366x600', '1366x768', '1440x900', '1920x1080', '2560x1440',
];
// Chromium on Linux rounds the width of each letter to whole pixels and a phone does not, so a line that fits here could break there.
const OPTIONS = { chromium: { args: ['--font-render-hinting=none'] } };
const HARD = ['overlap', 'cut', 'leaves its field', 'sideways', 'error', 'host'];
const PAGES = ['/', '/404.html'];

const root = resolve(process.env.PAGE ?? join(import.meta.dirname, '..', '.vitepress', 'dist'));
const types = { '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
// The page runs under the headers its host sends, so whatever the content policy refuses is a fault here too.
const rules = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers;
const headersOf = (path) => Object.fromEntries(rules
  .filter(({ source }) => new RegExp(`^${source}$`).test(path))
  .flatMap(({ headers }) => headers.map(({ key, value }) => [key, value])));

function serve(request, response) {
  const path = normalize(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '/index.html');
  const file = join(root, path);
  if (!existsSync(file)) return response.writeHead(404).end();
  return response.writeHead(200, { ...headersOf(path), 'content-type': types[extname(path)] ?? 'text/plain' }).end(readFileSync(file));
}

const look = readFileSync(join(import.meta.dirname, 'look.mjs'), 'utf8');

async function screen(browser, address, size) {
  const [width, height] = size.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  const faults = [];
  page.on('pageerror', (error) => faults.push({ kind: 'error', what: error.message }));
  page.on('console', (message) => message.type() === 'error' && faults.push({ kind: 'error', what: message.text() }));
  page.on('request', (request) => new URL(request.url()).origin === new URL(address).origin || faults.push({ kind: 'host', what: request.url() }));
  for (const path of PAGES) {
    await page.goto(`${address}${path}`);
    await page.evaluate(() => document.fonts.ready.then(() => null));
    faults.push(...await page.evaluate(`(() => { ${look}; return look(); })()`));
    await page.evaluate(() => document.querySelectorAll('details').forEach((one) => { one.open = true; }));
    for (const tab of await page.locator('.tabs label').all()) {
      await tab.click();
      faults.push(...await page.evaluate(`(() => { ${look}; return look(); })()`));
    }
  }
  await page.close();
  return [...new Map(faults.map((fault) => [`${fault.kind}: ${fault.what}`, fault])).entries()];
}

async function main() {
  const asked = process.argv.slice(2);
  const engines = asked.filter((word) => /^[a-z]+$/.test(word));
  const sizes = asked.filter((word) => /^\d+x\d+$/.test(word));
  const server = createServer(serve).listen(0, '127.0.0.1');
  await new Promise((done) => { server.once('listening', done); });
  const address = `http://127.0.0.1:${server.address().port}`;
  let [looked, hard, minor] = [0, 0, 0];
  for (const engine of engines.length > 0 ? engines : ['chromium', 'webkit', 'firefox']) {
    const browser = await browsers[engine].launch(OPTIONS[engine]);
    for (const size of sizes.length > 0 ? sizes : SCREENS) {
      const faults = await screen(browser, address, size);
      looked++;
      if (faults.some(([, { kind }]) => HARD.includes(kind))) hard++;
      else if (faults.length > 0) minor++;
      for (const [text] of faults) console.log(`${engine} ${size}  ${text}`);
    }
    await browser.close();
  }
  server.close();
  console.log(`layout: ${looked} screens, ${hard} broken, ${minor} with a small fault`);
  process.exitCode = hard > 0 || minor > looked / 10 ? 1 : 0;
}

await main();
