import { buildGrammarExercises, type GrammarExercise } from '../grammar/exercises';
import type { GrammarPoint } from '../grammar';
import { shuffleWith } from '../utils/random';
import type { ExamQuestion } from '../exam';
import type { Question } from '../answer';

/**
 * A chapter: taught, drilled, interrupted by cards, then checked.
 *
 * The app opened on a white button reading "Study" that went straight to a
 * flashcard queue, and everything else was a tile beneath it. So flashcards
 * were not *a* study format, they were *the* study format, and every other
 * thing the app knows — the grammar, the structure, the tones, the exam shape
 * — sat in a drawer beside the one activity anybody was ever pushed into.
 *
 * A card is very good at keeping a fact from fading and no good at all at the
 * job before that. Nobody works out why Japanese marks its topic with は by
 * being shown は and asked to recall it. Teaching has to come first, and then
 * the card is what stops it leaking away.
 *
 * ## The shape
 *
 * A chapter is one grammar point and the words that come with it:
 *
 *   teach → examples → drill → cards → drill → cards → pitfall → cards → check
 *
 * The cards are **real scheduler cards**, drawn from the queue and graded
 * through the engine. That is the whole reason this is worth building rather
 * than being a tutorial mode: a learner who works through a chapter has also
 * done their reviews, and the deck does not keep a separate parallel account
 * of what they know.
 *
 * ## Why the cards are spread out rather than blocked
 *
 * Interleaving a drill with recall is the oldest finding in the literature
 * and it is also simply how attention works: six cards in a row is a queue
 * again, and the grammar in front of it stops being the subject. Two at a
 * time, between the beats of teaching, keeps the chapter the thing being done.
 */

export type LessonStep =
  /** The pattern and what it does. */
  | { kind: 'teach'; point: GrammarPoint }
  /** The point in use, as sentences. */
  | { kind: 'examples'; point: GrammarPoint }
  /** The mistake learners reliably make. */
  | { kind: 'pitfall'; point: GrammarPoint }
  /** One of the existing grammar exercises: match, blank, type or recall. */
  | { kind: 'drill'; exercise: GrammarExercise }
  /** A real scheduler card, graded through the engine like any other. */
  | { kind: 'card'; question: Question }
  /** The chapter check: exam-format questions, marked together. */
  | { kind: 'check'; questions: ExamQuestion[] };

export interface LessonChapter {
  /** The grammar point this chapter is about. */
  point: GrammarPoint;
  steps: LessonStep[];
  /** Steps that are not the final check, for a progress bar that ends at it. */
  taught: number;
}

export interface BuildLessonOptions {
  point: GrammarPoint;
  /** Other points in the language, for plausible distractors in the drills. */
  pool?: GrammarPoint[];
  /** Cards due now, already built into questions. Taken in the order given. */
  questions: Question[];
  /** The chapter check. Empty where there is not enough vocabulary to build one. */
  check?: ExamQuestion[];
  /** How many cards to weave in. More than this is a queue with a lesson on top. */
  maxCards?: number;
  seed?: number;
}

const DEFAULT_MAX_CARDS = 6;
/** Cards between one teaching beat and the next. */
const CARDS_PER_BREAK = 2;

export function buildLesson(options: BuildLessonOptions): LessonChapter {
  const { point, pool = [], questions, check = [] } = options;
  const maxCards = options.maxCards ?? DEFAULT_MAX_CARDS;
  const shuffled = shuffleWith(options.seed ?? 1);

  const exercises = buildGrammarExercises(point, { pool, count: 4, seed: options.seed ?? 1 });
  const cards = questions.slice(0, maxCards);

  /*
   * The teaching beats, in the order somebody meets them.
   *
   * Examples before drills because the drill is built out of the examples: a
   * fill-the-blank on a sentence nobody has read is a guess, not a question.
   * The pitfall comes last of the three, once the pattern is familiar enough
   * for the exception to mean something.
   */
  const beats: LessonStep[] = [
    { kind: 'teach', point },
    { kind: 'examples', point },
    ...exercises.map((exercise): LessonStep => ({ kind: 'drill', exercise })),
    // Only where there is one to show.
    ...(point.pitfall ? [{ kind: 'pitfall' as const, point }] : []),
  ];

  const steps = interleave(beats, cards, shuffled);

  if (check.length > 0) steps.push({ kind: 'check', questions: check });

  return { point, steps, taught: steps.filter((step) => step.kind !== 'check').length };
}

/**
 * Lay the cards between the beats rather than after them.
 *
 * Never before the first beat: opening a chapter on a flashcard is the thing
 * this whole arrangement exists to stop. After that, two cards per gap until
 * they run out, and anything left over goes before the check — a chapter with
 * more cards due than it has beats should still clear them rather than leave
 * work undone to keep a shape.
 */
function interleave(
  beats: LessonStep[],
  cards: Question[],
  shuffled: <T>(items: T[]) => T[],
): LessonStep[] {
  const steps: LessonStep[] = [];
  const queue = [...cards];

  // Which gaps get cards, where there are more gaps than cards to fill them.
  const gaps = Math.max(0, beats.length - 1);
  const wanted = Math.ceil(queue.length / CARDS_PER_BREAK);
  const chosen = new Set(
    shuffled(Array.from({ length: gaps }, (_, index) => index + 1)).slice(0, wanted),
  );

  beats.forEach((beat, index) => {
    steps.push(beat);
    if (!chosen.has(index + 1)) return;
    for (let taken = 0; taken < CARDS_PER_BREAK && queue.length > 0; taken += 1) {
      steps.push({ kind: 'card', question: queue.shift()! });
    }
  });

  // Whatever is left rather than whatever fits the pattern.
  for (const question of queue) steps.push({ kind: 'card', question });

  return steps;
}

/**
 * The chapter to open: the first point not yet practised.
 *
 * Named for lessons rather than just `nextChapter`, because the writing books
 * already export that for *their* chapters. The first version collided, and
 * the collision did not fail the build — it silently rebound the name inside
 * the writing screen, which then asked a grammar function for a book.
 *
 * In the syllabus's own order, which is the order the levels list them in.
 * Somebody who has practised everything gets the one that has gone longest
 * without — a chapter is worth revisiting, and "nothing left" is a worse
 * answer than "this one again".
 */
export function nextLessonChapter(
  points: GrammarPoint[],
  learned: (id: string) => boolean,
): GrammarPoint | undefined {
  return points.find((point) => !learned(point.id)) ?? points[0];
}

/** How far through, for a bar that treats the check as the end rather than a step. */
export function lessonProgress(chapter: LessonChapter, index: number): number {
  if (chapter.taught === 0) return 1;
  return Math.min(1, index / chapter.taught);
}
