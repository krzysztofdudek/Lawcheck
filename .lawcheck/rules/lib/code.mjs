// A template literal or a block comment that runs over several lines is read as code on its later lines.
export function bare(line) {
  return codeFrom(line, 0, false).code;
}

function codeFrom(line, from, inTemplate) {
  let code = '';
  let depth = 0;
  for (let i = from; i < line.length; i++) {
    const c = line[i];
    if (inTemplate && c === '}' && depth-- === 0) return { code, end: i };
    if (inTemplate && c === '{') depth++;
    if (c === '/' && line[i + 1] === '/') break;
    const text = textFrom(line, i);
    code += text === null ? c : text.code;
    i = text?.end ?? i;
  }
  return { code, end: line.length };
}

function textFrom(line, from) {
  const quote = line[from];
  if (!"'\"`".includes(quote)) return null;
  let code = ' ';
  for (let i = from + 1; i < line.length; i++) {
    if (line[i] === quote) return { code, end: i };
    if (line[i] === '\\') i++;
    else if (quote === '`' && line.startsWith('${', i)) {
      const inner = codeFrom(line, i + 2, true);
      code += ` ${inner.code}`;
      i = inner.end;
    }
  }
  return { code, end: line.length };
}

const FROM = /(?:^|[\n;])[ \t]*(import|export)(?=[\s{*'"])\s*(type(?=[\s{*])\s*)?(?:[^'";]*?(?<=[\s}*])from\s*)?['"]([^'"\n]+)['"]/g;
const CALLED = /\b(?:import|require)\s*\(\s*(['"`])([^'"`$\n]+)\1\s*[,)]/g;

export function importsOf(text) {
  const found = [];
  const lineAt = (index) => text.slice(0, index).split('\n').length;
  for (const match of text.matchAll(FROM)) {
    const at = match.index + match[0].lastIndexOf(match[3]);
    found.push({ line: lineAt(at), module: match[3], typeOnly: match[2] !== undefined });
  }
  for (const match of text.matchAll(CALLED)) {
    found.push({ line: lineAt(match.index), module: match[2], typeOnly: false });
  }
  return found;
}

export function isOutside(module) {
  return !module.startsWith('./') && !module.startsWith('../');
}
