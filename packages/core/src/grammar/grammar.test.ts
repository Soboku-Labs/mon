import { describe, expect, it } from 'vitest';
import { LANGUAGE_CODES } from '../types/language';
import { getExamLevel } from '../exams';
import { findGrammarPoint, getGrammarPoints, getGrammarPointsForLevel } from './index';

/**
 * The content is the product here, so most of this checks the content rather
 * than the three functions that return it. A grammar point with no examples,
 * or one filed against a level that does not exist, is a bug a learner meets
 * directly — and it is exactly the kind that type checking cannot see.
 */
describe('the grammar syllabus', () => {
  it('ships points for every language the app teaches', () => {
    for (const code of LANGUAGE_CODES) {
      expect(getGrammarPoints(code).length, `no grammar for ${code}`).toBeGreaterThan(0);
    }
  });

  it('files every point against an exam level that exists', () => {
    for (const code of LANGUAGE_CODES) {
      for (const point of getGrammarPoints(code)) {
        // Throws on an unknown id, which is the assertion.
        const level = getExamLevel(point.levelId);
        expect(level.id).toBe(point.levelId);
      }
    }
  });

  it('gives every point a form, a pattern and at least two examples', () => {
    for (const code of LANGUAGE_CODES) {
      for (const point of getGrammarPoints(code)) {
        expect(point.form.length, point.id).toBeGreaterThan(0);
        expect(point.pattern.length, point.id).toBeGreaterThan(0);
        expect(point.summary.length, point.id).toBeGreaterThan(0);
        // One example shows the shape; two show it is a pattern and not a phrase.
        expect(point.examples.length, point.id).toBeGreaterThanOrEqual(2);
        for (const example of point.examples) {
          expect(example.target.length, point.id).toBeGreaterThan(0);
          expect(example.gloss.length, point.id).toBeGreaterThan(0);
        }
      }
    }
  });

  it('keeps ids unique across languages', () => {
    const ids = LANGUAGE_CODES.flatMap((code) => getGrammarPoints(code).map((point) => point.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('only returns a language its own points', () => {
    for (const code of LANGUAGE_CODES) {
      for (const point of getGrammarPoints(code)) expect(point.languageCode).toBe(code);
    }
  });

  it('groups by level, and finds by id', () => {
    const first = getGrammarPoints('zh')[0]!;
    expect(getGrammarPointsForLevel(first.levelId)).toContainEqual(first);
    expect(findGrammarPoint(first.id)).toEqual(first);
    expect(findGrammarPoint('nothing-by-this-name')).toBeUndefined();
  });

  it('gives the scripted languages a reading on every example', () => {
    // Vietnamese is written in the Latin alphabet with its tones marked, so a
    // separate pronunciation line would repeat the sentence back.
    for (const code of ['zh', 'ja', 'ko'] as const) {
      for (const point of getGrammarPoints(code)) {
        for (const example of point.examples) {
          expect(example.reading, `${point.id}: ${example.target}`).toBeTruthy();
        }
      }
    }
  });
});

/**
 * The background notes: where a form came from, and what using it says.
 *
 * None of this can be tested for truth — a test cannot know whether 很 really
 * is the same word as 狠. What it can hold is that the notes exist on the
 * points the app ships, that they are written as prose rather than as a
 * fragment, and that they stay separate concerns: history is not a place to
 * put a usage tip, and the two fields were split precisely because the first
 * draft kept collapsing them.
 */
describe('where the form came from', () => {
  const written = LANGUAGE_CODES.flatMap((code) => getGrammarPoints(code));

  it('every hand-written point says where it came from', () => {
    for (const point of written) {
      expect(point.history, point.id).toBeTruthy();
      expect(point.history!.length, point.id).toBeGreaterThan(80);
    }
  });

  it('and says what using it means socially', () => {
    /*
     * Asserted as "nearly all" rather than "all" on purpose. A point with
     * nothing interesting to say about its social weight should be left blank
     * rather than given an invented note, and this test must not be the
     * reason somebody writes one.
     */
    const withCulture = written.filter((point) => point.culture);
    expect(withCulture.length).toBeGreaterThan(written.length - 3);
  });

  it('writes them as prose, not as notes to self', () => {
    for (const point of written) {
      for (const note of [point.history, point.culture].filter(Boolean) as string[]) {
        expect(note.trim(), point.id).toBe(note);
        expect(note.endsWith('.'), point.id).toBe(true);
        expect(note.startsWith('-'), point.id).toBe(false);
      }
    }
  });
});
