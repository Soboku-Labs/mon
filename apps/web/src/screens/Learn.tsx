import { useMemo } from 'react';
import {
  getExamLevel,
  getGrammarPoints,
  getLanguageProfile,
  getLevelIdsInScope,
  type GrammarPoint,
} from '@language-srs/core';
import { useGeneratedGrammar } from '../grammar';
import { useEngine } from '../providers';
import { useRouter } from '../router';
import { Caption, Rise, Screen } from '../ui';

/**
 * The syllabus.
 *
 * Reviewing is one way of learning, not the only one, and until this the app
 * behaved as though it were: everything a learner could do was answer a card.
 * A card is good at keeping a fact from fading and bad at the job before that.
 * Nobody works out why Mandarin uses 很 where English uses "is" by being shown
 * 很 and asked to recall it.
 *
 * So this is the other half — grammar as something read, understood and ticked
 * off, grouped by the exam level it belongs to, with the shape of the course
 * visible rather than inferred from a queue count.
 *
 * It is honest about being a subset. The levels carry a published target for
 * how many points they contain; what ships here is a beginner selection, and
 * the screen says so instead of letting a short list imply a short syllabus.
 */

interface LevelGroup {
  levelId: string;
  name: string;
  /** What the published standard says the level contains, where it says. */
  target?: number;
  points: GrammarPoint[];
  learned: number;
}

export function Learn() {
  const { engine, revision } = useEngine();
  const { navigate } = useRouter();
  const code = engine.activeLanguage;

  const generated = useGeneratedGrammar();

  /*
   * Every level in scope, not only the levels somebody wrote notes for.
   *
   * The screen used to be built from the hand-written points, so it showed
   * exactly the levels that had any — which, since all twenty-six sit at the
   * bottom of their track, meant one level. A learner at HSK 4 opened the
   * grammar screen and saw HSK 1. The course is the levels in scope; what is
   * written for them is a separate question, and now an answerable one.
   */
  const groups = useMemo<LevelGroup[]>(() => {
    const written = new Map<string, GrammarPoint[]>();
    for (const point of getGrammarPoints(code)) {
      const existing = written.get(point.levelId);
      if (existing) existing.push(point);
      else written.set(point.levelId, [point]);
    }

    const scope = getLevelIdsInScope(engine.getProfile(code).targetLevelId);

    return scope.map((levelId) => {
      const level = getExamLevel(levelId);
      // Written first, always. Somebody chose those, and the exercise
      // machinery was tuned against them.
      const points = [...(written.get(levelId) ?? []), ...generated.pointsFor(levelId)];
      return {
        levelId,
        name: level.name,
        ...(level.grammarPointTarget ? { target: level.grammarPointTarget } : {}),
        points,
        learned: engine.countGrammarLearned(points.map((point) => point.id)),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, code, generated]);

  const profile = getLanguageProfile(code);
  const total = groups.reduce((sum, group) => sum + group.points.length, 0);
  const done = groups.reduce((sum, group) => sum + group.learned, 0);

  return (
    <Screen wide>
      <Rise index={0}>
        <Caption>
          {total === 0
            ? `No grammar notes for ${profile.name} yet.`
            : `${done} of ${total} points started. Each one is read once, then practised on a widening interval — reading it is not the test.`}
        </Caption>
      </Rise>

      {groups.map((group, index) => (
        <Rise key={group.levelId} index={1 + index}>
          <section className="syllabus">
            <div className="syllabus__head">
              <h2 className="section__title">{group.name}</h2>
              <span className="syllabus__count">
                {group.learned}/{group.points.length}
              </span>
            </div>

            {group.target && group.target > group.points.length ? (
              // Said plainly rather than implied. The published standard lists
              // far more than ships here, and a bare "6/6" would read as a
              // finished level.
              <Caption>
                {group.points.length} of about {group.target} points in the published standard.
              </Caption>
            ) : null}

            {/*
              Asked for, not fetched.

              Writing a level is the longest generation in the app, so opening
              this screen must not start one per level. It is also the one
              place where a learner choosing to wait is reasonable: they came
              here to read grammar and there is none.
            */}
            {generated.available && (!group.target || group.points.length < group.target) ? (
              generated.loading.has(group.levelId) ? (
                <p className="ask__thinking" aria-live="polite">
                  Writing notes for {group.name}…
                </p>
              ) : (
                <>
                  {generated.errors.get(group.levelId) ? (
                    <Caption>{generated.errors.get(group.levelId)}</Caption>
                  ) : null}
                  {/*
                    A batch at a time, and it keeps being offered until the
                    level is as full as the published standard says.

                    It used to disappear after the first press, so a level had
                    six points and no way to get a seventh — a sample rather
                    than a syllabus, with the screen saying "6 of about 48"
                    underneath and no way to act on it.
                  */}
                  <button
                    type="button"
                    className="offer offer--grammar"
                    onClick={() =>
                      void (generated.pointsFor(group.levelId).length === 0
                        ? generated.load(group.levelId)
                        : generated.extend(group.levelId))
                    }
                  >
                    {group.points.length === 0
                      ? `Write grammar notes for ${group.name}`
                      : `Write more for ${group.name}`}
                  </button>
                </>
              )
            ) : null}

            <div className="points">
              {group.points.map((point) => {
                const learned = engine.isGrammarLearned(point.id);
                const due = learned && engine.grammarDueNow([point.id]).length > 0;
                return (
                  <button
                    key={point.id}
                    type="button"
                    className={`point${learned ? ' point--learned' : ''}`}
                    onClick={() => navigate(`/learn/${point.id}`)}
                  >
                    <span className="point__form">{point.form}</span>
                    <span className="point__text">
                      <span className="point__title">{point.title}</span>
                      <span className="point__summary">{point.summary}</span>
                    </span>
                    {/* Due outranks done: a point waiting to be practised is
                        the one worth tapping, and a tick beside it would say
                        the opposite. */}
                    {due ? (
                      <span className="point__due">Practise</span>
                    ) : learned ? (
                      <span className="point__check" aria-label="Practised">
                        ✓
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        </Rise>
      ))}
    </Screen>
  );
}
