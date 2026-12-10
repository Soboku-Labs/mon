/**
 * How much of the exam's vocabulary do I know, and which words don't I?
 *
 * The app could answer a lot of questions and not that one. The deck screen
 * lists what you are studying; progress reports retention per skill and a
 * streak. Neither tells somebody sitting HSK 4 how many of its words they
 * have — the question they have every day, and the one a paper word list
 * answers in a glance.
 *
 * What is asserted here is mostly arithmetic that has to agree with itself in
 * front of the learner: the headline, the per-level rows and the filter chips
 * are three views of one count, and a screen where they disagree is worse than
 * no screen. Plus the two things it is actually for — filtering to the words
 * you know, and finding one word.
 *
 * Usage — needs a server with vocabulary and a web build pointed at it:
 *
 *   PORT=4311 DATA_DIR=memory npm run server &
 *   VITE_API_URL=http://127.0.0.1:4311 npm run web:vite:build
 *   npm run preview --workspace @language-srs/web -- --port 4310 &
 *   npm run e2e:vocabulary
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4310';

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const problems = [];
const failures = [];

function check(what, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures.push(`${what}: expected ${expected}, got ${actual}`);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}: ${actual}`);
}

const page = await browser.newContext().then((c) => c.newPage());
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('409')) problems.push(`console: ${m.text()}`);
});

// The demo has a fortnight of real reviews behind it, so the counts here are
// produced by the scheduler rather than written down.
await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.locator('.testcreds').click();
await page.locator('form .button').first().click();
await page.waitForTimeout(6000);

// A level or two deep, so the per-level grouping is doing something.
await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'HSK 2', exact: true }).click();
await page.waitForTimeout(6000);

await page.goto(`${BASE}/vocabulary`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

const number = (text) => Number((text.match(/[\d,]+/)?.[0] ?? '0').replace(/,/g, ''));

console.log('the syllabus is here, level by level');
const headline = await page.locator('.vocab__count').innerText();
const memorised = number(headline);
const held = number(headline.split('of')[1] ?? '0');
console.log(`  headline: ${headline.replace(/\n/g, ' ')}`);
check('more than one level in scope', (await page.locator('.level').count()) > 1, true);
check('the syllabus is real, not the starter deck', held > 1000, true);

console.log('\nthe three views of the count agree');
// Per-level rows must sum to the headline. They are computed separately and a
// screen whose own numbers disagree is worse than no screen.
const perLevel = await page.locator('.level__count').allInnerTexts();
const levelMemorised = perLevel.reduce((sum, text) => sum + number(text), 0);
const levelHeld = perLevel.reduce((sum, text) => sum + number(text.split('/')[1] ?? '0'), 0);
console.log(`  levels: ${JSON.stringify(perLevel.map((t) => t.replace(/\n/g, '')))}`);
check('levels sum to the headline memorised', levelMemorised, memorised);
check('levels sum to the headline total', levelHeld, held);

// And the filter chips are the same counts again, under the learner's names.
const chips = await page.locator('.choice').allInnerTexts();
const chipTotal = chips
  .filter((t) => /Memorised|Getting there|Learning|Keeps slipping|Not met yet/.test(t))
  .reduce((sum, t) => sum + number(t.replace(/[^\d,]+/g, ' ').trim()), 0);
console.log(`  chips: ${JSON.stringify(chips.slice(0, 5))}`);
check('the chips sum to the same total', chipTotal, held);

console.log('\nfiltering to the words I have memorised');
await page.getByRole('button', { name: /^Memorised/ }).click();
await page.waitForTimeout(900);
const shown = await page.locator('.word').count();
const bands = await page.locator('.word__band').allInnerTexts();
console.log(`  ${shown} rows shown`);
check('it shows the memorised ones', shown, memorised);
check('and nothing else', bands.every((b) => b.startsWith('Memorised')), true);

console.log('\nfinding one word');
await page.getByRole('button', { name: /^Memorised/ }).click();
await page.waitForTimeout(400);
await page.locator('input[type="search"]').fill('hospital');
await page.waitForTimeout(900);
const meanings = await page.locator('.word__meaning').allInnerTexts();
console.log(`  matches: ${JSON.stringify(meanings.slice(0, 3))}`);
check('a meaning finds its word', meanings.some((m) => /hospital/i.test(m)), true);

await page.locator('input[type="search"]').fill('医院');
await page.waitForTimeout(900);
check('and so does the word itself', (await page.locator('.word').count()) > 0, true);

console.log('\nand the dashboard tile says the same thing');
await page.goto(`${BASE}/home`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1800);
const tile = await page
  .locator('.mode', { has: page.locator('text=Vocabulary') })
  .first()
  .innerText()
  .catch(() => '');
console.log(`  tile: ${tile.replace(/\n/g, ' ')}`);
check('the tile agrees with the screen', number(tile.split('\n').pop() ?? ''), memorised);

await browser.close();

if (problems.length) {
  console.log('\nbrowser problems:');
  for (const p of problems) console.log(`  ${p}`);
}
if (failures.length || problems.length) {
  console.log(`\n${failures.length} failed, ${problems.length} browser problems`);
  process.exit(1);
}
console.log('\nall good');
