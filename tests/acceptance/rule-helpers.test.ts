import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, findingLines, write } from './helpers.ts';
import { withRules } from './rule-bench.ts';
import { lawOf, put, rulePath, typeOf, onBranch } from './old-findings-shared.ts';

const say = (body: string) => `export async function check({ files: [file], readYaml }) { ${body} }\n`;

async function messagesOf(rule: string, path: string, text: string): Promise<string[]> {
  let found: string[] = [];
  await withRules({ 'no-console': rule }, async (s) => {
    write(s, path, text);
    const run = await check(s);
    found = findingLines(run.stdout).map((line) => line.replace(/^.*?\]  /, ''));
    assert.notEqual(run.code, 2, run.stdout);
  });
  return found;
}

test('test 2532: a node of the tree has its text, its parent and its child by field, and keeps the keys it had', async () => {
  const rule = say(`const { root } = await file.tree();
    const call = root.children[0].children[0];
    const callee = call.child('function');
    const said = [call.text, callee.text, callee.parent === call, call.parent.parent === root, root.parent, call.child('nothing'), Object.keys(callee).join(), JSON.stringify(callee).includes('parent')];
    callee.parent = 1; callee.text = 2; callee.child = 3;
    return [{ message: said.join(' | ') + ' | ' + [callee.parent, callee.text, callee.child].join() }];`);
  assert.deepEqual(await messagesOf(rule, 'src/core/run.ts', 'eval(x);\n'), [
    'eval(x) | eval | true | true |  |  | type,named,field,start,end,line,column,children | false | 1,2,3',
  ]);
});

test('test 2533: a node of a tree that a rule about the whole project reads has its text too', async () => {
  const law = lawOf({ whole: '    scope: project\n' }, typeOf('code', 'src/**', []));
  const rule = `export async function check({ files }) {
    const { root } = await files.find((file) => file.path === 'src/a.ts').tree();
    return [{ message: root.children[0].text + ' ' + root.children[0].parent.text.trim() }];
  }\n`;
  await onBranch({ '.lawcheck/law.yaml': law, [rulePath('whole')]: rule, 'src/a.ts': 'let a;\n' }, async (repo) => {
    put(repo, { 'src/a.ts': 'let b;\n' });
    const run = await check(repo);
    assert.match(run.stdout, /error\[whole\] {2}let b; let b;/, run.stdout);
  });
});

test('test 2534: readYaml gives the data of a YAML text, and for one that cannot be read an error with its line, which crashes nothing', async () => {
  const rule = say(`const read = (text) => JSON.stringify(readYaml(text));
    const bomb = 'a: &a [x,x,x,x,x,x,x,x,x]\\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\\nd: [*c,*c,*c,*c,*c,*c,*c,*c,*c]\\n';
    return [read(file.text), read('a: 1\\nb: [\\n'), read(bomb).slice(0, 30), read('a: 1\\n---\\nb: 2\\n').slice(0, 30), read('')].map((message) => ({ message }));`);
  const [data, broken, bomb, two, empty] = await messagesOf(rule, 'src/core/list.ts', 'name: x\nitems: [1, 2]\n');
  assert.equal(data, '{"data":{"name":"x","items":[1,2]},"error":null}');
  assert.match(broken!, /^\{"data":null,"error":\{"message":".+","line":[23]\}\}$/);
  assert.match(bomb!, /^\{"data":null,"error":\{"messag/);
  assert.match(two!, /^\{"data":null,"error":\{"messag/);
  assert.equal(empty, '{"data":null,"error":null}');
});

test('test 2535: a value that is no text given to readYaml crashes the rule that gave it', async () => {
  await withRules({ 'no-console': say('return readYaml(1);') }, async (s) => {
    write(s, 'src/core/new.ts', 'x\n');
    const run = await check(s);
    assert.match(run.stdout, /error\[rule-crashed\] {2}throws on src\/core\/new\.ts: readYaml takes a text/, run.stdout);
  });
});
