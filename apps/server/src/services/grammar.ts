import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  buildGrammarRequest,
  expandEntries,
  getGrammarPointsForLevel,
  parseGrammarPoints,
  type GeneratedGrammarPoint,
  type LanguageCode,
} from '@language-srs/core';
import { ApiError } from '../http/errors.ts';
import type { ModelProvider } from './model.ts';
import type { VocabularyService } from './vocabulary.ts';

/**
 * Grammar for the levels nobody wrote.
 *
 * Every hand-written point in the repository sits at the bottom of its track:
 * HSK 2 has one, HSK 3 upward has none, JLPT N4 upward has none. A learner
 * past their first month gets vocabulary and nothing else, and no amount of
 * effort fixes that — it is a book per language.
 *
 * Generated per level, cached on disk, shared by everybody, exactly like word
 * origins: the grammar of HSK 4 is the same for every learner who reaches it,
 * so it is written once and handed out thereafter.
 *
 * ## Grounded in the level's own vocabulary
 *
 * The server already holds the word lists, which is what makes this worth
 * doing here rather than on a device. The level's most frequent words go into
 * the prompt so the examples are built from words the learner actually has —
 * otherwise a point about 把 arrives demonstrated with four words they have
 * never seen, which teaches the grammar and costs them the sentence.
 *
 * ## Never replacing what was written by hand
 *
 * The hand-written points are better: somebody chose them, and they are the
 * ones the exercise machinery was tuned against. Generated points are added
 * to a level, never substituted for one, and the forms already covered go
 * into the prompt so the model does not spend a level re-explaining 是.
 */

export interface GrammarServiceOptions {
  provider: ModelProvider;
  /** The word lists, for grounding examples. Without it, points are ungrounded. */
  vocabulary?: VocabularyService;
  path?: string;
  /** How many points to ask for per level. */
  countPerLevel?: number;
  maxInFlight?: number;
  timeoutMs?: number;
  now?: () => Date;
}

interface CachedLevel {
  levelId: string;
  languageCode: LanguageCode;
  points: GeneratedGrammarPoint[];
  generatedAt: string;
}

const MAX_TOKENS = 2000;
const DEFAULT_COUNT = 6;
const DEFAULT_MAX_IN_FLIGHT = 2;
const DEFAULT_TIMEOUT_MS = 90_000;

export class GrammarService {
  private readonly provider: ModelProvider;
  private readonly vocabulary?: VocabularyService;
  private readonly path?: string;
  private readonly countPerLevel: number;
  private readonly maxInFlight: number;
  private readonly timeoutMs: number;
  private readonly now: () => Date;

  private cache = new Map<string, CachedLevel>();
  private readonly inFlight = new Map<string, Promise<CachedLevel>>();
  private loaded = false;
  private writing: Promise<void> = Promise.resolve();

  constructor(options: GrammarServiceOptions) {
    this.provider = options.provider;
    if (options.vocabulary) this.vocabulary = options.vocabulary;
    if (options.path) this.path = options.path;
    this.countPerLevel = options.countPerLevel ?? DEFAULT_COUNT;
    this.maxInFlight = options.maxInFlight ?? DEFAULT_MAX_IN_FLIGHT;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.now = options.now ?? (() => new Date());
  }

  get configured(): boolean {
    return this.provider.configured;
  }

  /** Levels held, for the startup log. */
  get size(): number {
    return this.cache.size;
  }

  async load(): Promise<void> {
    if (this.loaded || !this.path) {
      this.loaded = true;
      return;
    }
    try {
      const raw = await readFile(this.path, 'utf8');
      this.cache = new Map(Object.entries(JSON.parse(raw) as Record<string, CachedLevel>));
    } catch {
      // Derived content: a missing or corrupt cache is an empty one, never a
      // reason to refuse to start and take accounts down with it.
      this.cache = new Map();
    }
    this.loaded = true;
  }

  /** What is already written for a level, without generating anything. */
  peek(levelId: string): GeneratedGrammarPoint[] {
    return this.cache.get(levelId)?.points ?? [];
  }

  async get(languageCode: LanguageCode, levelId: string): Promise<GeneratedGrammarPoint[]> {
    await this.load();

    const held = this.cache.get(levelId);
    if (held) return held.points;

    if (!this.provider.configured) {
      throw new ApiError(404, 'not_found', 'This server cannot write grammar notes yet.');
    }

    const running = this.inFlight.get(levelId);
    if (running) return running.then((level) => level.points);

    if (this.inFlight.size >= this.maxInFlight) {
      /*
       * Shed rather than queue. A level takes a model a while — this is the
       * longest generation in the app — and queueing would turn one slow
       * request into every learner waiting behind it. The screen is allowed
       * to show the hand-written points and nothing else.
       */
      throw new ApiError(429, 'rate_limited', 'Busy writing other levels. Try again shortly.');
    }

    const work = this.generate(languageCode, levelId).finally(() =>
      this.inFlight.delete(levelId),
    );
    this.inFlight.set(levelId, work);
    return work.then((level) => level.points);
  }

  private async generate(languageCode: LanguageCode, levelId: string): Promise<CachedLevel> {
    const { system, user } = buildGrammarRequest({
      languageCode,
      levelId,
      vocabulary: this.wordsFor(languageCode, levelId),
      // Never re-explain what somebody already wrote by hand for this level.
      covered: getGrammarPointsForLevel(levelId).map((point) => point.form),
      count: this.countPerLevel,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const result = await this.provider.complete({
        system,
        user,
        maxTokens: MAX_TOKENS,
        signal: controller.signal,
      });

      if (!result.ok) {
        if (result.kind === 'rate_limited') {
          throw new ApiError(429, 'rate_limited', 'Busy just now. Try again shortly.');
        }
        console.warn(`[api] grammar unavailable: ${result.detail}`);
        throw new ApiError(502, 'server_error', 'Could not write those notes just now.');
      }

      const points = parseGrammarPoints(result.text, {
        languageCode,
        levelId,
        model: this.provider.describe,
      });

      /*
       * Nothing usable is not cached.
       *
       * Otherwise an empty answer becomes the permanent answer for that
       * level, with nothing in the app able to ask again.
       */
      if (points.length === 0) {
        throw new ApiError(502, 'server_error', 'Nothing usable came back for that level.');
      }

      const level: CachedLevel = {
        levelId,
        languageCode,
        points,
        generatedAt: this.now().toISOString(),
      };

      this.cache.set(levelId, level);
      void this.persist();
      return level;
    } catch (cause) {
      if (cause instanceof ApiError) throw cause;
      if ((cause as Error).name === 'AbortError') {
        throw new ApiError(504, 'server_error', 'That took too long. Try again.');
      }
      throw new ApiError(502, 'server_error', 'Could not write those notes just now.');
    } finally {
      clearTimeout(timer);
    }
  }

  /** The level's own words, most frequent first. */
  private wordsFor(languageCode: LanguageCode, levelId: string) {
    if (!this.vocabulary) return [];
    try {
      const { entries } = this.vocabulary.level(levelId);
      return expandEntries(entries, languageCode, levelId).map((entry) => ({
        target: entry.target,
        reading: entry.reading,
        meanings: entry.meanings,
      }));
    } catch {
      // A level this server has no words for still gets grammar, just
      // ungrounded. Better than no grammar.
      return [];
    }
  }

  private persist(): Promise<void> {
    if (!this.path) return Promise.resolve();
    const path = this.path;

    this.writing = this.writing
      .then(async () => {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(`${path}.tmp`, JSON.stringify(Object.fromEntries(this.cache), null, 2));
        await rename(`${path}.tmp`, path);
      })
      .catch((cause) => {
        console.warn(`[api] could not write grammar cache: ${(cause as Error).message}`);
      });

    return this.writing;
  }

  static pathFor(dataDir: string): string {
    return join(dataDir, 'grammar.json');
  }
}
