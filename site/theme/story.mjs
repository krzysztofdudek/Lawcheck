// The picture at the top of README.md: the three fields of the landing page, side by side as story.png and one under another as story-tall.png, which a phone can read.
// Run: node site/theme/story.mjs wide|tall <archivo.woff2> <inter.woff2> <mono.woff2>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { posterCss } from '../../brand/css.mjs';
import { facts } from '../landing/facts.ts';
import { escape } from '../landing/parts.mjs';

export const STORY_WIDTHS = { wide: 1280, tall: 800 };

// GitHub shows the wide picture at about two thirds of its width, so its letters stay large.
const WIDE = `body { height: 480px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
section { display: flex; flex-direction: column; padding: 28px 20px 30px; }
h2 { font-size: 39px; white-space: nowrap; }
.thing { flex: 1; display: flex; flex-direction: column; }
.tag { font-size: 20px; padding: 10px 16px; }
.big { font-size: 34px; padding: 18px 16px; }
.note .big { margin-block: auto; }
.line { font-size: 24px; padding: 18px 10px 18px 8px; }
.say { font-size: 30px; padding: 18px 16px; margin-block: auto; }
.refused { font-size: 32px; white-space: nowrap; }
.reason { font-size: 27px; padding: 4px 16px 18px; }
`;

const face = (family, file, extra = '') => `@font-face { font-family: "${family}"; font-weight: 100 900; ${extra}src: url("${pathToFileURL(file)}") format("woff2"); }`;

export function story(shape, tokens, example, { headFont, textFont, monoFont }) {
  if (!STORY_WIDTHS[shape]) throw new Error(`site/theme: story.mjs draws wide or tall, not ${shape}`);
  const { why, file, line, message, call } = example;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${face('Archivo', headFont, 'font-stretch: 62% 125%; ')}
${face('Inter', textFont)}
${face('JetBrains Mono', monoFont)}
${posterCss(tokens)}
* { box-sizing: border-box; margin: 0; font-variant-ligatures: none; }
body { width: ${STORY_WIDTHS[shape]}px; font-family: "Inter", sans-serif; color: var(--ink); }
section { padding: 30px 36px 38px; }
h2 { font: 800 48px/1.05 "Archivo", sans-serif; letter-spacing: -0.035em; word-spacing: 0.07em; margin-bottom: 20px; }
.rule { background: var(--yellow); }
.code { background: var(--night); color: var(--white); }
.stop { background: var(--red); }
.thing { border-radius: 10px; overflow: hidden; background: var(--file); color: var(--white); }
.note { background: var(--white); color: var(--ink); border-radius: 2px; transform: rotate(-.8deg); box-shadow: 0 5px 0 var(--ink-12); }
.tag { font: 600 24px/1.3 "JetBrains Mono", monospace; padding: 12px 22px; background: var(--white-12); }
.note .tag { background: var(--ink-6); }
.code .thing { border: 2px solid var(--white-18); }
.big { font-weight: 750; font-size: 36px; line-height: 1.22; letter-spacing: -0.022em; padding: 18px 22px; text-wrap: balance; }
.line { font: 700 31px/1.3 "JetBrains Mono", monospace; letter-spacing: -0.02em; padding: 18px 22px 18px 14px; background: var(--red-32); border-left: 8px solid var(--red); display: flex; gap: 0.6em; }
.line span { color: var(--blush); font-weight: 500; }
.say { font-weight: 600; font-size: 32px; padding: 20px 22px; }
.refused { display: flex; align-items: center; gap: 0.4em; padding-bottom: 4px; }
.cross { position: relative; width: 30px; height: 30px; }
.cross::before, .cross::after { content: ""; position: absolute; left: 0; right: 0; top: 12px; border-top: 7px solid var(--red); transform: rotate(45deg); }
.cross::after { transform: rotate(-45deg); }
.reason { font-weight: 500; font-size: 30px; line-height: 1.35; color: var(--blush); padding: 6px 22px 22px; text-wrap: balance; }
${shape === 'wide' ? WIDE : ''}</style>
</head>
<body>
<section class="rule"><h2>You write a rule.</h2><div class="thing note"><p class="tag">.lawcheck/law.yaml</p><p class="big">${escape(why)}</p></div></section>
<section class="code"><h2>Your agent breaks it.</h2><div class="thing"><p class="tag">${escape(file)}</p><p class="line"><span>${line}</span><code>${escape(call)}</code></p><p class="say">“Done! All tests pass.”</p></div></section>
<section class="stop"><h2>Lawcheck stops it.</h2><div class="thing"><p class="tag">git commit</p><p class="big refused"><span class="cross"></span>Commit refused</p><p class="reason">Line ${line} ${escape(message)}. ${escape(why)}</p></div></section>
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [shape, headFont, textFont, monoFont] = process.argv.slice(2);
  const tokens = JSON.parse(readFileSync(new URL('../../brand/tokens.json', import.meta.url), 'utf8'));
  process.stdout.write(story(shape, tokens, facts().example, { headFont, textFont, monoFont }));
}
