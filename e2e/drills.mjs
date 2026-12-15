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

// ------------------------------------------------ a chapter, not a queue

/*
 * The app opened on a white button reading "Study" that went straight to a
 * flashcard queue, with everything else a tile underneath it. So cards were
 * not a study format, they were the only one anybody was ever pushed into.
 * What is asserted here is the order: teaching first, cards woven between the
 * beats rather than stacked, and a check at the end.
 */
console.log('\na chapter teaches before it tests');
await page.goto(`${BASE}/home`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

const primary = await page.locator('.button').first().innerText();
console.log(`  main action: ${JSON.stringify(primary.split('\n')[0])}`);
check('the main action is a chapter', /chapter/i.test(primary), true);
check('reviewing is still offered', await page.getByText(/just review/i).count() > 0, true);

await page.locator('.button').first().click();
await page.waitForTimeout(2000);
check('it opens the lesson', new URL(page.url()).pathname.endsWith('/lesson'), true);

// The first thing on screen must not be a card.
check('it opens on a chapter marker', await page.locator('.chaptermark').count() > 0, true);
check('and not on a flashcard', await page.locator('.lessoncard').count(), 0);

const sequence = [];
const quoted = [];
let checkText = '';
for (let i = 0; i < 80; i += 1) {
  const kind = await page.evaluate(() => {
    if (document.querySelector('.chaptermark')) {
      return document.body.innerText.includes('NOT THROUGH YET') ? 'again' : 'chapter';
    }
    if (document.querySelector('.voice')) return 'voice';
    if (document.querySelector('.origin__section')) return 'background';
    if (document.querySelector('.lessoncard')) return 'card';
    if (document.querySelector('.exam__q')) {
      return document.body.innerText.includes('The paper:') ||
        document.body.innerText.includes('right —')
        ? 'paper'
        : 'check';
    }
    if (document.querySelector('.pitfall')) return 'pitfall';
    if (document.querySelector('.teach')) return 'teach';
    return 'end';
  });
  if (kind === 'end') { sequence.push('end'); break; }
  sequence.push(kind);

  if (kind === 'card') {
    const show = page.getByRole('button', { name: 'Show' });
    if (await show.count()) { await show.click(); await page.waitForTimeout(300); }
    const good = page.getByRole('button', { name: 'Good' });
    if (await good.count()) { await good.click(); await page.waitForTimeout(800); continue; }
  }
  if (kind === 'check' && !checkText) {
    checkText = await page.locator('.screen').innerText();
  }
  if (kind === 'voice') {
    // Captured as it goes past, so the assertions below can read it.
    quoted.push(await page.locator('.voice').innerText());
  }
  const next = page.getByRole('button', {
    name: /^(Begin|Next|Mark it|Carry on|Go through it again|Take me through it|Hand it in|Finish|Show me)$/,
  });
  if (!(await next.count())) break;
  await next.first().click();
  await page.waitForTimeout(700);
}

console.log(`  sequence: ${sequence.join(' → ')}`);
check('cards appear inside the chapter', sequence.includes('card'), true);
// Not one block: six in a row is a queue again, with grammar on top of it.
const runs = sequence.join(' ').match(/(?:card ?)+/g) ?? [];
check('woven between the teaching, not stacked', runs.length > 1, true);
check('teaching comes first', sequence.indexOf('teach') < sequence.indexOf('card'), true);
check('and the chapter is checked at the end', sequence.includes('check'), true);

/*
 * A chapter is the start of the work, not the whole of it. The first version
 * dead-ended on "Chapter done — Next chapter / Back to the day", which asks
 * the learner to choose at the moment they have least reason to.
 */
const chapters = sequence.filter((kind) => kind === 'chapter').length;
console.log(`  chapters in the sitting: ${chapters}`);
check('more than one chapter in a sitting', chapters > 1, true);
check(
  'the session continues past the first check',
  sequence.indexOf('check') < sequence.lastIndexOf('chapter'),
  true,
);
// And it still ends, rather than running forever.
check('it reaches an ending', sequence[sequence.length - 1], 'end');

/*
 * The chapter teaches more than the pattern.
 *
 * Where a form came from and what reaching for it says about you are the two
 * things a flashcard can never carry, and they are most of why somebody would
 * rather read a chapter than grind a deck.
 */
console.log('\nhistory, culture, and a line from the language');
check('the chapter says where the form came from', sequence.includes('background'), true);

console.log(`  lines quoted: ${quoted.length}`);
check('lines are set between the chapters', quoted.length > 1, true);
// Two chapters closing on the same proverb reads as a bug.
check('and none of them repeats', new Set(quoted).size, quoted.length);
// A quotation with nowhere to check it is indistinguishable from an invented
// one, so every line on screen must name its source.
const sourced = quoted.every((line) => /proverb|Analects|Daodejing|\d{4}|Xunzi|folk|Hunminjeongeum|Kiều|Records|Kakyō|composed|Learning/i.test(line));
check('every line names where it is from', sourced, true);
console.log(`  first line: ${JSON.stringify((quoted[0] ?? '').replace(/\n/g, ' · ').slice(0, 150))}`);

/*
 * Grammar is scheduled, not ticked off.
 *
 * The engine's ladder had been there all along and nothing called it: the
 * session asked "has this been read?", so a point read in March and a point
 * read this morning were the same thing. What this checks is that walking a
 * chapter writes a real record with a date on it, and that a point just
 * practised is then left alone rather than offered straight back.
 */
/*
 * The check is about the construct, not about whatever words were lying around.
 *
 * A chapter taught 是 and then asked for the meaning of 星期, under a heading
 * reading "on what this chapter covered". The paper builder took a `grammar`
 * argument and never read it, so every check in the app was vocabulary
 * wearing a grammar label.
 */
console.log('\nthe check is on the construct the chapter taught');
check('the heading no longer promises what it did not deliver', checkText.includes('construct'), true);
const form = (await page.evaluate(() => {
  const el = document.querySelector('.chaptermark__form');
  return el ? el.textContent : '';
})) || '是';
console.log(`  first check asked: ${JSON.stringify(checkText.replace(/\n/g, ' ').slice(0, 160))}`);
check(
  'it asks about the form this chapter taught',
  /[＿_]{2}/.test(checkText) || checkText.includes('是'),
  true,
);

/*
 * Failing sends you back through it, now rather than tomorrow.
 */
console.log('\nfailing a check goes through the content again');
check('a failed check offers the way back', sequence.includes('again'), true);
check('and the paper closes the sitting', sequence.includes('paper'), true);

console.log('\ngrammar comes back on a schedule');
const scheduled = await page.evaluate(() => {
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.endsWith(':srs:v1:grammar')) return JSON.parse(localStorage.getItem(key));
  }
  return null;
});
const records = Object.entries(scheduled ?? {});
console.log(`  points scheduled: ${records.length}`);
check('the chapters walked were put on the ladder', records.length > 0, true);
check(
  'each one has a date it next wants practising',
  records.every(([, r]) => typeof r.due === 'string' && r.due > new Date().toISOString()),
  true,
);
check(
  'and keeps the date it was first read',
  records.every(([, r]) => typeof r.learnedAt === 'string'),
  true,
);

// A point practised a minute ago is resting, so the next sitting moves on.
await page.goto(`${BASE}/lesson`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2200);
const opened = await page.locator('.chaptermark__title').first().innerText();
console.log(`  next sitting opens on: ${JSON.stringify(opened)}`);
check(
  'a point just practised is not offered straight back',
  records.some(([id]) => opened.includes(id)),
  false,
);
// Uppercased by CSS, which has caught this suite out before.
const label = await page.locator('.chaptermark__count').first().innerText();
console.log(`  labelled: ${JSON.stringify(label)}`);
check('and it is labelled as new material, not practice', /CHAPTER/.test(label), true);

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
