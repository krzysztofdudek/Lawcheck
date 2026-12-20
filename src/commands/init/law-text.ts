export function lawText(packageVersion: string): string {
  const release = packageVersion.match(/^\d+\.\d+\.\d+/)?.[0] ?? packageVersion;
  return [
    `lawcheck: ${release}`,
    '',
    '# The law of this repository: the types of its files, and the rules each type keeps.',
    '# lawcheck docs first-law shows how to write them. A small example:',
    '#',
    '# rules:',
    '#   no-console:',
    '#     why: Only the command layer writes to the terminal.',
    '#',
    '# types:',
    '#   source:',
    '#     about: Everything that ships.',
    '#     paths: ["src/**/*.ts"]',
    '#     rules: [no-console]',
    '#',
    '# Each rule has one file: .lawcheck/rules/no-console.mjs for a script,',
    '# or .lawcheck/rules/no-console.md for the reviewer.',
    '',
  ].join('\n');
}

export const GITIGNORE = '.local/\nconfig.local.yaml\n';
