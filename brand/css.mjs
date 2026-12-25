const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const block = (selector, lines) => `${selector} {\n${lines.map((line) => `  ${line}`).join('\n')}\n}\n`;

const colors = (palette, prefix = '--lc-') => Object.entries(palette).map(([role, value]) => `${prefix}${kebab(role)}: ${value};`);

export const alphaHex = (percent) => Math.round((percent * 255) / 100).toString(16).padStart(2, '0');

const tint = (tokens, role, percent) => `--lc-${kebab(role)}-${percent}: ${tokens.colors.dusk[role]}${alphaHex(percent)};`;

const tints = (tokens) =>
  Object.entries(tokens.tints).flatMap(([role, percents]) => percents.map((percent) => tint(tokens, role, percent)));

// The palette of the two sites and of the card. Its names carry no prefix, because each page holds this palette alone.
export function posterCss({ colors: { poster }, posterTints }) {
  const share = (role) => (percent) => `--${role}-${percent}: ${poster[role]}${alphaHex(percent)};`;
  const alpha = Object.entries(posterTints).flatMap(([role, percents]) => percents.map(share(role)));
  return block(':root', [...colors(poster, '--'), ...alpha]);
}

// The palette of the film.
export function css(tokens) {
  const fonts = Object.entries(tokens.fonts).map(([role, font]) => `--lc-font-${role}: "${font.family}", ${font.fallback};`);
  return block(':root', [...colors(tokens.colors.dusk), ...tints(tokens), ...fonts]);
}
