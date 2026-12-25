// Opens the pages of a built site on 26 screens in three browsers and names what looks broken there.
// Each site has its own layout.mjs, which says what it holds; it runs from a folder outside the repository that has Playwright.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';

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
const TYPES = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

// The pages run under the headers their host sends, so whatever a content policy refuses is a fault here too.
function serverOf(root) {
  const rules = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers;
  const headersOf = (path) => Object.fromEntries(rules
    .filter(({ source }) => new RegExp(`^${source}$`).test(path))
    .flatMap(({ headers }) => headers.map(({ key, value }) => [key, value])));
  return createServer((request, response) => {
    const path = normalize(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '/index.html');
    const file = join(root, path);
    if (!existsSync(file)) return response.writeHead(404).end();
    return response.writeHead(200, { ...headersOf(path), 'content-type': TYPES[extname(path)] ?? 'text/plain' }).end(readFileSync(file));
  });
}

const look = readFileSync(join(import.meta.dirname, 'look.mjs'), 'utf8');

async function screen(browser, address, size, views) {
  const [width, height] = size.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  const faults = [];
  let where = '';
  const add = (kind, what) => faults.push({ kind, what, where });
  page.on('pageerror', (error) => add('error', error.message));
  page.on('console', (message) => message.type() === 'error' && add('error', message.text()));
  page.on('request', (request) => new URL(request.url()).origin === new URL(address).origin || add('host', request.url()));
  for (const { path, name = path, shape, open } of views) {
    where = name;
    await page.goto(`${address}${path}`);
    await page.evaluate(() => document.fonts.ready.then(() => null));
    for await (const _ of open(page)) {
      for (const { kind, what } of await page.evaluate(`(() => { ${look}; return look(${JSON.stringify(shape)}); })()`)) add(kind, what);
    }
  }
  await page.close();
  return [...new Map(faults.map((fault) => [`${fault.where}  ${fault.kind}: ${fault.what}`, fault])).entries()];
}

// A view is a page, or a state of one: `open` brings the page into each of its states and yields there, and `shape` says what the page is made of.
export async function lookAtScreens(root, views) {
  const browsers = createRequire(join(process.cwd(), 'layout.cjs'))('playwright');
  const asked = process.argv.slice(2);
  const engines = asked.filter((word) => /^[a-z]+$/.test(word));
  const sizes = asked.filter((word) => /^\d+x\d+$/.test(word));
  const server = serverOf(root).listen(0, '127.0.0.1');
  await new Promise((done) => { server.once('listening', done); });
  const address = `http://127.0.0.1:${server.address().port}`;
  let [looked, hard, minor] = [0, 0, 0];
  for (const engine of engines.length > 0 ? engines : ['chromium', 'webkit', 'firefox']) {
    const browser = await browsers[engine].launch(OPTIONS[engine]);
    for (const size of sizes.length > 0 ? sizes : SCREENS) {
      const faults = await screen(browser, address, size, views);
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
