import { useMemo, useState } from 'react';
import {
  applySandhi,
  findMinimalPairs,
  findSandhiWords,
  getLanguageProfile,
  getToneDescriptor,
  getToneSystem,
  type MinimalPairGroup,
} from '@language-srs/core';
import { useEngine } from '../providers';
import { Caption, Rise, Screen, Section, ToneText } from '../ui';

/**
 * Tones, taught rather than tested.
 *
 * The review loop already asks "which tones does this word have" and marks
 * the answer. That is a test, and it teaches nothing to somebody who cannot
 * hear the difference — which is the actual problem. A learner who gets 有
 * wrong does not need another go at 有; they need to hear it beside 又 and 油
 * until the three stop sounding alike.
 *
 * Both halves of this screen are computed from the deck the learner already
 * has, not written by anybody and not generated: the pairs are real words
 * from the syllabus that happen to collide, and the sandhi is four rules that
 * every textbook states. That matters more here than anywhere else in the
 * app, because tones are the part of Mandarin somebody gets permanently wrong
 * if they are taught wrong once.
 */
export function Tones() {
  const { engine, revision } = useEngine();
  const code = engine.activeLanguage;
  const language = getLanguageProfile(code);
  const tones = getToneSystem(code);

  const { pairs, sandhi } = useMemo(() => {
    const entries = engine.getEntries(code);
    return {
      pairs: findMinimalPairs(entries, code).slice(0, 40),
      sandhi: findSandhiWords(entries, code).slice(0, 24),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, revision, code]);

  if (tones.length === 0) {
    return (
      <Screen>
        <Caption>{language.name} is not a tonal language — there is nothing to drill here.</Caption>
      </Screen>
    );
  }

  return (
    <Screen wide>
      <Rise index={0}>
        <Caption>
          The tones of {language.name}, heard against each other. Everything here is built from
          the words already in your deck.
        </Caption>
      </Rise>

      <Rise index={1}>
        <Section title="The tones">
          <div className="tonebar">
            {tones.map((tone) => (
              <div key={tone.value} className="tonebar__tone">
                <span className="tonebar__mark" style={{ color: `var(--tone-${tone.value})` }}>
                  {tone.mark}
                </span>
                <span className="tonebar__name">{tone.name}</span>
                <span className="tonebar__contour">{tone.contour}</span>
              </div>
            ))}
          </div>
        </Section>
      </Rise>

      {pairs.length > 0 ? (
        <Rise index={2}>
          <Section title={`${pairs.length} sets that differ only by tone`}>
            <Caption>
              The same syllable, different tone, different word. Play them one after another — the
              contrast is the lesson, not either word on its own.
            </Caption>
            <div className="pairs">
              {pairs.map((group) => (
                <PairRow key={group.syllable} group={group} />
              ))}
            </div>
          </Section>
        </Rise>
      ) : null}

      {sandhi.length > 0 ? (
        <Rise index={3}>
          <Section title="Said differently from how it is written">
            {/*
              The gap this screen exists to close. The deck stores lexical
              tones, correctly, and 你好 is stored 3-3 — but nobody says it
              that way. A learner drilled on the stored tones and never told
              learns to say a word nobody says, and then cannot hear it when a
              native does.
            */}
            <Caption>
              Tones change when syllables meet. These are in your deck right now, written one way
              and spoken another.
            </Caption>
            <div className="pairs">
              {sandhi.map((entry) => {
                const { spoken, changes } = applySandhi(code, entry.tones ?? [], entry.target);
                return (
                  <div key={entry.id} className="sandhi">
                    <button
                      type="button"
                      className="sandhi__word"
                      onClick={() => speak(entry.target, code)}
                      aria-label={`Play ${entry.target}`}
                    >
                      <ToneText
                        text={entry.target}
                        tones={entry.tones ?? []}
                        languageCode={code}
                        size={26}
                      />
                    </button>
                    <span className="sandhi__shift">
                      <span className="sandhi__written">
                        {(entry.tones ?? []).map((tone) => nameOf(code, tone)).join(' · ')}
                      </span>
                      <span className="sandhi__arrow" aria-hidden="true">
                        →
                      </span>
                      <span className="sandhi__spoken">
                        {spoken.map((tone) => nameOf(code, tone)).join(' · ')}
                      </span>
                    </span>
                    <span className="sandhi__rule">{changes[0]?.rule}</span>
                  </div>
                );
              })}
            </div>
          </Section>
        </Rise>
      ) : null}

      {pairs.length === 0 && sandhi.length === 0 ? (
        <Rise index={2}>
          <Caption>
            Nothing to contrast yet — this needs more of the syllabus than your deck currently
            holds.
          </Caption>
        </Rise>
      ) : null}
    </Screen>
  );
}

function PairRow({ group }: { group: MinimalPairGroup }) {
  const [played, setPlayed] = useState<string | undefined>();

  return (
    <div className="pair">
      <span className="pair__syllable">{group.syllable}</span>
      <div className="pair__members">
        {group.members.map((member) => (
          <button
            key={member.entry.id}
            type="button"
            className={`pair__word${played === member.entry.id ? ' pair__word--played' : ''}`}
            onClick={() => {
              speak(member.entry.target, group.languageCode);
              setPlayed(member.entry.id);
            }}
          >
            <ToneText
              text={member.entry.target}
              tones={member.tones}
              languageCode={group.languageCode}
              size={24}
            />
            <span className="pair__reading">{member.entry.reading}</span>
            <span className="pair__meaning">{member.entry.meanings[0]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function nameOf(code: string, tone: number): string {
  return getToneDescriptor(code as never, tone)?.name ?? String(tone);
}

/**
 * The platform's own voice.
 *
 * Not a recording, and the screen does not pretend otherwise: a synthesised
 * voice gets the tone contour right, which is the thing being drilled, and is
 * the only option that works for five thousand words offline.
 */
function speak(text: string, languageCode: string): void {
  if (typeof speechSynthesis === 'undefined') return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang =
    { zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', vi: 'vi-VN' }[languageCode] ?? languageCode;
  // Slower than the word page: the contrast is the point and it is short.
  utterance.rate = 0.75;
  speechSynthesis.speak(utterance);
}
