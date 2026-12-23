import assert from 'node:assert/strict';
import { git, inTemp, lawcheck, newRepository, write } from '../acceptance/helpers.ts';
import { SCENARIO } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

const IGNORED = 'A use of an ignored file';
const LAYERS = 'Layers inside one application';

const blocks = (heading: string, count: number): string[] => Array.from({ length: count }, (_, at) => `block ${at + 1} under "${heading}"`);

export const claims: Claims = {
  'block 1 under "Keys"': 'tests/acceptance/docs.test.ts > test 129: every page holds what section 7 asks, and its examples are real',
  ...Object.fromEntries([...blocks(IGNORED, 5), ...blocks(LAYERS, 4)].map((key) => [key, SCENARIO])),
};

const LAW = '.lawcheck/law.yaml';
const argv = (block: string): string[] => block.replace(/^\$ lawcheck /, '').split(' ');

async function ignoredFiles(page: Page): Promise<void> {
  const [button, law, command, shown, typed] = blocks(IGNORED, 5).map((key) => page.text(key));
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.gitignore': 'src/generated/\n',
      [LAW]: `${law}\n`,
      '.repos/kit/button.ts': "export const kit = 'kit';\n",
      'src/web/button.css': '.button { color: red; }\n',
      'src/web/button.ts': `${button}\n`,
    });
    write(repo, 'src/generated/icons.ts', "export const icons = { save: 'save' };\n");
    const check = await lawcheck(repo, argv(command!));
    assert.deepEqual([check.code, check.stdout], [1, `${shown}\n`]);
    write(repo, LAW, `${typed}\n`);
    const again = await lawcheck(repo, argv(command!));
    assert.equal(again.code, 1);
    assert.match(again.stdout, /^lawcheck: FAIL {2}1 error in 1 named file, 1 unresolved use\n\nsrc\/web\/button\.ts:1 /, 'the page says that line 1 alone is left');
    write(repo, 'src/web/logo.svg', '<svg/>\n');
    write(repo, 'src/web/logo.png', '\u0000');
    write(repo, 'src/web/logo.ts', "import vector from './logo.svg';\nimport picture from './logo.png';\n\nexport const logo = [vector, picture];\n");
    write(repo, LAW, `${typed}\n`.replace('".repos/**"', '".repos/**", "src/**/logo.{svg,png}"'));
    git(repo, 'add', '-A');
    const pictures = await lawcheck(repo, ['check', 'src/web/logo.ts']);
    assert.match(pictures.stdout, /^lawcheck: FAIL {2}1 error in 1 named file\n\nsrc\/web\/logo\.ts:1 .* src\/web\/logo\.svg, which has no type/, 'a text file is judged and a binary one is not');
  });
}

async function layers(page: Page): Promise<void> {
  const [law, orders, command, shown] = blocks(LAYERS, 4).map((key) => page.text(key));
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      [LAW]: `${law}\n`,
      'apps/shop/shop.config.ts': "export const url = 'postgres://localhost/shop';\n",
      'apps/shop/schema/orders.ts': "export const orders = 'orders';\n",
      'apps/shop/src/db/orders.ts': `${orders}\n`,
      'apps/shop/src/main.ts': "import { find } from './db/orders';\nimport { total } from './services/total';\n\nconsole.log(find, total);\n",
      'apps/shop/src/services/total.ts': 'export const total = 1;\n',
    });
    const check = await lawcheck(repo, argv(command!));
    assert.deepEqual([check.code, check.stdout], [1, `${shown}\n`]);
    write(repo, LAW, `${law}\n`.replace('may_use: [shop-db, shop-base]', 'may_use: [shop-db, shop]'));
    const wide = await lawcheck(repo, argv(command!));
    assert.equal(wide.code, 0, 'a list that names the application allows each layer of it');
    write(repo, LAW, `${law}\n`);
    write(repo, 'apps/shop/src/db/start.ts', "import '../main';\n");
    const start = await lawcheck(repo, ['check', 'apps/shop/src/db/start.ts']);
    assert.match(start.stdout, /shop-db may not use shop \(apps\/shop\/src\/main\.ts\)/, 'no layer may use the file that starts the application');
  });
}

export async function scenario(page: Page): Promise<void> {
  await ignoredFiles(page);
  await layers(page);
}
