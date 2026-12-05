import { describe, expect, it } from 'vitest';
import { filterWords, syllabusWord, vocabularyProgress } from './index';
import { MATURE_DAYS } from '../stats/words';
import type { Card, LexicalEntry } from '../types/card';
import type { CardKind } from '../types/exam';

const NOW = '2026-06-01T09:00:00.000Z';

function entry(id: string, levelIds: string[], over: Partial<LexicalEntry> = {}): LexicalEntry {
  return {
    id,
    languageCode: 'zh',
    target: id,
    reading: id,
    meanings: [id],
    levelIds,
    examples: [],
    tags: [],
    ...over,
  };
}

function card(entryId: string, kind: CardKind, over: Partial<Card> = {}): Card {
  return {
    id: `${entryId}:${kind}`,
    entryId,
    languageCode: 'zh',
    levelId: 'hsk3-1',
    kind,
    state: 'review',
    stability: 30,
    difficulty: 5,
    step: 0,
    due: NOW,
    scheduledDays: 30,
    reps: 4,
    lapses: 0,
    elapsedMs: 0,
    createdAt: NOW,
    ...over,
  };
}

describe('one word, on vocabulary alone', () => {
  it('counts a word with no card as not started rather than dropping it', () => {
    // The engine only makes cards for a window of the syllabus, so most of a
    // level legitimately has no card. Those words are in the exam and have not
    // been met — which is what "new" means, not an absence to paper over.
    const word = syllabusWord(entry('a', ['hsk3-1']), [], NOW);
    expect(word.progress.band).toBe('unseen');
    expect(word.progress.stabilityDays).toBe(0);
  });

  it('counts a card that exists but was never answered as not started', () => {
    const word = syllabusWord(
      entry('a', ['hsk3-1']),
      [card('a', 'recognition', { state: 'new', reps: 0, stability: 0 })],
      NOW,
    );
    expect(word.progress.band).toBe('unseen');
  });

  it('calls a durable memory memorised', () => {
    const word = syllabusWord(
      entry('a', ['hsk3-1']),
      [card('a', 'recognition', { stability: MATURE_DAYS })],
      NOW,
    );
    expect(word.progress.band).toBe('mature');
  });

  it('calls one just short of the threshold familiar', () => {
    const word = syllabusWord(
      entry('a', ['hsk3-1']),
      [card('a', 'recognition', { stability: MATURE_DAYS - 0.1 })],
      NOW,
    );
    expect(word.progress.band).toBe('young');
  });

  it('judges on recognition, not on handwriting', () => {
    /*
     * The one that matters most on a vocabulary screen. A learner who can read
     * three thousand characters and write none of them knows three thousand
     * words — the exam boards agree, which is why reading and writing are
     * separate papers. Taking the weakest card across every kind is right for
     * the deck list and wrong here.
     */
    const word = syllabusWord(
      entry('a', ['hsk3-1']),
      [
        card('a', 'recognition', { stability: 60 }),
        card('a', 'writing', { stability: 0.5, state: 'learning' }),
      ],
      NOW,
    );
    expect(word.progress.band).toBe('mature');
  });

  it('does not let a long interval alone pass for knowing it', () => {
    // Still in the learning ladder: the word has been seen a few times today,
    // not learnt. State wins over stability.
    const word = syllabusWord(
      entry('a', ['hsk3-1']),
      [card('a', 'recognition', { state: 'learning', stability: 40 })],
      NOW,
    );
    expect(word.progress.band).toBe('learning');
  });

  it('reports being due without that changing whether it is memorised', () => {
    /*
     * The reason the threshold is on stability rather than recall probability.
     * A count built on recall slides all day and drops every time cards come
     * due, so a learner who studied yesterday would watch their progress fall
     * overnight without forgetting anything.
     */
    const overdue = syllabusWord(
      entry('a', ['hsk3-1']),
      [card('a', 'recognition', { stability: 40, due: '2026-05-01T09:00:00.000Z' })],
      NOW,
    );
    expect(overdue.progress.band).toBe('mature');
    expect(overdue.due).toBe(true);
  });
});

describe('a syllabus in scope', () => {
  it('counts each word once, under the first level that lists it', () => {
    /*
     * Word lists overlap: the same word is in HSK 2's list and HSK 3's. Counted
     * under both, the totals come out larger than the syllabus and the learner
     * answers the same word in two places.
     */
    const progress = vocabularyProgress({
      entries: [entry('shared', ['hsk3-1', 'hsk3-2']), entry('later', ['hsk3-2'])],
      cards: [],
      targetLevelId: 'hsk3-2',
      now: NOW,
    });

    expect(progress.held).toBe(2);
    const one = progress.levels.find((level) => level.levelId === 'hsk3-1')!;
    const two = progress.levels.find((level) => level.levelId === 'hsk3-2')!;
    expect(one.words.map((word) => word.entry.id)).toEqual(['shared']);
    expect(two.words.map((word) => word.entry.id)).toEqual(['later']);
  });

  it('measures against new words per level, not the published cumulative figure', () => {
    /*
     * HSK publishes totals: level 2 "covers 772 words" meaning levels 1 and 2
     * together. Summing those over a scope counts the lower levels repeatedly,
     * and the progress bar ends up measuring against a syllabus several times
     * the real size.
     */
    const progress = vocabularyProgress({
      entries: [],
      cards: [],
      targetLevelId: 'hsk3-2',
      now: NOW,
    });

    // HSK 3.0 publishes 500 at level 1 and 1,272 at level 2 — the second
    // figure including the first. Summed naively that is 1,772; the shares are
    // 500 and 772, and the scope's real target is 1,272.
    expect(progress.levels.map((level) => level.officialTarget)).toEqual([500, 772]);
    expect(progress.officialTarget).toBe(1272);
  });

  it('gives the fraction a learner is actually watching', () => {
    const entries = ['a', 'b', 'c', 'd'].map((id) => entry(id, ['hsk3-1']));
    const progress = vocabularyProgress({
      entries,
      cards: [
        card('a', 'recognition', { stability: 40 }),
        card('b', 'recognition', { stability: 40 }),
        card('c', 'recognition', { stability: 3 }),
      ],
      targetLevelId: 'hsk3-1',
      now: NOW,
    });

    expect(progress.counts).toEqual({ unseen: 1, learning: 0, young: 1, mature: 2, struggling: 0 });
    expect(progress.fraction).toBe(0.5);
  });

  it('orders words the way a learner meets them', () => {
    const progress = vocabularyProgress({
      entries: [
        entry('rare', ['hsk3-1'], { frequencyRank: 900 }),
        entry('common', ['hsk3-1'], { frequencyRank: 2 }),
      ],
      cards: [],
      targetLevelId: 'hsk3-1',
      now: NOW,
    });

    expect(progress.levels[0]!.words.map((word) => word.entry.id)).toEqual(['common', 'rare']);
  });

  it('is empty rather than broken when nothing has been fetched', () => {
    const progress = vocabularyProgress({
      entries: [],
      cards: [],
      targetLevelId: 'hsk3-1',
      now: NOW,
    });
    expect(progress.fraction).toBe(0);
    expect(progress.held).toBe(0);
  });
});

describe('finding a word', () => {
  const words = [
    syllabusWord(entry('yiyuan', ['hsk3-1'], { target: '医院', reading: 'yīyuàn', meanings: ['hospital'] }), [], NOW),
    syllabusWord(entry('shu', ['hsk3-1'], { target: '书', reading: 'shū', meanings: ['book'] }), [card('shu', 'recognition', { stability: 40, due: '2020-01-01T00:00:00.000Z' })], NOW),
  ];

  it('matches the word, its reading or its meaning', () => {
    expect(filterWords(words, { query: '医院' })).toHaveLength(1);
    expect(filterWords(words, { query: 'shū' })).toHaveLength(1);
    expect(filterWords(words, { query: 'hospital' })).toHaveLength(1);
    expect(filterWords(words, { query: 'HOSPITAL' })).toHaveLength(1);
  });

  it('narrows to one state, which is how "show me what I know" is asked', () => {
    expect(filterWords(words, { band: 'mature' }).map((w) => w.entry.id)).toEqual(['shu']);
    expect(filterWords(words, { band: 'unseen' }).map((w) => w.entry.id)).toEqual(['yiyuan']);
  });

  it('narrows to what is waiting', () => {
    expect(filterWords(words, { dueOnly: true }).map((w) => w.entry.id)).toEqual(['shu']);
  });
});
