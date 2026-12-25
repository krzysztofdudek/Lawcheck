// Run: node site/landing/date.mjs. Writes the date of today into words.json when the words of the page are not the ones that file was written for.
import { writeFileSync } from 'node:fs';
import { index } from './build.mjs';
import { DATED, dated, hashOf, wordsOf } from './words.mjs';

const words = hashOf(wordsOf(index()));
if (dated().words === words) console.log(`words.json holds these words since ${dated().date}`);
else {
  const date = new Date().toISOString().slice(0, 10);
  writeFileSync(DATED, `${JSON.stringify({ words, date }, null, 2)}\n`);
  console.log(`words.json now says ${date}`);
}
