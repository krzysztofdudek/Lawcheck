// The languages whose files are read, which are those a type may name.
export const LANGUAGES = ['typescript', 'tsx', 'javascript', 'python', 'go', 'rust', 'java', 'kotlin', 'csharp', 'c', 'cpp', 'php', 'ruby', 'css', 'scss', 'html', 'swift', 'bash', 'zsh'];

// The endings of the files whose uses are read, which 'data' of a law may not name. A test holds them to what Runes reads.
export const READ_ENDINGS = (
  '.ts .mts .cts .tsx .js .mjs .cjs .jsx .vue .svelte .py .go .rs .java .kt .kts .cs .c .h .cpp .cc .cxx .c++ .hpp .hh .hxx .h++ .cppm .ixx .mpp .ipp .inl .tpp .txx ' +
  '.php .rb .rake .gemspec .ru .css .scss .html .htm .swift .sh .bash .bats .ksh .command .ebuild .eclass .zsh .zsh-theme'
).split(' ');
