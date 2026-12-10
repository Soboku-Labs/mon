import { getCumulativeLevels, findExamLevel } from '../exams';
import { known } from '../vocabulary';
import type { VocabularyProgress } from '../vocabulary';
import type { LanguageCode } from '../types/language';

/**
 * What you have actually done.
 *
 * The risk with achievements in a study app is that they become the point:
 * a streak you protect by opening the app and answering three cards badly is
 * worse than no streak, because it teaches that attendance is the goal. This
 * app has argued against that from its first screen — "a streak measures
 * attendance; an exam measures what you can recall under time pressure" — and
 * an achievement system that rewarded showing up would contradict it.
 *
 * So every one of these is a statement about recall or coverage that the
 * learner could verify on another screen, and none of them is about turning
 * up. There is no "7 days in a row" badge. There is "you can recall 100 words
 * three weeks after meeting them", which is a different claim entirely.
 *
 * ## Nothing here is stored
 *
 * Achievements are derived from the deck every time they are asked for, never
 * written down and never awarded. That rules out the whole class of bug where
 * a badge survives a reset, or an import, or a level change, and sits there
 * claiming something that is no longer true. If the deck stops supporting it,
 * it stops being earned — which is the honest behaviour and happens to be the
 * simplest one.
 */

export type AchievementKind =
  /** Words memorised at this level. */
  | 'vocabulary'
  /** The level's whole word list memorised. */
  | 'level'
  /** Grammar points practised. */
  | 'grammar'
  /** Words written by hand. */
  | 'writing'
  /** Tone work. */
  | 'tones';

export interface Achievement {
  id: string;
  kind: AchievementKind;
  title: string;
  /** What it means, in one line. Always checkable elsewhere in the app. */
  detail: string;
  /** Where the learner stands: 0-1. */
  fraction: number;
  earned: boolean;
  /** "42 / 100", for the row. */
  progress: string;
  /** The level this belongs to, where it belongs to one. */
  levelId?: string;
}

/**
 * The thresholds, which are about memory rather than attendance.
 *
 * Round numbers because they are for a person, not a formula — and spaced so
 * that the next one is always visible without being close enough to be
 * meaningless.
 */
const VOCABULARY_STEPS = [10, 50, 100, 250, 500, 1000, 2500];
const GRAMMAR_STEPS = [1, 5, 10, 25, 50];
const WRITING_STEPS = [10, 50, 150, 500];
const TONE_STEPS = [10, 50, 150];

export interface AchievementInput {
  languageCode: LanguageCode;
  targetLevelId: string;
  vocabulary: VocabularyProgress;
  /** Grammar points the learner has practised at least once. */
  grammarLearned: number;
  /** Distinct characters written by hand. */
  charactersWritten: number;
  /** Tone cards answered correctly, as a measure of ear rather than of effort. */
  tonesCorrect: number;
}

export function achievementsFor(input: AchievementInput): Achievement[] {
  const memorised = known(input.vocabulary.counts);

  const earned: Achievement[] = [
    ...steps('vocabulary', VOCABULARY_STEPS, memorised, (target) => ({
      title: `${target.toLocaleString()} words memorised`,
      detail: `Still recalled three weeks after you met them, judged on recognition.`,
    })),
    ...steps('grammar', GRAMMAR_STEPS, input.grammarLearned, (target) => ({
      title: target === 1 ? 'First grammar point' : `${target} grammar points practised`,
      detail: 'Read, then practised — reading one is not the test.',
    })),
    ...steps('writing', WRITING_STEPS, input.charactersWritten, (target) => ({
      title: `${target} characters written`,
      detail: 'Drawn stroke by stroke, not recognised.',
    })),
    ...steps('tones', TONE_STEPS, input.tonesCorrect, (target) => ({
      title: `${target} tones heard right`,
      detail: 'The part that stays wrong for years if it is never drilled.',
    })),
  ];

  /*
   * One per level, and the only one that can be finished.
   *
   * A level's whole word list is the single thing in this app that is
   * genuinely complete-able, which is what makes it worth marking. The
   * others are counters.
   */
  for (const level of input.vocabulary.levels) {
    const levelMemorised = known(level.counts);
    const held = level.held;
    const name = findExamLevel(level.levelId)?.shortName ?? level.levelId;

    earned.push({
      id: `level:${level.levelId}`,
      kind: 'level',
      title: `${name} vocabulary`,
      detail: `Every word on the ${name} list memorised.`,
      fraction: held === 0 ? 0 : Math.min(1, levelMemorised / held),
      earned: held > 0 && levelMemorised >= held,
      progress: `${levelMemorised.toLocaleString()} / ${held.toLocaleString()}`,
      levelId: level.levelId,
    });
  }

  return earned;
}

/**
 * The next thing within reach, for a single line on the dashboard.
 *
 * Nearest by fraction rather than by absolute distance: "18 of 50 grammar
 * points" is a better thing to show somebody than "480 of 500 words" if they
 * have not touched grammar, because the second is the one they are already
 * doing.
 */
export function nextAchievement(achievements: Achievement[]): Achievement | undefined {
  return achievements
    .filter((achievement) => !achievement.earned && achievement.fraction > 0)
    .sort((left, right) => right.fraction - left.fraction)[0];
}

export function earnedCount(achievements: Achievement[]): number {
  return achievements.filter((achievement) => achievement.earned).length;
}

/**
 * One row per threshold, but only the ones worth showing.
 *
 * Every threshold already passed, plus the next one. A list of seven
 * vocabulary milestones where five are ticked and two are thousands away is a
 * wall; what a learner wants is what they have done and what is next.
 */
function steps(
  kind: AchievementKind,
  thresholds: number[],
  value: number,
  describe: (target: number) => { title: string; detail: string },
): Achievement[] {
  const rows: Achievement[] = [];

  for (const target of thresholds) {
    const earned = value >= target;
    rows.push({
      id: `${kind}:${target}`,
      kind,
      ...describe(target),
      fraction: Math.min(1, value / target),
      earned,
      progress: `${Math.min(value, target).toLocaleString()} / ${target.toLocaleString()}`,
    });
    if (!earned) break;
  }

  return rows;
}

/** Levels in scope, for a screen that groups achievements by where they belong. */
export function levelsInScope(targetLevelId: string): string[] {
  return getCumulativeLevels(targetLevelId).map((level) => level.id);
}
