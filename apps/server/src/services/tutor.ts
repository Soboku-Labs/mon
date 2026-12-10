import {
  buildTutorRequest,
  checkQuestion,
  getTeacher,
  suggestedQuestions,
  type TutorAnswer,
  type TutorContext,
} from '@language-srs/core';
import { ApiError } from '../http/errors.ts';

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

/** What a Claude API call looks like, narrowed to what this uses. */
export interface TutorTransport {
  (request: {
    url: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  }): Promise<{ status: number; json(): Promise<unknown> }>;
}

export interface TutorServiceOptions {
  apiKey?: string;
  /**
   * The model.
   *
   * Sonnet rather than the smallest thing that answers: the job is explaining
   * why a learner's Mandarin was not quite right, which is exactly the kind of
   * question where a cheap confident wrong answer costs more than it saves.
   */
  model?: string;
  transport?: TutorTransport;
  now?: () => number;
  /** Questions one account may ask per hour. */
  limitPerHour?: number;
  timeoutMs?: number;
}

const DEFAULT_MODEL = 'claude-sonnet-5-5';
const DEFAULT_LIMIT_PER_HOUR = 60;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TOKENS = 400;

export class TutorService {
  private readonly apiKey?: string;
  private readonly model: string;
  private readonly transport: TutorTransport;
  private readonly now: () => number;
  private readonly limitPerHour: number;
  private readonly timeoutMs: number;

  /** Per account, the times of recent questions. Trimmed on every check. */
  private readonly asked = new Map<string, number[]>();

  constructor(options: TutorServiceOptions = {}) {
    this.apiKey = options.apiKey?.trim() || undefined;
    this.model = options.model ?? DEFAULT_MODEL;
    this.transport = options.transport ?? defaultTransport;
    this.now = options.now ?? Date.now;
    this.limitPerHour = options.limitPerHour ?? DEFAULT_LIMIT_PER_HOUR;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** Whether there is a key. The app asks before it offers the feature. */
  get configured(): boolean {
    return this.apiKey !== undefined;
  }

  async ask(userId: string, context: TutorContext, question: string): Promise<TutorAnswer> {
    if (!this.apiKey) {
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
      const response = await this.transport({
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.apiKey!,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: MAX_TOKENS,
          system,
          messages: [{ role: 'user', content: question }],
        }),
        signal: controller.signal,
      });

      if (response.status === 429) {
        throw new ApiError(429, 'rate_limited', 'The teacher is busy. Try again in a moment.');
      }
      if (response.status !== 200) {
        /*
         * Deliberately not forwarded.
         *
         * Whatever the upstream said is for the log: it can carry account
         * details, quota figures and request ids, none of which belong in
         * front of a learner, and all of which would be a strange thing to
         * read in the middle of studying Mandarin.
         */
        throw new ApiError(502, 'server_error', 'The teacher could not answer just now.');
      }

      const text = textFrom(await response.json());
      if (!text) throw new ApiError(502, 'server_error', 'The teacher could not answer just now.');
      return text;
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

/** Pull the text out of a messages response, tolerating blocks we do not use. */
function textFrom(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const content = (body as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;

  const text = content
    .filter(
      (block): block is { type: string; text: string } =>
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: unknown }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string',
    )
    .map((block) => block.text)
    .join('\n')
    .trim();

  return text.length > 0 ? text : undefined;
}

const defaultTransport: TutorTransport = async ({ url, headers, body, signal }) => {
  const response = await fetch(url, { method: 'POST', headers, body, signal });
  return { status: response.status, json: () => response.json() as Promise<unknown> };
};
