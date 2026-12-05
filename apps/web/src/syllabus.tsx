import {
  expandEntries,
  getLevelIdsInScope,
  type KeyValueStore,
  type LanguageCode,
  type LexicalEntry,
} from '@language-srs/core';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, hasBackend } from './api';
import { useEngine } from './providers';
import { useSettings } from './settings';

/**
 * The exam's actual words, in the app.
 *
 * The server has held the published syllabuses since they were taken out of the
 * bundle — 5,593 Mandarin words across thirteen HSK levels, 2,500 Japanese,
 * 3,000 Korean, 2,000 Vietnamese, served a level at a time and cached hard. The
 * app never asked for any of it.
 *
 * So the whole product sat on a starter deck of a few dozen hand-written words
 * while telling the learner, accurately and uselessly, that HSK 1 covers 500 —
 * a settings screen reading "In your deck: 27 words · 473 of the exam's words
 * are not in your deck yet" and offering a file picker. Every vocabulary figure
 * in the app was a true statement about a deck that was not the syllabus.
 *
 * This is the wire between the two. It is not a feature so much as the thing
 * that makes the existing features true.
 *
 * ## Scope, and why it is fetched all at once
 *
 * An exam level's scope is cumulative: HSK 4 means levels 1 to 4, because the
 * paper does. So the fetch is for every level in scope, through the batch
 * endpoint the server has always had — four requests to a free-tier server that
 * may be asleep is four chances to draw the slow one, and the first has to wake
 * it.
 *
 * ## Why this does not flood the deck
 *
 * Importing 3,500 words does not make 3,500 words' worth of cards. The engine
 * generates cards for a sliding window of the syllabus and extends it as the
 * learner works through it, so the full HSK 7-9 scope is 3,500 entries and
 * about 900 cards — measured, not assumed. Entries are cheap; cards are what
 * costs. A word with no card yet is simply one that has not come up, which is
 * exactly what the vocabulary screens want to show.
 */

/** What the app has been given, so it is not asked for twice. */
interface Held {
  /** The dataset's content hash. A rebuilt dataset invalidates every level. */
  version: string;
  levelIds: string[];
}

const HELD_KEY = 'srs:v1:syllabus';

export type SyllabusState =
  /** Nothing to do: no server, or everything in scope is already here. */
  | { phase: 'idle' }
  | { phase: 'loading'; levels: number }
  | { phase: 'failed'; error: string };

interface SyllabusValue {
  state: SyllabusState;
  /**
   * Fetch anything in scope that is missing, now.
   *
   * Called on its own when the level changes, and exposed so a screen can offer
   * a retry — the one thing somebody staring at "could not reach the word list"
   * wants is a button.
   */
  ensure(code?: LanguageCode): Promise<void>;
}

const SyllabusContext = createContext<SyllabusValue | undefined>(undefined);

export function SyllabusProvider({ children }: { children: ReactNode }) {
  const { engine, revision, mutate } = useEngine();
  const { language } = useSettings();
  const [state, setState] = useState<SyllabusState>({ phase: 'idle' });

  const activeLanguage = useMemo(() => engine.activeLanguage, [engine, revision]);
  const targetLevelId = language.targetLevelId;

  /*
   * One fetch at a time, and never the same one twice.
   *
   * Both halves matter. The effect below re-runs whenever the level changes,
   * and a learner clicking through levels in Settings would otherwise start a
   * download per click — all of them writing to the same engine.
   */
  const running = useRef<Promise<void> | undefined>(undefined);

  const ensure = useCallback(
    async (code: LanguageCode = activeLanguage) => {
      if (!hasBackend) return;
      if (running.current) return running.current;

      const work = (async () => {
        try {
          const scope = getLevelIdsInScope(engine.getProfile(code).targetLevelId);
          const held = await readHeld(engine.store);
          const manifest = await api().getVocabularyManifest();

          // A rebuilt dataset changes the hash, which retires every level the
          // app is holding rather than leaving it half on an old list.
          const current = held?.version === manifest.version ? held.levelIds : [];
          const missing = scope.filter((levelId) => !current.includes(levelId));
          if (missing.length === 0) {
            setState({ phase: 'idle' });
            return;
          }

          setState({ phase: 'loading', levels: missing.length });

          const { levels } = await api().getVocabularyLevels(missing);
          const entries: LexicalEntry[] = levels.flatMap((level) =>
            expandEntries(level.entries, level.languageCode, level.levelId),
          );

          // One import for the lot. Each one regenerates cards and writes the
          // whole entry list, so doing it per level would be the same work
          // several times over for no earlier benefit.
          await mutate((instance) => instance.importEntries(entries));
          await writeHeld(engine.store, {
            version: manifest.version,
            levelIds: [...new Set([...current, ...levels.map((level) => level.levelId)])],
          });
          setState({ phase: 'idle' });
        } catch (cause) {
          /*
           * Said, not thrown, and never fatal.
           *
           * The app has a starter deck and works offline by design. A word list
           * that did not arrive is a smaller app, not a broken one, so this
           * leaves the learner studying what they have and puts the reason
           * somewhere they can see it.
           */
          setState({ phase: 'failed', error: (cause as Error).message });
        } finally {
          running.current = undefined;
        }
      })();

      running.current = work;
      return work;
    },
    [activeLanguage, engine, mutate],
  );

  /*
   * Keyed on the language and its target level, which is exactly when the
   * answer changes. Moving from HSK 2 to HSK 4 brings two more levels into
   * scope; moving down brings none, and the check costs one cached request.
   */
  useEffect(() => {
    void ensure(activeLanguage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLanguage, targetLevelId]);

  const value = useMemo<SyllabusValue>(() => ({ state, ensure }), [state, ensure]);
  return <SyllabusContext.Provider value={value}>{children}</SyllabusContext.Provider>;
}

export function useSyllabus(): SyllabusValue {
  const context = useContext(SyllabusContext);
  if (!context) throw new Error('useSyllabus must be used inside a SyllabusProvider');
  return context;
}

/*
 * Held in the engine's own store, not in localStorage directly.
 *
 * That store is per account and is cleared, moved and prefixed along with the
 * cards — so signing out does not leave one account's bookkeeping claiming to
 * describe another's deck.
 */
async function readHeld(store: KeyValueStore): Promise<Held | undefined> {
  try {
    const raw = await store.get(HELD_KEY);
    return raw ? (JSON.parse(raw) as Held) : undefined;
  } catch {
    // Unreadable bookkeeping means fetching again, which is correct and cheap:
    // the responses are immutable and the server answers a repeat with a 304.
    return undefined;
  }
}

async function writeHeld(store: KeyValueStore, held: Held): Promise<void> {
  try {
    await store.set(HELD_KEY, JSON.stringify(held));
  } catch {
    // Out of storage, most likely. The words are already in the engine; the
    // only cost is checking again next time.
  }
}
