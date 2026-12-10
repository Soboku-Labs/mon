import { useEffect, useRef, useState } from 'react';
import {
  TUTOR_QUESTION_MAX,
  checkQuestion,
  getTeacher,
  suggestedQuestions,
  type TutorContext,
} from '@language-srs/core';
import { api, hasBackend } from '../api';
import { useAuth } from '../providers';
import { useRouter } from '../router';
import { TeacherAvatar } from './Teacher';

/**
 * The one question you have, answered where you are.
 *
 * Every language here has a teacher with a name, a face and a method, and
 * until now they could say five things from a list of canned lines. Meanwhile
 * the question a learner actually has mid-review — *why is it 是 and not 很?*
 * — had nowhere to go. You could look the word up, which tells you what it
 * means, which you already knew; what you wanted was the bit you were stuck
 * on.
 *
 * ## Why this is not a chat window
 *
 * A general assistant pinned to the corner of a study screen would be the
 * opposite of what this app is, and it would also be worse at the job. Someone
 * mid-card does not want a conversation; they want one thing cleared up so
 * they can carry on. So:
 *
 * - It is closed until asked for, and it is a line of text, not a bubble.
 * - The questions are offered as taps. The free-text box is there, underneath,
 *   because sometimes your question is yours — but a blank box as the only way
 *   in is what turns a study tool into a chat app.
 * - One question, one answer, in place. No history, no thread, no scrollback.
 *   The next card is a new question.
 *
 * ## It is allowed not to exist
 *
 * No server, no account, or a server with no key, and this renders nothing at
 * all. That is not a degraded state to apologise for — the app has worked
 * offline since the first deck, and a feature that spends money on a remote
 * call cannot be the thing the product depends on. What it must never do is
 * offer to answer and then fail.
 */

/** Asked once per load: whether this server has a teacher behind it. */
let availability: Promise<boolean> | undefined;

function tutorAvailable(): Promise<boolean> {
  if (!hasBackend) return Promise.resolve(false);
  availability ??= api()
    .getTutorAvailability()
    .then((result) => result.available)
    .catch(() => false);
  return availability;
}

export function AskTeacher({ context }: { context: TutorContext }) {
  const { token } = useAuth();
  const { navigate } = useRouter();
  const teacher = getTeacher(context.languageCode);

  const [offered, setOffered] = useState(false);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [typed, setTyped] = useState('');

  useEffect(() => {
    let cancelled = false;
    void tutorAvailable().then((yes) => {
      if (!cancelled) setOffered(yes);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /*
   * A new card is a new question.
   *
   * Without this, the answer to "why was 医院 wrong" sits under the next card,
   * about a different word, reading as though it were about that one. Keyed on
   * the word rather than on a render so that merely revealing an answer does
   * not throw away what the teacher just said.
   */
  const subject = `${context.word?.target ?? ''}:${context.cardKind ?? ''}`;
  const lastSubject = useRef(subject);
  useEffect(() => {
    if (lastSubject.current === subject) return;
    lastSubject.current = subject;
    setOpen(false);
    setAnswer(undefined);
    setError(undefined);
    setTyped('');
  }, [subject]);

  /*
   * Offered without an account; answered only with one.
   *
   * The demo exists so somebody can see everything an account unlocks before
   * handing over an email, and hiding this from it would mean a demo visitor
   * never learns the teacher is there at all. But a question costs real money
   * per call and the rate limit is counted per account, so the demo cannot
   * actually ask one — there is nobody to count against.
   *
   * So the offer is visible and the gate is reached rather than hit: press it
   * and the next thing on screen explains, in one line, with the way to fix
   * it. What it must never do is take the question and then fail.
   */
  if (!offered) return null;

  if (!token) {
    return open ? (
      <section className="ask" aria-label={`Ask ${teacher.romanised}`}>
        <header className="ask__head">
          <TeacherAvatar teacher={teacher} size="small" />
          <span className="ask__name">{teacher.address}</span>
          <button
            type="button"
            className="ask__close"
            onClick={() => setOpen(false)}
            aria-label="Close"
          >
            ×
          </button>
        </header>
        <p className="ask__answer">
          {teacher.romanised} answers questions about the word in front of you — why your answer
          was not accepted, when to use this word rather than a similar one. It needs a free
          account, because each question is a real request to a model.
        </p>
        <button type="button" className="ask__suggestion" onClick={() => navigate('/sign-in?new=1')}>
          Make a free account
        </button>
      </section>
    ) : (
      <button type="button" className="ask__open" onClick={() => setOpen(true)}>
        Ask {teacher.address}
      </button>
    );
  }

  const ask = async (question: string) => {
    const complaint = checkQuestion(question);
    if (complaint) {
      setError(complaint);
      return;
    }

    setAsking(true);
    setError(undefined);
    try {
      const reply = await api().askTutor(token, context, question);
      setAnswer(reply.answer);
      setTyped('');
    } catch (cause) {
      // The server's message is written to be read by a learner, so it is
      // shown rather than replaced with something vaguer.
      setError((cause as Error).message);
    } finally {
      setAsking(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="ask__open" onClick={() => setOpen(true)}>
        Ask {teacher.address}
      </button>
    );
  }

  return (
    <section className="ask" aria-label={`Ask ${teacher.romanised}`}>
      <header className="ask__head">
        <TeacherAvatar teacher={teacher} size="small" />
        <span className="ask__name">{teacher.address}</span>
        <button
          type="button"
          className="ask__close"
          onClick={() => setOpen(false)}
          aria-label="Close"
        >
          ×
        </button>
      </header>

      {answer ? <p className="ask__answer">{answer}</p> : null}
      {error ? <p className="ask__error">{error}</p> : null}

      {asking ? (
        <p className="ask__thinking" aria-live="polite">
          Thinking…
        </p>
      ) : (
        <>
          <div className="ask__suggestions">
            {suggestedQuestions(context).map((question) => (
              <button
                key={question}
                type="button"
                className="ask__suggestion"
                onClick={() => void ask(question)}
              >
                {question}
              </button>
            ))}
          </div>

          <form
            className="ask__form"
            onSubmit={(event) => {
              event.preventDefault();
              void ask(typed);
            }}
          >
            <input
              className="field field--quiet"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder="or ask your own"
              maxLength={TUTOR_QUESTION_MAX}
              aria-label={`Ask ${teacher.romanised} your own question`}
            />
          </form>
        </>
      )}
    </section>
  );
}
