import { useMemo, useState } from 'react';
import {
  filterWords,
  getLanguageProfile,
  known,
  type LevelVocabulary,
  type SyllabusWord,
  type WordBand,
} from '@language-srs/core';
import { useEngine } from '../providers';
import { useRouter } from '../router';
import { useSyllabus } from '../syllabus';
import { Caption, Choice, ProgressBar, Rise, Row, Screen, Section, TextButton } from '../ui';

/**
 * How much of the exam's vocabulary do I actually know?
 *
 * The app could answer a lot of questions and not that one. The deck screen
 * lists what you are studying; progress reports retention per skill and a
 * streak. Neither tells somebody sitting HSK 4 in March how many of its words
 * they have, or which ones they have not met — which is the question they have
 * every single day, and the one a paper word list would answer in a glance.
 *
 * So: the syllabus, level by level, every word, with where it stands. Open a
 * level and you get its words in the order you meet them. Filter to what you
 * know and it becomes the list of words you have memorised; filter to unseen
 * and it is what is left to do.
 *
 * ## On vocabulary alone
 *
 * Judged on recognition — seeing 医院 and knowing it is a hospital — rather
 * than on the weakest of a word's five cards. A learner who can read three
 * thousand characters and hand-write none of them knows three thousand words,
 * and HSK agrees: reading and writing are separate papers. The deck screen
 * takes the weakest card, because its job is to warn you what will trip you
 * up. This screen's job is different and so is its arithmetic.
 */

/**
 * The bands, in the learner's words rather than the scheduler's.
 *
 * The domain calls these unseen/learning/young/mature/struggling, which is
 * precise and is what the code should say. It is not what somebody checking
 * their vocabulary wants to read, and "mature" in particular sounds like a
 * property of the card rather than of what they can do.
 */
const BAND_LABELS: Record<WordBand, string> = {
  mature: 'Memorised',
  young: 'Getting there',
  learning: 'Learning',
  struggling: 'Keeps slipping',
  unseen: 'Not met yet',
};

/** The order they are offered in: what you know first, what is left last. */
const BAND_ORDER: WordBand[] = ['mature', 'young', 'learning', 'struggling', 'unseen'];

export function Vocabulary() {
  const { engine, revision } = useEngine();
  const { navigate } = useRouter();
  const syllabus = useSyllabus();

  const [query, setQuery] = useState('');
  const [band, setBand] = useState<WordBand | undefined>();
  const [open, setOpen] = useState<string | undefined>();

  const code = engine.activeLanguage;
  const language = getLanguageProfile(code);
  const progress = useMemo(
    () => engine.getVocabularyProgress(code),
    [engine, revision, code],
  );

  /*
   * A search reaches across levels; without one, you are reading one level.
   *
   * Looking a word up is not the same activity as working through a level, and
   * making somebody guess which of six levels a word is in before they can
   * find it would be the screen failing at the easier of its two jobs.
   */
  const searching = query.trim().length > 0 || band !== undefined;

  const matches = useMemo(() => {
    if (!searching) return [];
    return progress.levels.flatMap((level) =>
      filterWords(level.words, {
        ...(query.trim() ? { query } : {}),
        ...(band ? { band } : {}),
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, query, band, searching]);

  const memorised = known(progress.counts);

  return (
    <Screen wide>
      <Rise index={0}>
        <div className="vocab__head">
          <span className="vocab__count">
            <strong>{memorised.toLocaleString()}</strong>
            <span className="vocab__of">of {progress.held.toLocaleString()} memorised</span>
          </span>
          <ProgressBar value={progress.fraction} />
          <Caption>
            {language.name} vocabulary across every level in scope, judged on recognising the word
            — not on writing it by hand. A word counts once it has held for three weeks.
          </Caption>
          {progress.held < progress.officialTarget ? (
            <Caption>
              {syllabus.state.phase === 'loading'
                ? 'Fetching the rest of the word list…'
                : `The exam covers about ${progress.officialTarget.toLocaleString()} words; ${progress.held.toLocaleString()} are here.`}
            </Caption>
          ) : null}
        </div>
      </Rise>

      <Rise index={1}>
        <div className="stack">
          <input
            className="field"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the syllabus"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Search the syllabus"
          />
          <Row wrap>
            {BAND_ORDER.map((candidate) => (
              <Choice
                key={candidate}
                label={`${BAND_LABELS[candidate]} ${progress.counts[candidate].toLocaleString()}`}
                selected={band === candidate}
                onClick={() => setBand(band === candidate ? undefined : candidate)}
              />
            ))}
          </Row>
        </div>
      </Rise>

      {searching ? (
        <Rise index={2}>
          <Section title={`${matches.length.toLocaleString()} words`}>
            {matches.length === 0 ? (
              <Caption>Nothing matches. Try a different word, or clear the filter.</Caption>
            ) : (
              /* Capped, because a filter on "not met yet" at HSK 6 is five
                 thousand rows and a browser that stops responding. The count
                 above is the real answer; this is a sample of it. */
              <WordList
                words={matches.slice(0, 300)}
                onPick={(word) => navigate(`/word/${encodeURIComponent(word.entry.id)}`)}
              />
            )}
            {matches.length > 300 ? (
              <Caption>Showing the first 300. Narrow the search to see further in.</Caption>
            ) : null}
          </Section>
        </Rise>
      ) : (
        progress.levels.map((level, index) => (
          <Rise key={level.levelId} index={2 + index}>
            <Level
              level={level}
              open={open === level.levelId}
              onToggle={() => setOpen(open === level.levelId ? undefined : level.levelId)}
              onPick={(word) => navigate(`/word/${encodeURIComponent(word.entry.id)}`)}
            />
          </Rise>
        ))
      )}

      {progress.held === 0 ? (
        <Rise index={3}>
          <Caption>
            No words here yet.{' '}
            {syllabus.state.phase === 'failed'
              ? 'The word list did not arrive.'
              : 'The syllabus is on its way.'}
          </Caption>
          {syllabus.state.phase === 'failed' ? (
            <TextButton label="Try again" onClick={() => void syllabus.ensure()} />
          ) : null}
        </Rise>
      ) : null}
    </Screen>
  );
}

function Level({
  level,
  open,
  onToggle,
  onPick,
}: {
  level: LevelVocabulary;
  open: boolean;
  onToggle: () => void;
  onPick: (word: SyllabusWord) => void;
}) {
  const memorised = known(level.counts);
  const fraction = level.held === 0 ? 0 : memorised / level.held;

  return (
    <div className="level">
      <button
        type="button"
        className="level__head"
        onClick={onToggle}
        aria-expanded={open}
        data-level={level.levelId}
      >
        <span className="level__name">{level.shortName}</span>
        <span className="level__count">
          {memorised.toLocaleString()}
          <span className="level__of"> / {level.held.toLocaleString()}</span>
        </span>
        <span className="level__chevron" aria-hidden="true">
          {open ? '−' : '+'}
        </span>
      </button>
      <ProgressBar value={fraction} />
      {open ? (
        level.words.length === 0 ? (
          <Caption>No words for this level yet.</Caption>
        ) : (
          /* The same cap as the search, and for the same reason: five hundred
             rows is fine, and this is how it stays five hundred. */
          <WordList words={level.words.slice(0, 500)} onPick={onPick} />
        )
      ) : null}
    </div>
  );
}

function WordList({
  words,
  onPick,
}: {
  words: SyllabusWord[];
  onPick: (word: SyllabusWord) => void;
}) {
  return (
    <ul className="words">
      {words.map((word) => (
        <li key={word.entry.id}>
          <button type="button" className="word" onClick={() => onPick(word)}>
            {/* The state as a colour and a label both: colour alone would be
                the only carrier of the screen's main fact, which fails anybody
                who cannot separate these hues. */}
            <span className={`word__dot word__dot--${word.progress.band}`} aria-hidden="true" />
            <span className="word__target">{word.entry.target}</span>
            <span className="word__reading">{word.entry.reading}</span>
            <span className="word__meaning">{word.entry.meanings[0]}</span>
            <span className="word__band">
              {BAND_LABELS[word.progress.band]}
              {word.due ? ' · due' : ''}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
