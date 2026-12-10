import { describe, expect, it } from 'vitest';
import { buildLesson, lessonProgress, nextLessonChapter } from './index';
import type { GrammarPoint } from '../grammar';
import type { Question } from '../answer';

const POINT: GrammarPoint = {
  id: 'ja-wa',
  languageCode: 'ja',
  levelId: 'jlpt-n5',
  form: 'は',
  title: 'Marking the topic with は',
  summary: 'Says what the sentence is about.',
  pattern: 'N は ...',
  explanation: 'は marks the topic, which is not the same as the subject.',
  examples: [
    { target: '私は学生です。', reading: 'watashi wa gakusei desu', gloss: 'I am a student.' },
    { target: '今日は暑いです。', reading: 'kyou wa atsui desu', gloss: 'Today is hot.' },
    { target: 'これは本です。', reading: 'kore wa hon desu', gloss: 'This is a book.' },
  ],
  pitfall: 'Written は but said wa when it is the particle.',
};

function question(id: string): Question {
  return {
    card: {
      card: { id, entryId: id, kind: 'recognition' } as never,
      entry: { id, target: id, reading: id, meanings: [id] } as never,
    },
    mode: 'choice',
    options: [],
    previews: {} as never,
  };
}

const kinds = (steps: { kind: string }[]) => steps.map((step) => step.kind);

describe('a chapter teaches before it tests', () => {
  const chapter = buildLesson({ point: POINT, questions: [question('a'), question('b')] });

  it('never opens on a flashcard', () => {
    /*
     * The whole reason this exists. The app opened on a button reading
     * "Study" that went straight to a queue, so cards were not a study format
     * but the only one. A chapter that began with a card would be the same
     * thing with a longer walk to it.
     */
    expect(chapter.steps[0]!.kind).toBe('teach');
  });

  it('shows the point in use before drilling it', () => {
    // The drills are built out of the examples: a fill-the-blank on a
    // sentence nobody has read is a guess rather than a question.
    const order = kinds(chapter.steps);
    expect(order.indexOf('examples')).toBeLessThan(order.indexOf('drill'));
  });

  it('keeps the pitfall for once the pattern is familiar', () => {
    const order = kinds(chapter.steps);
    expect(order.indexOf('pitfall')).toBeGreaterThan(order.indexOf('drill'));
  });

  it('leaves out a pitfall there is nothing to say for', () => {
    const bare = buildLesson({ point: { ...POINT, pitfall: undefined }, questions: [] });
    expect(kinds(bare.steps)).not.toContain('pitfall');
  });
});

describe('cards are woven in, not stacked up', () => {
  it('spreads them between the teaching rather than in a block', () => {
    const chapter = buildLesson({
      point: POINT,
      questions: ['a', 'b', 'c', 'd'].map(question),
    });
    const order = kinds(chapter.steps);

    // Not one run: six cards in a row is a queue again, and the grammar in
    // front of it stops being the subject.
    const runs = order.join(' ').match(/(?:card ?)+/g) ?? [];
    expect(runs.length).toBeGreaterThan(1);
  });

  it('takes every card it was given rather than keeping a shape', () => {
    const questions = Array.from({ length: 6 }, (_, i) => question(`q${i}`));
    const chapter = buildLesson({ point: POINT, questions });
    expect(kinds(chapter.steps).filter((kind) => kind === 'card')).toHaveLength(6);
  });

  it('caps how many it will weave in', () => {
    // More than this and it is a queue with a lesson on top of it.
    const questions = Array.from({ length: 40 }, (_, i) => question(`q${i}`));
    const chapter = buildLesson({ point: POINT, questions, maxCards: 6 });
    expect(kinds(chapter.steps).filter((kind) => kind === 'card')).toHaveLength(6);
  });

  it('is a lesson with no cards due at all', () => {
    const chapter = buildLesson({ point: POINT, questions: [] });
    expect(kinds(chapter.steps)).not.toContain('card');
    expect(chapter.steps.length).toBeGreaterThan(2);
  });
});

describe('the check at the end', () => {
  const check = [{ id: 'c1' }, { id: 'c2' }] as never[];

  it('comes last, once', () => {
    const chapter = buildLesson({ point: POINT, questions: [question('a')], check });
    const order = kinds(chapter.steps);
    expect(order[order.length - 1]).toBe('check');
    expect(order.filter((kind) => kind === 'check')).toHaveLength(1);
  });

  it('is left out where there is not enough to build one', () => {
    const chapter = buildLesson({ point: POINT, questions: [] });
    expect(kinds(chapter.steps)).not.toContain('check');
  });

  it('sits outside the progress bar, so the bar fills on reaching it', () => {
    const chapter = buildLesson({ point: POINT, questions: [question('a')], check });
    expect(chapter.taught).toBe(chapter.steps.length - 1);
    expect(lessonProgress(chapter, chapter.taught)).toBe(1);
  });
});

describe('which chapter opens', () => {
  const points = [POINT, { ...POINT, id: 'ja-ga' }, { ...POINT, id: 'ja-wo' }];

  it('is the first one not practised', () => {
    expect(nextLessonChapter(points, (id) => id === 'ja-wa')!.id).toBe('ja-ga');
  });

  it('comes back round rather than running out', () => {
    // "Nothing left" is a worse answer than "this one again".
    expect(nextLessonChapter(points, () => true)!.id).toBe('ja-wa');
  });

  it('is nothing at all where the language has no grammar yet', () => {
    expect(nextLessonChapter([], () => false)).toBeUndefined();
  });
});
