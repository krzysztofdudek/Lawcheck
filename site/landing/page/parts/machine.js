import { product } from '../facts/product.js';

export const machine = () => `
  <span>Runs on ${product.runsOn}</span>
  <span>and in ${product.runsIn}</span>`;
