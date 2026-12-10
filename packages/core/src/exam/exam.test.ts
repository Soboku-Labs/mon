import { describe, expect, it } from 'vitest';
import { buildMockExam, canSitExam, markExam } from './index';
import { getExamLevel } from '../exams';
import type { LexicalEntry } from '../types/card';

function deck(n: number): LexicalEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `w${i}`,
    languageCode: 'zh' as const,
    target: `词${i}`,
    reading: `ci${i}`,
    meanings: [`meaning ${i}`],
    levelIds: ['hsk3-1'],
    examples:
      i % 3 === 0 ? [{ target: `我有词${i}。`, reading: '', translation: `I have word ${i}.` }] : [],
    tags: [],
  }));
}

const LEVEL = getExamLevel('hsk3-1');

describe('a paper in the exam’s shape', () => {
  const exam = buildMockExam({ level: LEVEL, languageCode: 'zh', entries: deck(60) });

  it('has the sections the published standard lists', () => {
    expect(exam.sections.map((s) => s.section.id)).toEqual(['listening', 'reading', 'speaking']);
  });

  it('takes the pass mark from the standard rather than inventing one', () => {
    // HSK 3.0 level 1: 180 of 300.
    expect(exam.passFraction).toBeCloseTo(180 / 300);
  });

  it('gives every question four options', () => {
    for (const { questions } of exam.sections) {
      for (const question of questions.filter((q) => q.scored)) {
        expect(question.options).toHaveLength(4);
        expect(question.options.filter((o) => o.correct)).toHaveLength(1);
      }
    }
  });

  it('builds the same paper from the same seed', () => {
    const again = buildMockExam({ level: LEVEL, languageCode: 'zh', entries: deck(60) });
    expect(again.sections[0]!.questions.map((q) => q.prompt)).toEqual(
      exam.sections[0]!.questions.map((q) => q.prompt),
    );
  });

  it('only uses words in the level’s scope', () => {
    const mixed = [...deck(30), { ...deck(1)[0]!, id: 'far', levelIds: ['hsk3-6'] }];
    const built = buildMockExam({ level: LEVEL, languageCode: 'zh', entries: mixed });
    const ids = built.sections.flatMap((s) => s.questions.map((q) => q.entryId));
    expect(ids).not.toContain('far');
  });
});

describe('what can and cannot be marked', () => {
  const exam = buildMockExam({ level: LEVEL, languageCode: 'zh', entries: deck(60) });

  it('presents speaking and leaves it unscored', () => {
    /*
     * HSK 3.0 examines speaking from level 1. Dropping the section would
     * flatter the result; guessing a score would invent one. So it is sat and
     * left open, and the total says so.
     */
    const speaking = exam.sections.find((s) => s.section.id === 'speaking')!;
    expect(speaking.questions.length).toBeGreaterThan(0);
    expect(speaking.questions.every((q) => !q.scored)).toBe(true);
    expect(exam.scoredQuestions).toBe(
      exam.sections.flatMap((s) => s.questions).filter((q) => q.scored).length,
    );
  });

  it('marks a perfect paper as a pass', () => {
    const answers: Record<string, string> = {};
    for (const { questions } of exam.sections) {
      for (const question of questions.filter((q) => q.scored)) {
        answers[question.id] = question.options.find((o) => o.correct)!.id;
      }
    }
    const result = markExam(exam, answers);
    expect(result.correct).toBe(result.scored);
    expect(result.passed).toBe(true);
    expect(result.missed).toEqual([]);
  });

  it('counts an unanswered question as wrong', () => {
    /*
     * Running out of time is a wrong answer. A paper that forgave blanks
     * would not measure the thing it exists to measure — people who know five
     * thousand words still fail on timing.
     */
    const result = markExam(exam, {});
    expect(result.correct).toBe(0);
    expect(result.passed).toBe(false);
    expect(result.missed.length).toBe(result.scored);
  });

  it('reports each section, because one of them is the weak one', () => {
    const result = markExam(exam, {});
    expect(result.bySection.map((s) => s.sectionId)).toContain('listening');
    expect(result.bySection.find((s) => s.sectionId === 'speaking')!.scored).toBe(0);
  });
});

describe('whether a paper can be sat at all', () => {
  it('refuses on a deck too small for four distinct options', () => {
    expect(canSitExam(deck(8), 'hsk3-1', 'zh')).toBe(false);
    expect(canSitExam(deck(40), 'hsk3-1', 'zh')).toBe(true);
  });
});
