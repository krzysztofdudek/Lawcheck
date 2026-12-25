import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { posterCss } from '../../brand/css.mjs';

export const WIDTH = 1200;
export const HEIGHT = 630;
export const CATEGORY = 'Architecture and rule checks for coding agents';
export const HEADLINE = ['Your AI agent', 'must', 'follow your rules.'];
export const FINDING = { place: 'src/core/cancel.ts:7', code: 'error[no-refunds]', text: 'sends a refund' };

const mark = (file) => readFileSync(file, 'utf8').replace('<svg ', '<svg class="mark" ');

export function og(tokens, { headFont, monoFont, markFile }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
@font-face { font-family: "Archivo"; font-weight: 100 900; font-stretch: 62% 125%; src: url("${pathToFileURL(headFont)}") format("woff2"); }
@font-face { font-family: "JetBrains Mono"; font-weight: 100 800; src: url("${pathToFileURL(monoFont)}") format("woff2"); }
${posterCss(tokens)}
* { box-sizing: border-box; margin: 0; }
body { width: ${WIDTH}px; height: ${HEIGHT}px; display: flex; flex-direction: column; background: var(--paper); color: var(--ink); font-family: "Archivo", sans-serif; }
.top { flex: 1; display: flex; flex-direction: column; justify-content: space-between; padding: 44px 56px 30px; }
.name { display: flex; align-items: center; gap: 16px; font-size: 36px; font-weight: 750; line-height: 1; }
.mark { height: 48px; width: auto; }
.category { margin-left: auto; font-size: 27px; font-weight: 550; }
.head { font-size: 122px; font-weight: 850; font-stretch: 84%; line-height: 1; letter-spacing: -0.025em; word-spacing: 0.06em; white-space: nowrap; }
.may { position: relative; color: var(--crossed); }
.may::after { content: ""; position: absolute; left: -6px; right: -6px; top: 56%; height: 13px; background: var(--red); transform: rotate(-4deg); }
.must { display: inline-block; padding: 0.04em 0.18em 0.015em 0.12em; line-height: 0.9; background: var(--red); color: var(--white); }
.finding { background: var(--red); padding: 38px 56px 40px; font-family: "JetBrains Mono", monospace; font-size: 32px; font-weight: 550; line-height: 1.3; white-space: pre; }
</style>
</head>
<body>
<div class="top">
<div class="name">${mark(markFile)}<span>Lawcheck</span><span class="category">${CATEGORY}</span></div>
<div class="head">${HEADLINE[0]}<br><span class="may">may</span> <span class="must">${HEADLINE[1]}</span> ${HEADLINE[2].split(' ')[0]}<br>${HEADLINE[2].split(' ').slice(1).join(' ')}</div>
</div>
<div class="finding">${FINDING.place}  <b>${FINDING.code}</b>  ${FINDING.text}</div>
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [headFont, monoFont] = process.argv.slice(2);
  const tokens = JSON.parse(readFileSync(new URL('../../brand/tokens.json', import.meta.url), 'utf8'));
  process.stdout.write(og(tokens, { headFont, monoFont, markFile: new URL('../../brand/mark.svg', import.meta.url) }));
}
