// The tree is drawn with the page's own source. Each branch is one file of page/parts, line beside line,
// and it ends at the part that file draws. The roots are the files of page/facts and page/look.
import { bent } from './path.mjs';
import { SHOOTS } from './shoots.mjs';

const LEFT = ['byline', 'brand', 'check', 'languages'];
const RIGHT = ['footer', 'nav', 'license', 'machine'];
const ROOTS = ['facts/author', 'facts/languages', 'facts/product', 'facts/commands', 'look/colors', 'look/mark', 'facts/links'];
const FLAT = new Set(['byline', 'footer']);
const INK = { base: 'brand-dim', bright: 'brand', wrong: 'fail', judged: 'model', good: 'proof', cut: 'brand' };
// The same query stands in style.css.
const UPRIGHT = '(max-width: 759px), (max-width: 1100px) and (orientation: portrait)';

const linesOf = (text) => text.split('\n').map((row) => row.trim()).filter((row) => row !== '' && !/^[\])};]+$/.test(row));
const inks = () => {
  const root = getComputedStyle(document.documentElement);
  return Object.fromEntries(Object.entries(INK).map(([use, color]) => [use, root.getPropertyValue(`--lc-${color}`).trim()]));
};
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t) => 1 - (1 - t) ** 3;
const between = (low, value, high) => Math.max(low, Math.min(value, high));

function pick(lines, most) {
  if (lines.length <= most) return lines;
  const imports = lines.filter((row) => row.startsWith('import')).slice(-Math.ceil(most / 2));
  const others = lines.filter((row) => !row.startsWith('import'));
  const rest = Math.floor(most / 2) || (imports.length === 0 ? 1 : 0);
  return [...imports, ...others.slice(others.length - rest)];
}

export class Tree {
  constructor(base, over) {
    this.base = base;
    this.over = over;
    this.strands = [];
  }

  // Everything in the tree is a share of one unit, the distance between two lines of source.
  // On a phone it is a share of the width, as --u is in style.css, and two parts stand over the trunk.
  measure(width, height) {
    const phone = width < 600;
    const upright = matchMedia(UPRIGHT).matches;
    Object.assign(this, { u: Math.max(1, width / 400), width, height, phone, upright, tiny: false, ink: inks() });
    if (phone) this.narrow();
    else this.wide();
    this.step = this.size * 0.6;
    this.right = RIGHT.filter((id) => !this.middle.includes(id));
    this.crown = this.ground - this.rise - this.left.length * (this.most * this.pitch + this.gap) + this.gap - 6;
    return this.crown;
  }

  narrow() {
    const { u, height } = this;
    const tiny = height < 610 * u;
    Object.assign(this, { size: 6 * u, pitch: 5.4 * u, gap: 7 * u, rise: 16 * u, bow: 14 * u, rootPitch: 3.4 * u });
    this.tiny = tiny;
    this.most = tiny ? 1 : 2;
    this.middle = tiny ? ['machine'] : ['install', 'machine'];
    this.left = LEFT.filter((id) => id !== 'languages');
    this.ground = height - 122 * u;
    this.scale = 0.55 * u;
  }

  wide() {
    const { width, height, upright } = this;
    const unit = between(5.9, Math.min(height / 125, width / (upright ? 115 : 160)), 11);
    Object.assign(this, { size: unit * 1.1, pitch: unit, gap: unit * 2, rise: unit * 4, bow: unit * 5.3, rootPitch: unit * 0.78 });
    this.most = !upright && height < 860 ? 4 : 5;
    this.middle = ['install'];
    this.left = LEFT;
    this.ground = height - between(112, height * 0.15, 230);
    this.scale = unit / 6.4;
  }

  build(parts, files) {
    this.parts = parts;
    this.files = files;
    this.strands = [];
    const center = this.width / 2;
    const rowsOf = (id) => pick(linesOf(files[`page/parts/${id}.js`]), this.most);
    const order = [...this.left, ...this.middle, ...[...this.right].reverse()];
    const rows = new Map(order.map((id) => [id, rowsOf(id)]));
    const total = order.reduce((sum, id) => sum + rows.get(id).length, 0);
    this.trunk = { left: center - ((total - 1) / 2) * this.pitch, right: center + ((total - 1) / 2) * this.pitch };
    let at = 0;
    for (const id of order) {
      const own = rows.get(id);
      own.forEach((text, j) => {
        const x = this.trunk.left + (at + j) * this.pitch;
        this.strands.push(this.branch(id, { text, x, j, of: own.length }));
      });
      at += own.length;
    }
    this.plant(center);
  }

  // One line of the file of a part, from the trunk to that part: the line `j` of `of`, standing at `x` in the trunk.
  branch(id, { text, x, j, of }) {
    const { pitch, ground } = this;
    const file = `page/parts/${id}.js`;
    const rect = this.parts[id];
    const top = { x, y: ground };
    if (this.middle.includes(id)) {
      const tip = Math.max(...this.middle.map((one) => this.parts[one].bottom)) + 10 + Math.abs(j - (of - 1) / 2) * 5;
      return this.strand(bent([top, { x, y: tip }], []), text, file, false);
    }
    const left = this.left.includes(id);
    const level = (left ? this.left : this.right).indexOf(id);
    const rank = left ? j : of - 1 - j;
    const y = ground - this.rise - level * (this.most * pitch + this.gap) - rank * pitch;
    // On a phone the branches that pass beside a sentence keep to the edge of the screen.
    const inset = this.phone && level === 2 ? -5 * this.u : 2;
    const lane = left ? rect.left + inset + rank * pitch : rect.right - inset - rank * pitch;
    const outer = this.bow + (of - 1 - rank) * pitch;
    const inner = this.rise + rank * pitch;
    if (FLAT.has(id)) {
      const end = { x: left ? rect.left + rank * 9 : rect.right - rank * 9, y };
      return left
        ? this.strand(bent([end, { x, y }, top], [inner]), text, file, true)
        : this.strand(bent([top, { x, y }, end], [inner]), text, file, false);
    }
    const tip = { x: lane, y: rect.bottom + 10 + ((rank * 13) % 24) };
    return left
      ? this.strand(bent([tip, { x: lane, y }, { x, y }, top], [outer, inner]), text, file, true)
      : this.strand(bent([top, { x, y }, { x: lane, y }, tip], [inner, outer]), text, file, false);
  }

  plant(center) {
    const most = this.phone ? 1 : 6;
    const rows = ROOTS.flatMap((id) => pick(linesOf(this.files[`page/${id}.js`]), most).map((text) => ({ text, file: `page/${id}.js` })));
    const reach = this.phone ? 100 * this.u : Math.min(this.width * 0.3, 67 * this.pitch);
    this.tips = {};
    rows.forEach(({ text, file }, i) => {
      const t = rows.length === 1 ? 0 : (i / (rows.length - 1)) * 2 - 1;
      const x = this.trunk.left + 4 + ((this.trunk.right - this.trunk.left - 8) * (t + 1)) / 2;
      const side = t < 0 ? -1 : 1;
      const depth = (1 - Math.abs(t)) * (rows.length / 2);
      const y = this.ground + 9 + depth * this.rootPitch;
      const far = center + side * (this.pitch * 2.8 + Math.abs(t) ** 1.15 * reach);
      const end = { x: far, y: y + (this.phone ? 8 * this.u : 12) + ((i * 7) % 5) * (this.phone ? 3 * this.u : this.pitch * 0.9) };
      const start = { x, y: this.ground };
      const bends = [6, 6];
      const path = side < 0 ? bent([end, { x: far, y }, { x, y }, start], bends) : bent([start, { x, y }, { x: far, y }, end], bends);
      const strand = this.strand(path, text, file, side < 0);
      strand.dot = end;
      this.strands.push(strand);
      this.tips[file] = end;
    });
  }

  strand(path, text, file, fromEnd) {
    const count = Math.max(0, Math.floor(path.length / this.step));
    const unit = `${text}   `;
    const letters = unit.repeat(Math.ceil(count / unit.length)).slice(0, count);
    const uses = text.startsWith('import');
    const seed = [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 97, 7) / 97;
    return { path, text, file, letters, fromEnd, ink: uses ? this.ink.bright : this.ink.base, alpha: uses ? 0.95 : 0.56 + seed * 0.28 };
  }

  context(canvas, clear) {
    const ratio = Math.min(devicePixelRatio || 1, 2, 3840 / this.width);
    const [w, h] = [Math.round(this.width * ratio), Math.round(this.height * ratio)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const context = canvas.getContext('2d');
    if (clear) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, w, h);
    }
    context.font = `500 ${this.size}px "JetBrains Mono", monospace`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    this.ratio = ratio;
    return context;
  }

  letter(context, letter, spot) {
    if (letter === ' ') return;
    const [c, s] = [Math.cos(spot.angle) * this.ratio, Math.sin(spot.angle) * this.ratio];
    context.setTransform(c, s, -s, c, spot.x * this.ratio, spot.y * this.ratio);
    context.fillText(letter, 0, 0);
  }

  dot(context, { x, y }, radius, ink) {
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = ink;
    context.fill();
  }

  advance(context, strand, from, to) {
    context.fillStyle = strand.ink;
    const all = strand.letters.length;
    for (let k = from; k < Math.min(to, all); k += 1) {
      const i = strand.fromEnd ? all - 1 - k : k;
      if (k % 6 === 0 || k === from) context.globalAlpha = Math.min(1, strand.alpha * Math.max(0.74, 1.4 - k / 120));
      this.letter(context, strand.letters[i], strand.path.at((i + 0.5) * this.step));
    }
    if (strand.dot && from < all && to >= all) this.dot(context, strand.dot, this.phone ? 1.4 * this.u : this.pitch * 0.3, strand.ink);
    context.globalAlpha = 1;
  }

  draw() {
    const context = this.context(this.base, true);
    for (const strand of this.strands) this.advance(context, strand, 0, Infinity);
  }

  grow(duration = 2200) {
    if (calm()) return this.draw();
    const context = this.context(this.base, true);
    const longest = Math.max(...this.strands.map(({ letters }) => letters.length));
    const born = performance.now();
    const token = (this.growth = {});
    let before = 0;
    const frame = (now) => {
      if (this.growth !== token) return;
      const t = between(0, (now - born) / duration, 1);
      const upTo = t === 1 ? longest + 1 : Math.floor(easeOut(t) * longest);
      this.context(this.base, false);
      for (const strand of this.strands) this.advance(context, strand, before, upTo);
      before = upTo;
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  repaint() {
    this.growth = undefined;
    if (this.strands.length > 0) this.draw();
  }

  shootOf(id) {
    const wild = SHOOTS[id]?.(this);
    if (!wild) return undefined;
    const size = this.phone ? 8.5 * this.u : this.pitch * 1.85;
    const step = size * 0.6;
    const count = Math.floor(wild.path.length / step);
    const unit = `${wild.text}  `;
    return { ...wild, size, step, count, letters: unit.repeat(Math.ceil(count / unit.length)).slice(0, count) };
  }

  // Each entry is one change of the agent: { id, grown 0..1, cut 0..1 or undefined, faint, kind '', 'judged' or 'good', bare, rows }.
  // `bare` stands for a change with no shoot, because the check let it through, and `rows` are the lines that it wrote.
  paint(entries) {
    const context = this.context(this.over, true);
    for (const entry of entries) {
      this.redden(context, entry);
      const shoot = entry.bare ? undefined : this.shootOf(entry.id);
      if (shoot) this.shoot(context, shoot, entry);
    }
    context.globalAlpha = 1;
  }

  // The agent's own lines among the strands of the tree.
  redden(context, { grown, cut, faint, kind, rows }) {
    context.fillStyle = this.ink[kind || 'wrong'];
    context.globalAlpha = (faint ? 0.45 : 1) * (cut === undefined ? Math.min(1, grown * 2) : 1 - cut);
    for (const strand of this.strands.filter(({ file, text }) => rows.some((row) => file === row.file && text === row.text))) {
      [...strand.letters].forEach((letter, i) => this.letter(context, letter, strand.path.at((i + 0.5) * this.step)));
    }
  }

  // When it is cut, its letters fall apart, each at a speed of its own.
  shoot(context, shoot, { grown, cut, faint, kind }) {
    const ink = this.ink[kind || 'wrong'];
    const fall = cut ?? 0;
    const upTo = Math.floor(shoot.count * grown);
    context.font = `600 ${shoot.size}px "JetBrains Mono", monospace`;
    context.fillStyle = ink;
    context.globalAlpha = (faint ? 0.45 : 1) * (1 - fall);
    for (let n = 0; n < upTo; n += 1) {
      const i = shoot.back ? shoot.count - 1 - n : n;
      const { x, y, angle } = shoot.path.at((i + 0.5) * shoot.step);
      const lag = 1 + ((i * 37) % 11) / 11;
      const drop = fall * fall * 70 * lag * this.scale;
      this.letter(context, shoot.letters[i], { x: x + fall * 10 * Math.sin(i), y: y + drop, angle: angle + fall * Math.sin(i * 1.7) });
    }
    if (cut === undefined && grown === 1 && shoot.open) {
      this.dot(context, shoot.path.at(shoot.back ? 0 : shoot.path.length), this.phone ? 2.5 : this.pitch * 0.55, ink);
    }
    if (cut !== undefined) this.blade(context, shoot.path.at((shoot.back ? shoot.count - upTo : upTo) * shoot.step), 1 - cut);
    context.font = `500 ${this.size}px "JetBrains Mono", monospace`;
  }

  blade(context, { x, y, angle }, alpha) {
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.globalAlpha = Math.max(0, alpha);
    context.strokeStyle = this.ink.cut;
    context.lineWidth = 2.5;
    context.beginPath();
    const half = this.phone ? 9 : this.pitch * 2;
    const [dx, dy] = [Math.cos(angle + Math.PI / 2) * half, Math.sin(angle + Math.PI / 2) * half];
    context.moveTo(x - dx, y - dy);
    context.lineTo(x + dx, y + dy);
    context.stroke();
  }
}
