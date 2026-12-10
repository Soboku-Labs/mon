import { findExamLevel } from '../exams';
import { getLanguageProfile } from '../types/language';
import type { LexicalEntry, Timestamp } from '../types/card';
import type { LanguageCode } from '../types/language';

/**
 * Why a word is the way it is.
 *
 * The app teaches words and schedules them well, and a learner who only ever
 * meets a word as a prompt and an answer is being asked to memorise five
 * thousand arbitrary facts. They are not arbitrary. 医院 is "heal" plus
 * "institution"; 電話 is "electric" plus "speech"; 병원 is the same two Chinese
 * morphemes a Mandarin learner already met. Once you can see that, a syllabus
 * stops being a list and starts being a system — and the words carry each
 * other instead of each one costing full price.
 *
 * This is the part the app could never have hand-written. There are 5,593
 * Mandarin words alone, and the explanation of any one of them is a paragraph
 * somebody has to know enough to write.
 *
 * ## Why this is cached and shared, where asking the teacher is not
 *
 * A question is personal: it is about your wrong answer, in your session. The
 * structure of 医院 is not. It is the same paragraph for every learner who
 * ever opens that word, so it is generated once, stored, and handed to
 * everybody afterwards — which is what makes it affordable on a free tier and
 * why the app gets richer the more it is used rather than more expensive.
 *
 * ## Labelled prose, not JSON
 *
 * The obvious encoding is JSON and it is the wrong one here. This is meant to
 * run on whatever free model somebody has pointed it at, and small models
 * produce broken JSON often enough that the feature would fail in a way the
 * learner sees. Three labelled lines parse with a regex, survive a model that
 * ignores the format, and degrade to "show it as prose" rather than to
 * nothing.
 */

export interface WordOrigin {
  entryId: string;
  languageCode: LanguageCode;
  /** How the word is built: its characters, morphemes, or parts. */
  structure?: string;
  /** Why those parts add up to this meaning. */
  why?: string;
  /** Where it came from, and when. */
  history?: string;
  /**
   * Whatever did not fit the labels.
   *
   * A model that answers in plain prose has still said something useful, and
   * throwing it away to punish it for not following a format would be the
   * feature failing over presentation.
   */
  notes?: string;
  generatedAt: Timestamp;
  /** Which model wrote it, so weak output can be found and regenerated later. */
  model: string;
}

/** The labels the model is asked for, and the order they are shown in. */
const SECTIONS = ['STRUCTURE', 'WHY', 'HISTORY'] as const;

/**
 * What each language's "why" actually consists of.
 *
 * Generic instructions produce generic answers. A Mandarin word's story is its
 * characters; a Japanese word's is which of three vocabularies it comes from;
 * a Korean word's is usually whether it is hanja-based, which is the single
 * most useful thing a learner can know about it; and a Vietnamese word's is
 * Sino-Vietnamese or native. Saying so is the difference between an
 * explanation and a paragraph of filler.
 */
const LANGUAGE_GUIDANCE: Record<LanguageCode, string> = {
  zh: [
    'Break the word into its characters and give each one its own meaning and pinyin.',
    'Where a character is a phono-semantic compound, say which part carries the meaning and which carries the sound — this is how most characters work and most learners are never told.',
    'Mention the traditional form where it differs from the simplified one.',
  ].join(' '),
  ja: [
    'Say whether this is 和語 (native Japanese), 漢語 (Sino-Japanese) or 外来語 (borrowed), because that predicts its register and how it behaves.',
    'For kanji compounds, give each kanji its meaning and say whether the reading here is on’yomi or kun’yomi.',
    'For a borrowing, say which language it came from and what it meant there.',
  ].join(' '),
  ko: [
    'Say whether the word is Sino-Korean (한자어) or native Korean (고유어). This is the most useful single fact about a Korean word and it is rarely taught.',
    'Where it is Sino-Korean, give the hanja and their meanings — a learner who knows any Chinese gets the word free, and one who does not still gets a pattern that repeats across hundreds of words.',
  ].join(' '),
  vi: [
    'Say whether the word is Sino-Vietnamese (từ Hán Việt) or native Vietnamese.',
    'Where it is Sino-Vietnamese, give the Chinese morphemes it corresponds to and their meanings, since the same morphemes recur across the vocabulary.',
    'Mention where the spelling reflects an older pronunciation.',
  ].join(' '),
};

/** Build the prompt for one word. Returns the system text and the word to explain. */
export function buildOriginRequest(entry: LexicalEntry): { system: string; user: string } {
  const language = getLanguageProfile(entry.languageCode);
  const level = findExamLevel(entry.levelIds[0] ?? '');

  const system = [
    `You explain where ${language.name} words come from, for learners working through an exam syllabus.`,
    level ? `This word is on the ${level.name} list, so the learner is near that level.` : '',
    '',
    'Answer in exactly three labelled sections, each on its own line, each one to three sentences:',
    '',
    'STRUCTURE: the parts the word is built from, each with its own meaning.',
    'WHY: why those parts add up to this meaning. Make the connection explicit, including when it is not obvious or has drifted.',
    'HISTORY: where the word came from and roughly when, or what it replaced.',
    '',
    LANGUAGE_GUIDANCE[entry.languageCode],
    '',
    'Rules:',
    '- Write for somebody learning the language, not for a linguist. No notation, no reconstructed proto-forms, no abbreviations they would have to look up.',
    '- Be concrete. "Derived from Middle Chinese" tells a learner nothing; "the same 医 that appears in 医生, doctor" tells them something they can use tomorrow.',
    '- Where a word is a single indivisible morpheme with no interesting parts, say so plainly in STRUCTURE and spend the space on HISTORY instead.',
    '- If you are not confident about the etymology, say which part you are unsure of. A folk etymology stated confidently is worse than no etymology: learners repeat these.',
    '- Do not state what an exam covers or how many words a level has.',
    '- No preamble, no sign-off, no repetition of the word’s definition. Begin with "STRUCTURE:".',
  ]
    .filter(Boolean)
    .join('\n');

  const parts = [
    `${entry.target} (${entry.reading}) — ${entry.meanings.slice(0, 3).join('; ')}`,
    entry.partOfSpeech ? `Part of speech: ${entry.partOfSpeech}` : '',
    entry.components?.length ? `Written with: ${entry.components.join(' ')}` : '',
    entry.variants?.length
      ? `Other forms: ${entry.variants.map((variant) => variant.form).join(' ')}`
      : '',
  ].filter(Boolean);

  return { system, user: parts.join('\n') };
}

/**
 * Parse the three labelled sections out of whatever came back.
 *
 * Forgiving on purpose. A model that used the labels gives three fields; one
 * that wrote a paragraph gives `notes`; one that used two of three labels
 * gives two fields and loses nothing. The only outcome not allowed is throwing
 * away text that a learner could have read.
 */
export function parseOrigin(
  raw: string,
  entry: Pick<LexicalEntry, 'id' | 'languageCode'>,
  model: string,
  generatedAt: Timestamp,
): WordOrigin | undefined {
  const text = raw.trim();
  if (text.length === 0) return undefined;

  const found: Partial<Record<(typeof SECTIONS)[number], string>> = {};

  for (const section of SECTIONS) {
    // Up to the next label, or the end. Tolerates bold markers and stray
    // punctuation around the label, which small models add freely.
    const pattern = new RegExp(
      `(?:^|\\n)\\s*[*_#\\s]*${section}\\s*[:：]\\s*([\\s\\S]*?)(?=\\n\\s*[*_#\\s]*(?:${SECTIONS.join('|')})\\s*[:：]|$)`,
      'i',
    );
    const value = pattern.exec(text)?.[1]?.trim();
    if (value) found[section] = tidy(value);
  }

  const any = SECTIONS.some((section) => found[section]);

  return {
    entryId: entry.id,
    languageCode: entry.languageCode,
    ...(found.STRUCTURE ? { structure: found.STRUCTURE } : {}),
    ...(found.WHY ? { why: found.WHY } : {}),
    ...(found.HISTORY ? { history: found.HISTORY } : {}),
    // Only where nothing was labelled; otherwise this would duplicate on screen.
    ...(any ? {} : { notes: tidy(text) }),
    generatedAt,
    model,
  };
}

/**
 * Strip the decoration small models wrap things in, without touching the words.
 *
 * Order matters here and caught a bug: removing `**` from `**WHY:** - A place`
 * leaves a space before the bullet, so a bullet rule anchored to the start of
 * the line stopped matching. Bold goes first, then bullets allowing for the
 * whitespace that removing it left behind.
 */
function tidy(value: string): string {
  return value
    .replace(/\*\*/g, '')
    .replace(/^[ \t]*[-*•]\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Whether an origin has anything worth showing. */
export function hasOrigin(origin: WordOrigin | undefined): boolean {
  if (!origin) return false;
  return Boolean(origin.structure || origin.why || origin.history || origin.notes);
}
