import assert from 'node:assert/strict';
import { git, inTemp, lawcheck, newRepository, write } from '../acceptance/helpers.ts';
import { SCENARIO, shows } from '../contract/docs-blocks.ts';
import type { Claims, Page } from '../contract/docs-blocks.ts';

export const claims: Claims = {
  'block 1 under "uses-not-read"': SCENARIO,
  'block 2 under "uses-not-read"': SCENARIO,
  'block 1 under "The uses of one file"': SCENARIO,
};

export async function scenario(page: Page): Promise<void> {
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': 'lawcheck: 0.2.0\ntypes:\n  app:\n    paths: ["app/**"]\n    may_use: [lib]\n  lib:\n    paths: ["lib/**"]\n  db:\n    paths: ["db/**"]\n',
      'app/a.ts': "import fs from 'node:fs';\nimport { l } from '../lib/l.js';\nimport { d } from '../db/d.js';\nimport g from './gone.js';\n",
      'lib/l.ts': 'export const l = 1;\n',
      'db/d.ts': 'export const d = 1;\n',
    });
    shows((await lawcheck(repo, ['explain', 'app/a.ts', '--uses'])).stdout, page.text('block 1 under "The uses of one file"'));
  });
  await inTemp(async (dir) => {
    const repo = newRepository(dir, {
      '.lawcheck/law.yaml': 'lawcheck: 0.1.0\n\ntypes:\n  domain:\n    paths: ["domain/**"]\n    may_use: []\n',
      'domain/price.ts': 'export const price = 1;\n',
    });
    git(repo, 'checkout', '-q', '-b', 'work');
    write(repo, 'domain/schema.dart', 'class Schema {}\n');
    const run = await lawcheck(repo, ['check', '--base', 'main']);
    assert.equal(run.code, 0, run.stdout);
    shows(run.stdout, page.text('block 1 under "uses-not-read"'));
    write(repo, 'domain/Price.swift', 'struct Price {}\n');
    write(repo, 'domain/Cart.swift', 'struct Cart { let price: Price }\n');
    write(repo, 'domain/Order.swift', 'struct Order { let price: Price }\n');
    shows((await lawcheck(repo, ['check', '--base', 'main'])).stdout, page.text('block 2 under "uses-not-read"'));
  });
}
