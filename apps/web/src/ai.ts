import { api, hasBackend } from './api';

/**
 * What this server can actually do, asked once per load.
 *
 * Both AI features are allowed not to exist, and they fail independently — a
 * server can have a model configured and no cache directory. Everything that
 * offers one of them asks here first, so that nothing on any screen invites a
 * learner to press something that cannot work.
 *
 * Cached as a promise rather than a value so that several components mounting
 * at once share one request instead of racing to make the same one.
 */
export interface AiAvailability {
  teacher: boolean;
  origins: boolean;
  grammar: boolean;
}

const NONE: AiAvailability = { teacher: false, origins: false, grammar: false };

let asked: Promise<AiAvailability> | undefined;

export function aiAvailability(): Promise<AiAvailability> {
  if (!hasBackend) return Promise.resolve(NONE);
  if (!asked) {
    asked = api()
      .getAiAvailability()
      .then((result): AiAvailability => ({ ...NONE, ...result }))
      // An older server has no /ai route and is simply a server without these
      // features, which is the state everything here is built to handle. The
      // spread above covers the narrower case: a server that predates one of
      // them answers without that field, and a missing field means off.
      .catch(() => NONE);
  }
  return asked;
}
