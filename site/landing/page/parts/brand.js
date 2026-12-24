import { product } from '../facts/product.js';
import { mark } from '../look/mark.js';

export const brand = () => `
  <a href="#top">${mark()} ${product.name}</a>`;
