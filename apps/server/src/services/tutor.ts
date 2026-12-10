import {
  buildTutorRequest,
  checkQuestion,
  getTeacher,
  suggestedQuestions,
  type TutorAnswer,
  type TutorContext,
} from '@language-srs/core';
import { ApiError } from '../http/errors.ts';
import { NO_PROVIDER, type ModelProvider } from './model.ts';

/**
 * The teacher, with a model behind them.
 *
 * What the prompt says lives in the core, where it can be tested without a
 * socket. What lives here is everything that makes calling a paid, remote,
 * occasionally-slow service safe to put in front of a learner: whether it is
 * configured at all, how often one account may ask, how long to wait, and what
 * to do when the answer does not come.
 *
 * ## Absence is a supported state, not an error
 *
 * The app must work with no key, because it has to work with no server at all
 * — that has been true since the first offline deck and it is not going to
 * stop being true because a feature is nice. So `configured` is a question the
 * app can ask, the route 503s cleanly when the answer is no, and the screens
 * simply do not offer what cannot be delivered. What they must never do is
 * offer it and then fail.
 */

export interface TutorServiceOptions {
  /** Whoever answers. Defaults to nobody, which is a supported state. */
  provider?: ModelProvider;
  now?: () => number;
  /** Questions one account may ask per hour. */
  limitPerHour?: number;
  timeoutMs?: number;
}

const DEFAULT_LIMIT_PER_HOUR = 60;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TOKENS = 400;

export class TutorService {
  private readonly provider: ModelProvider;
  private readonly now: () => number;
  private readonly limitPerHour: number;
  private readonly timeoutMs: number;

  /** Per account, the times of recent questions. Trimmed on every check. */
  private readonly asked = new Map<string, number[]>();

  constructor(options: TutorServiceOptions = {}) {
    this.provider = options.provider ?? NO_PROVIDER;
    this.now = options.now ?? Date.now;
    this.limitPerHour = options.limitPerHour ?? DEFAULT_LIMIT_PER_HOUR;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** Whether anybody is behind this. The app asks before it offers the feature. */
  get configured(): boolean {
    return this.provider.configured;
  }

  /** What is answering, for the startup log. */
  get describe(): string {
    return this.provider.describe;
  }

  async ask(userId: string, context: TutorContext, question: string): Promise<TutorAnswer> {
    if (!this.provider.configured) {
      throw new ApiError(
        404,
        'not_found',
        'This server has no teacher configured.',
      );
    }

    const complaint = checkQuestion(question);
    if (complaint) throw new ApiError(400, 'bad_request', complaint);

    this.checkRate(userId);

    const { system, question: asked } = buildTutorRequest(context, question);
    const answer = await this.call(system, asked);

    return {
      answer,
      teacherId: getTeacher(context.languageCode).id,
      suggested: suggestedQuestions(context),
    };
  }

  /**
   * A fixed window per account.
   *
   * Not because anybody is expected to abuse it, but because this spends real
   * money per call and a bug in a client — a retry loop, an effect firing on
   * every render — would otherwise spend it continuously and silently. Sixty
   * an hour is far more than a session of study asks and far less than a loop.
   */
  private checkRate(userId: string): void {
    const now = this.now();
    const hourAgo = now - 60 * 60 * 1000;
    const recent = (this.asked.get(userId) ?? []).filter((at) => at > hourAgo);

    if (recent.length >= this.limitPerHour) {
      throw new ApiError(
        429,
        'rate_limited',
        'That is a lot of questions in one hour. Try again a little later.',
      );
    }

    recent.push(now);
    this.asked.set(userId, recent);
  }

  private async call(system: string, question: string): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const result = await this.provider.complete({
        system,
        user: question,
        maxTokens: MAX_TOKENS,
        signal: controller.signal,
      });

      if (result.ok) return result.text;

      if (result.kind === 'rate_limited') {
        throw new ApiError(429, 'rate_limited', 'The teacher is busy. Try again in a moment.');
      }
      /*
       * `result.detail` is for the log, never for the learner.
       *
       * Whatever the upstream said can carry quota figures, account details
       * and request ids — none of which belong in front of somebody studying
       * Mandarin, and some of which do not belong in front of them at all.
       */
      console.warn(`[api] tutor unavailable: ${result.detail}`);
      throw new ApiError(502, 'server_error', 'The teacher could not answer just now.');
    } catch (cause) {
      if (cause instanceof ApiError) throw cause;
      if ((cause as Error).name === 'AbortError') {
        throw new ApiError(504, 'server_error', 'The teacher took too long. Try again.');
      }
      throw new ApiError(502, 'server_error', 'The teacher could not be reached.');
    } finally {
      clearTimeout(timer);
    }
  }
}
