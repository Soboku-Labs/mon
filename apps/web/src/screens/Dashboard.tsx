import { useMemo } from 'react';
import {
  bookFraction,
  getGrammarPoints,
  getLevelIdsInScope,
  describePlace,
  findExamLevel,
  getLanguageProfile,
  achievementsFor,
  earnedCount,
  findMinimalPairs,
  getToneSystem,
  kindLabel,
  known,
  type CardKind,
} from '@language-srs/core';
import { Scene } from '../components/Scene';
import { TeacherSays } from '../components/Teacher';
import { useEngine } from '../providers';
import { useRouter } from '../router';
import { BigButton, Caption, Rise, Row, Screen, Stat, TextButton, Title } from '../ui';
import { DayProgress, RankBand } from '../components/Journey';

/**
 * The dashboard.
 *
 * Two loops and one action. The day is the hero and it ends; the rank sits under
 * the action and moves on the scale of weeks. Nothing here rises because the app
 * was opened — every number is one the learner can verify on another screen.
 */
export function Dashboard() {
  const { engine, revision } = useEngine();
  const { navigate } = useRouter();

  const view = useMemo(() => {
    const profile = engine.getProfile();
    return {
      profile,
      language: getLanguageProfile(profile.languageCode),
      level: findExamLevel(profile.targetLevelId),
      queue: engine.getQueue(),
      stats: engine.getStats(),
      readiness: engine.getReadiness(),
      journey: engine.getJourney(),
      goal: engine.getDailyGoal(),
      grammar: (() => {
        /*
         * In scope, like the grammar screen counts it.
         *
         * This counted every point written for the language whatever level it
         * belonged to, while /learn counted only the levels in scope — so the
         * dashboard said "7 to read", the screen it links to said "0 of 6",
         * and both were describing the same thing.
         */
        const scope = new Set(getLevelIdsInScope(profile.targetLevelId));
        const ids = getGrammarPoints(profile.languageCode)
          .filter((point) => scope.has(point.levelId))
          .map((point) => point.id);
        return {
          total: ids.length,
          learned: engine.countGrammarLearned(ids),
          due: engine.grammarDueNow(ids).length,
        };
      })(),
    };
  }, [engine, revision]);

  const { profile, language, level, queue, stats, readiness, journey, goal, grammar } = view;
  /*
   * In priority order: practice that is waiting, then points never read, then
   * the quiet state. Due practice leads because it is the only one of the
   * three with a deadline attached to it.
   */
  /*
   * How far through the writing books, or nothing at all.
   *
   * Computed here rather than inside the tile so a language with no character
   * practice renders no tile, instead of one that says "0%" about something
   * that does not exist for it.
   */
  /*
   * The syllabus headline, for the tile.
   *
   * The whole per-level breakdown is more work than a tile needs, but it is
   * the same computation the screen behind the tile does, and doing it here
   * means the two cannot disagree about how many words are memorised — which
   * is exactly the sort of thing that goes wrong when a summary gets its own
   * shortcut arithmetic.
   */
  const vocabulary = useMemo(() => {
    const progress = engine.getVocabularyProgress(profile.languageCode);
    return { memorised: known(progress.counts), held: progress.held };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, profile.languageCode]);

  /** Tone contrasts available in this deck, or nothing for a toneless language. */
  const tones = useMemo(() => {
    if (getToneSystem(profile.languageCode).length === 0) return undefined;
    const pairs = findMinimalPairs(engine.getEntries(profile.languageCode), profile.languageCode);
    return pairs.length > 0 ? `${pairs.length} sets to contrast` : 'hear the difference';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, profile.languageCode]);

  const earned = useMemo(() => {
    const grammarIds = getGrammarPoints(profile.languageCode).map((point) => point.id);
    return earnedCount(
      achievementsFor({
        languageCode: profile.languageCode,
        targetLevelId: profile.targetLevelId,
        vocabulary: engine.getVocabularyProgress(profile.languageCode),
        grammarLearned: engine.countGrammarLearned(grammarIds),
        charactersWritten: Object.keys(engine.getWritingProgress()).length,
        tonesCorrect: engine
          .getAllCards(profile.languageCode)
          .filter((card) => card.kind === 'tone' && card.reps > card.lapses).length,
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, profile.languageCode, profile.targetLevelId]);

  /**
   * What the chapter button says.
   *
   * It names what the sitting will actually open on, and a sitting opens on
   * what is due before it opens on anything new — so a learner with grammar
   * waiting is told that rather than being offered the next unread title and
   * then handed a review.
   */
  const chapterLabel = useMemo(() => {
    const scope = new Set(getLevelIdsInScope(profile.targetLevelId));
    const points = getGrammarPoints(profile.languageCode).filter((point) =>
      scope.has(point.levelId),
    );
    if (points.length === 0) return 'Study';

    const waiting = engine.grammarDueNow(points.map((point) => point.id));
    const first = points.find((point) => waiting.includes(point.id));
    if (first) {
      return waiting.length > 1
        ? `Practise: ${first.title} +${waiting.length - 1}`
        : `Practise: ${first.title}`;
    }

    const unread = points.find((point) => !engine.isGrammarLearned(point.id));
    return unread ? `Chapter: ${unread.title}` : 'Practise again';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, profile.languageCode]);

  const writing = useMemo(() => {
    const books = engine.getBooks(profile.languageCode);
    if (books.length === 0) return undefined;
    const progress = engine.getWritingProgress();
    const done = books.reduce((sum, book) => sum + bookFraction(book, progress), 0) / books.length;
    return done > 0 ? `${Math.round(done * 100)}% written` : `${books.length} books`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, profile.languageCode]);

  const grammarDetail =
    grammar.total === 0
      ? 'nothing yet'
      : grammar.due > 0
        ? `${grammar.due} to practise`
        : grammar.learned < grammar.total
          ? `${grammar.total - grammar.learned} to read`
          : 'all caught up';
  // The calendar day, as the seed for the teacher's greeting.
  const today = engine.now().slice(0, 10);
  const waiting = queue.breakdown.due + queue.breakdown.fresh + queue.breakdown.learning;

  return (
    <Screen layer="day">
      {/*
        The place you chose, behind the day you are having in it.

        Hazed almost to nothing — its job is to tint the room, not to be
        looked at, and a screen read every morning cannot afford a picture
        competing with the number on it. It is the same scene as the window
        that was walked through, which is what makes arriving here feel like
        having gone somewhere.

        Not on the review loop. That one strips back to the card on purpose.
      */}
      <Scene code={profile.languageCode} variant="backdrop" className="screen__backdrop" />
      {/* Tapping the language is how you switch it — no menu needed. */}
      <Rise index={0}>
        {/*
          The way back, said rather than implied.

          This was the language's name with a chevron pointing right, which
          reads as going deeper — so the way back to the four places was a
          control nobody could find. It is a labelled back link now, and the
          chevron points the way it goes.
        */}
        <button
          type="button"
          className="header"
          onClick={() => navigate('/')}
          aria-label="Back to all languages"
        >
          <span className="header__chevron" aria-hidden="true">
            ‹
          </span>
          <span className="header__text">
            <span className="header__back">All languages</span>
            <Title>{language.name}</Title>
            <Caption>
              {level?.shortName} · {describePlace(profile.languageCode)}
              {profile.examDate ? ` · ${describeCountdown(readiness.daysToExam)}` : ''}
            </Caption>
          </span>
        </button>
      </Rise>

      <Rise index={1}>
        <div className="hero hero--placed">
          {goal.complete ? (
            <>
              {/*
                The close. A tick rather than a zero, because "0 cards waiting" is
                an absence and this is an achievement — and nothing underneath it
                proposes more work.
              */}
              <span className="hero__count hero__count--done">✓</span>
              <span className="hero__label">
                {goal.target > 0 ? 'Done for today' : 'Nothing due today'}
              </span>
              <Caption>
                {goal.drillsLeft > 0
                  ? `${goal.drillsLeft} drill${goal.drillsLeft === 1 ? '' : 's'} still on short steps`
                  : queue.nextDueAt
                    ? `Next lands ${formatRelative(queue.nextDueAt)}`
                    : 'Raise your daily new-card limit to keep going'}
              </Caption>
            </>
          ) : (
            <>
              <span className="hero__count">{goal.remaining}</span>
              <span className="hero__label">
                {goal.done > 0
                  ? `left of ${goal.target} today`
                  : goal.remaining === 1
                    ? 'card today'
                    : 'cards today'}
              </span>
            </>
          )}
          <div className="hero__segments">
            <DayProgress goal={goal} />
          </div>
        </div>
      </Rise>

      <Rise index={2}>
        {/*
          A chapter, not a queue.
          
          This was one white button reading "Study" that went straight to
          flashcards, with everything else a tile underneath — so cards were
          not a study format, they were the only one anybody was pushed into.
          The chapter teaches first, drills what it taught, interrupts itself
          with cards from this same queue, and checks itself at the end.

          Reviewing is still here, one line down and in muted ink. It is the
          right thing to want on a day with no time, and the wrong thing to
          put first.
        */}
        <BigButton
          label={chapterLabel}
          hint={waiting > 0 ? `grammar, then ${waiting} waiting` : 'grammar and practice'}
          onClick={() => navigate('/lesson')}
        />
        <TextButton
          label={
            goal.complete
              ? 'Review ahead'
              : waiting > 0
                ? `Just review — ${waiting} waiting`
                : 'Just review'
          }
          muted
          onClick={() => navigate('/review')}
        />
      </Rise>

      {/*
        The teacher, under the button rather than above it.

        It is an invitation, not an instruction, so it sits after the thing it is
        inviting you to do. Seeded by the day: the line is the same every time
        you open the app this morning and different tomorrow, which is the
        difference between a greeting and a slot machine.
      */}
      <Rise index={3}>
        <TeacherSays
          code={profile.languageCode}
          mood={waiting > 0 ? 'greeting' : 'idle'}
          seed={today}
        />
      </Rise>

      {/* The long loop. Tapping it opens the whole ladder on the progress screen. */}
      <Rise index={4}>
        <RankBand journey={journey} onClick={() => navigate('/stats')} />
      </Rise>

      {/*
        The quiet panels under the button. There is one thing to do here — study
        what is due — and making these equally loud would turn a dashboard into a
        menu.

        No "Learn new" or "Cram" links: `buildStudyQueue` interleaves kinds by
        the exam level's weights and takes no mode, so a session that drills only
        new words or only the weakest does not exist to link to. Offering the
        button anyway would be the worst version of this screen — a promise the
        app cannot keep.
      */}
      <Rise index={5}>
        <div className="modes">
          {/* Reviewing is one way of learning. Grammar is the other, and it
              sits beside the deck rather than behind a settings menu. */}
          <ModeLink
            label="Grammar"
            detail={grammarDetail}
            onClick={() => navigate('/learn')}
          />
          {/*
            The syllabus, which is a different question from the deck.

            "Words" is what you are studying and how each one is holding.
            "Vocabulary" is how much of the exam you have — the thing somebody
            sitting HSK 4 in March checks, and the one view a paper word list
            has always given for free.
          */}
          <ModeLink
            label="Vocabulary"
            detail={`${vocabulary.memorised.toLocaleString()} of ${vocabulary.held.toLocaleString()} memorised`}
            onClick={() => navigate('/vocabulary')}
          />
          <ModeLink
            label="Words"
            detail={`${stats.coverage.entriesStarted} started`}
            onClick={() => navigate('/words')}
          />
          {/* Only where the script has characters to draw — see the books
              module. Hidden rather than shown-and-empty for Vietnamese. */}
          {writing ? (
            <ModeLink label="Writing" detail={writing} onClick={() => navigate('/write')} />
          ) : null}
          {/* Only where the language has tones to drill — the tile would say
              nothing at all for Japanese or Korean. */}
          {tones ? <ModeLink label="Tones" detail={tones} onClick={() => navigate('/tones')} /> : null}
          <ModeLink
            label="Progress"
            detail={profile.examDate ? describeCountdown(readiness.daysToExam) : 'streak and retention'}
            onClick={() => navigate('/stats')}
          />
          <ModeLink
            label="Mock exam"
            detail="timed, in the paper's shape"
            onClick={() => navigate('/exam')}
          />
          <ModeLink
            label="Achievements"
            detail={`${earned} earned`}
            onClick={() => navigate('/achievements')}
          />
        </div>
      </Rise>

      <Rise index={6}>
        <Row between>
          <Stat label="day streak" value={String(stats.streak.current)} />
          {/*
            "Words known" is deliberately absent: the rank band above states it
            in the sentence that explains the rank, and the same number twice on
            one screen is the restatement this design keeps removing.
          */}
          <Stat
            label={profile.examDate ? 'exam ready' : 'deck learned'}
            value={`${Math.round((profile.examDate ? readiness.score : readiness.coverage) * 100)}%`}
          />
        </Row>
      </Rise>

      <Rise index={7}>
        <Row center>
          <TextButton label="Progress" onClick={() => navigate('/stats')} />
          <TextButton label="Settings" muted onClick={() => navigate('/settings')} />
        </Row>
      </Rise>
    </Screen>
  );
}

/**
 * A secondary way in: a name, and one line saying what is behind it.
 *
 * The detail line is the point. "Cram" alone is a guess about what will happen;
 * "Cram · 12 days to go" is a reason to tap it or not.
 */
function ModeLink({
  label,
  detail,
  disabled,
  onClick,
}: {
  label: string;
  detail: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="mode"
      onClick={onClick}
      disabled={disabled}
      aria-label={`${label}, ${detail}`}
    >
      <span className="mode__label">{label}</span>
      <span className="mode__detail">{detail}</span>
    </button>
  );
}

/** "listening, meaning and tones" — the session mix as a phrase, not a chart. */
function describeMix(mix: Partial<Record<CardKind, number>>): string {
  const kinds = Object.entries(mix)
    .filter((entry): entry is [CardKind, number] => (entry[1] ?? 0) > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([kind]) => kindLabel(kind).toLowerCase());

  if (kinds.length === 0) return '';
  if (kinds.length === 1) return kinds[0]!;
  return `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}`;
}

function describeCountdown(days?: number): string {
  if (days === undefined) return '';
  if (days < 0) return 'exam passed';
  if (days === 0) return 'exam today';
  if (days === 1) return 'exam tomorrow';
  return `${days} days to go`;
}

function formatRelative(at: string): string {
  const hours = (Date.parse(at) - Date.now()) / 3_600_000;
  if (hours < 1) return 'within the hour';
  if (hours < 24) return `in ${Math.round(hours)}h`;
  return `in ${Math.round(hours / 24)} days`;
}
