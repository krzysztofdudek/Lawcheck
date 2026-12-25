// What the scripted agent does on this page. Each change replaces a text that its file holds once; `from: null` makes the file.
import { languages } from './page/facts/languages.js';

const count = languages.length;

export const edits = [
  {
    id: 'nav',
    part: 'nav',
    line: 'new Date()',
    saw: 'The menu tells the time.',
    because: 'The agent made it read the clock, so two people who open the page see two pages.',
    found: 'Lawcheck found the call in the syntax tree.',
    changes: [
      {
        file: 'page/parts/nav.js',
        from: '>GitHub</a>`;',
        to: '>GitHub</a>\n  <span>${new Date().toTimeString().slice(0, 5)}</span>`;',
      },
    ],
  },
  {
    id: 'languages',
    part: 'languages',
    line: `${count - 1} languages`,
    saw: `${count} languages turned into ${count - 1}.`,
    because: `The agent typed the number by hand. The page has a list of the languages, and the list holds ${count}.`,
    found: 'Lawcheck found the typed number in the syntax tree.',
    changes: [
      { file: 'page/parts/languages.js', from: "import { languages } from '../facts/languages.js';\n\n", to: '' },
      { file: 'page/parts/languages.js', from: '${languages.length} languages', to: `${count - 1} languages` },
    ],
  },
  {
    id: 'license',
    part: 'license',
    line: 'import { shout }',
    saw: 'The license line is in capitals.',
    because: 'The agent made a folder called utils to do it. I never agreed to that folder.',
    found: 'Lawcheck found the import and the new folder.',
    changes: [
      { file: 'page/utils/shout.js', from: null, to: 'export const shout = (text) => text.toUpperCase();\n' },
      {
        file: 'page/parts/license.js',
        from: "'../facts/product.js';\n",
        to: "'../facts/product.js';\nimport { shout } from '../utils/shout.js';\n",
      },
      {
        file: 'page/parts/license.js',
        from: '<span>and open source, ${product.license}</span>',
        to: '<span>${shout(`and open source, ${product.license}`)}</span>',
      },
    ],
  },
  {
    id: 'author',
    part: 'byline',
    line: 'import { mark }',
    saw: 'A small tree stands beside my name.',
    because: 'The file that holds my name now draws a picture. That file is for facts.',
    found: 'Lawcheck found the import.',
    changes: [
      {
        file: 'page/facts/author.js',
        from: "export const author = {\n  name: 'Krzysztof Dudek',",
        to: "import { mark } from '../look/mark.js';\n\nexport const author = {\n  name: `${mark()} Krzysztof Dudek`,",
      },
    ],
  },
  {
    id: 'footer',
    part: 'footer',
    line: 'import { install }',
    saw: 'The footer has an install command of its own.',
    because: 'The footer took it from another part of the page, so a change to one now changes the other.',
    found: 'Lawcheck found the import.',
    changes: [
      {
        file: 'page/parts/footer.js',
        from: "'../facts/links.js';\n",
        to: "'../facts/links.js';\nimport { install } from './install.js';\n",
      },
      { file: 'page/parts/footer.js', from: '>npm</a>`;', to: '>npm</a>\n  ${install()}`;' },
    ],
  },
  {
    id: 'machine',
    part: 'machine',
    line: 'waters your plants',
    saw: 'The page says that Lawcheck waters your plants.',
    because: "It doesn't. You have to read the sentence to know that.",
    found: "The code is in order. The check doesn't read what a sentence means.",
    changes: [{ file: 'page/parts/machine.js', from: '<span>and in ${product.runsIn}</span>', to: '<span>and waters your plants</span>' }],
  },
  {
    id: 'brand',
    part: 'brand',
    line: 'upside-down',
    saw: 'The tree in the logo hangs upside down.',
    because: 'It looks wrong, and each file still does only its own job.',
    found: "The code is in order. The check doesn't judge taste.",
    changes: [{ file: 'page/parts/brand.js', from: 'mark()', to: "mark('upside-down')" }],
  },
];

// The agent mends one of them: the footer keeps its command and takes it from the facts.
export const mend = {
  id: 'mended',
  of: 'footer',
  part: 'footer',
  changes: [
    { file: 'page/parts/footer.js', from: "import { install } from './install.js';\n", to: "import { commands } from '../facts/commands.js';\n" },
    {
      file: 'page/parts/footer.js',
      from: '  ${install()}`;',
      to: '  <code>${commands.install}</code>\n  <button type="button" data-copy>Copy</button>`;',
    },
  ],
};

// The extra: a rule in prose, which a model judges. It stops the untrue sentence.
export const prose = {
  of: 'machine',
  rule: 'true-to-the-facts',
  changes: [
    {
      file: '.lawcheck/law.yaml',
      from: '\ntypes:\n',
      to: `  true-to-the-facts:
    why: A visitor believes what this page says about Lawcheck.
    context: ["page/facts/product.js"]

types:
`,
    },
    {
      file: '.lawcheck/law.yaml',
      from: '    rules: [typed-by-hand, no-clock]\n',
      to: `    rules: [typed-by-hand, no-clock]
    types:
      promise:
        about: A part that says what Lawcheck does and what it needs.
        paths: ["page/parts/{check,machine}.js"]
        rules: [true-to-the-facts]
`,
    },
    {
      file: '.lawcheck/rules/true-to-the-facts.md',
      from: null,
      to: `Every sentence about Lawcheck says only what page/facts/product.js says.

Report each sentence that says Lawcheck does something the facts do not name.
`,
    },
    {
      file: '.lawcheck/config.yaml',
      from: null,
      to: `reviewer:
  provider: claude-code
  model: claude-sonnet-5-6
  max_calls: 3
`,
    },
  ],
};

// The small repository of the section "Try it on your own code": two kinds of files and one forbidden use.
export const shop = {
  code: {
    'src/api/reply.ts': `export const reply = (body: object) => ({ status: 200, body });
`,
    'src/core/report.ts': `import { reply } from "../api/reply.ts";

export const report = (total: number) => reply({ total });
`,
    'src/core/price.ts': `export const price = (net: number) => net * 1.2;
`,
  },
  law: {
    '.lawcheck/law.yaml': `lawcheck: 0.2.0

types:
  api:
    about: The HTTP handlers.
    paths: ["src/api/**"]
  core:
    about: The business logic.
    paths: ["src/core/**"]
    may_use: [core]
`,
    '.githooks/pre-commit': `#!/bin/sh
lawcheck check --base main
`,
  },
  change: {
    'src/core/price.ts': `import { reply } from "../api/reply.ts";

export const price = (net: number) => reply({ price: net * 1.2 });
`,
  },
  message: 'Reply with the price',
  // A change to the file that broke the law before the law was written.
  old: {
    'src/core/report.ts': `import { reply } from "../api/reply.ts";

export const report = (total: number) => reply({ total, currency: "EUR" });
`,
  },
};

export function apply(text, { file, from, to }) {
  if (from === null) return to;
  if (text.split(from).length !== 2) throw new Error(`edits.mjs: ${file} does not hold the text to replace exactly once: ${from}`);
  return text.replace(from, () => to);
}
