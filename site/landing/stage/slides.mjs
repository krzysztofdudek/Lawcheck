// The slides of the story. They stand still, one at a time, while the browser scrolls the marks behind them.
// A swipe is the browser's own and stops at the next mark. Chromium turns back after a gentle one, and then it is helped on.
// A wheel and the keys take one step each through here, because browsers snap a wheel badly:
// Chromium stays where it is after small turns, and both it and WebKit can pass several marks at once.

// On this share of the way to the next mark a slide is gone, and the next one waits as long before it comes.
const OUT = 0.42;
// A finger that moved this share of the screen meant it.
const MEANT = 0.06;
const KEYS = { ArrowDown: 1, PageDown: 1, Space: 1, ArrowUp: -1, PageUp: -1 };

const made = (name, props = {}) => Object.assign(document.createElement(name), props);

export class Slides {
  // `moves` says whether the visitor may step now, `calm` whether the steps come without movement, and `arrive` hears of each new slide.
  constructor(story, { moves, calm, arrive }) {
    Object.assign(this, { story, moves, calm, arrive, step: 0 });
    this.all = [...story.querySelectorAll('.first, .read > .say, .ask')];
    this.last = this.all.length - 1;
    this.next = story.querySelector('.next');
    this.push = { when: 0, size: 0, same: 0, sum: 0, rest: 0 };
    this.finger = { down: false, from: 0, was: 0, way: 0, wish: 0 };
    const marks = made('div', { className: 'marks' });
    marks.setAttribute('aria-hidden', 'true');
    marks.append(...this.all.map(() => made('i')));
    story.append(marks);
    this.sign();
    this.show();
    addEventListener('keydown', (event) => this.key(event));
    story.addEventListener('touchstart', () => this.touch(), { passive: true });
    for (const end of ['touchend', 'touchcancel']) story.addEventListener(end, () => this.lift(), { passive: true });
    story.addEventListener('wheel', (event) => this.wheel(event), { passive: false });
  }

  // How far the visitor is, in slides: 2.5 is halfway from the second to the third.
  get place() {
    return this.story.scrollTop / this.story.clientHeight;
  }

  // The furthest slide that has the middle to itself, or is about to: from here on nothing of the one before it shows.
  get reached() {
    return Math.floor(this.place + 1 - OUT);
  }

  show() {
    const { place } = this;
    const now = Math.round(place);
    this.follow(place);
    this.all.forEach((slide, i) => {
      slide.style.opacity = this.calm() ? Number(now === i) : Math.min(1, Math.max(0, (OUT - Math.abs(place - i)) / 0.3));
      slide.classList.toggle('now', now === i);
    });
    if (now === this.step) return;
    this.step = now;
    this.sign();
    this.arrive(now);
  }

  // Back to the slide the visitor was on, after the screen has changed its size.
  restore() {
    this.jump(this.step);
  }

  jump(step) {
    this.story.scrollTo({ top: step * this.story.clientHeight, behavior: 'instant' });
    this.show();
  }

  go(by) {
    const { place } = this;
    const from = Math.round(place);
    const to = Math.max(0, Math.min(this.last, from + by));
    if (Math.abs(place - from) > 0.02 || to === from) return false;
    this.story.scrollTo({ top: to * this.story.clientHeight, behavior: this.calm() ? 'instant' : 'smooth' });
    return true;
  }

  touch() {
    const { place } = this;
    clearTimeout(this.resting);
    this.finger = { down: true, from: Math.round(place), was: place, way: 0, wish: 0 };
  }

  lift() {
    const { finger, place } = this;
    const moved = place - finger.from;
    finger.down = false;
    finger.wish = Math.abs(moved) > MEANT && Math.sign(moved) === finger.way ? finger.way : 0;
    this.settle();
  }

  // The scroll after the finger has left. When it turns back, or comes to rest where it began, the step is taken here.
  // The second look is needed because Chromium can finish its own turn back over the first scrollTo.
  follow(place) {
    const { finger } = this;
    const way = Math.sign(place - finger.was);
    finger.was = place;
    if (way === 0) return;
    if (finger.down) finger.way = way;
    else if (finger.wish !== 0) {
      if (way === -finger.wish) this.onward();
      this.settle();
    }
  }

  settle() {
    clearTimeout(this.resting);
    this.resting = setTimeout(() => {
      const { finger } = this;
      if (finger.down || finger.wish === 0) return;
      if (Math.round(this.place) === finger.from) this.onward();
      finger.wish = 0;
    }, 150);
  }

  onward() {
    const { finger } = this;
    const to = Math.max(0, Math.min(this.last, finger.from + finger.wish));
    this.story.scrollTo({ top: to * this.story.clientHeight, behavior: this.calm() ? 'instant' : 'smooth' });
  }

  sign() {
    const kind = (i) => (i < this.step ? 'gone' : i === this.step ? 'here' : '');
    this.next.replaceChildren(...this.all.map((_, i) => made('i', { className: kind(i) })));
    this.next.setAttribute('aria-label', `Next, ${this.last - this.step} left`);
    this.next.hidden = this.step === this.last;
  }

  key(event) {
    const by = KEYS[event.code];
    if (!by || !this.moves() || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space' && event.target.closest('a, button, summary')) return;
    event.preventDefault();
    this.go(event.shiftKey ? -1 : by);
  }

  wheel(event) {
    if (!this.moves() || event.ctrlKey) return;
    event.preventDefault();
    if (this.pushed(event) && this.go(Math.sign(event.deltaY))) Object.assign(this.push, { open: false, rest: performance.now() + 450 });
  }

  // Whether this turn makes a new push strong enough for a step.
  // A trackpad goes on sending smaller and smaller turns after the fingers have left it, and those belong to the same push.
  // A new push comes after a pause, or it is clearly stronger than the turn before it. A wheel that keeps turning sends equal turns.
  pushed(event) {
    const { push } = this;
    const now = performance.now();
    const size = Math.abs(event.deltaY) * (event.deltaMode === 0 ? 1 : 40);
    const pause = now - push.when > 140;
    push.same = !pause && size >= 40 && size === push.size ? push.same + 1 : 0;
    if (pause || (now > push.rest && (push.same >= 3 || size > push.size * 1.5 + 10))) push.open = true;
    if (pause) push.sum = 0;
    push.sum += size;
    push.when = now;
    push.size = size;
    return push.open && push.sum >= 20 && now >= push.rest;
  }
}
