import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  buildOriginRequest,
  hasOrigin,
  parseOrigin,
  type LanguageCode,
  type LexicalEntry,
  type WordOrigin,
} from '@language-srs/core';
import { ApiError } from '../http/errors.ts';
import type { ModelProvider } from './model.ts';

/**
 * Where words come from, generated once and kept.
 *
 * The important property is that this is *not* per learner. A question to the
 * teacher is about your wrong answer in your session; the structure of 医院 is
 * the same paragraph for everybody who will ever open that word. So it is
 * generated on the first request and handed to everyone after, which is what
 * makes it affordable on a free tier — and means the app gets richer the more
 * it is used instead of more expensive.
 *
 * ## Why this writes a file
 *
 * The cache is the valuable part. Regenerating five thousand explanations
 * because a container restarted would be slow, would cost whatever the model
 * costs, and on a free tier would simply fail partway through. It is a plain
 * JSON file next to the accounts for the same reason that is: no database to
 * provision, readable when something looks wrong, and trivially backed up.
 */

export interface OriginsServiceOptions {
  provider: ModelProvider;
  /** Where the cache file lives. Omit for a cache that is not persisted. */
  path?: string;
  /** Concurrent generations allowed at once, across everybody. */
  maxInFlight?: number;
  timeoutMs?: number;
  now?: () => Date;
}

const MAX_TOKENS = 500;
const DEFAULT_MAX_IN_FLIGHT = 3;
const DEFAULT_TIMEOUT_MS = 40_000;

export class OriginsService {
  private readonly provider: ModelProvider;
  private readonly path?: string;
  private readonly maxInFlight: number;
  private readonly timeoutMs: number;
  private readonly now: () => Date;

  private cache = new Map<string, WordOrigin>();
  /**
   * Generations already running, by key.
   *
   * Two learners opening the same word at the same moment is the ordinary
   * case, not a race to engineer against later: without this they are two
   * requests to the model for one identical paragraph.
   */
  private readonly inFlight = new Map<string, Promise<WordOrigin | undefined>>();
  private loaded = false;
  private writing: Promise<void> = Promise.resolve();

  constructor(options: OriginsServiceOptions) {
    this.provider = options.provider;
    if (options.path) this.path = options.path;
    this.maxInFlight = options.maxInFlight ?? DEFAULT_MAX_IN_FLIGHT;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.now = options.now ?? (() => new Date());
  }

  get configured(): boolean {
    return this.provider.configured;
  }

  /** How many are held, for the startup log. */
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
      const parsed = JSON.parse(raw) as Record<string, WordOrigin>;
      this.cache = new Map(Object.entries(parsed));
    } catch {
      /*
       * A missing or unreadable cache is an empty cache, not a failure.
       *
       * This is derived content: every entry can be made again. Refusing to
       * start over it would take accounts and decks down for the sake of a
       * paragraph about 医院.
       */
      this.cache = new Map();
    }
    this.loaded = true;
  }

  /** What is already known, without generating anything. */
  peek(languageCode: LanguageCode, entryId: string): WordOrigin | undefined {
    return this.cache.get(keyFor(languageCode, entryId));
  }

  /**
   * The origin for a word, generating it if nobody has asked before.
   *
   * The entry comes from the caller rather than being looked up here: the
   * server holds the published word lists, but a learner's own imported
   * vocabulary only exists on their device, and there is no reason this should
   * work for the syllabus and not for the words somebody added themselves.
   */
  async get(entry: LexicalEntry): Promise<WordOrigin | undefined> {
    await this.load();

    const key = keyFor(entry.languageCode, entry.id);
    const held = this.cache.get(key);
    if (held) return held;

    if (!this.provider.configured) {
      throw new ApiError(404, 'not_found', 'This server cannot explain words yet.');
    }

    const running = this.inFlight.get(key);
    if (running) return running;

    if (this.inFlight.size >= this.maxInFlight) {
      /*
       * Shed rather than queue.
       *
       * A queue here would turn a slow model into slow page loads for
       * everybody, and the screen this serves is explicitly allowed to show
       * nothing. Telling the caller to come back is honest and keeps the rest
       * of the page fast.
       */
      throw new ApiError(429, 'rate_limited', 'Busy explaining other words. Try again shortly.');
    }

    const work = this.generate(entry, key).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, work);
    return work;
  }

  private async generate(entry: LexicalEntry, key: string): Promise<WordOrigin | undefined> {
    const { system, user } = buildOriginRequest(entry);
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
        console.warn(`[api] origins unavailable: ${result.detail}`);
        throw new ApiError(502, 'server_error', 'Could not look that up just now.');
      }

      const origin = parseOrigin(
        result.text,
        entry,
        this.provider.describe,
        this.now().toISOString(),
      );

      // Nothing usable is not cached: a blank answer would otherwise be the
      // permanent answer for that word, with no way to ask again.
      if (!hasOrigin(origin)) return undefined;

      this.cache.set(key, origin!);
      void this.persist();
      return origin;
    } catch (cause) {
      if (cause instanceof ApiError) throw cause;
      if ((cause as Error).name === 'AbortError') {
        throw new ApiError(504, 'server_error', 'That took too long. Try again.');
      }
      throw new ApiError(502, 'server_error', 'Could not look that up just now.');
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Write the whole cache, one write at a time.
   *
   * Chained rather than concurrent: two writers racing on one file is how a
   * cache becomes a syntax error. Rewriting the lot is fine at this size and
   * is what makes the file readable, which is most of the point of it being a
   * file.
   */
  private persist(): Promise<void> {
    if (!this.path) return Promise.resolve();
    const path = this.path;

    this.writing = this.writing
      .then(async () => {
        await mkdir(dirname(path), { recursive: true });
        const body = JSON.stringify(Object.fromEntries(this.cache), null, 2);
        await writeFile(`${path}.tmp`, body, 'utf8');
        const { rename } = await import('node:fs/promises');
        await rename(`${path}.tmp`, path);
      })
      .catch((cause) => {
        // Losing the cache costs a regeneration, not a learner's work.
        console.warn(`[api] could not write origins cache: ${(cause as Error).message}`);
      });

    return this.writing;
  }

  /** Where the cache file goes for a given data directory. */
  static pathFor(dataDir: string): string {
    return join(dataDir, 'origins.json');
  }
}

function keyFor(languageCode: string, entryId: string): string {
  return `${languageCode}:${entryId}`;
}
