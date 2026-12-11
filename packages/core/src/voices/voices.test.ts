import { describe, expect, it } from 'vitest';
import { findVoice, pickVoices, voicesFor } from './index';
import { LANGUAGE_CODES } from '../types/language';

/**
 * What can and cannot be tested about a quotation.
 *
 * No test here can tell you that Confucius said what this file says he said.
 * What a test *can* do is hold the line that makes the claim checkable: every
 * line names a source, and a line attributed to a person names the person. A
 * quotation with no source is the shape a fabricated one takes, so the shape
 * is what gets enforced.
 */
describe('lines from the language', () => {
  it('has some for every language the app teaches', () => {
    for (const code of LANGUAGE_CODES) {
      expect(voicesFor(code).length).toBeGreaterThan(2);
    }
  });

  it('says where every line came from', () => {
    for (const code of LANGUAGE_CODES) {
      for (const voice of voicesFor(code)) {
        expect(voice.source.length, voice.id).toBeGreaterThan(4);
        expect(voice.who.length, voice.id).toBeGreaterThan(0);
      }
    }
  });

  it('translates every line, because the reader cannot yet', () => {
    for (const code of LANGUAGE_CODES) {
      for (const voice of voicesFor(code)) {
        expect(voice.translation.length, voice.id).toBeGreaterThan(10);
        expect(voice.text.length, voice.id).toBeGreaterThan(2);
      }
    }
  });

  it('keeps ids unique, so a session can rule one out', () => {
    const ids = LANGUAGE_CODES.flatMap((code) => voicesFor(code).map((v) => v.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('never mixes one language’s lines into another', () => {
    for (const code of LANGUAGE_CODES) {
      for (const voice of voicesFor(code)) {
        expect(voice.languageCode).toBe(code);
      }
    }
  });

  it('finds a line by id', () => {
    const first = voicesFor('zh')[0]!;
    expect(findVoice(first.id)).toEqual(first);
    expect(findVoice('nothing-like-this')).toBeUndefined();
  });

  describe('picking a few for one sitting', () => {
    it('does not repeat itself', () => {
      const picked = pickVoices('ja', { count: 4, seed: 7 });
      expect(picked).toHaveLength(4);
      expect(new Set(picked.map((v) => v.id)).size).toBe(4);
    });

    it('runs out rather than looping', () => {
      // Two chapters closing on the same proverb reads as a bug.
      const all = voicesFor('ko').length;
      expect(pickVoices('ko', { count: all + 5 })).toHaveLength(all);
    });

    it('varies with the seed', () => {
      const a = pickVoices('zh', { count: 3, seed: 1 }).map((v) => v.id);
      const b = pickVoices('zh', { count: 3, seed: 9 }).map((v) => v.id);
      expect(a).not.toEqual(b);
    });

    it('is the same twice for the same seed', () => {
      expect(pickVoices('vi', { count: 3, seed: 4 })).toEqual(
        pickVoices('vi', { count: 3, seed: 4 }),
      );
    });

    it('gives nothing where nothing was asked for', () => {
      expect(pickVoices('zh', { count: 0 })).toEqual([]);
    });
  });
});
