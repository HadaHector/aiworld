// Draws story seeds: for each one, a street name from the saved list and a length.
// Usage: node story_ideas/draw.mjs [number of stories, default 1]
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';

const streets = readFileSync(new URL('./budapest-streets.txt', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .filter(Boolean);
const lengths = ['short (3-5 sentences)', 'middle (6-10 sentences)', 'long (11-15 sentences)'];
const count = Number(process.argv[2] ?? 1);

for (let i = 0; i < count; i++) {
  const street = streets.splice(randomInt(streets.length), 1)[0];
  console.log(`${street} | ${lengths[randomInt(lengths.length)]}`);
}
