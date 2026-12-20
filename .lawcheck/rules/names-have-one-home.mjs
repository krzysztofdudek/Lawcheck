import { readFileSync } from 'node:fs';

// Code that shares nothing with the other groups, such as the plugin beside the tool, keeps its own names.
const GROUPS = ['source', 'plugin', 'law-code'];
// Lawcheck calls the function check of every script rule.
const GIVEN = { 'law-rule': ['check'] };
const DECLARED = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)/;
const PARENTHESES = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`;
const ASSIGNED = new RegExp(String.raw`^(?:export\s+)?const\s+([\w$]+)\s*(?::.*?)?=(?![=>])\s*(?:async\s*)?(?:function\b|[\w$]+\s*=>|(?:<[^=(]*>)?${PARENTHESES}\s*(?::[^=]*?)?=>)`);
const texts = new Map();

// Only the judged file has a syntax tree here, so the names of every file are read the same way, from its text at the first column.
function functionsIn(text) {
  const found = new Map();
  let line = 1;
  let rest = text;
  while (rest !== '') {
    const name = (DECLARED.exec(rest) ?? ASSIGNED.exec(rest))?.[1];
    if (name !== undefined && !found.has(name)) found.set(name, line);
    const next = rest.indexOf('\n');
    rest = next === -1 ? '' : rest.slice(next + 1);
    line++;
  }
  return found;
}

function namesOf(path) {
  if (!texts.has(path)) texts.set(path, functionsIn(readFileSync(path, 'utf8')));
  return texts.get(path);
}

export function check({ files: [file], repo }) {
  const group = GROUPS.map((type) => repo.filesOf(type)).find((paths) => paths.includes(file.path));
  if (group === undefined) return [];
  const others = group.filter((path) => path !== file.path);
  const findings = [];
  for (const [name, line] of functionsIn(file.text)) {
    if (GIVEN[file.type]?.includes(name)) continue;
    const twin = others.find((path) => namesOf(path).has(name));
    if (twin !== undefined) findings.push({ line, message: `defines the function ${name}, and so does ${twin}; keep one and import it, or name what differs` });
  }
  return findings;
}
