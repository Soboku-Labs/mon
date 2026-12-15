import { buildGrammarExercises, type GrammarExercise } from '../grammar/exercises';
import type { GrammarPoint } from '../grammar';
import { shuffleWith } from '../utils/random';
import type { ExamQuestion } from '../exam';
import type { Question } from '../answer';
import type { Voice } from '../voices';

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
  /** A chapter opening, so the flow has visible structure rather than just length. */
  | { kind: 'chapter'; point: GrammarPoint; index: number; total: number; mode: ChapterMode }
  /** The pattern and what it does. */
  | { kind: 'teach'; point: GrammarPoint }
  /** The point in use, as sentences. */
  | { kind: 'examples'; point: GrammarPoint }
  /** Where the form came from, and what using it says about you. */
  | { kind: 'background'; point: GrammarPoint }
  /** The mistake learners reliably make. */
  | { kind: 'pitfall'; point: GrammarPoint }
  /** One of the existing grammar exercises: match, blank, type or recall. */
  | { kind: 'drill'; exercise: GrammarExercise }
  /** A real scheduler card, graded through the engine like any other. */
  | { kind: 'card'; question: Question }
  /** The chapter check: exam-format questions, marked together. */
  | { kind: 'check'; questions: ExamQuestion[] }
  /** A line from the language, set between the chapters. */
  | { kind: 'voice'; voice: Voice };

export interface LessonChapter {
  /** The grammar point this chapter is about. */
  point: GrammarPoint;
  mode: ChapterMode;
  steps: LessonStep[];
  /** Steps that are not the final check, for a progress bar that ends at it. */
  taught: number;
}

/**
 * Whether this is the first time through a point or practice on an old one.
 *
 * The distinction is the whole reason grammar is scheduled: a rule read once
 * is not learned, and the sitting that brings it back should not be the same
 * sitting that introduced it.
 */
export type ChapterMode = 'first' | 'review';

/**
 * What the scheduler knows about a point when the session is planned.
 *
 * `fresh` has never been read; `due` was read and is ready to come back;
 * `resting` was practised recently enough to leave alone.
 */
export type ChapterStatus = 'fresh' | 'due' | 'resting';

export interface BuildLessonOptions {
  point: GrammarPoint;
  /** First time through, or practice. Changes the order, not the content. */
  mode?: ChapterMode;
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
  const { point, pool = [], questions, check = [], mode = 'first' } = options;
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
  const drills = exercises.map((exercise): LessonStep => ({ kind: 'drill', exercise }));
  // Only where there is one to show.
  const pitfall = point.pitfall ? [{ kind: 'pitfall' as const, point }] : [];

  /*
   * The background sits between seeing the pattern and being asked to use it
   * — late enough that 是 means something, early enough that the drills land
   * on a form somebody has a reason for rather than a rule they have been
   * handed. Omitted where there is nothing written, which is every generated
   * point: an empty "Where this comes from" is worse than none.
   */
  const background = point.history || point.culture ? [{ kind: 'background' as const, point }] : [];

  /*
   * A review turns the chapter around: drills first, explanation after.
   *
   * Re-reading something you read a fortnight ago feels like learning and is
   * mostly recognition — the page is familiar, so nothing is tested. Being
   * asked to use the form first and *then* shown why is the testing effect,
   * and it is also the honest order: the point of bringing a rule back is to
   * find out whether it stuck, which re-reading it first destroys.
   *
   * The background note does not come back at all. It was read once, it has
   * not changed, and a session that reprints it is padding.
   */
  const beats: LessonStep[] =
    mode === 'review'
      ? [...drills, { kind: 'teach', point }, { kind: 'examples', point }, ...pitfall]
      : [
          { kind: 'teach', point },
          { kind: 'examples', point },
          ...background,
          ...drills,
          ...pitfall,
        ];

  const steps = interleave(beats, cards, shuffled);

  if (check.length > 0) steps.push({ kind: 'check', questions: check });

  return { point, mode, steps, taught: steps.filter((step) => step.kind !== 'check').length };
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


// ------------------------------------------------------------------ sessions

/**
 * A session: chapters one after another, until the work is done.
 *
 * The first version stopped at the end of every chapter on a screen reading
 * "Chapter done — Next chapter / Back to the day". That is a dead end dressed
 * as a choice: the learner has to decide what to do next at the exact moment
 * they have least reason to, and the usual answer to a question like that is
 * to close the tab.
 *
 * A chapter is the *start* of the work, not the whole of it. So the chapters
 * chain, the cards due today are spread across them rather than banked behind
 * them, and the session ends when there is nothing left rather than when a
 * chapter happens to finish.
 *
 * ## What "automatic" does and does not mean here
 *
 * It means never being asked to choose an activity. It does not mean the
 * screen advancing on its own — teaching is read at the reader's pace, and a
 * page that moves while somebody is still on it is worse than one that waits.
 * The learner still presses on; what they no longer do is pick.
 */

export interface SessionPlan {
  steps: LessonStep[];
  chapters: GrammarPoint[];
  /** What each chapter is, in the same order — a first read or practice. */
  modes: ChapterMode[];
  /** Steps that are not a chapter marker, for a bar that measures work. */
  total: number;
}

export interface BuildSessionOptions {
  /** Candidate points, in syllabus order. */
  points: GrammarPoint[];
  /**
   * What the scheduler says about each point.
   *
   * A predicate asking "is this learned?" was the old shape, and it could not
   * express the only question that matters once grammar is scheduled: this
   * was read, is it ready to come back? A point read this morning and a point
   * read in March both answered `true`.
   */
  status: (id: string) => ChapterStatus;
  /** Every card due now. Spread across the chapters rather than banked. */
  questions: Question[];
  /** Builds the check for a chapter, or returns nothing where it cannot. */
  checkFor?: (point: GrammarPoint, index: number) => ExamQuestion[];
  /** How many chapters one sitting is. */
  maxChapters?: number;
  /**
   * Lines from the language to close each chapter with.
   *
   * Passed in rather than looked up so that core stays a library: the caller
   * knows which language is open, and a session can be built for a language
   * that has no lines yet without this module knowing anything about it.
   */
  voices?: Voice[];
  /** Cards woven into each chapter. */
  cardsPerChapter?: number;
  seed?: number;
}

/**
 * How many chapters make a sitting.
 *
 * Three. Enough that the session is a piece of work rather than a single
 * point, few enough that it ends while somebody still wants to be there —
 * which is the whole argument for a session having an end at all.
 */
const DEFAULT_MAX_CHAPTERS = 3;

export function buildSession(options: BuildSessionOptions): SessionPlan {
  const maxChapters = options.maxChapters ?? DEFAULT_MAX_CHAPTERS;
  const cardsPerChapter = options.cardsPerChapter ?? DEFAULT_MAX_CARDS;

  /*
   * What is due comes first, because it is the part that is decaying.
   *
   * But never the whole sitting. A session that is three reviews teaches
   * nothing new, and a learner working through a syllabus with a backlog
   * would never reach the next point — so while there is anything unread, one
   * slot is kept for it. The backlog is not lost by this; it is waiting at
   * the top of the next sitting, and sittings repeat.
   *
   * Resting points are the last resort, so somebody who has practised
   * everything and owes nothing still gets a session rather than an empty
   * screen. The oldest material is the right thing to come back to.
   */
  const by = (want: ChapterStatus) =>
    options.points.filter((point) => options.status(point.id) === want);

  const fresh = by('fresh');
  const due = by('due');
  const resting = by('resting');

  const dueRoom = fresh.length > 0 ? Math.max(1, maxChapters - 1) : maxChapters;
  const chosen = [...due.slice(0, dueRoom), ...fresh];
  const chapters = [...chosen, ...resting].slice(0, maxChapters);

  if (chapters.length === 0) return { steps: [], chapters: [], modes: [], total: 0 };

  const modeFor = (point: GrammarPoint): ChapterMode =>
    options.status(point.id) === 'fresh' ? 'first' : 'review';

  const steps: LessonStep[] = [];
  const queue = [...options.questions];

  const voices = [...(options.voices ?? [])];

  chapters.forEach((point, index) => {
    // Spread rather than banked: the cards belong to the work, not to a
    // queue waiting behind it.
    const share = queue.splice(0, cardsPerChapter);

    steps.push({
      kind: 'chapter',
      point,
      index: index + 1,
      total: chapters.length,
      mode: modeFor(point),
    });
    steps.push(
      ...buildLesson({
        point,
        mode: modeFor(point),
        pool: options.points,
        questions: share,
        check: scopeCheck(options.checkFor?.(point, index) ?? [], index),
        seed: (options.seed ?? 1) + index,
      }).steps,
    );

    /*
     * A line to close on, between this chapter and the next.
     *
     * After the check rather than before it, so it reads as a breath taken
     * between two pieces of work. The last chapter gets one too: it lands
     * immediately before the session ends, which is the right place for a
     * sentence somebody might actually carry out of the room.
     */
    const voice = voices.shift();
    if (voice) steps.push({ kind: 'voice', voice });
  });

  return {
    steps,
    chapters,
    modes: chapters.map(modeFor),
    /*
     * Markers and quotations are not work. Counting them would make the bar
     * claim progress for a screen nobody did anything on.
     */
    total: steps.filter((step) => step.kind !== 'chapter' && step.kind !== 'voice').length,
  };
}

/**
 * Make each chapter's check answerable on its own.
 *
 * A mock exam numbers its questions by section and position, so every chapter
 * in a sitting built one with the same ids — `listening:0` three times over.
 * A screen holding answers by question id then carried the first chapter's
 * choices into the second, showing them already answered, and anything
 * marking the second was marking the first. Scoping the id to the chapter is
 * the whole fix; the questions themselves are untouched.
 */
function scopeCheck(questions: ExamQuestion[], chapter: number): ExamQuestion[] {
  return questions.map((question) => ({ ...question, id: `c${chapter}:${question.id}` }));
}

/** The chapter a step belongs to, for a heading that follows the flow. */
export function chapterAt(plan: SessionPlan, index: number): GrammarPoint | undefined {
  for (let at = Math.min(index, plan.steps.length - 1); at >= 0; at -= 1) {
    const step = plan.steps[at];
    if (step?.kind === 'chapter') return step.point;
  }
  return plan.chapters[0];
}


// ------------------------------------------------------------------- marking

/**
 * The pass mark, as a share of what could be graded.
 *
 * 0.6 because that is the mark the papers themselves use — HSK passes at
 * 180 of 300, JLPT and TOPIK sit in the same place. Inventing a number here
 * when the exam being studied for publishes one would be inventing a standard
 * for a learner who already has one.
 */
export const CHAPTER_PASS = 0.6;

export interface ChapterResult {
  /** Questions in this chapter that have a right answer. */
  gradeable: number;
  correct: number;
  /** Share right, 0-1. One where nothing could be graded. */
  share: number;
  /** Whether this sitting moves the point up the ladder. */
  passed: boolean;
}

/**
 * Mark one chapter from what the learner actually answered.
 *
 * Only the blanks and the check count. A matching exercise displays pairs and
 * never asks for an answer, and a recall prompt is read rather than answered —
 * grading those would be grading whether somebody pressed Next.
 *
 * Unanswered counts as wrong, which is the same rule the mock paper uses and
 * the same rule the real one does. Otherwise skipping the hard half of a
 * chapter would be the fastest way to climb the ladder.
 *
 * Where there was nothing to grade at all — a small deck, no check, no blanks
 * — the sitting passes. The alternative is a point that can never advance
 * through no fault of the learner, and the first rung is one day, so being
 * wrong about this is cheap.
 */
export function markChapter(
  steps: LessonStep[],
  answers: Record<string, string>,
): ChapterResult {
  let gradeable = 0;
  let correct = 0;

  for (const step of steps) {
    if (step.kind === 'drill' && step.exercise.kind === 'blank') {
      gradeable += 1;
      if (answers[step.exercise.id] === step.exercise.answer) correct += 1;
    }
    if (step.kind === 'check') {
      for (const question of step.questions) {
        gradeable += 1;
        const right = question.options.find((option) => option.correct);
        if (right && answers[question.id] === right.id) correct += 1;
      }
    }
  }

  const share = gradeable === 0 ? 1 : correct / gradeable;
  return { gradeable, correct, share, passed: share >= CHAPTER_PASS };
}

/** The steps belonging to one chapter of a session, for marking it. */
export function stepsForChapter(plan: SessionPlan, index: number): LessonStep[] {
  const starts = plan.steps.flatMap((step, at) => (step.kind === 'chapter' ? [at] : []));
  const from = starts[index];
  if (from === undefined) return [];
  const to = starts[index + 1] ?? plan.steps.length;
  return plan.steps.slice(from, to);
}
