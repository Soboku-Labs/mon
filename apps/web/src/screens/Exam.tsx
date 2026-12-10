import { useEffect, useMemo, useState } from 'react';
import {
  buildMockExam,
  canSitExam,
  findExamLevel,
  markExam,
  type ExamQuestion,
  type ExamResult,
  type MockExam,
} from '@language-srs/core';
import { useEngine } from '../providers';
import { useRouter } from '../router';
import { BigButton, Caption, ProgressBar, Rise, Screen, Section, TextButton } from '../ui';

/**
 * A paper, under a clock.
 *
 * The review queue asks what is due. A paper asks everything at once, timed,
 * with no second attempt — which is the condition the exam is actually sat
 * under and the one spaced repetition never recreates. People who know five
 * thousand words still fail on timing, and nothing in this app told them so.
 *
 * ## It is not a past paper
 *
 * Real HSK, JLPT and TOPIK papers are copyrighted exam materials and none of
 * one appears here. What the published standards give — and what the app has
 * always stored — is the *shape*: which sections a level has, the total, the
 * pass mark. A paper built to that shape from the learner's own syllabus is
 * the useful part anyway, and the screen says which it is rather than letting
 * somebody believe they are sitting the real thing.
 */
export function Exam() {
  const { engine, revision } = useEngine();
  const { navigate, back } = useRouter();

  const code = engine.activeLanguage;
  const levelId = useMemo(() => engine.getProfile(code).targetLevelId, [engine, revision, code]);
  const level = findExamLevel(levelId);

  const [exam, setExam] = useState<MockExam | undefined>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ExamResult | undefined>();
  const [secondsLeft, setSecondsLeft] = useState(0);

  const ready = useMemo(
    () => canSitExam(engine.getEntries(code), levelId, code),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, revision, code, levelId],
  );

  /*
   * The clock, which is the whole point.
   *
   * It runs down and submits on its own. A timer the learner can ignore is a
   * long review session with a number on it, and the thing being measured
   * here is what they can do before it runs out.
   */
  useEffect(() => {
    if (!exam || result) return;
    if (secondsLeft <= 0) {
      setResult(markExam(exam, answers));
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [exam, result, secondsLeft, answers]);

  if (!level) {
    return (
      <Screen>
        <Caption>No exam level is set for this language.</Caption>
      </Screen>
    );
  }

  if (!exam) {
    return (
      <Screen>
        <Rise index={0}>
          <Section title={level.name}>
            <Caption>
              A paper in the shape {level.name} publishes — its sections, its weighting and its
              pass mark — built from the words in your own deck. It is not a past paper and does
              not contain one.
            </Caption>
            {level.totalScore && level.passingScore ? (
              <Caption>
                The real paper passes at {level.passingScore} of {level.totalScore}. This marks
                against the same fraction.
              </Caption>
            ) : null}
            {!ready ? (
              <Caption>
                Not enough of the syllabus is here yet to build four distinct options a question.
              </Caption>
            ) : null}
          </Section>
        </Rise>

        <Rise index={1}>
          <BigButton
            label="Begin"
            hint="Timed, and it submits itself when the clock runs out"
            disabled={!ready}
            onClick={() => {
              const built = buildMockExam({
                level,
                languageCode: code,
                entries: engine.getEntries(code),
                // Seeded on the clock so a second sitting is a different
                // paper — a mock you can memorise stops being a mock.
                seed: Date.now() % 100000,
              });
              setExam(built);
              setSecondsLeft(built.minutes * 60);
            }}
          />
          <TextButton label="Not now" muted onClick={back} />
        </Rise>
      </Screen>
    );
  }

  if (result) {
    return (
      <Screen wide>
        <Rise index={0}>
          <div className="vocab__head">
            <span className="vocab__count">
              <strong>{Math.round(result.fraction * 100)}%</strong>
              <span className="vocab__of">
                {result.correct} of {result.scored} · {result.passed ? 'a pass' : 'not a pass'}
              </span>
            </span>
            <ProgressBar value={result.fraction} />
            <Caption>
              Marked against {level.name}&rsquo;s own pass fraction. Unanswered counts as wrong,
              because on the day it is.
            </Caption>
          </div>
        </Rise>

        <Rise index={1}>
          <Section title="By section">
            {result.bySection.map((section) => (
              <div key={section.sectionId} className="detail">
                <span className="detail__label">{section.name}</span>
                <span className="detail__value">
                  {section.scored === 0
                    ? 'not marked'
                    : `${section.correct} / ${section.scored}`}
                </span>
              </div>
            ))}
            <Caption>
              Speaking is sat and not marked: nothing here can score a spoken answer, and guessing
              one would be worse than leaving it open.
            </Caption>
          </Section>
        </Rise>

        {result.missed.length > 0 ? (
          <Rise index={2}>
            <Section title={`${result.missed.length} to go back to`}>
              <div className="words">
                {result.missed.slice(0, 40).map((entryId) => {
                  const entry = engine.getEntries(code).find((candidate) => candidate.id === entryId);
                  if (!entry) return null;
                  return (
                    <li key={entryId}>
                      <button
                        type="button"
                        className="word"
                        onClick={() => navigate(`/word/${encodeURIComponent(entryId)}`)}
                      >
                        <span className="word__dot" aria-hidden="true" />
                        <span className="word__target">{entry.target}</span>
                        <span className="word__reading">{entry.reading}</span>
                        <span className="word__meaning">{entry.meanings[0]}</span>
                        <span className="word__band" />
                      </button>
                    </li>
                  );
                })}
              </div>
            </Section>
          </Rise>
        ) : null}

        <Rise index={3}>
          <TextButton label="Sit another" onClick={() => {
            setExam(undefined);
            setAnswers({});
            setResult(undefined);
          }} />
        </Rise>
      </Screen>
    );
  }

  const answered = Object.keys(answers).length;

  return (
    <Screen>
      <Rise index={0}>
        <div className="exam__bar">
          <span className={`exam__clock${secondsLeft <= 60 ? ' exam__clock--low' : ''}`}>
            {clock(secondsLeft)}
          </span>
          <span className="exam__count">
            {answered} / {exam.scoredQuestions}
          </span>
        </div>
        <ProgressBar value={exam.scoredQuestions === 0 ? 0 : answered / exam.scoredQuestions} />
      </Rise>

      {exam.sections.map(({ section, questions }, index) => (
        <Rise key={section.id} index={1 + index}>
          <Section title={section.name}>
            {section.skill === 'speaking' ? (
              <Caption>Say each of these aloud. This section is not marked.</Caption>
            ) : null}
            {questions.map((question) => (
              <Question
                key={question.id}
                question={question}
                chosen={answers[question.id]}
                languageCode={code}
                onChoose={(optionId) =>
                  setAnswers((held) => ({ ...held, [question.id]: optionId }))
                }
              />
            ))}
          </Section>
        </Rise>
      ))}

      <Rise index={9}>
        <BigButton label="Hand it in" onClick={() => setResult(markExam(exam, answers))} />
      </Rise>
    </Screen>
  );
}

function Question({
  question,
  chosen,
  languageCode,
  onChoose,
}: {
  question: ExamQuestion;
  chosen?: string;
  languageCode: string;
  onChoose: (optionId: string) => void;
}) {
  return (
    <div className="exam__q">
      <div className="exam__prompt">
        {question.kind === 'listening' ? (
          /* The word is not shown: that is what makes it a listening question
             rather than a reading one with a speaker icon. */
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
        {question.reading ? <span className="exam__reading">{question.reading}</span> : null}
      </div>

      {question.kind === 'speaking' ? null : (
        <div className="exam__options">
          {question.options.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`exam__option${chosen === option.id ? ' exam__option--chosen' : ''}`}
              onClick={() => onChoose(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function clock(seconds: number): string {
  const safe = Math.max(0, seconds);
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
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
