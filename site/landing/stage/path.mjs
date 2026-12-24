// A path that text can follow: straight runs with round corners, or a curve given as a function.

const line = (a, b) => {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return { length, at: (s) => ({ x: a.x + Math.cos(angle) * s, y: a.y + Math.sin(angle) * s, angle }) };
};

// `roomIn` and `roomOut` are the shares of the two runs that the corner may take, because two corners can meet on one run.
function corner([before, point, after], { radius, roomIn, roomOut }) {
  const into = Math.atan2(point.y - before.y, point.x - before.x);
  const out = Math.atan2(after.y - point.y, after.x - point.x);
  const turn = Math.sign(Math.sin(out - into));
  const run = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const r = Math.min(radius, run(before, point) * roomIn, run(point, after) * roomOut);
  const start = { x: point.x - Math.cos(into) * r, y: point.y - Math.sin(into) * r };
  const end = { x: point.x + Math.cos(out) * r, y: point.y + Math.sin(out) * r };
  const center = { x: start.x - Math.sin(into) * r * turn, y: start.y + Math.cos(into) * r * turn };
  const from = into - (Math.PI / 2) * turn;
  const arc = {
    length: (Math.PI / 2) * r,
    at: (s) => {
      const angle = from + (s / r) * turn;
      return { x: center.x + Math.cos(angle) * r, y: center.y + Math.sin(angle) * r, angle: angle + (Math.PI / 2) * turn };
    },
  };
  return { start, end, arc };
}

function join(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  return {
    length,
    at(s) {
      let left = s;
      for (const part of parts) {
        if (left <= part.length) return part.at(left);
        left -= part.length;
      }
      return parts.at(-1).at(parts.at(-1).length);
    },
  };
}

export function bent(points, radii) {
  const parts = [];
  let from = points[0];
  for (let i = 1; i < points.length - 1; i += 1) {
    const room = { roomIn: i === 1 ? 1 : 0.5, roomOut: i === points.length - 2 ? 1 : 0.5 };
    const { start, end, arc } = corner(points.slice(i - 1, i + 2), { radius: radii[i - 1], ...room });
    parts.push(line(from, start), arc);
    from = end;
  }
  parts.push(line(from, points.at(-1)));
  return join(parts);
}

export function curve(position, steps = 90) {
  const points = Array.from({ length: steps + 1 }, (_, i) => position(i / steps));
  return join(points.slice(1).map((point, i) => line(points[i], point)));
}

export const bezier = (a, b, c, d) =>
  curve((t) => {
    const u = 1 - t;
    const mix = (k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return { x: mix('x'), y: mix('y') };
  });

// Grows out of a part and curls up with nothing at its end.
export const tendril = (start, reach, side) =>
  curve((t) => {
    const out = Math.min(1, t / 0.4);
    const round = Math.max(0, (t - 0.4) / 0.6) * Math.PI * 1.75;
    const r = Math.abs(reach.r);
    const knee = { x: start.x + reach.x * side, y: start.y + reach.y };
    if (t <= 0.4) return { x: start.x + (knee.x - start.x) * out, y: start.y + (knee.y - start.y) * out };
    const lean = Math.atan2(knee.y - start.y, knee.x - start.x);
    const center = { x: knee.x + Math.sin(lean) * r, y: knee.y - Math.cos(lean) * r };
    const small = r * (1 - (t - 0.4) * 0.5);
    const angle = lean + Math.PI / 2 - round;
    return { x: center.x + Math.cos(angle) * small, y: center.y + Math.sin(angle) * small };
  }, 120);
