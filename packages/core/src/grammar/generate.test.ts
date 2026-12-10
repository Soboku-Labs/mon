import { describe, expect, it } from 'vitest';
import { buildGrammarRequest, parseGrammarPoints } from './generate';
import { buildGrammarExercises } from './exercises';

const OPTIONS = { languageCode: 'zh' as const, levelId: 'hsk3-3', model: 'a-model' };

const ONE_POINT = [
  'FORM: 把',
  'TITLE: Moving the object forward with 把',
  'SUMMARY: Puts the object before the verb to say what happened to it.',
  'PATTERN: S 把 O V',
  'EXPLANATION: 把 moves the object in front of the verb when the sentence is about what was done to that object.',
  'EXAMPLE: 我把书放在桌子上。| wǒ bǎ shū fàng zài zhuōzi shàng | I put the book on the table.',
  'EXAMPLE: 他把门关了。| tā bǎ mén guān le | He closed the door.',
  'PITFALL: The verb cannot stand alone — 把 needs a result, so 我把书看 is wrong.',
].join('\n');

describe('what the model is asked for', () => {
  const request = buildGrammarRequest({
    languageCode: 'zh',
    levelId: 'hsk3-3',
    vocabulary: [{ target: '书', reading: 'shū', meanings: ['book'] }],
    count: 5,
  });

  it('grounds the examples in the level’s own words', () => {
    /*
     * Without this the model writes correct sentences out of whatever
     * vocabulary it likes, and a learner three hundred words into HSK 3 meets
     * an example with four words they have never seen.
     */
    expect(request.user).toContain('书');
    expect(request.user).toContain('shū');
  });

  it('insists every example contains the form', () => {
    // The exercise machinery turns examples into fill-the-blanks by removing
    // the form. An example without it teaches nothing and drills nothing.
    expect(request.system).toMatch(/MUST contain the FORM/);
  });

  it('would rather have fewer points than invented ones', () => {
    expect(request.system).toMatch(/fewer correct points is better/);
  });

  it('can be told what not to repeat', () => {
    const second = buildGrammarRequest({
      languageCode: 'zh',
      levelId: 'hsk3-3',
      vocabulary: [],
      count: 3,
      covered: ['是', '了'],
    });
    expect(second.system).toContain('是, 了');
  });
});

describe('reading back a generated point', () => {
  it('takes the fields and the examples', () => {
    const [point] = parseGrammarPoints(ONE_POINT, OPTIONS);

    expect(point!.form).toBe('把');
    expect(point!.pattern).toBe('S 把 O V');
    expect(point!.pitfall).toMatch(/needs a result/);
    expect(point!.examples).toHaveLength(2);
    expect(point!.examples[0]!.gloss).toBe('I put the book on the table.');
    expect(point!.generated).toBe(true);
  });

  it('drops an example that does not contain the form', () => {
    /*
     * Checked rather than asked for and hoped. A model that drifts into
     * demonstrating a different pattern produces a sentence that is fine
     * Chinese and useless here, and it would become a fill-the-blank with no
     * blank to fill.
     */
    const [point] = parseGrammarPoints(
      `${ONE_POINT}\nEXAMPLE: 我喜欢书。| wǒ xǐhuān shū | I like books.`,
      OPTIONS,
    );
    expect(point!.examples.map((example) => example.target)).not.toContain('我喜欢书。');
  });

  it('drops a point whose examples all miss the form', () => {
    const none = ONE_POINT.replace(/EXAMPLE: 我把书.*\n/, '').replace(/EXAMPLE: 他把门.*\n/, '');
    expect(parseGrammarPoints(`${none}\nEXAMPLE: 我喜欢书。| x | I like books.`, OPTIONS)).toEqual(
      [],
    );
  });

  it('drops a point with no pitfall, which is usually a point with nothing to say', () => {
    expect(parseGrammarPoints(ONE_POINT.replace(/PITFALL:.*/, ''), OPTIONS)).toEqual([]);
  });

  it('keeps the good blocks when one is malformed', () => {
    /*
     * The whole reason this is blocks of labelled lines and not a JSON array:
     * one bad block costs one point, where one stray brace would cost the
     * level.
     */
    const points = parseGrammarPoints(
      `${ONE_POINT}\n---\nFORM: 了\n(the model lost its way here)\n---\n${ONE_POINT.replace('FORM: 把', 'FORM: 被').replace(/把/g, '被')}`,
      OPTIONS,
    );
    expect(points.map((point) => point.form)).toEqual(['把', '被']);
  });

  it('does not take the same point twice', () => {
    const points = parseGrammarPoints(`${ONE_POINT}\n---\n${ONE_POINT}`, OPTIONS);
    expect(points).toHaveLength(1);
  });

  it('gives a non-Latin form a stable id', () => {
    const [first] = parseGrammarPoints(ONE_POINT, OPTIONS);
    const [again] = parseGrammarPoints(ONE_POINT, OPTIONS);
    expect(first!.id).toBe(again!.id);
    expect(first!.id).toMatch(/^zh-gen-/);
  });

  it('survives a missing reading column', () => {
    const point = parseGrammarPoints(
      ONE_POINT.replace(
        'EXAMPLE: 我把书放在桌子上。| wǒ bǎ shū fàng zài zhuōzi shàng | I put the book on the table.',
        'EXAMPLE: 我把书放在桌子上。| I put the book on the table.',
      ),
      OPTIONS,
    )[0]!;

    // The translation is the column a learner cannot do without, so two
    // columns means the reading was dropped rather than the gloss.
    expect(point.examples[0]!.gloss).toBe('I put the book on the table.');
    expect(point.examples[0]!.reading).toBe('');
  });
});

describe('a generated point is a real point', () => {
  it('feeds the exercise machinery like any other', () => {
    /*
     * The payoff for making this a GrammarPoint rather than a new type: every
     * generated point is immediately practisable through the matching,
     * fill-the-blank, typing and recall exercises that already exist.
     */
    const [point] = parseGrammarPoints(ONE_POINT, OPTIONS);
    const exercises = buildGrammarExercises(point!);

    expect(exercises.length).toBeGreaterThan(0);
    expect(exercises.some((exercise) => exercise.kind === 'blank')).toBe(true);
  });
});
