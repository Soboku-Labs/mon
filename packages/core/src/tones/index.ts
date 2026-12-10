import { stripDiacritics } from '../answer/check';
import { getToneDescriptor, getToneSystem } from '../practice/tones';
import type { LexicalEntry } from '../types/card';
import type { LanguageCode } from '../types/language';

/**
 * Tones, taught rather than tested.
 *
 * The app already asks "which tones does this word have" and marks the answer.
 * That is a test, and a test teaches nothing to somebody who cannot hear the
 * difference in the first place — which is the actual problem. A learner who
 * answers 有 wrong does not need another go at 有; they need to hear 有 next to
 * 又 and 油 until the three stop sounding alike.
 *
 * Two things do that, and both are computable from data the app already has,
 * which matters more here than anywhere else in this codebase: tones are the
 * part of Mandarin a learner gets permanently wrong if taught wrong, and
 * nothing here is generated or guessed.
 *
 * ## Minimal pairs
 *
 * Words whose readings are identical except for tone. 87 such groups exist in
 * the first two HSK levels alone — 有/又/油, 九/酒/就, 是/十/试 — and they are
 * found by grouping the syllabus on its own readings, so every pair is real
 * vocabulary the learner is already studying rather than a drill invented for
 * the purpose.
 *
 * ## Sandhi
 *
 * The entries store *lexical* tones, which is correct and is not what comes
 * out of a mouth. 你好 is stored 3-3 and said 2-3. A learner drilled on the
 * stored tones and never told this learns to say a word that nobody says, and
 * then cannot hear it when a native does. The rules are few, exceptionless
 * enough to state plainly, and nowhere in the app.
 */

/** A group of words that differ only in tone. */
export interface MinimalPairGroup {
  /** The shared reading with tones stripped: "you", "jiu". */
  syllable: string;
  languageCode: LanguageCode;
  members: {
    entry: LexicalEntry;
    tones: number[];
    /** "Third", "sắc" — the tone names, for the answer side. */
    names: string[];
  }[];
}

/**
 * Find the words in a deck that differ only by tone.
 *
 * Single-syllable words only. A two-syllable pair differing in one tone is a
 * real contrast, but it is a much weaker drill: the learner can tell them
 * apart by the other syllable, which is exactly the crutch this exists to
 * remove.
 */
export function findMinimalPairs(
  entries: LexicalEntry[],
  code: LanguageCode,
): MinimalPairGroup[] {
  if (getToneSystem(code).length === 0) return [];

  const bySyllable = new Map<string, MinimalPairGroup['members']>();

  for (const entry of entries) {
    if (entry.languageCode !== code) continue;
    const tones = entry.tones;
    if (!tones || tones.length !== 1) continue;

    const syllable = toneless(entry.reading);
    if (!syllable) continue;

    const held = bySyllable.get(syllable) ?? [];
    // One word per tone. Two words with the same sound *and* the same tone are
    // homophones, which is a different lesson and makes the drill unanswerable.
    if (held.some((member) => member.tones[0] === tones[0])) continue;

    held.push({
      entry,
      tones,
      names: tones.map((tone) => getToneDescriptor(code, tone)?.name ?? String(tone)),
    });
    bySyllable.set(syllable, held);
  }

  return [...bySyllable.entries()]
    .filter(([, members]) => members.length >= 2)
    .map(([syllable, members]) => ({
      syllable,
      languageCode: code,
      // By tone, so the group reads as a scale rather than in deck order.
      members: [...members].sort((left, right) => left.tones[0]! - right.tones[0]!),
    }))
    // Biggest contrasts first: a four-way group teaches more than a two-way.
    .sort((left, right) => right.members.length - left.members.length);
}

/** The reading with every tone mark removed, so 有 and 又 collide. */
export function toneless(reading: string): string {
  return stripDiacritics(reading).toLowerCase().replace(/[\s'·]/g, '');
}

// ------------------------------------------------------------------- sandhi

export interface SandhiChange {
  /** Position in the word, zero-based. */
  index: number;
  from: number;
  to: number;
  /** Why, in one line a learner can hold on to. */
  rule: string;
}

export interface SandhiResult {
  /** What the word is actually said as. Equal to the lexical tones when nothing applies. */
  spoken: number[];
  changes: SandhiChange[];
}

/**
 * What a word is actually said as.
 *
 * Mandarin only. The rules below are the ones every textbook states and every
 * speaker applies without thinking; they are deliberately the uncontroversial
 * set, because a half-true rule about tones is worse than no rule.
 *
 * Deliberately *not* included: the optional half-third before non-third tones
 * (a real phenomenon, but describing it as a tone change teaches people to
 * produce something wrong), and anything about stress or focus, which is not
 * sandhi and not learnable from a word in isolation.
 */
export function applySandhi(
  code: LanguageCode,
  tones: number[],
  target?: string,
): SandhiResult {
  if (code !== 'zh' || tones.length === 0) return { spoken: [...tones], changes: [] };

  const spoken = [...tones];
  const changes: SandhiChange[] = [];

  /*
   * 不 and 一 first, because they are lexical and override the general rule.
   *
   * Both are keyed on the character rather than on the tone, which is why the
   * written form is needed: a 4 in first position is only 不 if it is 不.
   */
  const characters = target ? [...target] : [];

  for (let index = 0; index < spoken.length - 1; index += 1) {
    const next = spoken[index + 1]!;
    const character = characters[index];

    if (character === '不' && next === 4) {
      changes.push({ index, from: spoken[index]!, to: 2, rule: '不 becomes bú before a fourth tone.' });
      spoken[index] = 2;
      continue;
    }

    if (character === '一') {
      if (next === 4) {
        changes.push({ index, from: spoken[index]!, to: 2, rule: '一 becomes yí before a fourth tone.' });
        spoken[index] = 2;
      } else if (next === 1 || next === 2 || next === 3) {
        changes.push({
          index,
          from: spoken[index]!,
          to: 4,
          rule: '一 becomes yì before a first, second or third tone.',
        });
        spoken[index] = 4;
      }
      continue;
    }
  }

  /*
   * Third-tone sandhi, read off the written tones rather than the spoken ones.
   *
   * 你好 is 3-3 and said 2-3. The subtlety is a run of three: 我也好 is
   * 2-2-3, every third but the last becoming a second. A loop that tested the
   * tones it had already changed got 3-2-3, because by the time it looked at
   * the first syllable the second was no longer a 3 — the rule is about what
   * is written, not about what the loop has done so far.
   *
   * Longer runs than three are grouped by sense in real speech, and this does
   * not try to guess where the break falls. At two and three syllables, which
   * is nearly every word, it is simply right.
   */
  for (let index = 0; index < tones.length - 1; index += 1) {
    if (tones[index] === 3 && tones[index + 1] === 3) {
      changes.push({
        index,
        from: 3,
        to: 2,
        rule: 'A third tone before another third tone is said as a second.',
      });
      spoken[index] = 2;
    }
  }

  return { spoken, changes: changes.sort((left, right) => left.index - right.index) };
}

/** Whether saying this word involves any change from how it is written. */
export function hasSandhi(code: LanguageCode, entry: LexicalEntry): boolean {
  if (!entry.tones) return false;
  return applySandhi(code, entry.tones, entry.target).changes.length > 0;
}

/** The words in a deck whose spoken tones differ from their written ones. */
export function findSandhiWords(entries: LexicalEntry[], code: LanguageCode): LexicalEntry[] {
  return entries.filter((entry) => entry.languageCode === code && hasSandhi(code, entry));
}
