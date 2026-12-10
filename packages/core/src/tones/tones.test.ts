import { describe, expect, it } from 'vitest';
import { applySandhi, findMinimalPairs, findSandhiWords, hasSandhi, toneless } from './index';
import type { LexicalEntry } from '../types/card';

function word(target: string, reading: string, tones: number[]): LexicalEntry {
  return {
    id: target,
    languageCode: 'zh',
    target,
    reading,
    meanings: [target],
    levelIds: ['hsk3-1'],
    examples: [],
    tags: [],
    tones,
  };
}

describe('words that differ only in tone', () => {
  const deck = [
    word('有', 'yǒu', [3]),
    word('又', 'yòu', [4]),
    word('油', 'yóu', [2]),
    word('书', 'shū', [1]),
    word('你好', 'nǐ hǎo', [3, 3]),
  ];

  it('finds the real contrasts in the deck', () => {
    const groups = findMinimalPairs(deck, 'zh');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.syllable).toBe('you');
    expect(groups[0]!.members.map((member) => member.entry.target)).toEqual(['油', '有', '又']);
  });

  it('puts them in tone order, so the group reads as a scale', () => {
    const [group] = findMinimalPairs(deck, 'zh');
    expect(group!.members.map((member) => member.tones[0])).toEqual([2, 3, 4]);
  });

  it('names the tones, because the answer is a name and not a number', () => {
    const [group] = findMinimalPairs(deck, 'zh');
    expect(group!.members.map((member) => member.names[0])).toEqual([
      'Second',
      'Third',
      'Fourth',
    ]);
  });

  it('ignores multi-syllable words', () => {
    /*
     * A two-syllable pair differing in one tone is a real contrast and a weak
     * drill: the other syllable tells them apart, which is the crutch this
     * exists to remove.
     */
    const pairs = findMinimalPairs(
      [word('东西', 'dōng xī', [1, 1]), word('东西', 'dōng xi', [1, 5])],
      'zh',
    );
    expect(pairs).toEqual([]);
  });

  it('takes one word per tone, since homophones make it unanswerable', () => {
    // 是 and 事 are both shì. Asking which is which by tone has no answer.
    const [group] = findMinimalPairs(
      [word('是', 'shì', [4]), word('事', 'shì', [4]), word('十', 'shí', [2])],
      'zh',
    );
    expect(group!.members).toHaveLength(2);
  });

  it('offers nothing for a language without tones', () => {
    expect(findMinimalPairs(deck, 'ja')).toEqual([]);
  });

  it('strips tone marks so the readings collide', () => {
    expect(toneless('yǒu')).toBe('you');
    expect(toneless('nǐ hǎo')).toBe('nihao');
  });
});

describe('what a word is actually said as', () => {
  it('turns a third before a third into a second', () => {
    // The one every learner meets on day one and is rarely told: 你好 is
    // written 3-3 and said 2-3.
    const { spoken, changes } = applySandhi('zh', [3, 3], '你好');
    expect(spoken).toEqual([2, 3]);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.rule).toMatch(/third tone before another third/i);
  });

  it('resolves a run of three from the right', () => {
    /*
     * Walking left to right changes the middle syllable and then wrongly
     * leaves the first alone. 我也好 is said 2-2-3.
     */
    expect(applySandhi('zh', [3, 3, 3], '我也好').spoken).toEqual([2, 2, 3]);
  });

  it('leaves a lone third alone', () => {
    expect(applySandhi('zh', [3, 1], '好吃').changes).toEqual([]);
  });

  it('knows 不 before a fourth tone', () => {
    const { spoken, changes } = applySandhi('zh', [4, 4], '不是');
    expect(spoken).toEqual([2, 4]);
    expect(changes[0]!.rule).toContain('不');
  });

  it('leaves 不 alone before anything else', () => {
    expect(applySandhi('zh', [4, 1], '不吃').changes).toEqual([]);
  });

  it('knows both halves of the 一 rule', () => {
    expect(applySandhi('zh', [1, 4], '一个').spoken).toEqual([2, 4]);
    expect(applySandhi('zh', [1, 1], '一天').spoken).toEqual([4, 1]);
  });

  it('only changes 不 and 一 when the word actually is 不 or 一', () => {
    // Keyed on the character, not on the tone: a 4 before a 4 is not 不.
    expect(applySandhi('zh', [4, 4], '看见').changes).toEqual([]);
  });

  it('does nothing for a language without tones', () => {
    expect(applySandhi('ja', [1, 2]).changes).toEqual([]);
  });

  it('picks the words in a deck that are said differently', () => {
    const deck = [word('你好', 'nǐ hǎo', [3, 3]), word('书', 'shū', [1]), word('不是', 'bú shì', [4, 4])];
    expect(findSandhiWords(deck, 'zh').map((entry) => entry.target)).toEqual(['你好', '不是']);
    expect(hasSandhi('zh', deck[1]!)).toBe(false);
  });
});
