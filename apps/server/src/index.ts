import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.ts';
import { DEMO_EMAIL, DEMO_PASSWORD, demoLoginRefusal, demoLoginRequested, seedDemoAccount } from './services/demo.ts';
import { VocabularyService } from './services/vocabulary.ts';
import { providerFromEnv } from './services/model.ts';
import { GrammarService } from './services/grammar.ts';
import { OriginsService } from './services/origins.ts';
import { TutorService } from './services/tutor.ts';
import { JsonFileServerStore } from './store/json-file.ts';
import { MemoryServerStore } from './store/memory.ts';
import type { ServerStore } from './store/types.ts';

/**
 * The entry point.
 *
 * Configuration is environment variables with defaults that work: `npm run
 * server` in a fresh clone starts a usable API on port 4000 storing accounts in
 * `.data/accounts.json`, with no setup step and nothing to provision.
 *
 *   PORT              4000
 *   DATA_DIR          .data            — set to "memory" for a disposable server
 *   VOCAB_DIR         data/vocab       — the word lists this server hands out
 *   ALLOWED_ORIGINS   *                — comma-separated, e.g. https://example.com
 *
 * The teacher's model. With none of these set the /tutor routes report
 * themselves unavailable and the app hides the feature, which is a supported
 * state rather than a broken one.
 *
 *   AI_API_KEY        unset            — a key for an OpenAI-compatible API.
 *                                        Alone, it means the hosted free tier
 *                                        at openrouter.ai.
 *   AI_BASE_URL       openrouter.ai    — any /chat/completions endpoint:
 *                                        OpenRouter, Groq, Together, DeepSeek,
 *                                        vLLM, LM Studio, or Ollama at
 *                                        http://localhost:11434/v1, which
 *                                        needs no key at all.
 *   AI_MODEL          unset            — required. No default, because which
 *                                        models a free tier offers changes,
 *                                        and a name that quietly stopped
 *                                        existing would fail every question.
 *   ANTHROPIC_API_KEY unset            — sends to api.anthropic.com instead.
 *   DEMO_LOGIN        unset            — "1" seeds an admin/admin account for
 *                                        development. Refuses to start with
 *                                        NODE_ENV=production. See services/demo.ts.
 */
const port = Number(process.env.PORT ?? 4000);
const dataDir = process.env.DATA_DIR ?? '.data';
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '*').split(',').map((origin) => origin.trim());
/**
 * The word lists, found relative to this file rather than to the shell.
 *
 * `npm run server` from the repository root runs the script with the *workspace*
 * as its working directory, so a default of `data/vocab` resolved to
 * `apps/server/data/vocab` and quietly found nothing: an API that answered
 * `/vocabulary` with an empty manifest and every level with a 404, while logging
 * four lines nobody was reading. The files sit at a known place relative to this
 * source, so that is where the default looks. An explicit `VOCAB_DIR` still wins
 * and is still resolved against the shell's cwd, which is what a person typing
 * one expects.
 */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const vocabDir = process.env.VOCAB_DIR ?? resolve(repoRoot, 'data/vocab');

/**
 * Open the store, or refuse to start.
 *
 * Deliberately fatal. A server that cannot persist accounts can still answer a
 * health check, which means a platform will happily route traffic to it and
 * every sign-up will fail one at a time. Failing here puts the reason in the
 * deployment log, which is where somebody is looking.
 */
let store: ServerStore;
try {
  store =
    dataDir === 'memory'
      ? new MemoryServerStore()
      : await JsonFileServerStore.open(JsonFileServerStore.pathFor(dataDir));
} catch (error) {
  console.error(`[api] cannot start: ${(error as Error).message}`);
  process.exit(1);
}

/**
 * The word lists, read once into memory.
 *
 * 1.7MB of read-only data that every client wants and nothing ever writes —
 * the one shape where holding it in memory is simply correct. Missing files are
 * survivable and logged: this server's other job is accounts, and refusing to
 * start over a word list would take sign-in down with it.
 */
const vocabulary = await VocabularyService.load(vocabDir);

/*
 * The demo login, if it was asked for.
 *
 * Refusing to start beats starting with a known password: a warning in a
 * startup log is not a control, because nobody reads the startup logs of a
 * server that started.
 */
const demoRefusal = demoLoginRefusal();
if (demoRefusal) {
  console.error(`[api] cannot start: ${demoRefusal}`);
  console.error('[api] unset DEMO_LOGIN, or do not set NODE_ENV=production.');
  process.exit(1);
}

let demoSeeded = false;
if (demoLoginRequested()) {
  demoSeeded = await seedDemoAccount(store);
}

/*
 * Whoever is behind the teacher, chosen by the environment.
 *
 * The table is in services/model.ts so that exactly one place knows the
 * variable names, and so the line below can state the result rather than
 * leaving an operator to infer it from what they think they set. A server
 * with nothing configured is not broken: it is the server this app was built
 * against for its whole life, and the app asks before it offers.
 */
const provider = providerFromEnv(process.env);
const tutor = new TutorService({ provider });

/*
 * Where words come from, cached across everybody.
 *
 * Kept beside the accounts so a restart does not throw away work that cost
 * real requests to produce — and on a free tier, regenerating thousands of
 * explanations is not slow, it simply does not finish.
 */
const origins = new OriginsService({
  provider,
  ...(dataDir === 'memory' ? {} : { path: OriginsService.pathFor(dataDir) }),
});
await origins.load();

/*
 * Grammar for the levels nobody wrote, cached the same way and for the same
 * reason: the grammar of HSK 4 is identical for everybody who reaches it, and
 * writing a level is the longest generation in the app.
 */
const grammar = new GrammarService({
  provider,
  vocabulary,
  ...(dataDir === 'memory' ? {} : { path: GrammarService.pathFor(dataDir) }),
});
await grammar.load();

/*
 * Whether to believe a proxy about who is calling.
 *
 * Off unless asked for. `X-Forwarded-For` is a header and a header is whatever
 * the caller typed, so trusting it by default would let anybody reset their
 * own rate limit by sending a different number each time. Behind a real proxy
 * (Fly, Render, nginx) set TRUST_PROXY=1, or every learner shares one limit.
 */
const trustProxy = ['1', 'true'].includes((process.env.TRUST_PROXY ?? '').toLowerCase());

const app = createApp({ store, vocabulary, allowedOrigins, tutor, origins, grammar, trustProxy });

app.listen(port, () => {
  console.log(`[api] listening on http://localhost:${port}`);
  console.log(`[api] accounts in ${dataDir === 'memory' ? 'memory (nothing is kept)' : dataDir}`);
  console.log(`[api] vocabulary from ${vocabDir}`);
  console.log(`[api] teacher ${tutor.describe}`);
  console.log(`[api] proxy addresses ${trustProxy ? 'trusted (TRUST_PROXY)' : 'not trusted'}`);
  if (allowedOrigins.includes('*') && process.env.NODE_ENV === 'production') {
    console.warn('[api] ALLOWED_ORIGINS is * in production. Set it to the origin the app is served from.');
  }
  console.log(`[api] word origins ${origins.size} cached, grammar ${grammar.size} levels`);

  if (demoLoginRequested()) {
    // Loud on every boot, not just the one that created it, so an instance
    // that has been running for a week still says what it is.
    console.warn('[api] ================================================');
    console.warn(`[api] DEMO LOGIN IS ON — ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
    console.warn(`[api] ${demoSeeded ? 'account created' : 'account already present'}`);
    console.warn('[api] Anyone who can reach this server can sign in.');
    console.warn('[api] ================================================');
  }
});

// A container stop should close connections rather than have them cut.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app.close(() => process.exit(0));
  });
}
