import { findExamLevel, findExamTrack } from '../exams';
import { getLanguageProfile } from '../types/language';
import type { LanguageCode } from '../types/language';
import type { GrammarExample, GrammarPoint } from './index';

/**
 * The grammar nobody wrote.
 *
 * Twenty-six points exist across four languages, and every one of them is at
 * the lowest level of its track: HSK 2 has one, HSK 3 through 7-9 have none,
 * JLPT N4 upward has none, TOPIK 2 upward has none. So the app teaches a
 * learner the grammar of their first month and then, for the remaining years,
 * teaches them vocabulary and nothing else.
 *
 * That is not an oversight anybody could fix by trying harder. Writing the
 * grammar of six HSK levels, four times over, is a book per language.
 *
 * ## Why this is more dangerous than etymology, and what follows from it
 *
 * A wrong etymology is a bad story. A wrong grammar point is sentences the
 * learner will *produce*, confidently, for years — and they will have drilled
 * it, because every point here feeds the exercise machinery. So this is
 * grounded harder than anything else in the app:
 *
 * - The level's real vocabulary goes into the prompt, so the examples are
 *   built from words the learner actually has rather than whatever the model
 *   reached for.
 * - Every example must contain the form it is demonstrating. Checked after
 *   parsing, not asked for and hoped: an example that does not contain the
 *   form is silently dropped, and a point with none left is dropped entirely.
 * - The pitfall is required. It is the half drilling cannot teach, and a point
 *   without one is usually a point the model had nothing real to say about.
 *
 * ## Blocks of labelled lines, not JSON
 *
 * Same reasoning as the origins module and more load-bearing here, because
 * this is a list rather than one record: a single malformed block is dropped
 * and the rest of the level survives, where one stray brace in a JSON array
 * loses everything.
 */

/** A point that came from a model rather than from the repository. */
export interface GeneratedGrammarPoint extends GrammarPoint {
  /** Always true. The screens show provenance, and a type that admits the
   *  difference is harder to lose track of than a flag on a config object. */
  generated: true;
  model: string;
}

/** Separates one point from the next. */
const BLOCK = /\n\s*-{3,}\s*\n/;

const FIELDS = [
  'FORM',
  'TITLE',
  'SUMMARY',
  'PATTERN',
  'EXPLANATION',
  'PITFALL',
] as const;

export interface GrammarRequestOptions {
  languageCode: LanguageCode;
  levelId: string;
  /** Words at this level, most frequent first, to build examples from. */
  vocabulary: { target: string; reading: string; meanings: string[] }[];
  /** Forms already covered, so a level does not repeat what the learner has. */
  covered?: string[];
  /** How many points to ask for. */
  count: number;
}

export function buildGrammarRequest(options: GrammarRequestOptions): {
  system: string;
  user: string;
} {
  const language = getLanguageProfile(options.languageCode);
  const level = findExamLevel(options.levelId);
  const track = findExamTrack(options.levelId);

  const system = [
    `You write grammar notes for learners of ${language.name} working towards ${track ? track.name : 'an exam'}.`,
    level ? `These are for ${level.name}: ${level.description}` : '',
    '',
    `Give exactly ${options.count} grammar points that a learner at this level genuinely needs, in the order they should meet them.`,
    'Separate each point with a line containing only ---',
    '',
    'Each point is these labelled lines, in this order:',
    '',
    'FORM: the particle, word or ending itself, as it is written. Just the form.',
    'TITLE: a short name for the point, in English.',
    'SUMMARY: one line. What it does, in the fewest words that are still true.',
    'PATTERN: the shape, like "A 是 B" or "V-고 싶다".',
    'EXPLANATION: two to four sentences. What it does and when to reach for it.',
    'EXAMPLE: sentence | reading | English translation',
    'PITFALL: the mistake learners reliably make with this. Required.',
    '',
    'Give three EXAMPLE lines per point, each on its own line.',
    '',
    'Hard rules:',
    '- Every example sentence MUST contain the FORM exactly as written. An example that does not demonstrate the form is worse than no example and will be discarded.',
    '- Build examples from the vocabulary list given below wherever you can. A learner at this level should be able to read every example without a dictionary.',
    '- Only standard, attested grammar actually taught at this level. Do not invent a pattern, do not describe a regional usage as though it were standard, and do not pad the list to reach the count — fewer correct points is better.',
    '- No romanisation in the sentence itself; the reading goes in the second column.',
    '- Do not state what the exam covers or how many words a level has.',
    '- No preamble and no closing remarks. Begin with "FORM:".',
    options.covered?.length
      ? `\nAlready covered, do not repeat: ${options.covered.join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  /*
   * The level's own words, which is what makes the examples usable.
   *
   * Without this the model writes correct sentences out of whatever
   * vocabulary it likes, and a learner three hundred words into HSK 3 meets
   * an example with four words they have never seen — which teaches the
   * grammar and costs them the sentence.
   */
  const words = options.vocabulary
    .slice(0, 120)
    .map((word) => `${word.target} (${word.reading}) ${word.meanings[0] ?? ''}`.trim())
    .join('\n');

  return {
    system,
    user: `Vocabulary available at this level:\n${words}`,
  };
}

/**
 * Read back whatever came out, keeping only what is usable.
 *
 * Every rejection here is silent on purpose: a level with four good points
 * and one dropped is a good level, and surfacing "the model produced a
 * malformed block" to a learner would be the app complaining about its own
 * plumbing.
 */
export function parseGrammarPoints(
  raw: string,
  options: { languageCode: LanguageCode; levelId: string; model: string },
): GeneratedGrammarPoint[] {
  const points: GeneratedGrammarPoint[] = [];
  const seen = new Set<string>();

  for (const block of raw.split(BLOCK)) {
    const point = parseBlock(block, options);
    if (!point) continue;
    // A model asked for five points sometimes gives the same one twice.
    if (seen.has(point.form)) continue;
    seen.add(point.form);
    points.push(point);
  }

  return points;
}

function parseBlock(
  block: string,
  options: { languageCode: LanguageCode; levelId: string; model: string },
): GeneratedGrammarPoint | undefined {
  const text = block.trim();
  if (!text) return undefined;

  const field = (name: (typeof FIELDS)[number]): string | undefined => {
    const pattern = new RegExp(
      `(?:^|\\n)\\s*[*_#\\s]*${name}\\s*[:：]\\s*(.*?)\\s*(?=\\n\\s*[*_#\\s]*(?:${[...FIELDS, 'EXAMPLE'].join('|')})\\s*[:：]|$)`,
      'is',
    );
    const value = pattern.exec(text)?.[1]?.trim();
    return value ? tidy(value) : undefined;
  };

  const form = field('FORM');
  const pattern = field('PATTERN');
  const explanation = field('EXPLANATION');
  const pitfall = field('PITFALL');

  /*
   * A point without a form, a pattern or a pitfall is not a point.
   *
   * The pitfall in particular: it is the field a model fills with something
   * real when it knows the point, and leaves out when it is padding to reach
   * the count it was asked for.
   */
  if (!form || !pattern || !explanation || !pitfall) return undefined;

  const examples = [...text.matchAll(/(?:^|\n)\s*[*_#\s]*EXAMPLE\s*[:：]\s*(.+)/gi)]
    .map((match) => toExample(match[1]!))
    .filter((example): example is GrammarExample => example !== undefined)
    // The rule the exercise machinery depends on: an example that does not
    // contain the form cannot become a fill-the-blank, and does not teach the
    // point either.
    .filter((example) => example.target.includes(form));

  if (examples.length === 0) return undefined;

  return {
    id: `${options.languageCode}-gen-${slug(form)}`,
    languageCode: options.languageCode,
    levelId: options.levelId,
    form,
    title: field('TITLE') ?? form,
    summary: field('SUMMARY') ?? '',
    pattern,
    explanation,
    examples,
    pitfall,
    generated: true,
    model: options.model,
  };
}

/** `sentence | reading | translation`, tolerating a missing reading. */
function toExample(line: string): GrammarExample | undefined {
  const parts = tidy(line)
    .split('|')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (parts.length < 2) return undefined;
  const [target, second, third] = parts;
  if (!target) return undefined;

  return third
    ? { target, reading: second ?? '', gloss: third }
    : // Two columns means the reading was left out, not the translation: a
      // translation is the one a learner cannot do without.
      { target, reading: '', gloss: second ?? '' };
}

function tidy(value: string): string {
  return value.replace(/\*\*/g, '').replace(/^[ \t]*[-*•]\s+/gm, '').trim();
}

/** A stable id fragment from a form that may be any script. */
function slug(form: string): string {
  const ascii = form.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (ascii) return ascii;

  // Non-Latin forms get their code points, which is ugly and stable — and
  // these ids end up in storage, so stable matters more than pretty.
  return [...form]
    .map((character) => character.codePointAt(0)!.toString(16))
    .join('-');
}
