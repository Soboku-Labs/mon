/**
 * The exam's real words arrive, and the deck stops lying about the syllabus.
 *
 * The server has served the published word lists since they were taken out of
 * the bundle. The app never asked. So a learner who chose HSK 1 got a starter
 * deck of 27 hand-written words and a settings screen explaining, correctly,
 * that 473 of the exam's words were missing — with a file picker as the remedy.
 *
 * This asserts the wire is connected: choose a level, and the level's words are
 * in the deck. And that scope is cumulative, because the paper is — HSK 3 means
 * levels 1 to 3, not level 3 on its own.
 *
 * Usage — needs a server with vocabulary and a web build pointed at it:
 *
 *   PORT=4311 DATA_DIR=memory npm run server &
 *   VITE_API_URL=http://127.0.0.1:4311 npm run web:vite:build
 *   npm run preview --workspace @language-srs/web -- --port 4310 &
 *   npm run e2e:syllabus
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4310';
const API = process.argv[3] ?? 'http://127.0.0.1:4311';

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

/*
 * Read the *signed-in account's* slice of storage, not the raw key.
 *
 * Every account gets its own prefix — `acct:demo:srs:v1:entries` for the demo —
 * and a browser that was used before signing in still holds the unprefixed
 * device profile's keys next to it. An earlier version of this file read the
 * bare key and reported the app had fetched one level when it had fetched
 * three: it was reading a different account. The app was right both times.
 */
const slice = (page, key) =>
  page.evaluate((suffix) => {
    const raw = localStorage.getItem('srs:v1:account');
    const id = raw ? JSON.parse(raw).id : undefined;
    const prefix = id ? `acct:${id}:` : '';
    return localStorage.getItem(`${prefix}srs:v1:${suffix}`);
  }, key);

/** How many words the engine holds, in the account that is signed in. */
const wordCount = async (page) => {
  const raw = (await slice(page, 'entries')) ?? '[]';
  try {
    return JSON.parse(raw).length;
  } catch {
    return -1;
  }
};

/** Which levels the app believes it has fetched, for that same account. */
const heldLevels = async (page) => {
  const raw = await slice(page, 'syllabus');
  return raw ? JSON.parse(raw).levelIds.sort() : [];
};

// The demo opens everything without an account, which is the quickest way to a
// signed-in-ish app; the vocabulary endpoints need no token either way.
await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.locator('.testcreds').click();
await page.locator('form .button').first().click();
await page.waitForTimeout(5000);

console.log('the syllabus arrives for the chosen level');
await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(4000);

const atLevelOne = await wordCount(page);
console.log(`  words held at HSK 1: ${atLevelOne}`);
check('HSK 1 brings in its 500 words', atLevelOne >= 500, true);
check('and only its own level', (await heldLevels(page)).join(','), 'hsk3-1');

// What the settings screen says about the deck, which was the visible symptom.
const inDeck = await page
  .locator('.detail', { has: page.locator('.detail__label', { hasText: 'In your deck' }) })
  .first()
  .innerText()
  .catch(() => '');
console.log(`  settings says: ${inDeck.replace(/\n/g, ' ')}`);
check('no longer a 27-word deck', /\b(5\d\d|[1-9]\d{3,})\b/.test(inDeck), true);

console.log('\nscope is cumulative, because the paper is');
await page.getByRole('button', { name: 'HSK 3', exact: true }).click();
await page.waitForTimeout(6000);

const atLevelThree = await wordCount(page);
console.log(`  words held at HSK 3: ${atLevelThree}`);
check('three levels in scope', (await heldLevels(page)).join(','), 'hsk3-1,hsk3-2,hsk3-3');
check('and roughly three levels of words', atLevelThree >= 1500, true);

console.log('\nand it is not fetched twice');
const requests = [];
page.on('request', (r) => {
  if (r.url().includes('/vocabulary')) requests.push(r.url().replace(API, ''));
});
await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
await page.waitForTimeout(3500);
const fetched = requests.filter((u) => u.includes('vocabulary-levels'));
console.log(`  vocabulary requests on reload: ${JSON.stringify(requests)}`);
check('nothing re-downloaded', fetched.length, 0);
check('the words are still there', await wordCount(page), atLevelThree);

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
