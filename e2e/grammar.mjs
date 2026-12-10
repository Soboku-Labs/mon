/**
 * Grammar for the levels nobody wrote.
 *
 * Every hand-written point in the repository sits at the bottom of its track:
 * HSK 2 has one, HSK 3 upward has none, JLPT N4 upward has none. The grammar
 * screen was built from those points, so it showed only the levels that had
 * any — a learner at HSK 3 opened it and saw HSK 1, with nothing to say the
 * rest existed.
 *
 * What is asserted here is the whole path: the levels in scope appear whether
 * or not anybody wrote for them; a level with none offers to have some
 * written; what comes back is added to the written points rather than
 * replacing them; and a generated point opens and practises like any other,
 * which is the payoff for making it a GrammarPoint rather than a new type.
 *
 * Needs a server with a model configured and a web build pointed at it:
 *
 *   node fake-or-real-model &
 *   PORT=4313 AI_BASE_URL=... AI_MODEL=... npm run server &
 *   VITE_API_URL=http://127.0.0.1:4313 npm run web:vite:build
 *   npm run preview --workspace @language-srs/web -- --port 4310 &
 *   npm run e2e:grammar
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

await page.goto(`${BASE}/sign-in?new=1`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.locator('input[name="displayName"]').fill('Vish');
await page.locator('input[name="email"]').fill(`grammar-${Date.now()}@example.com`);
await page.locator('input[name="password"]').fill('a-long-enough-password');
await page.getByRole('button', { name: 'Create account' }).click();
await page.waitForTimeout(7000);

// Three levels deep, so the scope contains levels nobody wrote for.
await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'HSK 3', exact: true }).click();
await page.waitForTimeout(6000);

console.log('the course is the levels in scope, not the levels somebody wrote for');
await page.goto(`${BASE}/learn`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

const levels = await page.locator('.syllabus .section__title').allInnerTexts();
console.log(`  levels: ${JSON.stringify(levels)}`);
check('all three in scope are shown', levels.length, 3);

const written = await page.locator('.point__form').allInnerTexts();
console.log(`  written points: ${JSON.stringify(written)}`);
check('and the top level has none of its own', written.includes('把'), false);

console.log('\nasking for the notes that were never written');
const offer = page.locator('.offer--grammar').last();
check('the offer is there', await offer.count(), 1);
console.log(`  it reads: ${await offer.innerText()}`);

await offer.click();
await page.waitForTimeout(6000);

const after = await page.locator('.point__form').allInnerTexts();
console.log(`  points now: ${JSON.stringify(after)}`);
check('new points arrived', after.length > written.length, true);
// Written points are never replaced: somebody chose those, and the exercise
// machinery was tuned against them.
check('and the written ones are untouched', written.every((f) => after.includes(f)), true);

console.log('\na generated point is a real point');
await page.locator('.point', { hasText: '把' }).first().click();
await page.waitForTimeout(1500);

const body = await page.locator('main, body').first().innerText();
check('it opens', body.includes('把'), true);
// Case-insensitive: the label is uppercased by CSS, so innerText gives
// "WATCH OUT". Matching the source spelling has caught this suite out once
// and another suite before it.
check('with a pitfall', /watch out/i.test(body), true);
check('and says a model wrote it', /language model/i.test(body), true);

// The payoff for making it a GrammarPoint rather than a new type.
// "Try it" before a point has been practised, "Practise this" after — the
// screen deliberately does not ask somebody to mark their own understanding.
const practise = page.getByRole('button', { name: /Try it|Practise this/i }).first();
if (await practise.count()) {
  await practise.click();
  await page.waitForTimeout(2500);
  const path = new URL(page.url()).pathname;
  console.log(`  practice landed on ${path}`);
  check('it practises like any other', path.startsWith('/practice/'), true);
  check('with exercises on screen', (await page.locator('button').count()) > 2, true);
} else {
  failures.push('no way to practise a generated point');
  console.log('  FAIL  no way to practise a generated point');
}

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
