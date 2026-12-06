import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context';
import { allAttempts, allNodes, allQuestions, allSessions, dueTopics, gradeReview } from '../db/api';
import { MathText } from '../components/MathText';
import { Icon } from '../components/Icons';
import { askMentor, fetchAiStatus, type AiStatus } from '../platform/ai';
import type { MentorStage } from '../domain/mentor';

interface Message {
  role: 'bot' | 'me';
  text: string;
  math?: boolean;
}

const STAGES = ['1 · Nudge', '2 · Hint', '3 · Worked step', '4 · Full solution'];

export default function Mentor() {
  const { version, refresh, toast } = useApp();
  const [input, setInput] = useState('');
  const [stage, setStage] = useState<MentorStage>(1);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [thinking, setThinking] = useState(false);
  const [fellBack, setFellBack] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAiStatus().then((status) => {
      if (!cancelled) setAi(status);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const data = useMemo(() => {
    const questions = allQuestions();
    const byId = new Map(questions.map((q) => [q.id, q]));
    const nodes = allNodes();
    const attempts = allAttempts();

    // Anchor the conversation on the most recent miss; fall back to anything due.
    const lastMiss = [...attempts].reverse().find((a) => !a.correct);
    const anchor = lastMiss ? byId.get(lastMiss.questionId) : undefined;
    const topicName = anchor ? nodes.find((n) => n.id === anchor.topicId)?.name ?? 'this topic' : null;

    return {
      anchor,
      topicName,
      due: dueTopics(),
      studyModeActive: allSessions().some((s) => s.endedAt === null),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const opener: Message[] = useMemo(() => {
    if (data.anchor) {
      return [
        {
          role: 'bot',
          text: `You missed the ${data.topicName} question. Before I say anything: in one line, what does this question actually depend on?`,
        },
      ];
    }
    return [
      {
        role: 'bot',
        text: 'No misses logged yet. Do a few practice questions and I will pick up the conversation from your first wrong answer. Meanwhile, tell me one concept you are least sure about.',
      },
    ];
  }, [data]);

  const thread = messages ?? opener;

  const send = async () => {
    const text = input.trim();
    if (!text || thinking) return;

    if (data.studyModeActive) {
      toast('Study Mode is running. The mentor stays closed until the block ends.');
      return;
    }

    const next: Message[] = [...thread, { role: 'me', text }];
    setMessages(next);
    setInput('');
    const anchor = data.anchor;

    if (!anchor) {
      next.push({
        role: 'bot',
        text: 'Noted. Log it as a low-confidence topic on the Syllabus page — that puts it into your weaknesses and the next revision cycle.',
      });
      setMessages([...next]);
      return;
    }

    // Online: ask the model, still staged. Offline or failing: use the bank.
    if (ai?.configured) {
      setThinking(true);
      const answer = await askMentor({
        question: {
          subject: anchor.subject,
          topic: data.topicName ?? '',
          stem: anchor.stem,
          concept: anchor.concept,
          hint: anchor.hint,
          solution: anchor.solution,
        },
        stage,
        message: text,
      });
      setThinking(false);

      if (answer) {
        next.push({ role: 'bot', text: answer.reply, math: true });
        setMessages([...next]);
        setStage(answer.stage);
        return;
      }
      if (!fellBack) {
        setFellBack(true);
        toast('AI unavailable — using the offline hint ladder.');
      }
    }

    const content = [anchor.concept, anchor.hint, anchor.solution][Math.min(stage - 1, 2)];
    const lead =
      stage === 1
        ? 'Right. Here is the principle this question turns on:'
        : stage === 2
          ? 'Now the setup — take the first step yourself before reading further:'
          : 'Full worked solution, since you asked:';
    next.push({ role: 'bot', text: `${lead} ${content}`, math: true });
    setMessages([...next]);
    setStage((s) => Math.min(4, s + 1) as MentorStage);
  };

  const recallPrompt = data.anchor
    ? `Active recall: without looking, write the formula or law behind ${data.topicName}.`
    : data.due[0]
      ? `Active recall: explain ${data.due[0].name} in your own words.`
      : 'Active recall: pick any chapter and write its three most important formulae.';

  const chip =
    ai === null ? (
      <span className="chip grey">Checking AI…</span>
    ) : ai.configured ? (
      <span className="chip lime" title={`Model: ${ai.model ?? 'configured'}`}>
        AI connected
      </span>
    ) : (
      <span className="chip lime" title="No GEMINI_API_KEY on the server, so staged hints come from the question bank">
        Offline mode
      </span>
    );

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Socratic first, answers last</div>
          <h1>Mentor</h1>
        </div>
        {chip}
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 340px', alignItems: 'start' }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 430 }}>
          <div className="chat">
            {thread.map((m, i) => (
              <div key={i} className={`bubble ${m.role === 'me' ? 'me' : 'bot'}`}>
                {m.math ? <MathText text={m.text} /> : m.text}
              </div>
            ))}
            {thinking && (
              <div className="bubble bot" style={{ color: 'var(--ink-3)' }}>
                Thinking…
              </div>
            )}
          </div>

          <div style={{ marginTop: 'auto' }}>
            <div className="chip lilac" style={{ marginBottom: 10, whiteSpace: 'normal', lineHeight: 1.5 }}>
              {recallPrompt}
            </div>
            <div className="composer">
              <input
                type="text"
                placeholder="Type your answer"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void send();
                }}
              />
              <button className="btn primary" onClick={() => void send()} disabled={!input.trim() || thinking}>
                Send
              </button>
            </div>
            <p className="tiny dim" style={{ margin: '10px 0 0' }}>
              {ai?.configured
                ? `Live mentor via a server function (${ai.model}). The key stays on the server — it is never sent to this browser.`
                : 'Staged prompts come from the question bank in this app. Add GEMINI_API_KEY on the server to switch the mentor on.'}
            </p>
          </div>
        </div>

        <div className="grid" style={{ gap: 16 }}>
          <div className="ladder">
            <h2>Help ladder</h2>
            {STAGES.map((label, i) => (
              <div key={label} className={`ladder-step${stage === i + 1 ? ' active' : stage > i + 1 ? ' done' : ''}`}>
                {label}
                {stage > i + 1 && <span style={{ marginLeft: 'auto', fontSize: 11 }}>used</span>}
              </div>
            ))}
            <p className="tiny" style={{ color: '#9a958c', margin: '12px 0 0' }}>
              The full solution unlocks at step 4. Each step you open is logged against the question, so the SWOT engine
              can see whether you are leaning on hints.
            </p>
          </div>

          <div className="card">
            <h2 style={{ fontSize: 19 }}>Rough work</h2>
            <p className="small muted">
              Upload a photo and the mentor will tag your mistake. Coming soon — it needs a vision model and a file picker
              in the desktop shell.
            </p>
            <button className="btn block" style={{ borderStyle: 'dashed', color: 'var(--ink-3)', marginTop: 6 }} disabled>
              <span className="row" style={{ gap: 8, justifyContent: 'center' }}>
                <Icon name="photo" size={16} /> Add a photo
              </span>
            </button>
          </div>

          <div className="card">
            <h2 style={{ fontSize: 19 }}>Due for recall</h2>
            {data.due.length === 0 ? (
              <p className="small muted" style={{ marginBottom: 0 }}>
                Nothing due. Schedule revisions from the Dashboard.
              </p>
            ) : (
              <div className="grid" style={{ gap: 8 }}>
                {data.due.slice(0, 3).map((topic) => (
                  <div key={topic.id} className="list-row" style={{ background: 'var(--surface-2)' }}>
                    <div className="t" style={{ fontSize: 12.5 }}>
                      {topic.name}
                    </div>
                    <div className="dots">
                      {[1, 2, 3, 4, 5].map((c) => (
                        <button
                          key={c}
                          className="dot"
                          onClick={() => {
                            gradeReview(topic.id, { correct: c >= 3, confidence: c });
                            refresh();
                            toast('Recall logged.');
                          }}
                          aria-label={`Confidence ${c}`}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
