import { describe, expect, it } from 'vitest';
import { buildOriginRequest, hasOrigin, parseOrigin } from './index';
import type { LexicalEntry } from '../types/card';

const NOW = '2026-06-01T09:00:00.000Z';

function entry(over: Partial<LexicalEntry> = {}): LexicalEntry {
  return {
    id: 'zh-yiyuan',
    languageCode: 'zh',
    target: '医院',
    reading: 'yīyuàn',
    meanings: ['hospital'],
    levelIds: ['hsk3-2'],
    examples: [],
    tags: [],
    ...over,
  };
}

describe('what the model is asked for', () => {
  it('asks the right question of each language', () => {
    /*
     * Generic instructions produce generic answers. The useful fact about a
     * Korean word is almost always whether it is Sino-Korean; about a Japanese
     * one, which of three vocabularies it belongs to. A prompt that does not
     * say so gets a paragraph of filler back.
     */
    expect(buildOriginRequest(entry()).system).toMatch(/phono-semantic/);
    expect(buildOriginRequest(entry({ languageCode: 'ja' })).system).toMatch(/on.yomi/i);
    expect(buildOriginRequest(entry({ languageCode: 'ko' })).system).toMatch(/한자어/);
    expect(buildOriginRequest(entry({ languageCode: 'vi' })).system).toMatch(/Hán Việt/);
  });

  it('sends the word, not an instruction', () => {
    const { user } = buildOriginRequest(entry());
    expect(user).toContain('医院');
    expect(user).toContain('yīyuàn');
  });

  it('passes on the components the data already has', () => {
    const { user } = buildOriginRequest(entry({ components: ['医', '院'] }));
    expect(user).toContain('医 院');
  });

  it('forbids a confident guess', () => {
    // Learners repeat etymologies. A folk etymology stated confidently is
    // worse than none, which is why this is in the prompt and asserted here.
    expect(buildOriginRequest(entry()).system).toMatch(/folk etymology/i);
  });
});

describe('reading back whatever came out', () => {
  it('splits the three labelled sections', () => {
    const origin = parseOrigin(
      [
        'STRUCTURE: 医 (yī) "to heal" plus 院 (yuàn) "institution".',
        'WHY: An institution for healing, which is literally what it says.',
        'HISTORY: Coined in Japanese in the 19th century and borrowed back into Chinese.',
      ].join('\n'),
      entry(),
      'test-model',
      NOW,
    )!;

    expect(origin.structure).toMatch(/to heal/);
    expect(origin.why).toMatch(/institution for healing/);
    expect(origin.history).toMatch(/19th century/);
    expect(origin.notes).toBeUndefined();
  });

  it('keeps prose when the model ignored the format', () => {
    /*
     * This is the whole reason the encoding is labelled text and not JSON.
     * Running on whatever free model somebody pointed at it, "did not follow
     * the format" is a Tuesday, and the learner should still get the
     * paragraph rather than an empty panel.
     */
    const origin = parseOrigin('医院 is built from 医, to heal.', entry(), 'm', NOW)!;
    expect(origin.notes).toBe('医院 is built from 医, to heal.');
    expect(origin.structure).toBeUndefined();
  });

  it('keeps what it got when only some labels were used', () => {
    const origin = parseOrigin('STRUCTURE: 医 + 院.\nHISTORY: 19th century.', entry(), 'm', NOW)!;
    expect(origin.structure).toBe('医 + 院.');
    expect(origin.history).toBe('19th century.');
    expect(origin.why).toBeUndefined();
    // Not duplicated into notes as well, which would print it twice.
    expect(origin.notes).toBeUndefined();
  });

  it('survives the decoration small models add', () => {
    const origin = parseOrigin(
      '**STRUCTURE:** 医 plus 院.\n\n**WHY:** - A place for healing.',
      entry(),
      'm',
      NOW,
    )!;
    expect(origin.structure).toBe('医 plus 院.');
    expect(origin.why).toBe('A place for healing.');
  });

  it('handles a full-width colon, which a CJK model will produce', () => {
    const origin = parseOrigin('STRUCTURE：医 plus 院.', entry(), 'm', NOW)!;
    expect(origin.structure).toBe('医 plus 院.');
  });

  it('is nothing at all when nothing came back', () => {
    expect(parseOrigin('   ', entry(), 'm', NOW)).toBeUndefined();
  });

  it('records which model wrote it, so weak output can be found later', () => {
    const origin = parseOrigin('STRUCTURE: x', entry(), 'tiny-free-model', NOW)!;
    expect(origin.model).toBe('tiny-free-model');
    expect(origin.generatedAt).toBe(NOW);
  });
});

describe('whether there is anything to show', () => {
  it('is false for an empty one', () => {
    expect(hasOrigin(undefined)).toBe(false);
    expect(
      hasOrigin({
        entryId: 'x',
        languageCode: 'zh',
        generatedAt: NOW,
        model: 'm',
      }),
    ).toBe(false);
  });

  it('is true once any section has content', () => {
    expect(hasOrigin(parseOrigin('STRUCTURE: x', entry(), 'm', NOW))).toBe(true);
    expect(hasOrigin(parseOrigin('just prose', entry(), 'm', NOW))).toBe(true);
  });
});
