import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import manifest from '../../package.json' with { type: 'json' };
import { HOME } from './address.mjs';

const REPOSITORY = fileURLToPath(new URL('../../', import.meta.url));
const ICON_SVG = join(REPOSITORY, 'brand', 'icon.svg');
const RASTERS = fileURLToPath(new URL('./icons/', import.meta.url));

export const AUTHOR = {
  '@type': 'Person',
  '@id': 'https://chrisdudek.com/#person',
  name: manifest.author,
  url: 'https://chrisdudek.com',
  sameAs: ['https://github.com/krzysztofdudek'],
};

export const SOFTWARE_ID = `${HOME}#software`;

export const ICONS = [
  { file: 'favicon.ico', link: { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48' } },
  { file: 'icon.svg', link: { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' } },
  { file: 'icon-192.png', link: { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' } },
  { file: 'apple-touch-icon.png', link: { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' } },
];

// `base` is the path the icons lie under, where it is not the root of the host.
const linkUnder = (link, base) => ({ ...link, href: `${base}${link.href}` });
export const iconHead = (base = '') => ICONS.map(({ link }) => ['link', linkUnder(link, base)]);

export function copyIcons(outDir) {
  for (const { file } of ICONS) copyFileSync(file === 'icon.svg' ? ICON_SVG : join(RASTERS, file), join(outDir, file));
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

function headerOf(body) {
  return { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], type: body[9], interlace: body[12] };
}

function chunksOf(bytes) {
  let header = null;
  const data = [];
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const name = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') header = headerOf(body);
    if (name === 'IDAT') data.push(body);
    if (name === 'IEND') break;
    at += 12 + length;
  }
  return { header, data };
}

function unfiltered(line, previous, filter, channels) {
  for (let x = 0; x < line.length; x++) {
    const a = x >= channels ? line[x - channels] : 0;
    const b = previous[x];
    const c = x >= channels ? previous[x - channels] : 0;
    line[x] = (line[x] + [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter]) & 255;
  }
  return line;
}

function rgbaOf(raw, width, height, channels) {
  const stride = width * channels;
  const pixels = Buffer.alloc(width * height * 4);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const line = unfiltered(Buffer.from(raw.subarray(start + 1, start + 1 + stride)), previous, raw[start], channels);
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < 3; k++) pixels[(y * width + x) * 4 + k] = line[x * channels + k];
      pixels[(y * width + x) * 4 + 3] = channels === 4 ? line[x * channels + 3] : 255;
    }
    previous = line;
  }
  return pixels;
}

// Reads the PNG files a rasteriser writes: 8 bits per channel, RGB or RGBA, not interlaced. Any other form comes back without pixels.
export function pngOf(bytes) {
  if (bytes.length < 33 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  const { header, data } = chunksOf(bytes);
  if (header === null) return null;
  const { width, height, depth, type, interlace } = header;
  if (depth !== 8 || (type !== 2 && type !== 6) || interlace !== 0) return { width, height, pixels: null };
  const raw = inflateSync(Buffer.concat(data));
  return { width, height, pixels: rgbaOf(raw, width, height, type === 6 ? 4 : 3) };
}

export function icoOf(bytes) {
  if (bytes.length < 6 || bytes.readUInt16LE(0) !== 0 || bytes.readUInt16LE(2) !== 1) return null;
  const count = bytes.readUInt16LE(4);
  if (bytes.length < 6 + 16 * count) return null;
  return Array.from({ length: count }, (_, index) => {
    const entry = 6 + 16 * index;
    const size = bytes.readUInt32LE(entry + 8);
    const offset = bytes.readUInt32LE(entry + 12);
    return { width: bytes[entry] || 256, height: bytes[entry + 1] || 256, image: bytes.subarray(offset, offset + size) };
  });
}

const hex = (value) => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));

export function iconColors(svg = readFileSync(ICON_SVG, 'utf8')) {
  const ground = /<rect\b[^>]*\bfill="(#[0-9A-Fa-f]{6})"/.exec(svg)?.[1];
  const tree = /<path\b[^>]*\bfill="(#[0-9A-Fa-f]{6})"/.exec(svg)?.[1];
  if (!ground || !tree) throw new Error('site: brand/icon.svg has no square and tree with a color each, which the raster icons are checked against');
  return { ground: hex(ground), tree: hex(tree) };
}

// Each pixel of an icon drawn from brand/icon.svg is the square's color, the tree's color or a blend of the two at an edge; the share of the tree stays that of the drawing at every size.
export const TREE_SHARE = { min: 0.11, max: 0.15 };
const NEAR = 8;

export function drawingProblems(name, image, { opaque }, colors = iconColors()) {
  const { width, height, pixels } = image;
  if (pixels === null) return [`${name} is not an 8-bit RGB or RGBA PNG`];
  const { ground, tree } = colors;
  const span = tree.map((value, k) => value - ground[k]);
  const length = span.reduce((sum, value) => sum + value * value, 0);
  let foreign = 0;
  let seen = 0;
  let share = 0;
  let clear = 0;
  for (let at = 0; at < width * height; at++) {
    const alpha = pixels[at * 4 + 3];
    if (alpha < 255) clear++;
    if (alpha < 128) continue;
    const color = [0, 1, 2].map((k) => pixels[at * 4 + k]);
    const along = Math.min(1, Math.max(0, color.reduce((sum, value, k) => sum + (value - ground[k]) * span[k], 0) / length));
    const away = Math.hypot(...color.map((value, k) => value - (ground[k] + along * span[k])));
    if (away > NEAR) foreign++;
    seen++;
    share += along;
  }
  const out = [];
  if (seen === 0) return [`${name} has no visible pixel`];
  if (foreign > 0) out.push(`${name} has ${foreign} pixels in colors that brand/icon.svg does not draw`);
  share /= seen;
  const { min, max } = TREE_SHARE;
  if (share < min || share > max) out.push(`${name} is ${Math.round(share * 100)}% tree, not ${min * 100} to ${max * 100}% as brand/icon.svg draws it`);
  if (opaque && clear > 0) out.push(`${name} has ${clear} pixels that are not opaque`);
  if (!opaque && pixels[3] >= 128) out.push(`${name} fills the corner that the rounded square of brand/icon.svg leaves clear`);
  return out;
}

const attributesOf = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]));

export function iconLinkProblems(html, page, base = '') {
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map((match) => attributesOf(match[0]));
  const out = [];
  for (const icon of ICONS) {
    const link = linkUnder(icon.link, base);
    const found = links.filter((tag) => tag.rel === link.rel && tag.href === link.href);
    const same = found.length === 1 && Object.entries(link).every(([key, value]) => found[0][key] === value);
    if (!same) out.push(`${page}: the icon ${link.href} is not linked once as ${JSON.stringify(link)}`);
  }
  return out;
}

export function iconFileProblems(dir, colors = iconColors()) {
  const out = [];
  const read = (file) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file)) : null);
  const svg = read('icon.svg');
  if (svg === null) out.push('icon.svg is missing');
  else if (!svg.equals(readFileSync(ICON_SVG))) out.push('icon.svg is not brand/icon.svg');
  const sized = (file, image, size, opaque) => {
    if (image === null) return [`${file} is not a PNG file`];
    if (image.width !== size || image.height !== size) return [`${file} is ${image.width} by ${image.height}, not ${size} by ${size}`];
    return drawingProblems(file, image, { opaque }, colors);
  };
  for (const [file, size, opaque] of [['icon-192.png', 192, false], ['apple-touch-icon.png', 180, true]]) {
    const bytes = read(file);
    out.push(...(bytes === null ? [`${file} is missing`] : sized(file, pngOf(bytes), size, opaque)));
  }
  const ico = read('favicon.ico');
  const images = ico === null ? null : icoOf(ico);
  if (ico === null) out.push('favicon.ico is missing');
  else if (images === null) out.push('favicon.ico is not an icon file');
  else {
    const sizes = images.map((entry) => entry.width).sort((a, b) => a - b);
    if (sizes.join() !== '16,32,48') out.push(`favicon.ico holds the sizes [${sizes.join(', ')}], not [16, 32, 48]`);
    for (const entry of images) out.push(...sized(`favicon.ico at ${entry.width} px`, pngOf(entry.image), entry.width, false));
  }
  return out;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function authorProblems(html, page) {
  // A page that carries the footer of chrisdudek.com names the author in the tool's own end above it.
  const ends = [/<section\b[^>]*class="(?:field end|foot)"[\s\S]*?<\/section>/, /<footer\b[\s\S]*?<\/footer>/];
  const footer = ends.map((end) => end.exec(html)?.[0]).find((found) => found !== undefined);
  if (footer === undefined) return [`${page}: the page has no footer`];
  const link = new RegExp(`<a\\b[^>]*\\bhref="${escapeRegExp(AUTHOR.url)}"[^>]*>${escapeRegExp(AUTHOR.name)}</a>`);
  return link.test(footer) ? [] : [`${page}: the name ${AUTHOR.name} in the footer is not a link to ${AUTHOR.url}`];
}

// A browser ends a script block at the first </script>, also inside a string of its JSON, so each < is written as the escape that JSON reads back.
export const jsonLdText = (graph) => JSON.stringify(graph).replace(/</g, '\\u003c');

export function jsonLdOf(html, page) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  if (blocks.length !== 1) return { nodes: [], problems: [`${page} has ${blocks.length} JSON-LD blocks, not one`] };
  try {
    const parsed = JSON.parse(blocks[0]);
    return { nodes: parsed['@graph'] ?? [parsed], problems: [] };
  } catch (error) {
    return { nodes: [], problems: [`${page}: the JSON-LD does not parse: ${error.message}`] };
  }
}

export function personProblems(person, where) {
  const out = [];
  for (const key of ['@type', '@id', 'name', 'url']) {
    if (person?.[key] !== AUTHOR[key]) out.push(`${where}: the author's ${key} is ${JSON.stringify(person?.[key])}, not ${JSON.stringify(AUTHOR[key])}`);
  }
  const held = Array.isArray(person?.sameAs) ? person.sameAs : [person?.sameAs];
  for (const profile of AUTHOR.sameAs) if (!held.includes(profile)) out.push(`${where}: the author's sameAs does not hold ${profile}`);
  return out;
}
