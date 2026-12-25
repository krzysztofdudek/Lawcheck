import { product } from '../facts/product.js';

export const license = () => `
  <b>${product.price}</b>
  <span>and open source, ${product.license}</span>`;
