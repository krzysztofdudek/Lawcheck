// What Lawcheck prints, drawn alike on both sites: an error in the red of a refusal, a warning in yellow. `text` is HTML already.
export const printed = (text) => text
  .replace(/\bFAIL\b|error\[[\w-]+\]/g, '<b>$&</b>')
  .replace(/\bPASS\b/, '<b class="pass">$&</b>')
  .replace(/warning\[[\w-]+\]/g, '<b class="warns">$&</b>');

// A line too long for its panel goes on deeper than its own indent, and the styles know four depths.
export const depth = (row) => Math.min(8, 2 * Math.floor(/^ */.exec(row)[0].length / 2));
