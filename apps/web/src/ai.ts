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
}

const NONE: AiAvailability = { teacher: false, origins: false };

let asked: Promise<AiAvailability> | undefined;

export function aiAvailability(): Promise<AiAvailability> {
  if (!hasBackend) return Promise.resolve(NONE);
  asked ??= api()
    .getAiAvailability()
    // An older server has no /ai route and is simply a server without these
    // features, which is the state everything here is built to handle.
    .catch(() => NONE);
  return asked;
}
