import { describe, expect, it } from 'vitest';
import { buildConstructQuestions } from './constructs';
import { getGrammarPoints } from '../grammar';
import type { GrammarPoint } from '../grammar';

/**
 * The check used to be vocabulary wearing a grammar label.
 *
 * A chapter taught 是 and then asked for the meaning of 星期 under a heading
 * reading "on what this chapter covered". These tests are mostly about one
 * claim: a question built for a point has that point's form, pattern or
 * sentences in it, and a learner who knows the construct can answer it.
 */
describe('questions about the construct', () => {
  const zh = getGrammarPoints('zh');
  const shi = zh.find((point) => point.id === 'zh-shi')!;

  it('asks about the point it was given', () => {
    const questions = buildConstructQuestions({ points: [shi], pool: zh, count: 5 });
    expect(questions.length).toBeGreaterThan(2);

    for (const question of questions) {
      const right = question.options.find((option) => option.correct)!;
      const mentions =
        question.prompt.includes('是') ||
        right.label.includes('是') ||
        shi.examples.some((example) => example.gloss === right.label);
      expect(mentions, `${question.prompt} / ${right.label}`).toBe(true);
    }
  });

  it('never leaves a question without a right answer', () => {
    for (const point of zh) {
      for (const question of buildConstructQuestions({ points: [point], pool: zh, count: 6 })) {
        expect(question.options.filter((option) => option.correct), question.prompt).toHaveLength(1);
      }
    }
  });

  it('never offers the same label twice', () => {
    // Two identical options means one of them is a wrong answer that is right.
    for (const point of zh) {
      for (const question of buildConstructQuestions({ points: [point], pool: zh, count: 6 })) {
        const labels = question.options.map((option) => option.label);
        expect(new Set(labels).size, question.prompt).toBe(labels.length);
      }
    }
  });

  it('never gives fewer than three options', () => {
    // Two options is a coin toss dressed up as a question.
    for (const point of zh) {
      for (const question of buildConstructQuestions({ points: [point], pool: zh, count: 6 })) {
        expect(question.options.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('does not put the answer in the sentence it blanked', () => {
    const questions = buildConstructQuestions({ points: zh, pool: zh, count: 20 });
    for (const question of questions.filter((q) => q.kind === 'gap')) {
      for (const option of question.options.filter((o) => !o.correct)) {
        // A distractor already visible in the sentence is visibly not the answer.
        expect(question.prompt.includes(option.label), question.prompt).toBe(false);
      }
    }
  });

  it('spreads a paper across every point it covers', () => {
    /*
     * Taking the first five from a flat list spent the whole check on the
     * first chapter and never reached the third.
     */
    const three = zh.slice(0, 3);
    const questions = buildConstructQuestions({ points: three, pool: zh, count: 6 });
    const forms = three.map((point) => point.form.split(' ')[0]!);
    const covered = forms.filter((form) =>
      questions.some((q) => q.prompt.includes(form) || q.options.some((o) => o.label.includes(form))),
    );
    expect(covered.length).toBeGreaterThanOrEqual(2);
  });

  it('gives every question in a section its own id', () => {
    const questions = buildConstructQuestions({ points: zh, pool: zh, count: 10 });
    const ids = questions.map((question) => question.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is the same paper twice for the same seed, and a different one otherwise', () => {
    const a = buildConstructQuestions({ points: zh, pool: zh, count: 6, seed: 3 });
    const b = buildConstructQuestions({ points: zh, pool: zh, count: 6, seed: 3 });
    const c = buildConstructQuestions({ points: zh, pool: zh, count: 6, seed: 9 });
    expect(a.map((q) => q.prompt)).toEqual(b.map((q) => q.prompt));
    expect(a.map((q) => q.prompt)).not.toEqual(c.map((q) => q.prompt));
  });

  it('builds nothing rather than something broken for a point with no pool', () => {
    const lonely: GrammarPoint = { ...shi, examples: [] };
    expect(buildConstructQuestions({ points: [lonely], pool: [], count: 5 })).toEqual([]);
  });

  it('works for every language, not only the one it was written against', () => {
    for (const code of ['zh', 'ja', 'ko', 'vi'] as const) {
      const points = getGrammarPoints(code);
      const questions = buildConstructQuestions({ points, pool: points, count: 8 });
      expect(questions.length, code).toBeGreaterThan(4);
    }
  });
});

describe('a check must not answer itself', () => {
  const zh = getGrammarPoints('zh');

  it('never shows a sentence intact and also with a gap in it', () => {
    /*
     * A check asked for the meaning of 他是我哥哥。 and, three questions
     * later, which form fills 他＿＿我哥哥。 — printing the answer to the
     * second question in the first.
     */
    for (const point of zh) {
      const questions = buildConstructQuestions({ points: [point], pool: zh, count: 6 });
      const shown = questions.filter((q) => q.kind !== 'gap').map((q) => q.prompt);
      for (const gap of questions.filter((q) => q.kind === 'gap')) {
        const skeleton = gap.prompt.split('＿＿');
        for (const sentence of shown) {
          const gives = skeleton.every((part) => part === '' || sentence.includes(part));
          expect(gives, `${gap.prompt} vs ${sentence}`).toBe(false);
        }
      }
    }
  });

  it('does not ship the working field it used to compare them', () => {
    for (const question of buildConstructQuestions({ points: zh, pool: zh, count: 8 })) {
      expect('source' in question).toBe(false);
    }
  });
});
