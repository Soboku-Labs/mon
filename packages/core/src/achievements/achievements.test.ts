import { describe, expect, it } from 'vitest';
import { achievementsFor, earnedCount, nextAchievement } from './index';
import type { AchievementInput } from './index';
import type { VocabularyProgress } from '../vocabulary';

function vocabulary(mature: number, unseen: number, levelId = 'hsk3-1'): VocabularyProgress {
  const counts = { unseen, learning: 0, young: 0, mature, struggling: 0 };
  return {
    levels: [
      {
        levelId,
        shortName: 'HSK 1',
        name: 'HSK 3.0 Level 1',
        words: [],
        counts,
        officialTarget: 500,
        held: mature + unseen,
      },
    ],
    counts,
    fraction: 0,
    officialTarget: 500,
    held: mature + unseen,
  };
}

function input(over: Partial<AchievementInput> = {}): AchievementInput {
  return {
    languageCode: 'zh',
    targetLevelId: 'hsk3-1',
    vocabulary: vocabulary(0, 500),
    grammarLearned: 0,
    charactersWritten: 0,
    tonesCorrect: 0,
    ...over,
  };
}

describe('what is rewarded', () => {
  it('never rewards turning up', () => {
    /*
     * The app's own front page argues that a streak measures attendance and
     * an exam measures recall. An achievement for showing up would contradict
     * the product in the product, so there is no such row and this is the
     * test that keeps it that way.
     */
    const all = achievementsFor(input({ vocabulary: vocabulary(120, 380), grammarLearned: 8 }));
    const text = all.map((a) => `${a.title} ${a.detail}`).join(' ').toLowerCase();
    expect(text).not.toMatch(/streak|day in a row|consecutive|logged in|visit/);
  });

  it('counts words that are actually held, not words met', () => {
    const all = achievementsFor(input({ vocabulary: vocabulary(50, 450) }));
    const fifty = all.find((a) => a.id === 'vocabulary:50')!;
    expect(fifty.earned).toBe(true);
    expect(fifty.detail).toMatch(/three weeks/);
  });
});

describe('what is shown', () => {
  it('shows what is done and what is next, not a wall', () => {
    // Seven vocabulary thresholds exist; a learner at 60 should see the ones
    // they have passed and the one they are working on, not five unreachable
    // rows below.
    const all = achievementsFor(input({ vocabulary: vocabulary(60, 440) }));
    const vocab = all.filter((a) => a.kind === 'vocabulary');
    expect(vocab.map((a) => a.id)).toEqual(['vocabulary:10', 'vocabulary:50', 'vocabulary:100']);
  });

  it('starts everybody with something in reach', () => {
    const all = achievementsFor(input());
    expect(all.some((a) => a.kind === 'vocabulary' && !a.earned)).toBe(true);
    expect(earnedCount(all)).toBe(0);
  });

  it('marks a finished level as finished', () => {
    const all = achievementsFor(input({ vocabulary: vocabulary(500, 0) }));
    const level = all.find((a) => a.kind === 'level')!;
    expect(level.earned).toBe(true);
    expect(level.progress).toBe('500 / 500');
  });

  it('does not call an empty level finished', () => {
    // Nothing fetched yet is 0 of 0, which is not completion.
    const all = achievementsFor(input({ vocabulary: vocabulary(0, 0) }));
    expect(all.find((a) => a.kind === 'level')!.earned).toBe(false);
  });

  it('suggests the thing already under way, not the biggest number', () => {
    const all = achievementsFor(input({ vocabulary: vocabulary(12, 488), grammarLearned: 4 }));
    // 4/5 grammar beats 12/50 words: it is the one they are nearly at.
    expect(nextAchievement(all)!.id).toBe('grammar:5');
  });

  it('suggests nothing when nothing has been started', () => {
    expect(nextAchievement(achievementsFor(input()))).toBeUndefined();
  });
});

describe('nothing is stored', () => {
  it('stops being earned when the deck stops supporting it', () => {
    /*
     * Derived every time rather than awarded once. That rules out a badge
     * surviving a reset and sitting there claiming something untrue — the
     * honest behaviour, and the simpler one.
     */
    const before = achievementsFor(input({ vocabulary: vocabulary(120, 380) }));
    const after = achievementsFor(input({ vocabulary: vocabulary(0, 500) }));
    expect(before.find((a) => a.id === 'vocabulary:100')!.earned).toBe(true);
    expect(after.find((a) => a.id === 'vocabulary:100')).toBeUndefined();
  });
});
