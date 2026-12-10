import { useEffect, useState } from 'react';
import { hasOrigin, type LexicalEntry, type WordOrigin } from '@language-srs/core';
import { api } from '../api';
import { aiAvailability } from '../ai';
import { Caption } from '../ui';

/**
 * Why this word is this word.
 *
 * A learner who only ever meets a word as a prompt and an answer is being
 * asked to memorise five thousand arbitrary facts, and they are not
 * arbitrary: 医院 is "heal" plus "institution", 電話 is "electric" plus
 * "speech", 병원 is the same two morphemes a Mandarin learner already met.
 * Once that is visible the syllabus stops being a list and becomes a system,
 * and the words start carrying each other.
 *
 * ## Asked for, not fetched
 *
 * It does not load with the page. Three reasons, in order of how much they
 * matter: a cache miss means a model is writing a paragraph and the rest of
 * the word page should not wait behind it; most visits to a word page are a
 * glance at the meaning; and a page that quietly spends a request every time
 * it is opened is how a free tier is exhausted by people reading.
 *
 * So it is one quiet line until pressed, which is the same shape as asking
 * the teacher — and deliberately, because they are the same gesture: the two
 * things you might want beyond the definition, in the same place, looking the
 * same.
 */
export function Origin({ entry }: { entry: LexicalEntry }) {
  const [origin, setOrigin] = useState<WordOrigin | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [asked, setAsked] = useState(false);
  const [offered, setOffered] = useState(false);

  /*
   * Asked before offering, which this did not do at first.
   *
   * The check was "is there a server", so a server with no model configured
   * still showed "Where does 你好 come from?" — and pressing it produced a
   * 404. Offering something and then failing is the one shape of absence this
   * whole feature is built to avoid, and it went in anyway.
   */
  useEffect(() => {
    let cancelled = false;
    void aiAvailability().then(({ origins }) => {
      if (!cancelled) setOffered(origins);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!offered) return null;

  const look = async () => {
    setAsked(true);
    setLoading(true);
    setError(undefined);
    try {
      setOrigin(
        await api().getOrigin({
          id: entry.id,
          languageCode: entry.languageCode,
          target: entry.target,
          reading: entry.reading,
          meanings: entry.meanings,
          levelIds: entry.levelIds,
          ...(entry.partOfSpeech ? { partOfSpeech: entry.partOfSpeech } : {}),
          ...(entry.components ? { components: entry.components } : {}),
        }),
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (!asked) {
    return (
      <button type="button" className="offer offer--origin" onClick={() => void look()}>
        Where does {entry.target} come from?
      </button>
    );
  }

  return (
    <section className="origin" aria-label={`Where ${entry.target} comes from`}>
      {loading ? (
        <p className="ask__thinking" aria-live="polite">
          Looking it up…
        </p>
      ) : error ? (
        <>
          <Caption>{error}</Caption>
          <button type="button" className="ask__suggestion" onClick={() => void look()}>
            Try again
          </button>
        </>
      ) : hasOrigin(origin) ? (
        <>
          {origin!.structure ? <Part label="Built from" body={origin!.structure} /> : null}
          {origin!.why ? <Part label="Why it means that" body={origin!.why} /> : null}
          {origin!.history ? <Part label="Where it came from" body={origin!.history} /> : null}
          {/* Only where the model ignored the format entirely — see the core
              module. Showing it unlabelled beats showing an empty panel. */}
          {origin!.notes ? <p className="origin__body">{origin!.notes}</p> : null}
          <Caption>
            Written by a language model, kept and shown to everyone who opens this word. Worth a
            second source before you repeat it.
          </Caption>
        </>
      ) : (
        <Caption>Nothing useful came back for this one.</Caption>
      )}
    </section>
  );
}

function Part({ label, body }: { label: string; body: string }) {
  return (
    <div className="origin__part">
      <span className="origin__label">{label}</span>
      <p className="origin__body">{body}</p>
    </div>
  );
}
