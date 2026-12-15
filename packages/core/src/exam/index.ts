import { buildConstructQuestions } from './constructs';
import { getExamLevel, getLevelIdsInScope } from '../exams';
import { shuffleWith } from '../utils/random';
import type { ExamLevel, ExamSection } from '../types/exam';
import type { GrammarPoint } from '../grammar';
import type { LexicalEntry } from '../types/card';
import type { LanguageCode } from '../types/language';

/**
 * A mock paper, in the exam's own shape.
 *
 * What this is not: a past paper. Real HSK, JLPT and TOPIK papers are
 * copyrighted exam materials and are not reproduced here, in whole or in
 * fragments. What the published standards *do* give, and what the app already
 * stores, is the shape — which sections a level has, how they are weighted,
 * what the total is and what the pass mark is. That shape is public, and a
 * paper built to it from the learner's own syllabus is the useful part
 * anyway: sitting one tells you whether you can work at that speed, under
 * that weighting, on the vocabulary you have actually been studying.
 *
 * ## Why this is worth more than a long review session
 *
 * The review queue asks what is due. A paper asks everything, at once, with a
 * clock running and no second attempt — which is the condition the exam is
 * actually sat under and the one the spaced-repetition loop never recreates.
 * People who know five thousand words still fail on timing, and nothing in
 * this app told them that until now.
 *
 * ## Scored honestly
 *
 * Only what can be marked is marked. HSK 3.0 examines speaking from level 1,
 * and nothing here can score a spoken answer — so the speaking section is
 * presented, prompted, and left unscored with that said plainly, rather than
 * quietly dropped (which would flatter the result) or guessed at (which would
 * invent one).
 */

export type ExamQuestionKind =
  /** Hear the word, choose what it means. */
  | 'listening'
  /** Read the word, choose what it means. */
  | 'meaning'
  /** A sentence with a gap, choose the word that fills it. */
  | 'gap'
  /** Say the prompt aloud. Not marked. */
  | 'speaking';

export interface ExamQuestion {
  id: string;
  sectionId: string;
  kind: ExamQuestionKind;
  /** What is shown. For a listening question this is also what is spoken. */
  prompt: string;
  /** Shown under the prompt where the script alone is not enough. */
  reading?: string;
  options: { id: string; label: string; correct: boolean }[];
  /** The entry this came from, so a result can link back to the word. */
  entryId?: string;
  /** The grammar point this came from, so a paper can report per construct. */
  pointId?: string;
  /** Whether an answer can be marked at all. */
  scored: boolean;
}

export interface MockExam {
  levelId: string;
  languageCode: LanguageCode;
  name: string;
  sections: { section: ExamSection; questions: ExamQuestion[] }[];
  /** Minutes allowed, from the published standard where it states one. */
  minutes: number;
  /** Marks available on the scored sections only. */
  scoredQuestions: number;
  /** The published pass mark, as a fraction of the total. */
  passFraction: number;
}

export interface BuildExamOptions {
  level: ExamLevel;
  languageCode: LanguageCode;
  /** The learner's words. Only those in the level's scope are used. */
  entries: LexicalEntry[];
  grammar?: GrammarPoint[];
  /** Questions per scored section. */
  perSection?: number;
  seed?: number;
}

const DEFAULT_PER_SECTION = 10;
/** Where a level publishes no duration, a minute a question is the usual pace. */
const MINUTES_PER_QUESTION = 1;

export function buildMockExam(options: BuildExamOptions): MockExam {
  const { level, languageCode, entries, grammar = [] } = options;
  const perSection = options.perSection ?? DEFAULT_PER_SECTION;
  const random = shuffleWith(options.seed ?? 1);

  const scope = new Set(getLevelIdsInScope(level.id));
  const pool = entries.filter(
    (entry) =>
      entry.languageCode === languageCode &&
      entry.levelIds.some((id) => scope.has(id)) &&
      entry.meanings.length > 0,
  );

  const sections = level.sections.map((section) => ({
    section,
    questions: questionsFor(section, pool, grammar, perSection, random, options.seed ?? 1),
  }));

  const scoredQuestions = sections
    .flatMap(({ questions }) => questions)
    .filter((question) => question.scored).length;

  const published = level.sections.reduce(
    (sum, section) => sum + (section.durationMinutes ?? 0),
    0,
  );

  return {
    levelId: level.id,
    languageCode,
    name: level.name,
    sections,
    minutes: published > 0 ? published : scoredQuestions * MINUTES_PER_QUESTION,
    scoredQuestions,
    passFraction:
      level.totalScore && level.passingScore ? level.passingScore / level.totalScore : 0.6,
  };
}

function questionsFor(
  section: ExamSection,
  pool: LexicalEntry[],
  grammar: GrammarPoint[],
  count: number,
  random: <T>(items: T[]) => T[],
  seed: number,
): ExamQuestion[] {
  if (section.skill === 'speaking') {
    /*
     * Presented, not marked.
     *
     * Dropping it would flatter the result — HSK 3.0 examines speaking from
     * level 1 and a paper without it is not that paper. Guessing a score
     * would invent one. So it is sat and left open.
     */
    return random(pool)
      .slice(0, Math.min(4, pool.length))
      .map((entry, index) => ({
        id: `${section.id}:${index}`,
        sectionId: section.id,
        kind: 'speaking' as const,
        prompt: entry.target,
        ...(entry.reading ? { reading: entry.reading } : {}),
        options: [],
        entryId: entry.id,
        scored: false,
      }));
  }

  /*
   * The reading section carries the grammar, where there is any.
   *
   * This argument had been accepted and ignored since the paper was written,
   * so a learner could sit a whole mock exam for a level whose standard
   * examines grammar and never be asked about a construct. Half the section,
   * so the paper still tests the vocabulary it is also meant to.
   */
  const constructs =
    section.skill === 'reading' && grammar.length > 0
      ? buildConstructQuestions({
          points: grammar,
          sectionId: section.id,
          count: Math.max(1, Math.floor(count / 2)),
          seed,
        })
      : [];

  const chosen = random(pool).slice(0, Math.max(0, Math.min(count - constructs.length, pool.length)));

  const vocabulary = chosen.map((entry, index) => {
    // A gap question needs a sentence to put a gap in, so the kind follows
    // what the entry actually has rather than being decided in advance.
    const example = section.skill === 'reading' ? entry.examples[0] : undefined;
    const kind: ExamQuestionKind =
      section.skill === 'listening' ? 'listening' : example ? 'gap' : 'meaning';

    const distractors = random(pool.filter((other) => other.id !== entry.id))
      .slice(0, 3)
      .map((other) => other.meanings[0] ?? other.target);

    const correct = kind === 'gap' ? entry.target : (entry.meanings[0] ?? entry.target);
    const wrong =
      kind === 'gap'
        ? random(pool.filter((other) => other.id !== entry.id))
            .slice(0, 3)
            .map((other) => other.target)
        : distractors;

    const options = random([
      { id: `${index}:c`, label: correct, correct: true },
      ...wrong.map((label, position) => ({ id: `${index}:${position}`, label, correct: false })),
    ]);

    return {
      id: `${section.id}:${index}`,
      sectionId: section.id,
      kind,
      prompt:
        kind === 'gap' && example
          ? example.target.replace(entry.target, '＿＿')
          : entry.target,
      ...(kind === 'listening' || kind === 'gap' ? {} : { reading: entry.reading }),
      options,
      entryId: entry.id,
      scored: true,
    };
  });

  // Renumbered together, so no two questions in a section share an id.
  return [...constructs, ...vocabulary].map((question, index) => ({
    ...question,
    id: `${section.id}:${index}`,
  }));
}

export interface ExamResult {
  correct: number;
  scored: number;
  fraction: number
  passed: boolean;
  /** Per section, for the part that is actually weak. */
  bySection: { sectionId: string; name: string; correct: number; scored: number }[];
  /** Entries answered wrong, so the result can send somebody back to them. */
  missed: string[];
}

/** Mark a paper. `answers` maps question id to the option id chosen. */
export function markExam(exam: MockExam, answers: Record<string, string>): ExamResult {
  let correct = 0;
  let scored = 0;
  const missed: string[] = [];

  const bySection = exam.sections.map(({ section, questions }) => {
    let sectionCorrect = 0;
    let sectionScored = 0;

    for (const question of questions) {
      if (!question.scored) continue;
      sectionScored += 1;
      scored += 1;

      const chosen = answers[question.id];
      const right = question.options.find((option) => option.correct)?.id;
      if (chosen && chosen === right) {
        sectionCorrect += 1;
        correct += 1;
      } else if (question.entryId) {
        // Unanswered counts as missed. On a timed paper, running out of time
        // is a wrong answer, and a result that forgave it would not be the
        // thing this exists to measure.
        missed.push(question.entryId);
      }
    }

    return { sectionId: section.id, name: section.name, correct: sectionCorrect, scored: sectionScored };
  });

  const fraction = scored === 0 ? 0 : correct / scored;

  return {
    correct,
    scored,
    fraction,
    passed: fraction >= exam.passFraction,
    bySection,
    missed,
  };
}

/** Whether a level has enough vocabulary behind it to sit a paper at all. */
export function canSitExam(entries: LexicalEntry[], levelId: string, code: LanguageCode): boolean {
  const scope = new Set(getLevelIdsInScope(levelId));
  const inScope = entries.filter(
    (entry) => entry.languageCode === code && entry.levelIds.some((id) => scope.has(id)),
  );
  // Four options a question, so fewer than this and the distractors repeat.
  return inScope.length >= 20;
}

export { getExamLevel };
