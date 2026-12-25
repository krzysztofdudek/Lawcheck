import { languages } from '../facts/languages.js';

export const languageCount = () => `
  <span>One law reads</span>
  <span>${languages.length} languages</span>`;
