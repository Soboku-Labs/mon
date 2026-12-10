/**
 * Tones, achievements and a timed paper.
 *
 * Three things that are deliberately *not* generated. Tones are the part of
 * Mandarin somebody gets permanently wrong if taught wrong once, achievements
 * are claims about a learner, and an exam result is a claim about whether
 * they would pass — none of which should rest on a model's say-so. All three
 * are computed from the deck, so what is asserted here is arithmetic.
 *
 *   npm run e2e:drills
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

const page = await browser.newContext({ viewport: { width: 1280, height: 1000 } }).then((c) => c.newPage());
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('409')) problems.push(`console: ${m.text()}`);
});

await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.locator('.testcreds').click();
await page.locator('form .button').first().click();
await page.waitForTimeout(7000);

console.log('tones, from the deck rather than from anybody');
await page.goto(`${BASE}/tones`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2000);

check('the tone inventory is shown', await page.locator('.tonebar__tone').count(), 5);
const pairs = await page.locator('.pair').count();
console.log(`  minimal pair sets: ${pairs}`);
check('real contrasts were found in the deck', pairs > 5, true);

// Every member of a set must share the syllable and differ in tone — the
// whole claim the screen makes.
const first = page.locator('.pair').first();
const readings = await first.locator('.pair__reading').allInnerTexts();
const stripped = readings.map((r) => r.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase());
console.log(`  first set: ${JSON.stringify(readings)}`);
check('they are the same syllable', new Set(stripped).size, 1);
check('with different tones', new Set(readings).size, readings.length);

const sandhi = await page.locator('.sandhi').count();
console.log(`  words said differently than written: ${sandhi}`);
check('sandhi is surfaced at all', sandhi > 0, true);
const shift = await page.locator('.sandhi').first().innerText();
check('with the rule said out loud', /third|不|一/i.test(shift), true);

console.log('\nachievements, about recall and never about turning up');
await page.goto(`${BASE}/achievements`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

const awards = await page.locator('.award').count();
check('there are rows', awards > 0, true);
const text = (await page.locator('.screen').innerText()).toLowerCase();
check('no streak badge anywhere', /streak|day in a row|consecutive|logged in/.test(text), false);
check('and it says what it measures', text.includes('recall'), true);

console.log('\na timed paper in the exam’s shape');
await page.goto(`${BASE}/exam`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const intro = await page.locator('.screen').innerText();
// It must never let somebody believe they are sitting the real thing.
check('it says it is not a past paper', /not a past paper/i.test(intro), true);

await page.getByRole('button', { name: 'Begin' }).click();
await page.waitForTimeout(1500);

const clock = await page.locator('.exam__clock').innerText();
console.log(`  clock starts at ${clock}`);
check('the clock is running', /^\d+:\d\d$/.test(clock), true);

const sections = await page.locator('.section__title').allInnerTexts();
console.log(`  sections: ${JSON.stringify(sections)}`);
check('it has the published sections', sections.length >= 2, true);

// A listening question must not show the word, or it is a reading question.
const listening = page.locator('.exam__q').first();
check('listening hides the word', await listening.locator('.exam__text').count(), 0);
check('and offers to play it', await listening.locator('.exam__play').count(), 1);

const options = page.locator('.exam__option');
for (let i = 0; i < 4; i += 1) await options.nth(i * 4).click();
await page.getByRole('button', { name: 'Hand it in' }).click();
await page.waitForTimeout(1200);

const result = await page.locator('.screen').innerText();
console.log(`  result: ${(await page.locator('.vocab__count').innerText()).replace(/\n/g, ' ')}`);
check('speaking is sat and not marked', /not marked/i.test(result), true);
// Unanswered is wrong: on the day, running out of time is a wrong answer.
check('unanswered counted against it', /not a pass/i.test(result), true);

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
