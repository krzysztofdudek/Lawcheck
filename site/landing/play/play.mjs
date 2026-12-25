// Plays the built page in Chromium and WebKit the way people move through it, and judges every frame with look.mjs.
// Run it from a folder outside the repository that has Playwright: README.md, "Play it through".
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize, resolve } from 'node:path';
import { gestures } from './gestures.mjs';

const browsers = createRequire(join(process.cwd(), 'play.cjs'))('playwright');
// The first is an iPhone SE under Safari's bar, the fifth a phone of 440 x 800 whose Safari shows pages at 75 %,
// and the sixth a phone on its side, which is too low for the story.
const SIZES = ['375x553', '360x640', '390x844', '440x956', '587x1067', '844x390', '820x1180', '1180x820', '1280x800', '1920x1080'];
const LOW = 560;
const KINDS = {
  'no-js text': 'a text for readers without JavaScript is visible',
  overlap: 'two texts overlap',
  close: 'a sentence runs right against a text at the edge',
  column: 'the sentences show while a panel stands',
  cut: 'a text in a panel is cut off',
  outside: 'the story shows outside the frame',
  passed: 'the question was passed without a choice',
  lost: 'the way down does not end at the question',
  step: 'one move did not make one step',
  turn: 'a turn of the screen loses the slide',
  place: 'whoever reads the plain part loses the place',
  heard: 'a sentence that does not show is read out',
  rest: 'a move ended with no slide, or with more than one',
  'in sight': 'a part changed while the visitor could see it',
  moves: 'a slide fades although the visitor wants no movement',
  small: 'a text on a phone is smaller than 13 px',
  way: 'a button does not do what it says',
  error: 'the browser reported an error',
  host: 'the page asks another host',
};
// How much of the window Safari's bar takes on a phone.
const BAR = 90;
const SHOWN = Number(process.env.SHOWN ?? 3);

// PAGE names another built folder.
const root = resolve(process.env.PAGE ?? join(import.meta.dirname, '..', '.vitepress', 'dist'));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

// The page has to run under the headers its host sends, so a script or a style that the content policy refuses is a fault here too.
const rules = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers;
function headersOf(path) {
  const sent = rules.filter(({ source }) => new RegExp(`^${source}$`).test(path)).flatMap(({ headers }) => headers);
  return Object.fromEntries(sent.map(({ key, value }) => [key, value]));
}

// What the scripts of the page wait for, to play a slow network.
let gate = Promise.resolve();

async function serve(request, response) {
  const path = normalize(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '/index.html');
  if (path.endsWith('.mjs')) await gate;
  try {
    const body = readFileSync(join(root, path));
    response.writeHead(200, { ...headersOf(path), 'content-type': types[extname(path)] ?? 'text/plain' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}

const look = readFileSync(join(import.meta.dirname, 'look.mjs'), 'utf8');
const css = readFileSync(join(root, 'assets', readdirSync(join(root, 'assets'))[0], 'style.css'), 'utf8');
const without = readFileSync(join(root, 'index.html'), 'utf8')
  .match(/<noscript>[\s\S]*?<\/noscript>|<p class="[^"]*no-script[\s\S]*?<\/p>/g)
  .map((html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());

class Play {
  constructor(page, size, calm) {
    this.page = page;
    this.told = { forNoScript: without, phone: size.width < 600, calm };
    this.faults = [];
    this.frames = 0;
    this.moves = 0;
    page.on('pageerror', (error) => this.add([{ kind: 'error', what: error.message }], 'any time'));
    page.on('console', (message) => message.type() === 'error' && this.add([{ kind: 'error', what: message.text() }], 'any time'));
    page.on('request', (request) => {
      if (new URL(request.url()).hostname !== '127.0.0.1') this.add([{ kind: 'host', what: request.url() }], 'any time');
    });
  }

  add(found, when) {
    this.faults.push(...found.map((fault) => ({ ...fault, when })));
  }

  async open(address) {
    await this.page.goto(address, { waitUntil: 'networkidle' });
    await this.page.addScriptTag({ content: look });
    // The tree takes this long to grow, and look() beside it leaves a finger no time.
    await this.page.waitForTimeout(2600);
  }

  look() {
    return this.page.evaluate((told) => window.look(told), this.told);
  }

  // elementsFromPoint passes over what the page makes deaf to the pointer, so the page hears it all while look() works.
  async heard(work) {
    const all = await this.page.addStyleTag({ content: '*, *::before { pointer-events: auto !important }' });
    const result = await work();
    await all.evaluate((el) => el.remove());
    return result;
  }

  // One move of the visitor, watched in every frame. Returns the slide it ends on.
  async move(when, gesture, chosen = false) {
    await this.page.evaluate((told) => window.watch(told), this.told);
    await gesture();
    await this.page.waitForTimeout(700);
    const { found, frames } = await this.page.evaluate(() => window.stop());
    this.frames += frames;
    this.moves += 1;
    this.add(found.filter(({ kind }) => !(chosen && kind === 'passed')), when);
    return this.look();
  }

  // Down to the question and once more, and back up to the first slide and once more. Each move is to make one step.
  async through(way, gesture) {
    await this.heard(async () => {
      const [first] = (await this.look()).slides;
      const last = await this.along(`${way}, down`, () => gesture(false), first?.i ?? 0, 1);
      if (!last.question) this.add([{ kind: 'lost', what: `it ends at slide ${last.at + 1}` }], `${way}, down`);
      const top = await this.along(`${way}, up`, () => gesture(true), last.at, -1);
      if (top.at !== 0) this.add([{ kind: 'step', what: `it stops at slide ${top.at + 1} on the way up` }], `${way}, up`);
      this.add(await this.page.evaluate(() => window.heard()), `${way}, up`);
    });
  }

  // The same move again and again, until it leads no further.
  async along(when, gesture, start, by) {
    let at = start;
    for (let n = 0; n < 12; n += 1) {
      const { slides, question, faults } = await this.move(when, gesture);
      const now = slides[0]?.i ?? at;
      if (faults.some(({ kind }) => kind === 'passed')) return { at: now, question };
      if (slides.length !== 1) this.add([{ kind: 'rest', what: `${slides.length} slides show` }], when);
      if (now === at) {
        if (n === 0) this.add([{ kind: 'step', what: `it stays on slide ${at + 1}` }], when);
        return { at, question };
      }
      if (now !== at + by) this.add([{ kind: 'step', what: `from slide ${at + 1} to ${now + 1}` }], when);
      at = now;
    }
    return { at, question: false };
  }

  // Two slides down, the screen on its side, and back.
  async turned({ width, height }, gesture) {
    for (let n = 0; n < 2; n += 1) await this.heard(() => this.move('before a turn', () => gesture(false)));
    const slide = async () => (await this.heard(() => this.look())).slides.map(({ i }) => i + 1).join(' and ');
    const before = await slide();
    for (const viewportSize of [{ width: height, height: width }, { width, height }]) {
      await this.page.setViewportSize(viewportSize);
      await this.page.waitForTimeout(600);
    }
    const after = await slide();
    if (after !== before) this.add([{ kind: 'turn', what: `from slide ${before} to ${after || 'none'}` }], 'turned and back');
  }

  press(act) {
    return this.page.evaluate((name) => document.querySelector(`[data-act="${name}"]`)?.click(), act);
  }

  // Everything after the question: each panel, and the page scrolled a little under it.
  async panels() {
    const scroll = (top) => this.page.evaluate((dy) => scrollBy({ top: dy, behavior: 'instant' }), top);
    for (const [act, wait] of [['show', 1300], ['pilot', 0], ['law', 900], ['scene', 1300], ['mend', 900], ['replay', 700], ['end', 0], ['prose', 1300]]) {
      await this.heard(async () => {
        await this.move(`after "${act}"`, async () => {
          await this.press(act);
          await this.page.waitForTimeout(wait);
        }, true);
        for (const dy of [-300, 160, -400]) await this.move(`after "${act}", scrolled`, () => scroll(dy), true);
      });
    }
  }

  async skip() {
    await this.press('plain');
    await this.page.waitForTimeout(1200);
    const top = await this.page.evaluate(() => document.querySelector('#plain h2').getBoundingClientRect().top);
    if (!(top >= 0 && top < 400)) this.add([{ kind: 'way', what: 'no way from the question to the plain part' }], 'skipping');
  }
}

const topOf = ({ page }, heading) => page.evaluate((one) => Math.round(document.querySelector(one).getBoundingClientRect().top), heading);

// The heading that is read has to stand where it stood. What lies above it may grow, because the browser holds the line.
async function stands(play, heading, [low, high], when) {
  await play.page.waitForTimeout(1500);
  const now = await topOf(play, heading);
  play.moves += 1;
  if (now < low || now > high) play.add([{ kind: 'place', what: `${heading} stands at ${now} px and not from ${low} to ${high}` }], when);
}

async function toLimits(play) {
  await play.page.evaluate(() => document.querySelector('#limits').scrollIntoView({ behavior: 'instant' }));
  await play.page.waitForTimeout(300);
  return topOf(play, '#limits');
}

// The reload is tried on an address without a section, because WebKit goes back to the section by itself.
async function reads(play, address) {
  await play.page.goto(`${address}#try`, { waitUntil: 'networkidle' });
  await stands(play, '#try', [0, 200], 'under a link to a section');
  await play.page.goto(`${address}?again`, { waitUntil: 'networkidle' });
  const before = await toLimits(play);
  await play.page.reload({ waitUntil: 'networkidle' });
  await stands(play, '#limits', [before - 3, before + 3], 'after a reload');
}

// In a session of its own, because the browser keeps the scripts of the last one.
async function readsEarly(play, address) {
  const ran = () => play.page.evaluate(() => document.querySelector('#plain [data-copy]') !== null);
  let arrive;
  gate = new Promise((done) => (arrive = done));
  await play.page.goto(address, { waitUntil: 'commit' });
  await play.page.waitForSelector('#plain footer', { state: 'attached' });
  const before = await toLimits(play);
  if (await ran()) throw new Error('play: the scripts were to come late, and they had run');
  arrive();
  await play.page.waitForFunction(() => document.querySelector('#plain [data-copy]') !== null);
  await stands(play, '#limits', [before - 3, before + 3], 'when the scripts come late');
}

// A window too low for the story says so and shows the plain part. The story begins when there is room.
async function waits(play, { width, height }, address) {
  const { page } = play;
  await play.open(address);
  const missing = await page.evaluate(() => {
    const shows = (one) => document.querySelector(one).checkVisibility({ visibilityProperty: true });
    return ['h1', '.taller', '#what'].filter((one) => !shows(one));
  });
  if (missing.length > 0) play.add([{ kind: 'way', what: `${missing.join(', ')} does not show` }], 'in a low window');
  await page.setViewportSize({ width: height, height: width });
  await page.waitForTimeout(2600);
  const { slides } = await play.heard(() => play.look());
  if (slides.map(({ i }) => i).join() !== '0') play.add([{ kind: 'turn', what: `the slides ${slides.map(({ i }) => i + 1).join(', ') || 'none'} show, and not the first` }], 'turned upright');
}

async function session(browser, size, work, options = {}) {
  const context = await browser.newContext({ viewport: size, hasTouch: size.width < 1200, ...options });
  const play = new Play(await context.newPage(), size, options.reducedMotion === 'reduce');
  await work(play);
  await context.close();
  return play;
}

// Safari's bar takes room from the window and gives it back while svh and lvh stay. No desktop build of WebKit has such a bar,
// so here the units get the values they have on a phone, and the window changes its height.
async function withBar(play, size, address, ways) {
  const small = size.height - BAR;
  const fixed = css.replace(/(\d*\.?\d+)(svh|lvh|vh)\b/g, (_, n, unit) => `${(Number(n) * (unit === 'svh' ? small : size.height)) / 100}px`);
  await play.page.route('**/style.css', (route) => route.fulfill({ contentType: 'text/css', body: fixed }));
  const fold = async (from, to) => {
    for (let i = 1; i <= 6; i += 1) {
      await play.page.setViewportSize({ width: size.width, height: Math.round(from + ((to - from) * i) / 6) });
      await play.page.waitForTimeout(30);
    }
  };
  await play.page.setViewportSize({ width: size.width, height: small });
  await play.open(address);
  const move = Object.values(ways)[0];
  await play.heard(async () => {
    await play.move('the bar folds away', () => fold(small, size.height));
    await play.move('a flick with the bar away', () => move(false));
    await play.move('the bar comes back', () => fold(size.height, small));
  });
  await play.through('after the bar has moved', move);
  await play.panels();
  await play.move('the bar folds away at the end', () => fold(small, size.height), true);
}

function total(all) {
  const sum = (key) => all.reduce((before, one) => before + one[key], 0);
  return { faults: all.flatMap(({ faults }) => faults), frames: sum('frames'), moves: sum('moves') };
}

async function plays(browser, size, address) {
  const kind = browser.browserType().name();
  const phone = size.width < 600;
  const ways = (play) => gestures(play.page, kind, size);
  const all = [];
  for (const work of [reads, readsEarly]) all.push(await session(browser, size, (play) => work(play, address)));
  if (size.height < LOW && size.width > size.height) {
    all.push(await session(browser, size, (play) => waits(play, size, address)));
    return total(all);
  }
  all.push(await session(browser, size, async (play) => {
    await play.open(address);
    for (const [way, move] of Object.entries(await ways(play))) await play.through(way, move);
    await play.press('show');
    await play.page.waitForTimeout(300);
    await play.panels();
  }));
  all.push(await session(browser, size, async (play) => {
    await play.open(address);
    const [move] = Object.values(await ways(play));
    if (size.width < 1200) await play.turned(size, move);
    await play.through('without movement', move);
    await play.skip();
  }, { reducedMotion: 'reduce' }));
  if (phone) all.push(await session(browser, size, async (play) => withBar(play, size, address, await ways(play))));
  return total(all);
}

function print(name, { faults, frames, moves }) {
  console.log(`${faults.length === 0 ? 'ok ' : 'RED'}  ${name}  ${moves} moves, ${frames} frames`);
  for (const [kind, means] of Object.entries(KINDS)) {
    const own = faults.filter((fault) => fault.kind === kind);
    if (own.length === 0) continue;
    const shown = [...new Map(own.map(({ what, when }) => [what, when]).reverse())].reverse();
    const more = shown.length > SHOWN ? [`and ${shown.length - SHOWN} more like these`] : [];
    console.log(`       ${means}: ${own.length} times`);
    for (const line of [...shown.slice(0, SHOWN).map(([what, when]) => `${what} (${when})`), ...more]) console.log(`         ${line}`);
  }
}

const BROWSERS = ['chromium', 'webkit'];
const chosen = process.argv.slice(2);
const unknown = chosen.filter((one) => ![...BROWSERS, ...SIZES].includes(one));
if (unknown.length > 0) {
  console.error(`play: ${unknown.join(', ')} is no browser and no screen of this script; it knows ${[...BROWSERS, ...SIZES].join(', ')}`);
  process.exit(2);
}
const pick = (all) => (all.some((one) => chosen.includes(one)) ? all.filter((one) => chosen.includes(one)) : all);
const server = createServer(serve).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const address = `http://127.0.0.1:${server.address().port}/`;
let [red, played] = [0, 0];
for (const kind of pick(BROWSERS)) {
  const browser = await browsers[kind].launch();
  for (const size of pick(SIZES)) {
    const [width, height] = size.split('x').map(Number);
    const result = await plays(browser, { width, height }, address);
    print(`${kind.padEnd(8)}  ${size.padEnd(9)}`, result);
    played += 1;
    red += result.faults.length > 0 ? 1 : 0;
  }
  await browser.close();
}
server.close();
console.log(red === 0 ? `\nPASS  ${played} plays` : `\nFAIL  ${red} of ${played} plays are red`);
process.exitCode = red === 0 ? 0 : 1;
