import { useMemo, useState } from 'react';
import {
  BLANK,
  buildLesson,
  buildMockExam,
  canSitExam,
  findExamLevel,
  getGrammarPoints,
  lessonProgress,
  markExam,
  nextLessonChapter,
  type ExamQuestion,
  type GrammarExercise,
  type GrammarPoint,
  type LessonChapter,
  type LessonStep,
  type Question,
} from '@language-srs/core';
import { useEngine } from '../providers';
import { useRouter } from '../router';
import { useGeneratedGrammar } from '../grammar';
import { BigButton, Caption, ProgressBar, Rise, Screen, TextButton, Title } from '../ui';

/**
 * A chapter, rather than a queue.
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
  const { engine, revision, grade, mutate } = useEngine();
  const { navigate, back } = useRouter();
  const generated = useGeneratedGrammar();

  const code = engine.activeLanguage;
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [marked, setMarked] = useState(false);

  const chapter = useMemo<LessonChapter | undefined>(() => {
    const profile = engine.getProfile(code);
    const points: GrammarPoint[] = [
      ...getGrammarPoints(code),
      ...generated.pointsFor(profile.targetLevelId),
    ];

    const point = nextLessonChapter(points, (id) => engine.isGrammarLearned(id));
    if (!point) return undefined;

    const { questions } = engine.getQuestions({ code, sessionLimit: 6 });
    const level = findExamLevel(profile.targetLevelId);
    const entries = engine.getEntries(code);

    /*
     * The check, built from the same syllabus the paper would use.
     *
     * Only where there is enough vocabulary to make four distinct options —
     * otherwise the "check" is three questions with the same distractors and
     * teaches somebody to recognise the shape of the list.
     */
    const check: ExamQuestion[] =
      level && canSitExam(entries, profile.targetLevelId, code)
        ? buildMockExam({
            level,
            languageCode: code,
            entries,
            perSection: 3,
            seed: index + 1,
          })
            .sections.flatMap((section) => section.questions)
            .filter((question) => question.scored)
            .slice(0, 5)
        : [];

    return buildLesson({ point, pool: points, questions, check, seed: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, code, generated]);

  if (!chapter) {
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

  const step = chapter.steps[index];

  if (!step) {
    return (
      <Screen>
        <Rise index={0}>
          <Title>Chapter done</Title>
          <Caption>
            {chapter.point.title} — read, drilled and checked. The cards you answered have gone
            back into the schedule.
          </Caption>
        </Rise>
        <Rise index={1}>
          <BigButton
            label="Next chapter"
            onClick={() => {
              void mutate((instance) => instance.setGrammarLearned(chapter.point.id, true));
              setIndex(0);
              setAnswers({});
              setMarked(false);
            }}
          />
          <TextButton label="Back to the day" muted onClick={() => navigate('/home')} />
        </Rise>
      </Screen>
    );
  }

  const advance = () => {
    setRevealed(false);
    setIndex((at) => at + 1);
  };

  return (
    <Screen>
      <Rise index={0}>
        <div className="lesson__bar">
          <span className="lesson__chapter">{chapter.point.title}</span>
          <span className="lesson__step">
            {Math.min(index + 1, chapter.taught)} / {chapter.taught}
          </span>
        </div>
        <ProgressBar value={lessonProgress(chapter, index)} />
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
            <BigButton label="Finish the chapter" onClick={advance} />
          ) : (
            <BigButton label="Mark it" onClick={() => setMarked(true)} />
          )
        ) : (
          <BigButton label="Next" onClick={advance} />
        )}
        <TextButton label="Leave the chapter" muted onClick={back} />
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

function speak(text: string, languageCode: string): void {
  if (typeof speechSynthesis === 'undefined') return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang =
    { zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', vi: 'vi-VN' }[languageCode] ?? languageCode;
  utterance.rate = 0.85;
  speechSynthesis.speak(utterance);
}
