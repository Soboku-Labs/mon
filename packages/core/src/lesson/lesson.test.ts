import { describe, expect, it } from 'vitest';
import {
  buildLesson,
  buildSession,
  chapterAt,
  lessonProgress,
  markChapter,
  markPaper,
  nextLessonChapter,
  remediate,
  stepsForChapter,
  type LessonStep,
} from './index';
import type { GrammarExercise } from '../grammar/exercises';
import type { ExamQuestion } from '../exam';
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
    const plan = buildSession({ points, status: () => 'fresh', questions });
    expect(plan.chapters).toHaveLength(3);
    expect(kinds(plan.steps).filter((kind) => kind === 'chapter')).toHaveLength(3);
  });

  it('opens on a chapter marker, then teaches', () => {
    const plan = buildSession({ points, status: () => 'fresh', questions });
    expect(plan.steps[0]!.kind).toBe('chapter');
    expect(plan.steps[1]!.kind).toBe('teach');
  });

  it('spreads the cards across the chapters rather than banking them', () => {
    // The cards belong to the work, not to a queue waiting behind it.
    const plan = buildSession({ points, status: () => 'fresh', questions, cardsPerChapter: 3 });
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
      status: (id) => (id === 'ja-wa' ? 'resting' : 'fresh'),
      questions: [],
      maxChapters: 2,
    });
    expect(plan.chapters.map((p) => p.id)).toEqual(['ja-ga', 'ja-wo']);
  });

  it('still gives a session to somebody who has been through everything', () => {
    // "Nothing left" is a worse answer than the oldest material again.
    const plan = buildSession({ points, status: () => 'resting', questions: [], maxChapters: 2 });
    expect(plan.chapters).toHaveLength(2);
  });

  it('ends rather than running forever', () => {
    const plan = buildSession({ points, status: () => 'fresh', questions, maxChapters: 2 });
    expect(plan.chapters).toHaveLength(2);
  });

  it('is empty where the language has no grammar at all', () => {
    const plan = buildSession({ points: [], status: () => 'fresh', questions });
    expect(plan.steps).toEqual([]);
  });

  it('knows which chapter any step belongs to', () => {
    const plan = buildSession({ points, status: () => 'fresh', questions: [] });
    expect(chapterAt(plan, 0)!.id).toBe('ja-wa');
    const second = kinds(plan.steps).indexOf('chapter', 1);
    expect(chapterAt(plan, second)!.id).toBe('ja-ga');
    expect(chapterAt(plan, second - 1)!.id).toBe('ja-wa');
  });

  it('does not count chapter markers as work', () => {
    const plan = buildSession({ points, status: () => 'fresh', questions: [] });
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
      status: () => 'fresh',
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
      status: () => 'fresh',
      questions: [],
      voices,
      maxChapters: 2,
    });
    const marks = kinds(plan.steps);
    // The one line goes to the first chapter, immediately before the next opens.
    expect(marks[marks.indexOf('voice') + 1]).toBe('chapter');
  });

  it('runs the session without any lines at all', () => {
    const plan = buildSession({ points: [POINT], status: () => 'fresh', questions: [] });
    expect(kinds(plan.steps)).not.toContain('voice');
    expect(plan.steps.length).toBeGreaterThan(0);
  });

  it('does not count a quotation as work done', () => {
    const voices = [
      { id: 'a', languageCode: 'ja' as const, text: 'a', translation: 'a line', who: 'x', source: 'y' },
    ];
    const plan = buildSession({ points: [POINT], status: () => 'fresh', questions: [], voices });
    expect(plan.total).toBe(plan.steps.length - 2); // the marker and the line
  });
});

describe('scheduling: what comes back, and when', () => {
  const points = [POINT, { ...POINT, id: 'ja-ga' }, { ...POINT, id: 'ja-wo' }];

  it('brings back what is due before teaching anything new', () => {
    const plan = buildSession({
      points,
      status: (id) => (id === 'ja-wo' ? 'due' : 'fresh'),
      questions: [],
      maxChapters: 2,
    });
    expect(plan.chapters[0]!.id).toBe('ja-wo');
  });

  it('still teaches one new point when the backlog could fill the sitting', () => {
    /*
     * Three due and three unread. A sitting that is nothing but reviews
     * teaches nothing, and a learner working through a syllabus would never
     * reach the next point.
     */
    const all = [...points, { ...POINT, id: 'ja-ni' }, { ...POINT, id: 'ja-de' }];
    const plan = buildSession({
      points: all,
      status: (id) => (['ja-wa', 'ja-ga', 'ja-wo'].includes(id) ? 'due' : 'fresh'),
      questions: [],
      maxChapters: 3,
    });
    expect(plan.modes).toEqual(['review', 'review', 'first']);
  });

  it('gives the whole sitting to the backlog when there is nothing new left', () => {
    const plan = buildSession({ points, status: () => 'due', questions: [], maxChapters: 3 });
    expect(plan.modes).toEqual(['review', 'review', 'review']);
  });

  it('falls back to resting points so a cleared queue is not an empty screen', () => {
    const plan = buildSession({ points, status: () => 'resting', questions: [], maxChapters: 2 });
    expect(plan.chapters).toHaveLength(2);
    expect(plan.modes).toEqual(['review', 'review']);
  });

  it('leaves resting points alone while anything is due or unread', () => {
    const plan = buildSession({
      points,
      status: (id) => (id === 'ja-wa' ? 'resting' : 'fresh'),
      questions: [],
      maxChapters: 2,
    });
    expect(plan.chapters.map((p) => p.id)).toEqual(['ja-ga', 'ja-wo']);
  });

  describe('a review is recall first, not a second reading', () => {
    it('drills before it explains', () => {
      const marks = kinds(buildLesson({ point: POINT, mode: 'review', questions: [] }).steps);
      expect(marks.indexOf('drill')).toBeLessThan(marks.indexOf('teach'));
    });

    it('explains before it drills the first time through', () => {
      const marks = kinds(buildLesson({ point: POINT, mode: 'first', questions: [] }).steps);
      expect(marks.indexOf('teach')).toBeLessThan(marks.indexOf('drill'));
    });

    it('does not reprint the background note', () => {
      const withNotes = { ...POINT, history: 'A sound change that the spelling never caught up with.' };
      expect(kinds(buildLesson({ point: withNotes, mode: 'review', questions: [] }).steps))
        .not.toContain('background');
      expect(kinds(buildLesson({ point: withNotes, mode: 'first', questions: [] }).steps))
        .toContain('background');
    });

    it('still teaches, rather than being a bare quiz', () => {
      const marks = kinds(buildLesson({ point: POINT, mode: 'review', questions: [] }).steps);
      expect(marks).toContain('teach');
      expect(marks).toContain('examples');
    });
  });
});

describe('marking a chapter', () => {
  const blank = (id: string): GrammarExercise => ({
    id,
    pointId: 'ja-wa',
    kind: 'blank',
    sentence: `___ ${id}`,
    answer: 'は',
    options: ['は', 'が', 'を', 'に'],
    gloss: 'a sentence',
  });

  const steps = (): LessonStep[] => [
    { kind: 'teach', point: POINT },
    { kind: 'drill', exercise: blank('d1') },
    { kind: 'drill', exercise: blank('d2') },
    {
      kind: 'drill',
      exercise: { id: 'm1', pointId: 'ja-wa', kind: 'match', pairs: [] },
    },
  ];

  it('counts the blanks and ignores what has no right answer', () => {
    // A matching exercise displays pairs and never asks for an answer.
    const result = markChapter(steps(), { d1: 'は', d2: 'は' });
    expect(result.gradeable).toBe(2);
    expect(result.correct).toBe(2);
    expect(result.passed).toBe(true);
  });

  it('counts unanswered as wrong', () => {
    // Otherwise skipping the hard half is the fastest way up the ladder.
    const result = markChapter(steps(), { d1: 'は' });
    expect(result.correct).toBe(1);
    expect(result.share).toBe(0.5);
    expect(result.passed).toBe(false);
  });

  it('marks the check, which supersedes the drills', () => {
    const withCheck: LessonStep[] = [
      ...steps(),
      {
        kind: 'check',
        questions: [
          {
            id: 'q1',
            sectionId: 'reading',
            kind: 'meaning',
            prompt: 'which one',
            options: [
              { id: 'a', label: 'a', correct: true },
              { id: 'b', label: 'b', correct: false },
            ],
            scored: true,
          },
        ],
      },
    ];
    /*
     * The drills are practice and may be retried until they turn green, so
     * they are not the measurement where a check exists. See "what a chapter
     * is actually marked on" below.
     */
    const result = markChapter(withCheck, { d1: 'は', d2: 'は', q1: 'a' });
    expect(result.gradeable).toBe(1);
    expect(result.correct).toBe(1);
  });

  it('passes at the mark the papers themselves use', () => {
    const three: LessonStep[] = [
      { kind: 'drill', exercise: blank('d1') },
      { kind: 'drill', exercise: blank('d2') },
      { kind: 'drill', exercise: blank('d3') },
    ];
    expect(markChapter(three, { d1: 'は', d2: 'は' }).passed).toBe(true); // 2/3
    expect(markChapter(three, { d1: 'は' }).passed).toBe(false); // 1/3
  });

  it('passes a chapter that had nothing to grade', () => {
    /*
     * A small deck with no check and no blanks. The alternative is a point
     * that can never advance through no fault of the learner.
     */
    const result = markChapter([{ kind: 'teach', point: POINT }], {});
    expect(result.gradeable).toBe(0);
    expect(result.passed).toBe(true);
  });

  it('cuts a session into the steps belonging to each chapter', () => {
    const plan = buildSession({
      points: [POINT, { ...POINT, id: 'ja-ga' }],
      status: () => 'fresh',
      questions: [],
      maxChapters: 2,
    });
    const first = stepsForChapter(plan, 0);
    expect(first[0]!.kind).toBe('chapter');
    expect(first.filter((step) => step.kind === 'chapter')).toHaveLength(1);
    expect(stepsForChapter(plan, 0).length + stepsForChapter(plan, 1).length).toBe(
      plan.steps.length,
    );
    expect(stepsForChapter(plan, 5)).toEqual([]);
  });
});

describe('each chapter’s check is its own', () => {
  const check = (): ExamQuestion[] => [
    {
      id: 'listening:0',
      sectionId: 'listening',
      kind: 'listening',
      prompt: 'a word',
      options: [
        { id: '0:c', label: 'right', correct: true },
        { id: '0:0', label: 'wrong', correct: false },
      ],
      scored: true,
    },
  ];

  const plan = () =>
    buildSession({
      points: [POINT, { ...POINT, id: 'ja-ga' }],
      status: () => 'fresh',
      questions: [],
      maxChapters: 2,
      checkFor: check,
    });

  it('does not number two chapters’ questions the same', () => {
    /*
     * A mock exam numbers by section and position, so every chapter built one
     * with the same ids. A screen holding answers by question id carried the
     * first chapter's choices into the second and showed it already answered.
     */
    const ids = plan().steps.flatMap((step) =>
      step.kind === 'check' ? step.questions.map((q) => q.id) : [],
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('marks the second chapter on its own answers', () => {
    const built = plan();
    const second = stepsForChapter(built, 1);
    const id = second.flatMap((s) => (s.kind === 'check' ? s.questions.map((q) => q.id) : []))[0]!;
    // Answering the first chapter must leave the second ungraded, not passed.
    const firstId = stepsForChapter(built, 0).flatMap((s) =>
      s.kind === 'check' ? s.questions.map((q) => q.id) : [],
    )[0]!;
    expect(markChapter(second, { [firstId]: '0:c' }).correct).toBe(0);
    expect(markChapter(second, { [id]: '0:c' }).correct).toBe(1);
  });
});

describe('the paper that closes the sitting', () => {
  const points = [POINT, { ...POINT, id: 'ja-ga' }];
  const paper = (): ExamQuestion[] => [
    {
      id: 'grammar:0',
      sectionId: 'grammar',
      kind: 'gap',
      prompt: '＿＿ marks it',
      options: [
        { id: 'a', label: 'は', correct: true },
        { id: 'b', label: 'が', correct: false },
      ],
      scored: true,
    },
  ];

  const built = () =>
    buildSession({
      points,
      status: () => 'fresh',
      questions: [],
      maxChapters: 2,
      paperFor: paper,
    });

  it('comes last, after the chapters and the closing line', () => {
    const marks = kinds(built().steps);
    expect(marks[marks.length - 1]).toBe('paper');
  });

  it('covers everything the sitting taught', () => {
    const plan = built();
    const step = plan.steps.find((s) => s.kind === 'paper');
    expect(step?.kind === 'paper' && step.points.map((p) => p.id)).toEqual(['ja-wa', 'ja-ga']);
  });

  it('is not folded into the last chapter when that chapter is marked', () => {
    /*
     * The paper sits after the last chapter's steps, so a slice running to
     * the end of the plan marked that chapter on questions about all of them.
     */
    const plan = built();
    expect(kinds(stepsForChapter(plan, 1))).not.toContain('paper');
  });

  it('is left out where there is nothing to ask', () => {
    const plan = buildSession({ points, status: () => 'fresh', questions: [], maxChapters: 2 });
    expect(kinds(plan.steps)).not.toContain('paper');
  });

  it('is not counted as a marker, because sitting it is work', () => {
    const plan = built();
    expect(plan.total).toBe(plan.steps.filter((s) => !['chapter', 'voice'].includes(s.kind)).length);
  });
});

describe('going through it again after a fail', () => {
  const check = (label: string): ExamQuestion[] => [
    {
      id: `${label}:0`,
      sectionId: 'grammar',
      kind: 'gap',
      prompt: `＿＿ ${label}`,
      options: [
        { id: 'a', label: 'は', correct: true },
        { id: 'b', label: 'が', correct: false },
      ],
      scored: true,
    },
  ];

  const built = () =>
    buildSession({
      points: [POINT, { ...POINT, id: 'ja-ga' }],
      status: () => 'fresh',
      questions: [],
      maxChapters: 2,
      checkFor: () => check('first'),
    });

  it('puts the teaching back, right after the check that failed', () => {
    const plan = remediate(built(), 0, { check: check('second'), share: 0.2 });
    const marks = kinds(plan.steps);
    const firstCheck = marks.indexOf('check');
    expect(marks[firstCheck + 1]).toBe('again');
    expect(marks.slice(firstCheck).includes('teach')).toBe(true);
  });

  it('asks again from a different paper, not the same one', () => {
    // Otherwise passing means remembering which option was green.
    const plan = remediate(built(), 0, { check: check('second') });
    const asked = stepsForChapter(plan, 0).flatMap((step) =>
      step.kind === 'check' ? step.questions.map((q) => q.prompt) : [],
    );
    expect(asked).toHaveLength(2);
    expect(new Set(asked).size).toBe(2);
  });

  it('does not disturb the chapters after it', () => {
    const before = built();
    const after = remediate(before, 0, { check: check('second') });
    expect(after.chapters.map((p) => p.id)).toEqual(before.chapters.map((p) => p.id));
    expect(kinds(stepsForChapter(after, 1))).toEqual(kinds(stepsForChapter(before, 1)));
  });

  it('counts the repeat as work, but not its heading', () => {
    const before = built();
    const after = remediate(before, 0, { check: check('second') });
    // teach + examples + pitfall + check added; the 'again' heading is not work.
    expect(after.total).toBeGreaterThan(before.total);
    expect(after.total).toBe(after.steps.filter((s) => !['chapter', 'voice', 'again'].includes(s.kind)).length);
  });

  it('does nothing for a chapter that never had a check', () => {
    const plan = buildSession({
      points: [POINT],
      status: () => 'fresh',
      questions: [],
      maxChapters: 1,
    });
    expect(remediate(plan, 0, { check: check('second') })).toEqual(plan);
  });

  it('does nothing for a chapter that is not in the sitting', () => {
    const plan = built();
    expect(remediate(plan, 7, { check: check('second') })).toEqual(plan);
  });
});

describe('what the closing paper decides', () => {
  const wa = POINT;
  const ga = { ...POINT, id: 'ja-ga', form: 'が', title: 'が marks the subject' };

  const q = (id: string, pointId: string, right: string): ExamQuestion => ({
    id,
    sectionId: 'grammar',
    kind: 'gap',
    prompt: `＿＿ ${id}`,
    pointId,
    options: [
      { id: 'a', label: 'は', correct: right === 'a' },
      { id: 'b', label: 'が', correct: right === 'b' },
      { id: 'c', label: 'を', correct: right === 'c' },
    ],
    scored: true,
  });

  const questions = [
    q('g0', 'ja-wa', 'a'),
    q('g1', 'ja-wa', 'a'),
    q('g2', 'ja-ga', 'b'),
    q('g3', 'ja-ga', 'b'),
  ];

  it('reports each construct on its own', () => {
    const marks = markPaper(questions, { g0: 'a', g1: 'a', g2: 'b', g3: 'c' }, [wa, ga]);
    expect(marks.map((each) => each.point.id)).toEqual(['ja-wa', 'ja-ga']);
    expect(marks[0]!.result.passed).toBe(true);
    expect(marks[1]!.result.correct).toBe(1);
    expect(marks[1]!.result.passed).toBe(false);
  });

  it('counts unanswered against the construct, as the paper does', () => {
    const marks = markPaper(questions, { g0: 'a', g1: 'a' }, [wa, ga]);
    expect(marks[1]!.result.correct).toBe(0);
    expect(marks[1]!.result.passed).toBe(false);
  });

  it('says nothing about a point the paper never asked about', () => {
    /*
     * Silence, not a zero. A point the paper did not examine has not been
     * failed by it, and recording one would send a construct back down the
     * ladder for a question it was never asked.
     */
    const other = { ...POINT, id: 'ja-wo' };
    const marks = markPaper(questions, {}, [wa, ga, other]);
    expect(marks.map((each) => each.point.id)).not.toContain('ja-wo');
  });

  it('passes at the same mark the chapters do', () => {
    const three = [q('a0', 'ja-wa', 'a'), q('a1', 'ja-wa', 'a'), q('a2', 'ja-wa', 'a')];
    expect(markPaper(three, { a0: 'a', a1: 'a' }, [wa])[0]!.result.passed).toBe(true);
    expect(markPaper(three, { a0: 'a' }, [wa])[0]!.result.passed).toBe(false);
  });
});

describe('what a chapter is actually marked on', () => {
  const blank = (id: string): GrammarExercise => ({
    id,
    pointId: 'ja-wa',
    kind: 'blank',
    sentence: `＿＿ ${id}`,
    answer: 'は',
    options: ['は', 'が', 'を'],
    gloss: 'a sentence',
  });

  const question = (id: string): ExamQuestion => ({
    id,
    sectionId: 'grammar',
    kind: 'gap',
    prompt: `＿＿ ${id}`,
    options: [
      { id: 'a', label: 'は', correct: true },
      { id: 'b', label: 'が', correct: false },
    ],
    scored: true,
  });

  it('ignores the drills when there is a check', () => {
    /*
     * A drill says at once whether you were right and nothing stops you
     * trying the next option until one turns green. A question you may retry
     * until it is correct measures persistence, not knowledge — and a robot
     * walking the flow passed three chapters this way without reading a word.
     */
    const steps: LessonStep[] = [
      { kind: 'drill', exercise: blank('d1') },
      { kind: 'drill', exercise: blank('d2') },
      { kind: 'check', questions: [question('q1'), question('q2')] },
    ];
    const result = markChapter(steps, { d1: 'は', d2: 'は', q1: 'b', q2: 'b' });
    expect(result.gradeable).toBe(2);
    expect(result.correct).toBe(0);
    expect(result.passed).toBe(false);
  });

  it('falls back to the drills where no check could be built', () => {
    // Something is better than passing every chapter by default.
    const steps: LessonStep[] = [
      { kind: 'drill', exercise: blank('d1') },
      { kind: 'drill', exercise: blank('d2') },
    ];
    expect(markChapter(steps, { d1: 'は', d2: 'は' }).passed).toBe(true);
    expect(markChapter(steps, { d1: 'が', d2: 'が' }).passed).toBe(false);
  });
});
