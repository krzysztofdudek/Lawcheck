import { product } from '../facts/product.js';

export const check = () => `
  <b>${product.model}</b>
  <span>in the check, ${product.offline}</span>`;
