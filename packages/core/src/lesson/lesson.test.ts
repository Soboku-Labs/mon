import { describe, expect, it } from 'vitest';
import { buildLesson, buildSession, chapterAt, lessonProgress, nextLessonChapter } from './index';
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


describe('a session, which a chapter starts rather than is', () => {
  const points = [POINT, { ...POINT, id: 'ja-ga', form: 'が' }, { ...POINT, id: 'ja-wo', form: 'を' }];
  const questions = Array.from({ length: 9 }, (_, i) => question(`q${i}`));

  it('chains chapters instead of stopping after one', () => {
    /*
     * The first version ended every chapter on "Chapter done — Next chapter
     * / Back to the day". That is a dead end dressed as a choice: the learner
     * decides what to do next at the moment they have least reason to, and
     * the usual answer to a question like that is to close the tab.
     */
    const plan = buildSession({ points, learned: () => false, questions });
    expect(plan.chapters).toHaveLength(3);
    expect(kinds(plan.steps).filter((kind) => kind === 'chapter')).toHaveLength(3);
  });

  it('opens on a chapter marker, then teaches', () => {
    const plan = buildSession({ points, learned: () => false, questions });
    expect(plan.steps[0]!.kind).toBe('chapter');
    expect(plan.steps[1]!.kind).toBe('teach');
  });

  it('spreads the cards across the chapters rather than banking them', () => {
    // The cards belong to the work, not to a queue waiting behind it.
    const plan = buildSession({ points, learned: () => false, questions, cardsPerChapter: 3 });
    const marks = kinds(plan.steps);
    const chapterStarts = marks.flatMap((kind, i) => (kind === 'chapter' ? [i] : []));
    const inFirst = marks.slice(chapterStarts[0], chapterStarts[1]).filter((k) => k === 'card');
    const inLast = marks.slice(chapterStarts[2]).filter((k) => k === 'card');
    expect(inFirst.length).toBeGreaterThan(0);
    expect(inLast.length).toBeGreaterThan(0);
  });

  it('takes unpractised chapters before ones already seen', () => {
    const plan = buildSession({
      points,
      learned: (id) => id === 'ja-wa',
      questions: [],
      maxChapters: 2,
    });
    expect(plan.chapters.map((p) => p.id)).toEqual(['ja-ga', 'ja-wo']);
  });

  it('still gives a session to somebody who has been through everything', () => {
    // "Nothing left" is a worse answer than the oldest material again.
    const plan = buildSession({ points, learned: () => true, questions: [], maxChapters: 2 });
    expect(plan.chapters).toHaveLength(2);
  });

  it('ends rather than running forever', () => {
    const plan = buildSession({ points, learned: () => false, questions, maxChapters: 2 });
    expect(plan.chapters).toHaveLength(2);
  });

  it('is empty where the language has no grammar at all', () => {
    const plan = buildSession({ points: [], learned: () => false, questions });
    expect(plan.steps).toEqual([]);
  });

  it('knows which chapter any step belongs to', () => {
    const plan = buildSession({ points, learned: () => false, questions: [] });
    expect(chapterAt(plan, 0)!.id).toBe('ja-wa');
    const second = kinds(plan.steps).indexOf('chapter', 1);
    expect(chapterAt(plan, second)!.id).toBe('ja-ga');
    expect(chapterAt(plan, second - 1)!.id).toBe('ja-wa');
  });

  it('does not count chapter markers as work', () => {
    const plan = buildSession({ points, learned: () => false, questions: [] });
    expect(plan.total).toBe(plan.steps.length - plan.chapters.length);
  });
});

describe('the background, and a line to close on', () => {
  const withNotes: GrammarPoint = {
    ...POINT,
    history: 'Written は and said wa, because a sound change happened and the spelling never caught up.',
    culture: 'は is also how a sentence is politely left unfinished.',
  };

  it('puts where-it-came-from between seeing the pattern and using it', () => {
    const marks = kinds(buildLesson({ point: withNotes, questions: [] }).steps);
    expect(marks.indexOf('background')).toBeGreaterThan(marks.indexOf('examples'));
    expect(marks.indexOf('background')).toBeLessThan(marks.indexOf('drill'));
  });

  it('leaves it out where nothing is written, rather than showing an empty heading', () => {
    // Every generated point is in this position.
    expect(kinds(buildLesson({ point: POINT, questions: [] }).steps)).not.toContain('background');
  });

  it('shows it where only one of the two is written', () => {
    const onlyHistory = { ...POINT, history: 'It used to mean something else entirely.' };
    expect(kinds(buildLesson({ point: onlyHistory, questions: [] }).steps)).toContain('background');
  });

  it('closes each chapter with a different line', () => {
    const voices = ['a', 'b', 'c'].map((id) => ({
      id,
      languageCode: 'ja' as const,
      text: id,
      translation: 'a line',
      who: 'ことわざ',
      source: 'proverb',
    }));
    const plan = buildSession({
      points: [POINT, { ...POINT, id: 'ja-ga' }, { ...POINT, id: 'ja-wo' }],
      learned: () => false,
      questions: [],
      voices,
    });
    const said = plan.steps.flatMap((step) => (step.kind === 'voice' ? [step.voice.id] : []));
    expect(said).toHaveLength(3);
    expect(new Set(said).size).toBe(3);
  });

  it('puts the line after the chapter rather than in the middle of it', () => {
    const voices = [
      { id: 'a', languageCode: 'ja' as const, text: 'a', translation: 'a line', who: 'x', source: 'y' },
    ];
    const plan = buildSession({
      points: [POINT, { ...POINT, id: 'ja-ga' }],
      learned: () => false,
      questions: [],
      voices,
      maxChapters: 2,
    });
    const marks = kinds(plan.steps);
    // The one line goes to the first chapter, immediately before the next opens.
    expect(marks[marks.indexOf('voice') + 1]).toBe('chapter');
  });

  it('runs the session without any lines at all', () => {
    const plan = buildSession({ points: [POINT], learned: () => false, questions: [] });
    expect(kinds(plan.steps)).not.toContain('voice');
    expect(plan.steps.length).toBeGreaterThan(0);
  });

  it('does not count a quotation as work done', () => {
    const voices = [
      { id: 'a', languageCode: 'ja' as const, text: 'a', translation: 'a line', who: 'x', source: 'y' },
    ];
    const plan = buildSession({ points: [POINT], learned: () => false, questions: [], voices });
    expect(plan.total).toBe(plan.steps.length - 2); // the marker and the line
  });
});
