import { useCallback, useEffect, useState } from 'react';
import {
  BLANK,
  buildConstructQuestions,
  buildMockExam,
  buildSession,
  CHAPTER_PASS,
  canSitExam,
  chapterAt,
  findExamLevel,
  getGrammarPoints,
  getLevelIdsInScope,
  markChapter,
  markPaper,
  pickVoices,
  remediate,
  stepsForChapter,
  type ExamQuestion,
  type GrammarExercise,
  type GrammarPoint,
  type LanguageCode,
  type LessonStep,
  type Question,
  type ChapterResult,
  type ChapterStatus,
  type SessionPlan,
} from '@language-srs/core';
import { useEngine } from '../providers';
import { useRouter } from '../router';
import { useGeneratedGrammar } from '../grammar';
import { BigButton, Caption, ProgressBar, Rise, Screen, TextButton, Title } from '../ui';
import {
  againSeal,
  BrushRule,
  chapterSeal,
  Enso,
  InkDefs,
  passSeal,
  Seal,
  setsVertically,
} from '../components/Ink';
import { InkScene } from '../components/InkScene';

/**
 * A session, which a chapter starts rather than is.
 *
 * The app opened on a white button reading "Study" that went to a flashcard
 * queue, with everything else — the grammar, the tones, the exam shape — as a
 * tile underneath. So cards were not *a* study format, they were the only one
 * anybody was ever pushed into, and the rest was a drawer beside it.
 *
 * A card keeps a fact from fading. It cannot do the job before that: nobody
 * works out why Japanese marks its topic with は by being shown は and asked
 * to recall it. So this teaches first, drills what it taught, interrupts
 * itself with real cards from the queue, and ends by checking the chapter in
 * the exam's own format.
 *
 * The cards are the actual scheduler's, graded through the engine. A learner
 * who works through a chapter has also done their reviews — otherwise this
 * would be a tutorial running a separate, parallel account of what they know.
 */
export function Lesson() {
  const { engine, grade, mutate } = useEngine();
  const { navigate, back } = useRouter();
  const generated = useGeneratedGrammar();

  const code = engine.activeLanguage;
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [marked, setMarked] = useState(false);
  /** Chapters already sent back through, so a fail cannot loop for ever. */
  const [repeated, setRepeated] = useState<string[]>([]);
  /** What the closing paper said, once it has been sat. */
  const [paper, setPaper] = useState<{ point: GrammarPoint; result: ChapterResult }[]>([]);

  const build = useCallback<() => SessionPlan>(() => {
    const profile = engine.getProfile(code);
    /*
     * The points in scope, and only those.
     *
     * This took every point written for the language, so a learner at HSK 1
     * was taught 了 — which is HSK 2 grammar — in their third chapter, and
     * the dashboard, the grammar screen and the lesson each had a different
     * idea of how many points existed.
     */
    const scope = new Set(getLevelIdsInScope(profile.targetLevelId));
    const points: GrammarPoint[] = [
      ...getGrammarPoints(code).filter((point) => scope.has(point.levelId)),
      ...generated.pointsFor(profile.targetLevelId),
    ];

    /*
     * Every card due now, not six. They are spread across the chapters by the
     * session builder, so a learner who works a sitting has also done their
     * reviews rather than leaving a queue behind the lesson.
     */
    const { questions } = engine.getQuestions({ code, sessionLimit: 18 });
    const level = findExamLevel(profile.targetLevelId);
    const entries = engine.getEntries(code);
    const sittable = Boolean(level) && canSitExam(entries, profile.targetLevelId, code);

    /*
     * What the scheduler says about each point.
     *
     * The ladder was already in the engine — intervals, due dates, a streak,
     * even the migration for the shape it used to have. Nothing called it.
     * The session asked only "has this been read?", so a point read in March
     * and a point read this morning were the same thing, and grammar was the
     * one part of an app built on spaced repetition that was never spaced.
     */
    const now = new Date().toISOString();
    const status = (id: string): ChapterStatus => {
      if (!engine.isGrammarLearned(id)) return 'fresh';
      const due = engine.grammarDue(id);
      return due === undefined || due <= now ? 'due' : 'resting';
    };

    return buildSession({
      points,
      status,
      questions,
      /*
       * The check, on the construct this chapter taught.
       *
       * It used to be five questions from the vocabulary paper under a
       * heading reading "on what this chapter covered" — so a chapter on 是
       * ended by asking the meaning of 星期, and somebody could fail it
       * without ever being asked about 是. The paper builder took a `grammar`
       * argument and never read it.
       */
      checkFor: (point, at) =>
        buildConstructQuestions({ points: [point], pool: points, count: 5, seed: at + 1 }),
      /*
       * And the paper at the end, over everything the sitting covered.
       *
       * The constructs first, because they are what was taught, and then the
       * vocabulary section from the real paper where there is enough deck to
       * build one — a sitting should end on something shaped like the exam,
       * not on a longer version of the last chapter.
       */
      paperFor: (covered) => [
        ...buildConstructQuestions({
          points: covered,
          pool: points,
          sectionId: 'grammar',
          count: 6,
          seed: daySeed(),
        }),
        ...(sittable && level
          ? buildMockExam({
              level,
              languageCode: code,
              entries,
              perSection: 4,
              seed: daySeed(),
            })
              .sections.flatMap((section) => section.questions)
              .filter((question) => question.scored && question.sectionId !== 'grammar')
              .slice(0, 4)
          : []),
      ],
      /*
       * A different handful every sitting, keyed to the day rather than to
       * the lesson — a fixed rotation is noticed within a week and then
       * skipped, and a line that changes while somebody is mid-chapter is
       * worse than one that does not.
       */
      voices: pickVoices(code, { count: 3, seed: daySeed() }),
      seed: 1,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, code, generated]);

  /*
   * Built once and held, not recomputed as the engine changes.
   *
   * This was a memo keyed on the engine's revision, and every graded card and
   * every chapter marked learned bumped that revision — so the plan was
   * rebuilt underneath a learner who was halfway through it, while `index`
   * went on pointing at a position in the plan that no longer existed. The
   * visible symptom was the last chapter's closing line appearing twice; the
   * invisible one was that finishing a chapter reordered the chapters still
   * to come, because learned points sort behind fresh ones.
   *
   * A session is a plan made at the start and then followed. Pressing "Keep
   * going" is what asks for a new one.
   */
  const [plan, setPlan] = useState<SessionPlan>(build);

  const restart = useCallback(() => {
    setPlan(build());
    setIndex(0);
    setRevealed(false);
    setAnswers({});
    setMarked(false);
    setRepeated([]);
    setPaper([]);
  }, [build]);

  // A different language, or grammar that has finished generating, is a
  // different session rather than a different position in this one.
  useEffect(() => {
    restart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, generated]);

  if (plan.steps.length === 0) {
    return (
      <Screen wide>
        <div className="ink">
        <Title>Nothing to teach yet</Title>
        <Caption>
          This language has no grammar notes here. Write some from the grammar screen and the
          chapters build themselves.
        </Caption>
        <TextButton label="Grammar" onClick={() => navigate('/learn')} />
        <TextButton label="Just review instead" muted onClick={() => navigate('/review')} />
        </div>
      </Screen>
    );
  }

  const step = plan.steps[index];
  const chapter = chapterAt(plan, index);

  /*
   * Work done, counted the same way the total is.
   *
   * The counter used to read `index + 1` against a total that left out the
   * chapter markers and the closing lines, so it drifted ahead of itself and
   * then sat pinned at the total for the last several screens.
   */
  const counts = (each: LessonStep) => !['chapter', 'voice', 'again'].includes(each.kind);
  const done = plan.steps.slice(0, index + 1).filter(counts).length;

  /* Where each chapter begins, and where the paper is, as a share of the way. */
  const stations = plan.steps.flatMap((each, at) => {
    if (each.kind !== 'chapter' && each.kind !== 'paper') return [];
    const before = plan.steps.slice(0, at).filter(counts).length;
    return [
      {
        key: `${each.kind}-${at}`,
        at: before / Math.max(plan.total, 1),
        label: each.kind === 'chapter' ? each.point.form : '',
        paper: each.kind === 'paper',
      },
    ];
  });

  if (!step) {
    const missed = paper.filter((each) => !each.result.passed);
    const sat = paper.length > 0;

    return (
      <Screen wide>
        <div className={`ink ink--end ink--${code}`}>
        <InkDefs />
        {/* The sun has cleared the ridge. Petals only when there is something
            to mark — a sitting with work left to redo is not a celebration. */}
        <InkScene code={code} progress={1} petals={missed.length === 0 ? 16 : 0} />
        {/*
          * The seal goes on last, and only on finished work.
          *
          * A sitting where everything landed is stamped; one with something
          * to go back to is not, and gets the plain list instead. The stamp
          * means something precisely because it can be withheld.
          */}
        {missed.length === 0 ? (
          <div className="ink__finish">
            <Enso />
            <Seal size="lg" label="Passed">
              {passSeal(code)}
            </Seal>
          </div>
        ) : null}
        <Rise index={0}>
          <Title>{sat && missed.length > 0 ? 'Worth another look' : 'Done for now'}</Title>
          <Caption>
            {plan.chapters.length === 1
              ? `${plan.chapters[0]!.title} — read, drilled and checked.`
              : `${plan.chapters.length} chapters read, drilled and checked.`}{' '}
            The cards you answered have gone back into the schedule.
          </Caption>
        </Rise>

        {/*
          * What the paper said, construct by construct.
          *
          * Sitting a paper and being told only "done" wastes the one thing a
          * paper is for. A point missed here has been put back for another
          * pass whatever its own chapter said, and saying so is the
          * difference between a schedule somebody trusts and one that
          * silently decides things about them.
          */}
        {sat ? (
          <Rise index={1}>
            <div className="awards">
              {paper.map(({ point, result }) => (
                <div
                  key={point.id}
                  className={`award${result.passed ? '' : ' award--locked'}`}
                >
                  <span className="award__name">{point.title}</span>
                  <span className="award__detail">
                    {result.correct} of {result.gradeable}
                    {result.passed ? '' : ' — back for another pass'}
                  </span>
                </div>
              ))}
            </div>
          </Rise>
        ) : null}

        <Rise index={2}>
          {missed.length > 0 ? (
            <BigButton label="Go through those again" onClick={restart} />
          ) : (
            <BigButton label="Back to the day" onClick={() => navigate('/home')} />
          )}
          {missed.length > 0 ? (
            <TextButton label="Back to the day" muted onClick={() => navigate('/home')} />
          ) : (
            <TextButton label="Keep going" muted onClick={restart} />
          )}
        </Rise>
        </div>
      </Screen>
    );
  }

  /*
   * A chapter is closed as the session leaves it, not when a learner presses a
   * button called "Next chapter" — there is no such button any more.
   *
   * Closing it marks the sitting and moves the point along its ladder. A
   * clean sitting climbs a rung; a failed one drops to the bottom, because
   * getting a rule wrong means the understanding was not there and resuming
   * at sixteen days would be treating a misunderstanding as a lapse of
   * memory. The screen used to set a boolean and the ladder was never touched.
   */
  const closeChapter = (point: GrammarPoint) => {
    const at = plan.chapters.findIndex((candidate) => candidate.id === point.id);
    const { passed } = markChapter(stepsForChapter(plan, at), answers);
    void mutate(async (instance) => {
      if (!instance.isGrammarLearned(point.id)) await instance.setGrammarLearned(point.id, true);
      await instance.recordGrammarPractice(point.id, passed);
    });
  };

  /**
   * How the chapter in front of us is going, where it has been marked.
   *
   * Read from the same function the ladder is moved by, so the number on
   * screen and the number that decides the schedule cannot drift apart.
   */
  const chapterSoFar = () => {
    const at = plan.chapters.findIndex((candidate) => candidate.id === chapter?.id);
    return at < 0 ? undefined : markChapter(stepsForChapter(plan, at), answers);
  };

  /*
   * Under the pass mark, go through it again — now, not tomorrow.
   *
   * Dropping the point to the bottom of the ladder brings it back in a day,
   * which is right for the schedule and useless in the moment: somebody who
   * has just found out they did not understand 是 is exactly the person who
   * should be shown 是 again while they still care. Once per chapter per
   * sitting, or a learner who is simply stuck would never get out.
   */
  const goAgain = () => {
    if (!chapter) return;
    const at = plan.chapters.findIndex((candidate) => candidate.id === chapter.id);
    const result = chapterSoFar();
    setPlan(
      remediate(plan, at, {
        share: result?.share ?? 0,
        // A different paper: passing has to mean answering different
        // questions, not remembering which option turned green.
        check: buildConstructQuestions({
          points: [chapter],
          pool: plan.chapters,
          count: 5,
          seed: at + 100,
        }),
      }),
    );
    setRepeated((held) => [...held, chapter.id]);
    setRevealed(false);
    setMarked(false);
    setIndex((of) => of + 1);
  };

  /*
   * Whether this check has been failed and not yet repeated.
   *
   * Only offered once per chapter per sitting: somebody who is genuinely
   * stuck should move on and meet the point again tomorrow, not be held on
   * one screen until they guess.
   */
  const failedHere =
    step.kind === 'check' &&
    marked &&
    chapter !== undefined &&
    !repeated.includes(chapter.id) &&
    chapterSoFar()?.passed === false;

  /*
   * Handing in the paper, which is allowed to overrule the chapters.
   *
   * A construct that passed its own chapter and was then missed on the paper
   * has not been learned, whatever the chapter said — the chapter asked about
   * it in isolation, minutes after teaching it. So a miss here sends the
   * point back down the ladder. Only downwards: the paper can demote a point,
   * never promote one it did not examine.
   */
  const handIn = (questions: ExamQuestion[], points: GrammarPoint[]) => {
    const marks = markPaper(questions, answers, points);
    setPaper(marks);
    setMarked(true);
    void mutate(async (instance) => {
      for (const { point, result } of marks) {
        if (!result.passed) await instance.recordGrammarPractice(point.id, false);
      }
    });
  };

  const advance = () => {
    const next = plan.steps[index + 1];
    if (chapter && (next === undefined || next.kind === 'chapter')) closeChapter(chapter);
    setRevealed(false);
    setMarked(false);
    setIndex((at) => at + 1);
  };

  return (
    <Screen wide>
      <div className={`ink ink--${step.kind} ink--${code}`}>
      <InkDefs />
      {/*
        * A few petals at the pauses and none while there is reading to do.
        * Something moving in the corner of the eye is a cost during an
        * explanation and a pleasure between two of them.
        */}
      <InkScene
        code={code}
        progress={done / Math.max(plan.total, 1)}
        petals={step.kind === 'voice' ? 9 : step.kind === 'chapter' ? 4 : 0}
      />
      <Rise index={0}>
        <div className="lesson__bar">
          {/* The marker says the title in full underneath; twice is noise. */}
          <span className="lesson__chapter">
            {['chapter', 'voice', 'paper'].includes(step.kind) ? '' : chapter?.title}
          </span>
          <span className="lesson__step">
            {done} / {plan.total}
          </span>
        </div>
        <ProgressBar value={Math.min(done / Math.max(plan.total, 1), 1)} />
        {/*
          * The stations along the way.
          *
          * A bar says how much is left. It does not say what the sitting is
          * made of — that there are three chapters, which one this is, and
          * that a paper waits at the end. Marked on the line, the sitting
          * reads as a route with places on it rather than as a quantity
          * being used up.
          */}
        <div className="journey" aria-hidden="true">
          {stations.map((station) => (
            <span
              key={station.key}
              className={`journey__stop${station.at <= done / Math.max(plan.total, 1) ? ' journey__stop--passed' : ''}${station.paper ? ' journey__stop--paper' : ''}`}
              style={{ left: `${station.at * 100}%` }}
            >
              <span className="journey__mark" />
              <span className="journey__name">{station.label}</span>
            </span>
          ))}
        </div>
      </Rise>

      {/*
        * Keyed on the step, so each one arrives.
        *
        * Without a key React reuses this element from one step to the next,
        * and the rise — which runs when an element is created — ran once for
        * the whole session. Forty screens changed by having their contents
        * swapped in place, which reads as the page glitching rather than as
        * moving on.
        */}
      <Rise index={1} key={`step-${index}`} className="step">
        <StepView
          step={step}
          revealed={revealed}
          answers={answers}
          marked={marked}
          languageCode={code}
          onReveal={() => setRevealed(true)}
          onAnswer={(id, option) => setAnswers((held) => ({ ...held, [id]: option }))}
          onGrade={async (cardId, rating) => {
            await grade(cardId, rating, { source: 'app' });
            advance();
          }}
          onMark={() => setMarked(true)}
        />
      </Rise>

      <Rise index={2} className="ink__foot">
        {step.kind === 'card' ? null : step.kind === 'check' ? (
          marked ? (
            failedHere ? (
              <BigButton label="Go through it again" onClick={goAgain} />
            ) : (
              <BigButton label="Carry on" onClick={advance} />
            )
          ) : (
            <BigButton label="Mark it" onClick={() => setMarked(true)} />
          )
        ) : step.kind === 'paper' ? (
          marked ? (
            <BigButton label="Finish" onClick={advance} />
          ) : (
            <BigButton label="Hand it in" onClick={() => handIn(step.questions, step.points)} />
          )
        ) : step.kind === 'again' ? (
          <BigButton label="Take me through it" onClick={advance} />
        ) : step.kind === 'chapter' ? (
          <BigButton label="Begin" onClick={advance} />
        ) : step.kind === 'voice' ? (
          <BigButton label="Carry on" onClick={advance} />
        ) : (
          <BigButton label="Next" onClick={advance} />
        )}
        <TextButton label="Leave" muted onClick={back} />
      </Rise>
      </div>
    </Screen>
  );
}

function StepView({
  step,
  revealed,
  answers,
  marked,
  languageCode,
  onReveal,
  onAnswer,
  onGrade,
  onMark,
}: {
  step: LessonStep;
  revealed: boolean;
  answers: Record<string, string>;
  marked: boolean;
  languageCode: LanguageCode;
  onReveal: () => void;
  onAnswer: (id: string, option: string) => void;
  onGrade: (cardId: string, rating: 1 | 2 | 3 | 4) => void;
  onMark: () => void;
}) {
  switch (step.kind) {
    /*
     * The marker that starts a chapter. Small on purpose: it says where the
     * session has got to, it is not a menu.
     */
    case 'chapter':
      return (
        <section className="chaptermark">
          <span className="chaptermark__count">
            {step.mode === 'review' ? 'Practice' : 'Chapter'} {step.index} of {step.total}
          </span>
          {/*
            * The form, inside a circle painted round it, with the chapter
            * sealed in the corner — the three things a hanging scroll has.
            * The circle is drawn first, the character arrives inside it, and
            * the seal is pressed on last, in that order, because that is the
            * order they would be made in.
            */}
          <div className="chaptermark__stage">
            <Enso />
            <span className="chaptermark__form">{step.point.form}</span>
            <Seal label={`Chapter ${step.index}`}>{chapterSeal(languageCode, step.index)}</Seal>
          </div>
          <h2 className="chaptermark__title">{step.point.title}</h2>
        </section>
      );

    case 'teach':
      return (
        <section className="teach teach--lead">
          <span className="teach__form">
            {step.point.form}
            <BrushRule />
          </span>
          <h2 className="teach__title">{step.point.title}</h2>
          <p className="teach__pattern">{step.point.pattern}</p>
          <p className="teach__body">{step.point.explanation}</p>
        </section>
      );

    case 'examples':
      return (
        <section className="teach teach--row">
          <Caption>In use</Caption>
          {step.point.examples.map((example) => (
            <div key={example.target} className="teach__example">
              <span className="teach__target">{example.target}</span>
              {example.reading ? (
                <span className="teach__reading">{example.reading}</span>
              ) : null}
              <span className="teach__gloss">{example.gloss}</span>
            </div>
          ))}
        </section>
      );

    /*
     * Where the form came from, and what reaching for it says about you.
     *
     * Two labelled parts rather than one block of prose, because they answer
     * different questions and a reader skims for the one they want. The
     * second is omitted where nothing is written: an empty heading is worse
     * than no heading.
     */
    case 'background':
      return (
        <section className="teach teach--row">
          {step.point.history ? (
            <div className="origin__section">
              <Caption>Where it comes from</Caption>
              <p className="teach__body">{step.point.history}</p>
            </div>
          ) : null}
          {step.point.culture ? (
            <div className="origin__section">
              <Caption>What it says about you</Caption>
              <p className="teach__body">{step.point.culture}</p>
            </div>
          ) : null}
        </section>
      );

    /*
     * The heading on a repeat.
     *
     * Said plainly, with the score. A chapter that silently started over
     * would read as a bug, and the number is the reason — somebody who got
     * one in five has been told something true about where they are.
     */
    case 'again':
      return (
        <section className="chaptermark">
          <span className="chaptermark__count">{Math.round(step.share * 100)}% — not through yet</span>
          <div className="chaptermark__stage chaptermark__stage--again">
            <span className="chaptermark__form">{step.point.form}</span>
            <Seal label="Again">{againSeal(languageCode)}</Seal>
          </div>
          <h2 className="chaptermark__title">{step.point.title}</h2>
          <p className="teach__body">
            Worth another pass. The explanation again, then the same construct asked a different
            way.
          </p>
        </section>
      );

    /*
     * The paper that closes the sitting.
     *
     * Marked in one go like the real thing, and reported by how much of it
     * was right rather than question by question as it is answered.
     */
    case 'paper': {
      const right = step.questions.filter(
        (q) => answers[q.id] === q.options.find((o) => o.correct)?.id,
      ).length;
      return (
        <section className="teach teach--sheet">
          <Caption>
            {marked
              ? `${right} of ${step.questions.length} right — ${Math.round((right / Math.max(step.questions.length, 1)) * 100)}%.`
              : `The paper: ${step.questions.length} questions on everything this sitting covered.`}
          </Caption>
          {marked ? (
            <Verdict
              passed={right / Math.max(step.questions.length, 1) >= CHAPTER_PASS}
              languageCode={languageCode}
            />
          ) : null}
          {step.questions.map((question) => (
            <CheckQuestion
              key={question.id}
              question={question}
              chosen={answers[question.id]}
              marked={marked}
              languageCode={languageCode}
              onChoose={(option) => onAnswer(question.id, option)}
            />
          ))}
        </section>
      );
    }

    case 'voice':
      return (
        <figure
          className={`voice${setsVertically(languageCode, step.voice.text) ? ' voice--vertical' : ''}`}
        >
          {/*
            * Set top to bottom where the language was first written that way
            * and the line is short enough to stand as a column. A proverb in
            * four characters, set vertically beside its seal, is how it would
            * be hung on a wall; set horizontally it is a caption.
            */}
          {setsVertically(languageCode, step.voice.text) ? (
            /*
             * Columns built by hand, right to left, one phrase to a column.
             *
             * `writing-mode: vertical-rl` is what this should be, and it drew
             * every character on top of the last. So the line is cut at its
             * punctuation and each phrase is stacked as blocks — which is also
             * how a hanging scroll is actually laid out: phrase by phrase,
             * without the punctuation, read from the right. The full line,
             * punctuation and all, is what a screen reader is given.
             */
            <blockquote className="voice__text" lang={languageCode} aria-label={step.voice.text}>
              {columnsOf(step.voice.text).map((phrase, column) => (
                <span key={column} className="voice__column" aria-hidden="true">
                  {[...phrase].map((character, row) => (
                    <span key={row}>{character}</span>
                  ))}
                </span>
              ))}
            </blockquote>
          ) : (
            <blockquote className="voice__text" lang={languageCode}>
              {step.voice.text}
            </blockquote>
          )}
          {step.voice.reading ? (
            <span className="voice__reading">{step.voice.reading}</span>
          ) : null}
          <p className="voice__translation">{step.voice.translation}</p>
          <figcaption className="voice__who">
            {step.voice.who}
            {/* Stacked, not inline — a separator here left a stray dot adrift
                on its own line. */}
            {step.voice.note ? <span className="voice__note">{step.voice.note}</span> : null}
            <span className="voice__source">{step.voice.source}</span>
          </figcaption>
        </figure>
      );

    case 'pitfall':
      return (
        <div className="pitfall">
          <span className="pitfall__label">Watch out</span>
          <span className="pitfall__body">{step.point.pitfall}</span>
        </div>
      );

    case 'drill':
      return <Drill exercise={step.exercise} answers={answers} onAnswer={onAnswer} />;

    case 'card':
      return (
        <Card
          question={step.question}
          revealed={revealed}
          onReveal={onReveal}
          onGrade={onGrade}
        />
      );

    case 'check':
      return (
        <section className="teach teach--sheet">
          <Caption>
            {marked
              ? `${step.questions.filter((q) => answers[q.id] === q.options.find((o) => o.correct)?.id).length} of ${step.questions.length} right.`
              : 'In the exam’s format, on the construct this chapter taught.'}
          </Caption>
          {marked ? (
            <Verdict
              passed={
                step.questions.filter((q) => answers[q.id] === q.options.find((o) => o.correct)?.id)
                  .length /
                  Math.max(step.questions.length, 1) >=
                CHAPTER_PASS
              }
              languageCode={languageCode}
            />
          ) : null}
          {step.questions.map((question) => (
            <CheckQuestion
              key={question.id}
              question={question}
              chosen={answers[question.id]}
              marked={marked}
              languageCode={languageCode}
              onChoose={(option) => onAnswer(question.id, option)}
            />
          ))}
        </section>
      );
  }
}

/**
 * The mark on a paper that has been handed in.
 *
 * A seal, pressed onto the corner of the sheet — the pass in red, the other
 * in plain ink. Decorative, and labelled for anybody who cannot see it; the
 * count beside it is what carries the information.
 */
function Verdict({ passed, languageCode }: { passed: boolean; languageCode: LanguageCode }) {
  return (
    <div className={`verdict${passed ? ' verdict--passed' : ''}`}>
      <Seal size="lg" label={passed ? 'Passed' : 'Not passed'}>
        {passed ? passSeal(languageCode) : againSeal(languageCode)}
      </Seal>
    </div>
  );
}

/** A line cut into its phrases, for setting as columns. */
function columnsOf(text: string): string[] {
  return text
    .split(/[，。；、！？,.;!?\s]+/u)
    .map((phrase) => phrase.trim())
    .filter(Boolean);
}

/** The existing grammar exercises, rendered where the lesson reaches one. */
function Drill({
  exercise,
  answers,
  onAnswer,
}: {
  exercise: GrammarExercise;
  answers: Record<string, string>;
  onAnswer: (id: string, option: string) => void;
}) {
  if (exercise.kind === 'match') {
    /*
     * This printed each sentence next to its translation and called itself
     * "Which is which?" — there was nothing to match, nothing to answer and
     * nothing to get wrong. Now the glosses are the options and the pairing
     * is actually made, which also gives the chapter something to mark.
     */
    const glosses = exercise.pairs.map((pair) => pair.gloss).sort();
    return (
      <section className="teach">
        <Caption>Which is which?</Caption>
        {exercise.pairs.map((pair) => (
          <div key={pair.id} className="match">
            <span className="teach__target">{pair.target}</span>
            <div className="exam__options">
              {glosses.map((gloss) => (
                <button
                  key={gloss}
                  type="button"
                  className={`exam__option${
                    answers[pair.id] === gloss
                      ? gloss === pair.gloss
                        ? ' exam__option--right'
                        : ' exam__option--wrong'
                      : ''
                  }`}
                  onClick={() => onAnswer(pair.id, gloss)}
                >
                  {gloss}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
    );
  }

  if (exercise.kind === 'blank') {
    const chosen = answers[exercise.id];
    return (
      <section className="teach">
        <Caption>Fill the gap</Caption>
        <p className="teach__target">{exercise.sentence.replace(BLANK, '____')}</p>
        <div className="exam__options">
          {exercise.options.map((option) => (
            <button
              key={option}
              type="button"
              className={`exam__option${
                chosen === option
                  ? option === exercise.answer
                    ? ' exam__option--right'
                    : ' exam__option--wrong'
                  : ''
              }`}
              onClick={() => onAnswer(exercise.id, option)}
            >
              {option}
            </button>
          ))}
        </div>
      </section>
    );
  }

  if (exercise.kind === 'recall') {
    /*
     * This rendered an empty page.
     *
     * The old code looked for a `prompt` or a `sentence` on the exercise, and
     * a recall exercise has neither — it has the form, the pattern and the
     * answer. So the screen said "Recall" over nothing at all, and the only
     * thing to do was press Next.
     */
    return (
      <section className="teach">
        <Caption>What does this do?</Caption>
        <span className="teach__form">{exercise.form}</span>
        <p className="teach__pattern">{exercise.pattern}</p>
        {answers[exercise.id] ? (
          <p className="teach__body">{exercise.answer}</p>
        ) : (
          <button
            type="button"
            className="exam__option"
            onClick={() => onAnswer(exercise.id, 'shown')}
          >
            Show me
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="teach">
      <Caption>Recall</Caption>
      <p className="teach__body">{promptOf(exercise)}</p>
    </section>
  );
}

/**
 * A real card, graded through the engine.
 *
 * Deliberately plainer than the review screen's: the chapter is the subject
 * and a card inside it is an interruption that should feel like one, not a
 * second full-screen activity with its own chrome.
 */
function Card({
  question,
  revealed,
  onReveal,
  onGrade,
}: {
  question: Question;
  revealed: boolean;
  onReveal: () => void;
  onGrade: (cardId: string, rating: 1 | 2 | 3 | 4) => void;
}) {
  const { entry, card } = question.card;

  /*
   * What goes on the front depends on what is being asked.
   *
   * This used to show `entry.target` for every kind, which meant a
   * production card — "what is the word for this?" — printed the word it was
   * asking for, and four different cards on the same entry were four
   * identical screens. The review screen had always done this properly; the
   * lesson was built without it.
   */
  const asks: Record<string, string> = {
    recognition: 'What does it mean?',
    production: 'What is the word?',
    listening: 'What did you hear?',
    reading: 'Fill the gap',
    writing: 'Write it',
    tone: 'Which tones?',
    script: 'Read it',
    grammar: 'Which form?',
  };
  const example = entry.examples[0];
  const hidesTarget =
    card.kind === 'production' || card.kind === 'listening' || card.kind === 'writing';

  return (
    <section className="lessoncard">
      <Caption>From your deck · {asks[card.kind] ?? 'Recall it'}</Caption>
      {card.kind === 'listening' ? (
        <button
          type="button"
          className="exam__play"
          onClick={() => speak(entry.target, entry.languageCode)}
        >
          ▶ Play
        </button>
      ) : card.kind === 'production' || card.kind === 'writing' ? (
        <span className="lessoncard__meaning">{entry.meanings.join(', ')}</span>
      ) : card.kind === 'reading' && example ? (
        <span className="lessoncard__target">
          {example.target.split(entry.target).join('＿＿')}
        </span>
      ) : (
        <span className="lessoncard__target">{entry.target}</span>
      )}
      {revealed ? (
        <>
          {hidesTarget ? <span className="lessoncard__target">{entry.target}</span> : null}
          <span className="lessoncard__reading">{entry.reading}</span>
          <span className="lessoncard__meaning">{entry.meanings.join(', ')}</span>
          <div className="exam__options">
            {([1, 2, 3, 4] as const).map((rating) => (
              <button
                key={rating}
                type="button"
                className="exam__option"
                onClick={() => onGrade(card.id, rating)}
              >
                {{ 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }[rating]}
              </button>
            ))}
          </div>
        </>
      ) : (
        <BigButton label="Show" onClick={onReveal} />
      )}
    </section>
  );
}

function CheckQuestion({
  question,
  chosen,
  marked,
  languageCode,
  onChoose,
}: {
  question: ExamQuestion;
  chosen?: string;
  marked: boolean;
  languageCode: LanguageCode;
  onChoose: (optionId: string) => void;
}) {
  return (
    <div className="exam__q">
      <div className="exam__prompt">
        {question.kind === 'listening' ? (
          <button
            type="button"
            className="exam__play"
            onClick={() => speak(question.prompt, languageCode)}
          >
            ▶ Play
          </button>
        ) : (
          <span className="exam__text">{question.prompt}</span>
        )}
      </div>
      <div className="exam__options">
        {question.options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={`exam__option${
              marked
                ? option.correct
                  ? ' exam__option--right'
                  : chosen === option.id
                    ? ' exam__option--wrong'
                    : ''
                : chosen === option.id
                  ? ' exam__option--chosen'
                  : ''
            }`}
            disabled={marked}
            onClick={() => onChoose(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The text a type-or-recall exercise asks for, whichever shape it is. */
function promptOf(exercise: GrammarExercise): string {
  if ('prompt' in exercise && typeof exercise.prompt === 'string') return exercise.prompt;
  if ('sentence' in exercise && typeof exercise.sentence === 'string') return exercise.sentence;
  return '';
}

/**
 * One handful of lines per day, not per render.
 *
 * Seeded on the date so the quotations are stable while somebody is working —
 * a line that changes underneath a reader because React re-ran a memo is a
 * small thing that makes an app feel untrustworthy.
 */
function daySeed(): number {
  const now = new Date();
  return now.getFullYear() * 1000 + now.getMonth() * 40 + now.getDate();
}

function speak(text: string, languageCode: string): void {
  if (typeof speechSynthesis === 'undefined') return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang =
    { zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', vi: 'vi-VN' }[languageCode] ?? languageCode;
  utterance.rate = 0.85;
  speechSynthesis.speak(utterance);
}
