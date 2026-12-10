import { useMemo } from 'react';
import {
  achievementsFor,
  earnedCount,
  getGrammarPoints,
  getLanguageProfile,
  type Achievement,
} from '@language-srs/core';
import { useEngine } from '../providers';
import { Caption, ProgressBar, Rise, Screen, Section } from '../ui';

/**
 * What you have actually done.
 *
 * The risk with this screen is that it becomes the point. A streak you
 * protect by opening the app and answering three cards badly is worse than no
 * streak, because it teaches that attendance is the goal — and this app
 * argues the opposite on its own front page: a streak measures attendance, an
 * exam measures what you can recall under pressure.
 *
 * So there is no badge for turning up. Every row here is a claim about recall
 * or coverage that can be checked on another screen, and every one is derived
 * from the deck the moment it is read rather than awarded and stored. If the
 * deck stops supporting it, it stops being true — which is the honest
 * behaviour and also the one with no bugs in it.
 */

const GROUPS: { kind: Achievement['kind']; title: string }[] = [
  { kind: 'level', title: 'Levels' },
  { kind: 'vocabulary', title: 'Vocabulary' },
  { kind: 'grammar', title: 'Grammar' },
  { kind: 'tones', title: 'Tones' },
  { kind: 'writing', title: 'Writing' },
];

export function Achievements() {
  const { engine, revision } = useEngine();
  const code = engine.activeLanguage;
  const language = getLanguageProfile(code);

  const achievements = useMemo(() => {
    const profile = engine.getProfile(code);
    /*
     * Hand-written points only.
     *
     * Generated ones live in their own provider outside the engine, and
     * reaching for them here would make this screen wait on a network fetch
     * to say how many grammar points somebody has practised. The count is
     * honest either way: it is points practised, and an unfetched point
     * cannot have been.
     */
    const grammarIds = getGrammarPoints(code).map((point) => point.id);
    return achievementsFor({
      languageCode: code,
      targetLevelId: profile.targetLevelId,
      vocabulary: engine.getVocabularyProgress(code),
      grammarLearned: engine.countGrammarLearned(grammarIds),
      charactersWritten: Object.keys(engine.getWritingProgress()).length,
      /*
       * Tone cards answered right, not tone cards seen.
       *
       * Effort is not the claim being made. The row says a learner has heard
       * a hundred tones correctly, which is only true if they were correct.
       */
      tonesCorrect: engine
        .getAllCards(code)
        .filter((card) => card.kind === 'tone' && card.reps > card.lapses)
        .length,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, code]);

  const earned = earnedCount(achievements);

  return (
    <Screen wide>
      <Rise index={0}>
        <div className="vocab__head">
          <span className="vocab__count">
            <strong>{earned}</strong>
            <span className="vocab__of">earned in {language.name}</span>
          </span>
          <Caption>
            Every one of these is about what you can recall, not about how often you open the app.
            All of them are checkable on another screen.
          </Caption>
        </div>
      </Rise>

      {GROUPS.map((group, index) => {
        const rows = achievements.filter((achievement) => achievement.kind === group.kind);
        if (rows.length === 0) return null;

        return (
          <Rise key={group.kind} index={1 + index}>
            <Section title={group.title}>
              <div className="awards">
                {rows.map((achievement) => (
                  <div
                    key={achievement.id}
                    className={`award${achievement.earned ? ' award--earned' : ''}`}
                  >
                    <div className="award__head">
                      <span className="award__title">{achievement.title}</span>
                      <span className="award__progress">
                        {achievement.earned ? '✓' : achievement.progress}
                      </span>
                    </div>
                    <ProgressBar value={achievement.fraction} />
                    <span className="award__detail">{achievement.detail}</span>
                  </div>
                ))}
              </div>
            </Section>
          </Rise>
        );
      })}
    </Screen>
  );
}
