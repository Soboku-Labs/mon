/**
 * The teacher, answerable — and invisible where there is nobody to answer.
 *
 * Two states matter and the second is the one that gets forgotten. A server
 * with no API key is not a broken server: it is the server this app was built
 * against for its whole life, and it is what anybody self-hosting will have on
 * day one. So the first half of this file asserts an absence — that nothing on
 * any screen offers to answer a question that cannot be answered. Offering it
 * and then failing is worse than never offering.
 *
 * The second half stubs the server's reply at the network boundary. That is
 * not the model being tested — no test here can tell you whether Lín Mò gives
 * good grammatical advice — it is everything between the learner pressing a
 * suggestion and words appearing on screen, which is the part that can break
 * silently.
 *
 * Usage — needs a server with NO key, and a web build pointed at it:
 *
 *   PORT=4311 DATA_DIR=memory npm run server &
 *   VITE_API_URL=http://127.0.0.1:4311 npm run web:vite:build
 *   npm run preview --workspace @language-srs/web -- --port 4310 &
 *   npm run e2e:tutor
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

async function device(label, { tutor, none } = {}) {
  const page = await browser.newContext().then((c) => c.newPage());
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('409')) {
      problems.push(`[${label}] console: ${m.text()}`);
    }
  });

  /*
   * The absence half stubs the availability answer rather than needing a
   * server that happens to have no model configured.
   *
   * It used to require exactly that, which meant this suite and the grammar
   * one could not run against the same build — and the failure, when it was
   * pointed at the wrong server, read as four features being broken rather
   * than as the suite being run wrong.
   */
  if (none) {
    await page.route(`${API}/ai`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ teacher: false, origins: false, grammar: false }),
      }),
    );
  }

  if (tutor) {
    // Only the model's side of the boundary is stubbed. Everything the browser
    // does — the availability check, the request body, rendering the answer —
    // is the real code path.
    await page.route(`${API}/ai`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ teacher: true, origins: true, grammar: true }),
      }),
    );
    await page.route(`${API}/origins`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          entryId: 'x',
          languageCode: 'zh',
          structure: '医 (yī) "to heal" plus 院 (yuàn) "institution".',
          why: 'An institution for healing.',
          history: 'A 19th-century coinage.',
          generatedAt: '2026-01-01T00:00:00.000Z',
          model: 'a stub',
        }),
      }),
    );
    await page.route(`${API}/tutor/ask`, async (route) => {
      tutor.sent.push(JSON.parse(route.request().postData() ?? '{}'));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          answer: tutor.answer,
          teacherId: 'teacher-zh',
          suggested: ['Explain this more simply'],
        }),
      });
    });
  }

  return page;
}

/** The demo: opens everything, holds no token, counts against no account. */
async function useDemo(page) {
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.locator('.testcreds').click();
  await page.locator('form .button').first().click();
  await page.waitForTimeout(6000);
}

/** A real account, which is what asking a question requires. */
async function register(page) {
  await page.goto(`${BASE}/sign-in?new=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.locator('input[name="displayName"]').fill('Vish');
  await page.locator('input[name="email"]').fill(`tutor-${Date.now()}@example.com`);
  await page.locator('input[name="password"]').fill('a-long-enough-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForTimeout(6000);
}

/** Open the first word in the deck, which is where the teacher lives. */
async function openAWord(page, index = 0) {
  await page.goto(`${BASE}/words`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.locator('.deck__row, .deck button').nth(index).click();
  await page.waitForTimeout(1500);
}

// --------------------------------------------- a server with nobody behind it

console.log('no key: nothing offers to answer');
const plain = await device('plain', { none: true });
await useDemo(plain);

// Asserted against what the app was told, not against what this particular
// server happens to be configured with.
const ai = await plain.evaluate(async (api) => (await fetch(`${api}/ai`)).json(), API);
check('told there is no teacher', ai.teacher, false);
check('nor anything to explain words', ai.origins, false);
check('nor anything to write grammar', ai.grammar, false);

for (const path of ['/words', '/review', '/learn']) {
  await plain.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  await plain.waitForTimeout(1500);
  check(`nothing offered on ${path}`, await plain.locator('.offer, .ask, .origin').count(), 0);
}

// The word page is the other place it lives.
await openAWord(plain);
// Both live here, and both must be absent. The word page offered "Where does
// 你好 come from?" against a server with no model, and pressing it 404'd.
check('nothing offered on a word page', await plain.locator('.offer, .ask, .origin').count(), 0);

// ------------------------------------------------------- with one behind it

console.log('\nwith a teacher: ask about the word in front of you');
const ANSWER = '是 links two nouns; 很 goes with adjectives. 我是学生 (wǒ shì xuéshēng) — I am a student.';
const tutor = { answer: ANSWER, sent: [] };
const taught = await device('taught', { tutor });
await register(taught);
await openAWord(taught);

check('the offer is there', await taught.locator('.offer--teacher').count(), 1);
const offer = await taught.locator('.offer--teacher').innerText();
console.log(`  offer reads: ${offer}`);
check('and it names the teacher', /lǎoshī|선생님|sensei|thầy|cô/i.test(offer), true);

await taught.locator('.offer--teacher').click();
await taught.waitForTimeout(500);
const suggestions = await taught.locator('.ask__suggestion').allInnerTexts();
console.log(`  suggestions: ${JSON.stringify(suggestions)}`);
check('questions are offered as taps', suggestions.length > 0, true);

await taught.locator('.ask__suggestion').first().click();
await taught.waitForTimeout(1500);

check('the answer is shown', (await taught.locator('.ask__answer').innerText()).includes('很'), true);

console.log('\nwhat the server was actually sent');
const sent = tutor.sent[0];
console.log(`  ${JSON.stringify(sent).slice(0, 220)}`);
check('a question travelled', typeof sent?.question, 'string');
check('with the language', sent?.context?.languageCode, 'zh');
check('and the word on screen', typeof sent?.context?.word?.target, 'string');

console.log('\na new word is a new question');
await openAWord(taught, 1);
// The previous answer must not sit under a different word, reading as though
// it were about that one.
check('the old answer is gone', await taught.locator('.ask__answer').count(), 0);

// ------------------------------------------------- the demo, which cannot ask

/*
 * The demo opens every account-only feature so somebody can see what an
 * account is for before handing over an email. It cannot ask a question —
 * each one is a real request to a model and the rate limit is counted per
 * account — so what it must do is say that, not fail at it, and not hide the
 * feature so completely that nobody learns it exists.
 */
console.log('\nthe demo is told, not failed');
// Counted before, compared after. Asserting an absolute total meant the number
// had to be kept in step with every ask made earlier in this file, which is a
// test that fails when the test above it changes rather than when the app does.
const askedBefore = tutor.sent.length;
const looking = await device('looking', { tutor });
await useDemo(looking);
await openAWord(looking);

check('the offer is still visible', await looking.locator('.offer--teacher').count(), 1);
await looking.locator('.offer--teacher').click();
await looking.waitForTimeout(500);
check('no question is offered', await looking.locator('.ask__suggestion').count(), 1);
const explanation = await looking.locator('.ask__answer').innerText();
console.log(`  it says: ${explanation.slice(0, 90)}…`);
check('it explains and offers the fix', /free account/i.test(explanation), true);
check('and asked the model nothing', tutor.sent.length - askedBefore, 0);

// -------------------------------------------------- where the word came from

console.log('\nwhere a word comes from');
await openAWord(taught);
await taught.getByRole('button', { name: /Where does/ }).click();
await taught.waitForTimeout(1500);

const labels = await taught.locator('.origin__label').allInnerTexts();
console.log(`  sections: ${JSON.stringify(labels)}`);
check('it is broken into structure, why and history', labels.length, 3);
check(
  'and says who wrote it',
  (await taught.locator('.origin').innerText()).includes('language model'),
  true,
);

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
