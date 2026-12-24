// Where each stopped change leaves the tree, as a path with the text that runs along it. The numbers were set by eye on the screens that play/play.mjs lists.
// `open` puts a dot at the end of the shoot, and `back` says that it grows from the end of its path.
import { languages } from '../page/facts/languages.js';
import { bezier, tendril } from './path.mjs';

const spot = (x, y) => ({ x, y });
const away = ({ phone }) => (phone ? 5 : 15);

// A curl beside a part, on the side where `way` points.
function curl({ phone, scale: k }, from, way) {
  const reach = phone ? { x: way > 0 ? 16 : 12, y: -12, r: 9 } : { x: 30 * k, y: -26 * k, r: 20 * k };
  return tendril(from, reach, way);
}

function nav(tree) {
  const { parts, phone, scale: k } = tree;
  const start = spot(parts.nav.left - 190 * k, -6);
  const end = spot(parts.nav.left - away(tree), parts.nav.bottom + (phone ? 6 : -4));
  return { path: bezier(start, spot(parts.nav.left - 170 * k, 90 * k), spot(parts.nav.left - 70 * k, 80 * k), end), text: 'new Date()' };
}

function count(tree) {
  const { left, bottom } = tree.parts.languages;
  return { path: curl(tree, spot(left - away(tree), bottom - 8 * tree.scale), -1), text: `${languages.length - 1} languages`, open: true };
}

// Wide, the shoot stays in the gap between the text and the part.
function license(tree) {
  const { upright, scale: k } = tree;
  const { left, top } = tree.parts.license;
  const reach = upright ? 74 * k : 42 * k;
  const end = spot(left - reach, top - (upright ? -4 : 66 * k));
  const bends = [spot(left - reach - 10 * k, top + 10 * k), spot(left - reach * 0.68, top + 40 * k)];
  const path = bezier(end, ...bends, spot(left - away(tree), top + 26 * k));
  return { path, text: "import { shout } from '../utils/shout.js';", open: true, back: true };
}

// A change that breaks a rule in prose grows out of its sentence.
function machine(tree) {
  const { right, bottom } = tree.parts.machine;
  return { path: curl(tree, spot(right + away(tree), bottom - 8 * tree.scale), 1), text: 'and waters your plants', open: true };
}

// Upright, the machine part stands under the install command, and the shoot goes up on the inner side of it.
function footerWay({ phone, upright, scale: k, crown, parts }) {
  const { machine: under, install } = parts;
  if (phone) return { end: spot(under.right - 30, crown + 4), bend: spot(under.right - 90, crown + 38) };
  if (upright) return { end: spot(under.left - 34 * k, install.bottom + 8), bend: spot(under.left + 6 * k, install.bottom + 8 + 150 * k) };
  return { end: spot(install.right - 30, install.bottom + 6), bend: spot(install.right + 150 * k, install.bottom + 120 * k) };
}

function footer(tree) {
  const { left, top } = tree.parts.footer;
  const { end, bend } = footerWay(tree);
  const start = spot(left + 10, top - (tree.phone ? 4 : 14));
  return { path: bezier(start, spot(left - 26 * tree.scale, top - 150 * tree.scale), bend, end), text: "import { install } from './install.js';", open: true };
}

// Upright, the footer stands where this shoot would run, so only the import in the root turns red.
function author({ upright, scale: k, height, tips }) {
  if (upright) return undefined;
  const [a, b] = [tips['page/facts/author.js'], tips['page/look/mark.js']];
  const dip = Math.min(height - 40, Math.max(a.y, b.y) + 46 * k);
  const path = bezier(spot(a.x, a.y + 4), spot(a.x + 20 * k, dip + 12), spot(b.x - 30 * k, dip + 12), spot(b.x, b.y + 4));
  return { path, text: "import { mark } from '../look/mark.js';", open: true };
}

export const SHOOTS = { nav, languages: count, license, machine, footer, author };
