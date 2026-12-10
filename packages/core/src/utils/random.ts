/**
 * Deterministic shuffling.
 *
 * Seeded rather than random, everywhere it is used: two devices building the
 * same practice set or the same mock paper from the same deck should build
 * the same one, and a test that cannot predict its own fixtures is a test
 * that gets weakened until it passes.
 *
 * Lifted out of the grammar exercises, which had the only copy. The mock exam
 * builder wanted exactly this and a second implementation of a shuffle is how
 * two parts of an app start disagreeing about what "seed 1" means.
 */

/** A small, fast, seeded generator. Not for anything that needs to be unguessable. */
export function randomiser(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: T[], next: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * One generator, reused across every draw from it.
 *
 * Returning a shuffler rather than a seed means a caller making several draws
 * gets a different order each time without having to invent a new seed for
 * each — and the whole sequence is still reproducible from the one seed.
 */
export function shuffleWith(seed: number): <T>(items: T[]) => T[] {
  const next = randomiser(seed);
  return <T>(items: T[]) => shuffle(items, next);
}
