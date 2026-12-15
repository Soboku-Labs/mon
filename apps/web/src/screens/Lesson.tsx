import { useCallback, useEffect, useState } from 'react';
import {
  BLANK,
  buildMockExam,
  buildSession,
  canSitExam,
  chapterAt,
  findExamLevel,
  getGrammarPoints,
  markChapter,
  pickVoices,
  stepsForChapter,
  type ExamQuestion,
  type GrammarExercise,
  type GrammarPoint,
  type LessonStep,
  type Question,
  type ChapterStatus,
  type SessionPlan,
} from '@language-srs/core';
import { useEngine } from '../providers';
import { useRouter } from '../router';
import { useGeneratedGrammar } from '../grammar';
import { BigButton, Caption, ProgressBar, Rise, Screen, TextButton, Title } from '../ui';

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

  const build = useCallback<() => SessionPlan>(() => {
    const profile = engine.getProfile(code);
    const points: GrammarPoint[] = [
      ...getGrammarPoints(code),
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
       * The check, built from the same syllabus the paper would use — and
       * seeded per chapter so the three checks in a sitting are not the same
       * five questions three times.
       *
       * Only where there is enough vocabulary to make four distinct options;
       * otherwise the "check" teaches somebody to recognise the shape of the
       * list rather than the language.
       */
      checkFor: (_point, at) =>
        sittable && level
          ? buildMockExam({
              level,
              languageCode: code,
              entries,
              perSection: 3,
              seed: at + 1,
            })
              .sections.flatMap((section) => section.questions)
              .filter((question) => question.scored)
              .slice(0, 5)
          : [],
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
  }, [build]);

  // A different language, or grammar that has finished generating, is a
  // different session rather than a different position in this one.
  useEffect(() => {
    restart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, generated]);

  if (plan.steps.length === 0) {
    return (
      <Screen>
        <Title>Nothing to teach yet</Title>
        <Caption>
          This language has no grammar notes here. Write some from the grammar screen and the
          chapters build themselves.
        </Caption>
        <TextButton label="Grammar" onClick={() => navigate('/learn')} />
        <TextButton label="Just review instead" muted onClick={() => navigate('/review')} />
      </Screen>
    );
  }

  const step = plan.steps[index];
  const chapter = chapterAt(plan, index);

  if (!step) {
    return (
      <Screen>
        <Rise index={0}>
          <Title>Done for now</Title>
          <Caption>
            {plan.chapters.length === 1
              ? `${plan.chapters[0]!.title} — read, drilled and checked.`
              : `${plan.chapters.length} chapters read, drilled and checked.`}{' '}
            The cards you answered have gone back into the schedule.
          </Caption>
        </Rise>
        <Rise index={1}>
          <BigButton label="Back to the day" onClick={() => navigate('/home')} />
          <TextButton label="Keep going" muted onClick={restart} />
        </Rise>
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

  const advance = () => {
    const next = plan.steps[index + 1];
    if (chapter && (next === undefined || next.kind === 'chapter')) closeChapter(chapter);
    setRevealed(false);
    setMarked(false);
    setIndex((at) => at + 1);
  };

  return (
    <Screen>
      <Rise index={0}>
        <div className="lesson__bar">
          {/* The marker says the title in full underneath; twice is noise. */}
          <span className="lesson__chapter">
            {step.kind === 'chapter' || step.kind === 'voice' ? '' : chapter?.title}
          </span>
          <span className="lesson__step">
            {Math.min(index + 1, plan.total)} / {plan.total}
          </span>
        </div>
        <ProgressBar value={Math.min(index / Math.max(plan.total, 1), 1)} />
      </Rise>

      <Rise index={1}>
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

      <Rise index={2}>
        {step.kind === 'card' ? null : step.kind === 'check' ? (
          marked ? (
            <BigButton label="Carry on" onClick={advance} />
          ) : (
            <BigButton label="Mark it" onClick={() => setMarked(true)} />
          )
        ) : step.kind === 'chapter' ? (
          <BigButton label="Begin" onClick={advance} />
        ) : step.kind === 'voice' ? (
          <BigButton label="Carry on" onClick={advance} />
        ) : (
          <BigButton label="Next" onClick={advance} />
        )}
        <TextButton label="Leave" muted onClick={back} />
      </Rise>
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
  languageCode: string;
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
          <span className="chaptermark__form">{step.point.form}</span>
          <h2 className="chaptermark__title">{step.point.title}</h2>
        </section>
      );

    case 'teach':
      return (
        <section className="teach">
          <span className="teach__form">{step.point.form}</span>
          <h2 className="teach__title">{step.point.title}</h2>
          <p className="teach__pattern">{step.point.pattern}</p>
          <p className="teach__body">{step.point.explanation}</p>
        </section>
      );

    case 'examples':
      return (
        <section className="teach">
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
        <section className="teach">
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

    case 'voice':
      return (
        <figure className="voice">
          <blockquote className="voice__text">{step.voice.text}</blockquote>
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
        <section className="teach">
          <Caption>
            {marked
              ? `${step.questions.filter((q) => answers[q.id] === q.options.find((o) => o.correct)?.id).length} of ${step.questions.length} right.`
              : 'A few in the exam’s format, on what this chapter covered.'}
          </Caption>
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
    return (
      <section className="teach">
        <Caption>Which is which?</Caption>
        {exercise.pairs.map((pair) => (
          <div key={pair.id} className="teach__example">
            <span className="teach__target">{pair.target}</span>
            <span className="teach__gloss">{pair.gloss}</span>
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

  return (
    <section className="lessoncard">
      <Caption>From your deck</Caption>
      <span className="lessoncard__target">{entry.target}</span>
      {revealed ? (
        <>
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
  languageCode: string;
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
