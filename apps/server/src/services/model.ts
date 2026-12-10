/**
 * Whichever model is behind the teacher.
 *
 * The first version of this called one vendor's endpoint directly, which made
 * the choice of model a code change. That is the wrong shape for something
 * nobody has settled on yet: the sensible thing while this is being built is a
 * free model, and the sensible thing later is probably a different one, and
 * neither should involve editing a service.
 *
 * So the rest of the server asks a `ModelProvider` for a completion and does
 * not know who answered. Two implementations cover essentially everything:
 *
 * - **OpenAI-compatible** — the `/chat/completions` shape, which OpenRouter
 *   (free tiers), Groq, Together, DeepSeek, vLLM, LM Studio and Ollama all
 *   speak. This is the default, and the reason the default costs nothing.
 * - **Anthropic** — the `/v1/messages` shape, which is its own thing.
 *
 * Choosing between them is an environment variable, and so is the base URL, so
 * a self-hoster pointing at Ollama on their own machine needs no key at all.
 */

export interface ModelRequest {
  system: string;
  /** The user's words. Always carried separately from the system prompt. */
  user: string;
  maxTokens: number;
  signal: AbortSignal;
}

export interface ModelProvider {
  /** For the startup log, so an operator can see what they actually configured. */
  readonly describe: string;
  readonly configured: boolean;
  complete(request: ModelRequest): Promise<ModelResult>;
}

export type ModelResult =
  | { ok: true; text: string }
  /**
   * A failure the caller turns into an ApiError.
   *
   * Providers return rather than throw so that one shape of failure — "the
   * model is rate limited" — can be told apart from "the network broke"
   * without matching on messages, and so nothing a vendor wrote ends up in
   * front of a learner by accident.
   */
  | { ok: false; kind: 'rate_limited' | 'unavailable'; detail: string };

/** The HTTP boundary, injectable so every provider is testable without a socket. */
export interface HttpTransport {
  (request: {
    url: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  }): Promise<{ status: number; text(): Promise<string> }>;
}

export const fetchTransport: HttpTransport = async ({ url, headers, body, signal }) => {
  const response = await fetch(url, { method: 'POST', headers, body, signal });
  return { status: response.status, text: () => response.text() };
};

/** Nobody is configured. Says so, and is never called. */
export const NO_PROVIDER: ModelProvider = {
  describe: 'off (no model configured)',
  configured: false,
  async complete() {
    return { ok: false, kind: 'unavailable', detail: 'no provider configured' };
  },
};

export interface ProviderOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  transport?: HttpTransport;
}

/**
 * The `/chat/completions` shape.
 *
 * Deliberately the default. The free tiers that make this app usable without a
 * budget all speak it, and so does every local runner — which means the
 * cheapest configuration and the most private one are the same configuration.
 *
 * A key is optional on purpose: Ollama and LM Studio on localhost want no
 * `Authorization` header at all, and sending `Bearer undefined` to them is a
 * confusing way to fail.
 */
export function openAiCompatible(options: ProviderOptions): ModelProvider {
  const transport = options.transport ?? fetchTransport;
  const url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`;

  return {
    describe: `${options.model} via ${hostOf(options.baseUrl)}`,
    configured: true,

    async complete({ system, user, maxTokens, signal }) {
      const response = await transport({
        url,
        headers: {
          'content-type': 'application/json',
          ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal,
      });

      if (response.status === 429) {
        return { ok: false, kind: 'rate_limited', detail: 'upstream rate limit' };
      }
      if (response.status !== 200) {
        return { ok: false, kind: 'unavailable', detail: `status ${response.status}` };
      }

      const text = pickText(await response.text(), (body) => {
        const choice = asArray(body.choices)[0];
        if (!isObject(choice)) return undefined;
        const message = choice.message;
        return isObject(message) && typeof message.content === 'string'
          ? message.content
          : undefined;
      });

      return text
        ? { ok: true, text }
        : { ok: false, kind: 'unavailable', detail: 'no text in response' };
    },
  };
}

/** The `/v1/messages` shape. */
export function anthropic(options: ProviderOptions): ModelProvider {
  const transport = options.transport ?? fetchTransport;
  const url = `${options.baseUrl.replace(/\/+$/, '')}/v1/messages`;

  return {
    describe: `${options.model} via ${hostOf(options.baseUrl)}`,
    configured: true,

    async complete({ system, user, maxTokens, signal }) {
      const response = await transport({
        url,
        headers: {
          'content-type': 'application/json',
          'x-api-key': options.apiKey ?? '',
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens: maxTokens,
          system,
          messages: [{ role: 'user', content: user }],
        }),
        signal,
      });

      if (response.status === 429) {
        return { ok: false, kind: 'rate_limited', detail: 'upstream rate limit' };
      }
      if (response.status !== 200) {
        return { ok: false, kind: 'unavailable', detail: `status ${response.status}` };
      }

      const text = pickText(await response.text(), (body) =>
        asArray(body.content)
          .filter(
            (block): block is { type: string; text: string } =>
              isObject(block) && block.type === 'text' && typeof block.text === 'string',
          )
          .map((block) => block.text)
          .join('\n'),
      );

      return text
        ? { ok: true, text }
        : { ok: false, kind: 'unavailable', detail: 'no text in response' };
    },
  };
}

/**
 * Build whichever provider the environment asks for.
 *
 * The precedence is "whatever you set most specifically wins", and the whole
 * table is in one place so the startup log can state the result rather than
 * leaving an operator to infer it.
 */
export function providerFromEnv(
  env: NodeJS.ProcessEnv,
  transport?: HttpTransport,
): ModelProvider {
  const extra = transport ? { transport } : {};

  // An Anthropic key is unambiguous: it only works against one API.
  if (env.ANTHROPIC_API_KEY?.trim()) {
    return anthropic({
      baseUrl: env.AI_BASE_URL?.trim() || 'https://api.anthropic.com',
      model: env.AI_MODEL?.trim() || env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5',
      apiKey: env.ANTHROPIC_API_KEY.trim(),
      ...extra,
    });
  }

  const baseUrl = env.AI_BASE_URL?.trim();
  const apiKey = env.AI_API_KEY?.trim();
  const model = env.AI_MODEL?.trim();

  // Nothing set at all: the feature is off, which is a supported state.
  if (!baseUrl && !apiKey) return NO_PROVIDER;

  /*
   * A key with no base URL means the hosted free tier.
   *
   * OpenRouter rather than a particular vendor because it is the one place a
   * free model can be swapped for a paid one by changing a string, which is
   * exactly what this whole file is for.
   */
  const resolvedBase = baseUrl || 'https://openrouter.ai/api/v1';

  /*
   * No default model name, deliberately.
   *
   * Which models a free tier offers changes month to month, and a hardcoded
   * name that quietly stopped existing would fail on every question with an
   * upstream 404 that the learner sees as "the teacher could not answer".
   * Refusing at boot, with the reason, puts it in the deployment log instead.
   */
  if (!model) return misconfigured('AI_MODEL is not set, so no model was chosen.');

  return openAiCompatible({
    baseUrl: resolvedBase,
    model,
    ...(apiKey ? { apiKey } : {}),
    ...extra,
  });
}

/** Configured wrongly rather than not at all — worth saying differently. */
function misconfigured(reason: string): ModelProvider {
  return {
    describe: `off (${reason})`,
    configured: false,
    async complete() {
      return { ok: false, kind: 'unavailable', detail: reason };
    },
  };
}

function pickText(raw: string, extract: (body: Record<string, unknown>) => string | undefined) {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isObject(body)) return undefined;

  const text = extract(body)?.trim();
  return text && text.length > 0 ? text : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
