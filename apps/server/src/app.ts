import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  CARD_KINDS,
  LANGUAGE_CODES,
  findExamLevel,
  getLanguageForLevel,
  type LexicalEntry,
  type StudySessionRecord,
  type TutorContext,
} from '@language-srs/core';
import { bearerFrom } from './crypto/tokens.ts';
import { RateLimiter, clientKey } from './http/limit.ts';
import { ApiError } from './http/errors.ts';
import { Router, readJsonBody, type RouteContext, type RouteResult } from './http/router.ts';
import { AuthService, toPublicUser } from './services/auth.ts';
import { SettingsService } from './services/settings.ts';
import { StateConflictError, StateService } from './services/state.ts';
import type { GrammarService } from './services/grammar.ts';
import type { OriginsService } from './services/origins.ts';
import { TutorService } from './services/tutor.ts';
import type { VocabularyService } from './services/vocabulary.ts';
import type { ServerStore, SessionRecord, UserRecord } from './store/types.ts';

export interface AppOptions {
  store: ServerStore;
  /**
   * The word lists.
   *
   * Optional: an API with no vocabulary still serves accounts, and clients fall
   * back to the starter deck they carry. Tests that only care about auth leave
   * it out.
   */
  vocabulary?: VocabularyService;
  now?: () => Date;
  /**
   * Origins allowed to call this API from a browser.
   *
   * `*` is the default and is defensible *here*: this API authenticates with a
   * bearer token the app holds, not with a cookie the browser attaches
   * automatically, so a hostile page reading a response it cannot authenticate
   * gets nothing. Set it to your own origin anyway when you deploy — defence in
   * depth costs an environment variable.
   */
  allowedOrigins?: string[];
  /** Body limits, in bytes. State sync legitimately carries an account. */
  maxBodyBytes?: { default: number; state: number };
  authOptions?: { maxFailedAttempts?: number; lockoutMinutes?: number };
  /**
   * Requests per caller per minute, before a 429.
   *
   * `auth` covers registering and signing in, which each cost a full scrypt
   * derivation and are open to anybody; `all` is the ceiling on everything.
   */
  rateLimits?: { auth: number; all: number };
  /** Whether a proxy in front of this server may be believed about addresses. */
  trustProxy?: boolean;
  /**
   * The teacher's model.
   *
   * Optional in the same way vocabulary is: a server with no key still serves
   * accounts and decks, and the app asks before it offers the feature.
   */
  tutor?: TutorService;
  /** Where words come from. Optional in the same way the teacher is. */
  origins?: OriginsService;
  /** Grammar for the levels nobody wrote. Optional like the rest. */
  grammar?: GrammarService;
}

interface Authenticated {
  user: UserRecord;
  session: SessionRecord;
}

/**
 * The API.
 *
 * Ten routes over three services. The shape is deliberately boring: every route
 * is "authenticate, validate, call a service, return a value", so the
 * interesting decisions all live in the services and the crypto where they can
 * be tested without a socket.
 */
export function createApp(options: AppOptions): Server {
  const now = options.now ?? (() => new Date());
  const auth = new AuthService({ store: options.store, now, ...(options.authOptions ?? {}) });
  const state = new StateService(options.store);
  const settings = new SettingsService(options.store);
  const tutor = options.tutor ?? new TutorService();
  const origins = options.origins;
  const grammar = options.grammar;
  const limits = options.maxBodyBytes ?? { default: 256 * 1024, state: 16 * 1024 * 1024 };
  const allowedOrigins = options.allowedOrigins ?? ['*'];

  /** Authenticate, or fail with 401. Used by everything except the two front doors. */
  const require = async (context: RouteContext): Promise<Authenticated> => {
    const token = bearerFrom(context.request.headers.authorization);
    if (!token) throw new ApiError(401, 'unauthorized', 'Sign in to continue.');
    return auth.authenticate(token);
  };

  const router = new Router();

  router.get('/health', async () => ({ status: 200, body: { ok: true } }));

  // ---------------------------------------------------------------- accounts

  router.post('/auth/register', async ({ body }) => {
    const input = asObject(body);
    return {
      status: 201,
      body: await auth.register({
        email: asString(input.email, 'email'),
        password: asString(input.password, 'password'),
        displayName: optionalString(input.displayName),
        device: optionalString(input.device),
      }),
    };
  });

  router.post('/auth/login', async ({ body }) => {
    const input = asObject(body);
    return {
      status: 200,
      body: await auth.signIn({
        email: asString(input.email, 'email'),
        password: asString(input.password, 'password'),
        device: optionalString(input.device),
      }),
    };
  });

  router.get('/auth/me', async (context) => {
    const { user, session } = await require(context);
    return {
      status: 200,
      body: { user: toPublicUser(user), sessionId: session.id, expiresAt: session.expiresAt },
    };
  });

  router.post('/auth/logout', async (context) => {
    const { session } = await require(context);
    await auth.signOut(session.id);
    return { status: 204 };
  });

  router.post('/auth/logout-others', async (context) => {
    const { user, session } = await require(context);
    return { status: 200, body: await auth.signOutOthers(user.id, session.id) };
  });

  router.get('/auth/sessions', async (context) => {
    const { user, session } = await require(context);
    return { status: 200, body: { sessions: await auth.listSessions(user.id, session.id) } };
  });

  router.delete('/auth/sessions/:id', async (context) => {
    const { user } = await require(context);
    await auth.revokeSession(user.id, context.params.id!);
    return { status: 204 };
  });

  // ---------------------------------------------------------------- sync

  router.get('/state', async (context) => {
    const { user } = await require(context);
    return { status: 200, body: await state.get(user.id) };
  });

  router.put('/state', async (context) => {
    const { user } = await require(context);
    const input = asObject(context.body);

    const next = await state.put(
      user.id,
      {
        baseRevision: asNumber(input.baseRevision, 'baseRevision'),
        device: optionalString(input.device) ?? 'unknown device',
        values: asStringRecord(input.values),
      },
      now(),
    );

    return { status: 200, body: { revision: next.revision, updatedAt: next.updatedAt } };
  });

  // ---------------------------------------------------------------- settings

  /*
   * Two resources, because they are two subjects.
   *
   * These sit beside the state blob rather than inside it. The blob is the
   * engine's own keys and the server must not interpret it; settings are the
   * opposite — readable, answerable, and the thing another device needs before
   * it has synced anything at all.
   */
  router.get('/settings', async (context) => {
    const { user } = await require(context);
    return { status: 200, body: await settings.getUser(user.id) };
  });

  router.put('/settings', async (context) => {
    const { user } = await require(context);
    const input = asObject(context.body);
    return { status: 200, body: await settings.putUser(user.id, input, now()) };
  });

  router.get('/settings/languages', async (context) => {
    const { user } = await require(context);
    return { status: 200, body: { languages: await settings.listLanguages(user.id) } };
  });

  router.get('/settings/languages/:code', async (context) => {
    const { user } = await require(context);
    return { status: 200, body: await settings.getLanguage(user.id, context.params.code ?? '') };
  });

  router.put('/settings/languages/:code', async (context) => {
    const { user } = await require(context);
    const input = asObject(context.body);
    return {
      status: 200,
      body: await settings.putLanguage(user.id, context.params.code ?? '', input, now()),
    };
  });

  // ---------------------------------------------------------------- sittings

  router.get('/study-sessions', async (context) => {
    const { user } = await require(context);
    return { status: 200, body: { sessions: await state.listStudySessions(user.id) } };
  });

  router.post('/study-sessions', async (context) => {
    const { user } = await require(context);
    const input = asObject(context.body);
    const incoming = Array.isArray(input.sessions) ? input.sessions : [input];

    const merged = await state.addStudySessions(user.id, incoming.map(asStudySession));
    return { status: 200, body: { sessions: merged } };
  });

  // ------------------------------------------------------------------ tutor
  //
  // Authenticated, because it spends money per call and because the rate limit
  // has to be attributable to somebody.

  /*
   * Asked before either feature is offered.
   *
   * One endpoint for both, because they fail independently: a server can have
   * a model configured and no cache directory, and the shapes of absence are
   * the whole safety of this. Screens that cannot deliver do not show a way to
   * ask — what they must never do is offer it and then fail, which is exactly
   * what the word page did when it checked only whether a server existed.
   */
  router.get('/ai', async () => ({
    status: 200,
    body: {
      teacher: tutor.configured,
      origins: Boolean(origins?.configured),
      grammar: Boolean(grammar?.configured),
    },
    cache: 'short' as const,
  }));

  router.post('/tutor/ask', async (context) => {
    const { user } = await require(context);
    const input = asObject(context.body);

    const question = typeof input.question === 'string' ? input.question : '';
    const tutorContext = asTutorContext(input.context);

    return { status: 200, body: await tutor.ask(user.id, tutorContext, question) };
  });

  // ---------------------------------------------------------------- origins
  //
  // Unauthenticated, like the word lists and for the same reason: where 医院
  // comes from is the same paragraph for everybody, so it is published
  // content rather than somebody's account data. It is also why it is cached
  // and shared rather than generated per learner.

  router.post('/origins', async (context) => {
    if (!origins) throw new ApiError(404, 'not_found', 'This server cannot explain words yet.');
    const entry = asOriginEntry(asObject(context.body).entry);

    const origin = await origins.get(entry);
    if (!origin) throw new ApiError(404, 'not_found', 'Nothing useful came back for that word.');

    return { status: 200, body: origin, cache: 'short' as const };
  });

  // ---------------------------------------------------------------- grammar
  //
  // Public, like the word lists: the grammar of HSK 4 is the same for every
  // learner who reaches it, which is also why one copy is generated and kept.

  router.post('/grammar/:levelId/extend', async (context) => {
    if (!grammar) throw new ApiError(404, 'not_found', 'This server has no grammar notes.');
    const levelId = context.params.levelId!;
    if (!findExamLevel(levelId)) {
      throw new ApiError(404, 'not_found', `No level called ${levelId}.`);
    }

    return {
      status: 200,
      body: { levelId, points: await grammar.extend(getLanguageForLevel(levelId), levelId) },
    };
  });

  router.get('/grammar/:levelId', async (context) => {
    if (!grammar) throw new ApiError(404, 'not_found', 'This server has no grammar notes.');
    const levelId = context.params.levelId!;

    // `findExamTrack` takes a *track* id; the language of a level comes from
    // its own lookup. Passing the level id to the track lookup 404'd every
    // request with "No track for hsk3-3", which reads like the level is
    // unknown rather than that the call was wrong.
    const level = findExamLevel(levelId);
    if (!level) throw new ApiError(404, 'not_found', `No level called ${levelId}.`);

    return {
      status: 200,
      body: { levelId, points: await grammar.get(getLanguageForLevel(levelId), levelId) },
      cache: 'short' as const,
    };
  });

  // ------------------------------------------------------------- vocabulary
  //
  // Public and unauthenticated on purpose: a published word list is the same for
  // everybody, and requiring a token to read it would mean a learner cannot see
  // the syllabus until they have an account.

  const vocabulary = options.vocabulary;

  const requireVocabulary = (): VocabularyService => {
    if (!vocabulary) throw new ApiError(404, 'not_found', 'This server has no vocabulary loaded.');
    return vocabulary;
  };

  router.get('/vocabulary', async () => ({
    status: 200,
    body: requireVocabulary().manifest,
    cache: 'short' as const,
  }));

  router.get('/vocabulary/:levelId', async (context) => {
    const service = requireVocabulary();
    const levelId = context.params.levelId!;
    const { languageCode, entries } = service.level(levelId);

    return {
      status: 200,
      body: { levelId, languageCode, version: service.version, entries },
      // Immutable for a given version, and the version is a hash of the content,
      // so a rebuilt dataset invalidates every cached copy without a manual bump.
      cache: 'immutable' as const,
      etag: `"${service.version}-${levelId}"`,
    };
  });

  /**
   * Several levels in one request.
   *
   * A learner targeting HSK 4 needs four levels, and four separate requests to a
   * sleeping free-tier server is four chances for one of them to be the slow one.
   */
  router.get('/vocabulary-levels', async (context) => {
    const service = requireVocabulary();
    const requested = (context.query.get('ids') ?? '').split(',').filter(Boolean);
    if (requested.length === 0) throw new ApiError(400, 'bad_request', 'Pass ?ids=level-1,level-2.');

    return {
      status: 200,
      body: { version: service.version, levels: service.levels(requested) },
      cache: 'immutable' as const,
      etag: `"${service.version}-${requested.join('-')}"`,
    };
  });

  const rates = options.rateLimits ?? { auth: 20, all: 600 };
  const guard: Guard = {
    auth: new RateLimiter({ limit: rates.auth, windowMs: 60_000 }),
    all: new RateLimiter({ limit: rates.all, windowMs: 60_000 }),
    trustProxy: options.trustProxy ?? false,
  };

  const server = createServer((request, response) => {
    /*
     * The last line of defence, and it has to exist.
     *
     * `handle` is async and was called with `void`, so anything it threw
     * outside its own try block became an unhandled rejection — which Node
     * treats as fatal. One malformed URL was enough to stop the server for
     * everybody. Nothing should reach here now; if something does, it costs
     * one request a 500 rather than every learner their session.
     */
    handle(request, response, router, limits, allowedOrigins, guard).catch((error) => {
      console.error('[api] escaped the handler', error);
      if (!response.headersSent) {
        send(response, 500, { error: 'server_error', message: 'Something went wrong.' });
      } else {
        response.destroy();
      }
    });
  });

  /*
   * Timeouts, said out loud rather than inherited.
   *
   * A connection that opens and then says nothing, or sends a header a minute,
   * holds a socket for as long as the server lets it. Node's defaults are
   * generous because they have to suit everything; this serves small JSON
   * bodies and can afford to be impatient.
   */
  server.headersTimeout = 15_000;
  server.requestTimeout = 60_000;
  server.keepAliveTimeout = 10_000;
  server.maxHeadersCount = 64;
  server.maxConnections = 2_000;

  return server;
}

interface Guard {
  auth: RateLimiter;
  all: RateLimiter;
  trustProxy: boolean;
}

/** Registering and signing in: open to anybody, and a scrypt each. */
const AUTH_PATHS = new Set(['/auth/register', '/auth/login']);

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  router: Router,
  limits: { default: number; state: number },
  allowedOrigins: string[],
  guard: Guard,
): Promise<void> {
  /*
   * What a browser is told about every response, whatever it is.
   *
   * This is a JSON API and nothing it serves should ever be rendered, framed,
   * sniffed into another type or allowed to load anything. Saying so costs
   * five headers and turns a whole class of "what if a response is somehow
   * shown as a page" into nothing.
   */
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // Only meaningful over TLS, and harmless otherwise: a browser ignores it on
  // plain HTTP, so it can be sent without knowing what is in front of us.
  response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

  const origin = request.headers.origin;
  const allowOrigin = allowedOrigins.includes('*')
    ? '*'
    : origin && allowedOrigins.includes(origin)
      ? origin
      : undefined;

  if (allowOrigin) {
    response.setHeader('Access-Control-Allow-Origin', allowOrigin);
    response.setHeader('Vary', 'Origin');
  }
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, If-None-Match');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  response.setHeader('Access-Control-Expose-Headers', 'ETag');
  // Tokens and account state are never anybody's to cache. The routes that serve
  // public reference data say otherwise for themselves, below.
  response.setHeader('Cache-Control', 'no-store');

  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }

  try {
    /*
     * Everything from here is inside the try, including reading the address.
     * Parsing a URL and decoding a path are both things a caller can make
     * throw, and both used to happen above it.
     */
    let url: URL;
    try {
      url = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      throw new ApiError(400, 'bad_request', 'That address could not be read.');
    }

    const caller = clientKey(request, guard.trustProxy);
    const taken = AUTH_PATHS.has(url.pathname) ? guard.auth.take(`auth:${caller}`) : guard.all.take(caller);
    if (!taken.allowed) {
      response.setHeader('Retry-After', String(taken.retryAfterSeconds));
      throw new ApiError(429, 'rate_limited', 'Too many requests. Wait a moment and try again.');
    }

    const matched = router.match(request.method ?? 'GET', url.pathname);

    if (matched === undefined) {
      send(response, 404, { error: 'not_found', message: 'No such endpoint.' });
      return;
    }
    if (matched === 'method-not-allowed') {
      send(response, 405, { error: 'bad_request', message: 'That endpoint does not accept this method.' });
      return;
    }

    const bodiless = request.method === 'GET' || request.method === 'DELETE';

    /*
     * A body has to say it is JSON.
     *
     * A browser will send `text/plain` across origins without asking first —
     * it is one of the few types exempt from a preflight — so a page on any
     * site could post to this API from a visitor's browser. Bearer tokens mean
     * it could not act as them, but it could still sign in, register and spend
     * the rate limit from their address. Requiring the type forces the
     * preflight, and the preflight is where the origin list is enforced.
     */
    const declared = (request.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    const hasBody = Number(request.headers['content-length'] ?? 0) > 0 || 'transfer-encoding' in request.headers;
    if (!bodiless && hasBody && declared !== 'application/json') {
      throw new ApiError(415, 'bad_request', 'Send the body as application/json.');
    }

    const limit = url.pathname === '/state' ? limits.state : limits.default;
    const body = bodiless ? undefined : await readJsonBody(request, limit);

    const result: RouteResult = await matched.handler({
      request,
      params: matched.params,
      query: url.searchParams,
      body,
    });

    if (result.cache === 'immutable') {
      response.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    } else if (result.cache === 'short') {
      response.setHeader('Cache-Control', 'public, max-age=3600');
    }

    if (result.etag) {
      response.setHeader('ETag', result.etag);
      // A device that already holds this level asks with the tag it has and gets
      // a few bytes back instead of half a megabyte.
      if (request.headers['if-none-match'] === result.etag) {
        response.writeHead(304).end();
        return;
      }
    }

    if (result.status === 204 || result.body === undefined) {
      response.writeHead(result.status).end();
      return;
    }
    send(response, result.status, result.body);
  } catch (error) {
    if (error instanceof StateConflictError) {
      send(response, error.status, { ...error.toBody(), current: error.current });
      return;
    }
    if (error instanceof ApiError) {
      send(response, error.status, error.toBody());
      return;
    }

    // Anything unexpected: log it here, tell the caller nothing. A stack trace
    // in a response body is a map of the server for whoever asked for it.
    console.error('[api] unhandled error', error);
    send(response, 500, { error: 'server_error', message: 'Something went wrong.' });
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    // A rejected upload is still arriving. Closing the connection after the
    // response stops it, where keep-alive would leave the rest of a body nobody
    // is reading queued against a connection waiting for its next request.
    ...(status === 413 ? { Connection: 'close' } : {}),
  });
  response.end(payload);
}

// ------------------------------------------------------------------ parsing
//
// Hand-written rather than schema-validated, for the same reason the router is
// hand-written: there are four shapes here. Every one of these throws a 400 the
// app can show, rather than letting `undefined` travel into a service and
// surface later as something less explicable.

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError(400, 'bad_request', 'Expected a JSON object.');
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new ApiError(400, 'bad_request', `Missing "${field}".`);
  return value;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ApiError(400, 'bad_request', `Missing "${field}".`);
  }
  return value;
}

function asStringRecord(value: unknown): Record<string, string> {
  const object = asObject(value);
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(object)) {
    if (typeof entry !== 'string') {
      throw new ApiError(400, 'bad_request', `State values must be strings; "${key}" is not.`);
    }
    result[key] = entry;
  }
  return result;
}

/**
 * Validate an uploaded sitting.
 *
 * Sittings are the one thing the server stores in a shape it understands, so it
 * is the one thing it has to check. Counts are clamped to non-negative integers
 * and recalled cannot exceed reviewed — not because a client would send that
 * deliberately, but because an account screen reporting 130% accuracy is a bug
 * report nobody can act on months later.
 */
function asStudySession(value: unknown): StudySessionRecord {
  const object = asObject(value);
  const reviewed = Math.max(0, Math.trunc(asNumber(object.reviewed, 'reviewed')));
  const recalled = Math.min(reviewed, Math.max(0, Math.trunc(asNumber(object.recalled, 'recalled'))));

  return {
    id: asString(object.id, 'id'),
    languageCode: asString(object.languageCode, 'languageCode') as StudySessionRecord['languageCode'],
    startedAt: asString(object.startedAt, 'startedAt'),
    endedAt: asString(object.endedAt, 'endedAt'),
    reviewed,
    recalled,
    activeMs: Math.max(0, Math.trunc(asNumber(object.activeMs, 'activeMs'))),
    ...(optionalString(object.device) ? { device: optionalString(object.device) } : {}),
    ...(object.derived === true ? { derived: true } : {}),
  };
}

/**
 * What the app may say about the card it is asking about.
 *
 * Everything here is context the client already has on screen, so it is cheap
 * to send and there is nothing to look up. It is still a request body from the
 * open internet, so every field is checked and anything unrecognised is
 * dropped rather than passed along — the one thing that must not happen is a
 * caller shaping the prompt by sending fields of their own.
 */
function asTutorContext(value: unknown): TutorContext {
  const object = asObject(value);

  const languageCode = LANGUAGE_CODES.find((code) => code === object.languageCode);
  if (!languageCode) {
    throw new ApiError(400, 'bad_request', 'Missing or unknown "languageCode".');
  }

  const word = object.word === undefined ? undefined : asObject(object.word);
  const cardKind = CARD_KINDS.find((kind) => kind === object.cardKind);

  return {
    languageCode,
    ...(word
      ? {
          word: {
            target: clip(asString(word.target, 'word.target')),
            reading: clip(typeof word.reading === 'string' ? word.reading : ''),
            meanings: (Array.isArray(word.meanings) ? word.meanings : [])
              .filter((meaning): meaning is string => typeof meaning === 'string')
              .slice(0, 5)
              .map(clip),
            ...(optionalString(word.partOfSpeech)
              ? { partOfSpeech: clip(word.partOfSpeech as string) }
              : {}),
          },
        }
      : {}),
    ...(cardKind ? { cardKind } : {}),
    ...(optionalString(object.learnerAnswer)
      ? { learnerAnswer: clip(object.learnerAnswer as string) }
      : {}),
    ...(optionalString(object.levelId) ? { levelId: clip(object.levelId as string, 64) } : {}),
  };
}

/**
 * Cap a field that ends up inside the prompt.
 *
 * A word is a word and a wrong answer is a wrong answer; neither is a
 * paragraph. Without this, every one of these fields is a second place to put
 * text, next to the question field that is actually checked.
 */
function clip(value: string, max = 120): string {
  return value.slice(0, max);
}

/**
 * The word to explain, as the app sends it.
 *
 * Sent by the client rather than looked up here, because a learner's own
 * imported vocabulary exists only on their device and there is no reason this
 * should work for the syllabus and not for words somebody added themselves.
 * Every field is checked and clipped: all of it ends up inside a prompt.
 */
function asOriginEntry(value: unknown): LexicalEntry {
  const object = asObject(value);

  const languageCode = LANGUAGE_CODES.find((code) => code === object.languageCode);
  if (!languageCode) throw new ApiError(400, 'bad_request', 'Missing or unknown "languageCode".');

  const strings = (input: unknown, max: number): string[] =>
    (Array.isArray(input) ? input : [])
      .filter((item): item is string => typeof item === 'string')
      .slice(0, max)
      .map((item) => clip(item));

  return {
    id: clip(asString(object.id, 'entry.id'), 200),
    languageCode,
    target: clip(asString(object.target, 'entry.target')),
    reading: clip(typeof object.reading === 'string' ? object.reading : ''),
    meanings: strings(object.meanings, 5),
    levelIds: strings(object.levelIds, 4),
    examples: [],
    tags: [],
    ...(optionalString(object.partOfSpeech)
      ? { partOfSpeech: clip(object.partOfSpeech as string) }
      : {}),
    ...(Array.isArray(object.components)
      ? { components: strings(object.components, 12) }
      : {}),
  };
}
