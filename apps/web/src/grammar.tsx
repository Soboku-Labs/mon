import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { GeneratedGrammarPoint } from '@language-srs/core';
import { api } from './api';
import { aiAvailability } from './ai';

/**
 * The grammar nobody wrote, once somebody asks for it.
 *
 * Fetched per level and on request, not on page load. This is the longest and
 * most expensive generation in the app — a whole level of notes, examples and
 * pitfalls — so opening the grammar screen must not start six of them, and a
 * learner who only wanted to reread 是 should not pay for HSK 7-9.
 *
 * Held here rather than in the engine because it is not the learner's: it is
 * published content the server generated once and hands to everybody, in the
 * same category as the word lists. Keeping it out of the engine also keeps it
 * out of the sync blob, where it would be a copy of shared content inside
 * every account.
 */

interface GrammarValue {
  /** Points already fetched for a level. */
  pointsFor(levelId: string): GeneratedGrammarPoint[];
  /** One point by id, wherever it came from. */
  find(id: string): GeneratedGrammarPoint | undefined;
  /** Fetch a level's notes, writing them if nobody has yet. */
  load(levelId: string): Promise<void>;
  /** Write one more batch for a level that already has some. */
  extend(levelId: string): Promise<void>;
  /** Levels being written right now. */
  loading: ReadonlySet<string>;
  /** The last failure per level, for the screen to show in place. */
  errors: ReadonlyMap<string, string>;
  /** Whether this server can write them at all. */
  available: boolean;
}

const GrammarContext = createContext<GrammarValue | undefined>(undefined);

export function GrammarProvider({ children }: { children: ReactNode }) {
  const [byLevel, setByLevel] = useState<Map<string, GeneratedGrammarPoint[]>>(new Map());
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [available, setAvailable] = useState(false);

  useMemo(() => {
    void aiAvailability().then(({ grammar }) => setAvailable(grammar));
  }, []);

  /*
   * The same bookkeeping either way.
   *
   * Loading a level and adding to it differ only in which call is made —
   * both set the level's points, mark it busy and clear the error — so the
   * state handling is written once and the call is the parameter.
   */
  const fetchWith = useCallback(
    async (levelId: string, call: (id: string) => Promise<{ points: GeneratedGrammarPoint[] }>) => {
      setLoading((held) => new Set(held).add(levelId));
      setErrors((held) => {
        const next = new Map(held);
        next.delete(levelId);
        return next;
      });

      try {
        const { points } = await call(levelId);
        setByLevel((held) => new Map(held).set(levelId, points));
      } catch (cause) {
        setErrors((held) => new Map(held).set(levelId, (cause as Error).message));
      } finally {
        setLoading((held) => {
          const next = new Set(held);
          next.delete(levelId);
          return next;
        });
      }
    },
    [],
  );

  const value = useMemo<GrammarValue>(
    () => ({
      pointsFor: (levelId) => byLevel.get(levelId) ?? [],
      find: (id) => {
        for (const points of byLevel.values()) {
          const found = points.find((point) => point.id === id);
          if (found) return found;
        }
        return undefined;
      },
      load: (levelId) => fetchWith(levelId, (id) => api().getGrammar(id)),
      extend: (levelId) => fetchWith(levelId, (id) => api().extendGrammar(id)),
      loading,
      errors,
      available,
    }),
    [byLevel, fetchWith, loading, errors, available],
  );

  return <GrammarContext.Provider value={value}>{children}</GrammarContext.Provider>;
}

export function useGeneratedGrammar(): GrammarValue {
  const context = useContext(GrammarContext);
  if (!context) throw new Error('useGeneratedGrammar must be used inside a GrammarProvider');
  return context;
}
