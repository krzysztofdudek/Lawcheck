import { author } from '../facts/author.js';

export const byline = () => `
  <span>Made by</span>
  <a href="${author.page}">${author.name}</a>`;
