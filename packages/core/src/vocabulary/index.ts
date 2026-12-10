import { findExamLevel, getCumulativeLevels } from '../exams';
import { summariseWord, type WordBand, type WordProgress } from '../stats/words';
import type { Card, LexicalEntry, Timestamp } from '../types/card';
import type { CardKind } from '../types/exam';
import { isDue } from '../utils/date';

/**
 * The syllabus, word by word, judged on vocabulary alone.
 *
 * The app schedules a word as several memories — recognise it, produce it,
 * hear it, get its tones right, write it by hand — and that is the right model
 * for teaching it. It is the wrong model for the question an exam candidate
 * actually asks, which is: *how many of HSK 4's words do I know, and which
 * ones don't I?*
 *
 * ## What this adds, and what it borrows
 *
 * How well a word is known is already settled in `stats/words`, down to the
 * twenty-one-day maturity threshold, and this does not get a second opinion on
 * it — two definitions of "known" in one app is how a progress bar and a
 * dashboard end up disagreeing in front of the learner. What is new here is
 * the *syllabus*: grouping the exam's words by the level that introduces them,
 * counting each one exactly once across overlapping lists, and measuring
 * against what the exam board actually publishes.
 *
 * ## Judged on recognition, deliberately
 *
 * `summariseWord` takes the weakest of a word's cards, which is right for the
 * deck — a word you can read but not say will trip you up, and the deck exists
 * to say so. It is wrong here. A learner who can read three thousand
 * characters and hand-write none of them knows three thousand words; the exam
 * boards agree, which is why reading and writing are separate papers. Folding
 * handwriting in would mark that learner as knowing nothing.
 *
 * So the same function is applied to one card kind. Somebody who wants to know
 * where their handwriting stands wants a handwriting view, and it would be
 * built the same way.
 */

/**
 * The card kind that answers "do I know this word".
 *
 * Recognition: the prompt shows the word and asks for the meaning. It is the
 * closest thing the app has to the question a vocabulary list asks.
 */
export const VOCABULARY_KIND: CardKind = 'recognition';

export interface SyllabusWord {
  entry: LexicalEntry;
  /** The level that introduces this word, which is where it is counted. */
  levelId: string;
  /** How well it is known, computed from the recognition card alone. */
  progress: WordProgress;
  /** Waiting for an answer now. Orthogonal to the band: a mature word comes due too. */
  due: boolean;
}

export interface LevelVocabulary {
  levelId: string;
  /** "HSK 3", for a heading. */
  shortName: string;
  name: string;
  words: SyllabusWord[];
  counts: Record<WordBand, number>;
  /**
   * New words at this level, not the published cumulative figure.
   *
   * HSK publishes totals — level 2 "covers 1,272 words", meaning levels 1 and
   * 2 together. Summing those across a scope counts the lower levels again and
   * again, and a progress bar ends up measuring against a syllabus several
   * times the real size.
   */
  officialTarget: number;
  /** Words the app actually holds for this level. */
  held: number;
}

export interface VocabularyProgress {
  levels: LevelVocabulary[];
  counts: Record<WordBand, number>;
  /** Known over held, 0-1 — the one number the screen leads with. */
  fraction: number;
  officialTarget: number;
  held: number;
}

const emptyCounts = (): Record<WordBand, number> => ({
  unseen: 0,
  learning: 0,
  young: 0,
  mature: 0,
  struggling: 0,
});

/**
 * Where one word stands, on vocabulary alone.
 *
 * A word with no recognition card reads as `unseen` rather than being dropped.
 * That is not papering over a gap: the engine generates cards for a window of
 * the syllabus and widens it as the learner advances, so most of a level
 * legitimately has no card yet. Those words are in the exam and have not been
 * met, which is what `unseen` means.
 */
export function syllabusWord(
  entry: LexicalEntry,
  cards: Card[],
  now: Timestamp,
  levelId = entry.levelIds[0] ?? '',
): SyllabusWord {
  const own = cards.filter((card) => card.entryId === entry.id && card.kind === VOCABULARY_KIND);
  const progress = summariseWord(entry.id, own, now);
  const card = own[0];

  return {
    entry,
    levelId,
    progress,
    due: Boolean(card) && !card!.suspended && card!.reps > 0 && isDue(card!.due, now),
  };
}

export interface VocabularyProgressOptions {
  entries: LexicalEntry[];
  cards: Card[];
  /** Target level; scope is this level and everything below, as the paper has it. */
  targetLevelId: string;
  now: Timestamp;
}

/**
 * The whole syllabus in scope, level by level.
 *
 * In the exam's own order, because that is how a learner thinks about the
 * thing they are working through — and because "HSK 1: 480 of 500" says
 * something that "2,140 of 3,500" does not.
 */
export function vocabularyProgress(options: VocabularyProgressOptions): VocabularyProgress {
  const { entries, cards, targetLevelId, now } = options;

  const byEntry = new Map<string, Card[]>();
  for (const card of cards) {
    if (card.kind !== VOCABULARY_KIND) continue;
    const held = byEntry.get(card.entryId);
    if (held) held.push(card);
    else byEntry.set(card.entryId, [card]);
  }

  const levels = getCumulativeLevels(targetLevelId);
  const totals = emptyCounts();
  let held = 0;
  let officialTarget = 0;

  const perLevel = levels.map((level) => {
    /*
     * A word belongs to the first level in scope that lists it.
     *
     * Entries carry every level they appear in and the lists overlap — the
     * same word is in HSK 2's list and HSK 3's. Counted under both, the totals
     * come out larger than the syllabus and the learner meets the same word
     * twice in one screen.
     */
    const words = entries
      .filter((entry) => firstLevelInScope(entry, levels) === level.id)
      .map((entry) => syllabusWord(entry, byEntry.get(entry.id) ?? [], now, level.id))
      .sort(byFrequencyThenText);

    const counts = emptyCounts();
    for (const word of words) counts[word.progress.band] += 1;
    for (const band of Object.keys(counts) as WordBand[]) totals[band] += counts[band];

    held += words.length;
    const share = vocabularyShare(level.id);
    officialTarget += share;

    return {
      levelId: level.id,
      shortName: level.shortName,
      name: level.name,
      words,
      counts,
      officialTarget: share,
      held: words.length,
    };
  });

  return {
    levels: perLevel,
    counts: totals,
    fraction: held === 0 ? 0 : known(totals) / held,
    officialTarget,
    held,
  };
}

/**
 * What counts towards "I know this much of the syllabus".
 *
 * Mature only. A young word is one you got right yesterday and will likely
 * have lost by the exam, and counting it would turn the figure into a measure
 * of recent activity rather than of knowledge — which is the thing the app
 * exists to not do.
 */
export function known(counts: Record<WordBand, number>): number {
  return counts.mature;
}

/** The first level in scope that lists this word, so each word is counted once. */
function firstLevelInScope(entry: LexicalEntry, levels: { id: string }[]): string | undefined {
  for (const level of levels) {
    if (entry.levelIds.includes(level.id)) return level.id;
  }
  return undefined;
}

/** New vocabulary at a level, rather than the cumulative published figure. */
function vocabularyShare(levelId: string): number {
  const level = findExamLevel(levelId);
  if (!level) return 0;
  const below = getCumulativeLevels(levelId).filter((candidate) => candidate.id !== levelId);
  const previous = below[below.length - 1];
  return Math.max(0, level.vocabularyTarget - (previous?.vocabularyTarget ?? 0));
}

/** Syllabus order: most frequent first, which is the order anyone meets them in. */
function byFrequencyThenText(left: SyllabusWord, right: SyllabusWord): number {
  const a = left.entry.frequencyRank ?? Number.MAX_SAFE_INTEGER;
  const b = right.entry.frequencyRank ?? Number.MAX_SAFE_INTEGER;
  if (a !== b) return a - b;
  return left.entry.target.localeCompare(right.entry.target);
}

export interface WordFilter {
  query?: string;
  band?: WordBand;
  /** Only words waiting for an answer right now. */
  dueOnly?: boolean;
}

/** Narrow a level's words. Matching is on the word, its reading and its meanings. */
export function filterWords(words: SyllabusWord[], filter: WordFilter = {}): SyllabusWord[] {
  const needle = filter.query?.trim().toLowerCase();

  return words.filter((word) => {
    if (filter.band && word.progress.band !== filter.band) return false;
    if (filter.dueOnly && !word.due) return false;
    if (!needle) return true;

    const { target, reading, meanings } = word.entry;
    return (
      target.toLowerCase().includes(needle) ||
      reading.toLowerCase().includes(needle) ||
      meanings.some((meaning) => meaning.toLowerCase().includes(needle))
    );
  });
}
