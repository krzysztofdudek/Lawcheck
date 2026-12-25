import { commands } from '../facts/commands.js';
import { colors } from '../look/colors.js';

export const install = () => `
  <code>${commands.install}</code>
  <button type="button" data-copy style="background: ${colors.brand}">Copy</button>`;
