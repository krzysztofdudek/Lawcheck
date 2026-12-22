export const MiB = 1024 * 1024;

// A character is a code point, as a reader counts one, so a pair of UTF-16 code units counts once.
export function points(text: string): number {
  let count = text.length;
  for (let i = 1; i < text.length; i++) {
    const low = text.charCodeAt(i);
    if (low >= 0xdc00 && low <= 0xdfff) {
      const high = text.charCodeAt(i - 1);
      if (high >= 0xd800 && high <= 0xdbff) count--;
    }
  }
  return count;
}

export function mib(bytes: number): string {
  return bytes < MiB ? `${bytes / 1024} KiB` : `${bytes / MiB} MiB`;
}

export function count(value: number): string {
  return value.toLocaleString('en-US');
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// Fifteen significant digits, so 0.1 + 0.2 prints as 0.3, in digits alone, with no exponent and no grouping.
const AMOUNT = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 15 });

export function withAmount(message: string, amount: number | undefined): string {
  // Adding zero turns -0 into 0.
  return amount === undefined ? message : message.replaceAll('{amount}', AMOUNT.format(amount + 0));
}
