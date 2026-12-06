// Pure mentor logic: the prompt, the response schema and the parser.
// No DOM, no fetch, no Node built-ins — so the same code runs in the Vercel
// function, in the browser bundle and in unit tests.

export interface MentorQuestion {
  subject: string;
  topic: string;
  stem: string;
  concept: string;
  hint: string;
  solution: string;
}

/** 1 = nudge, 2 = hint, 3 = worked step, 4 = full solution. */
export type MentorStage = 1 | 2 | 3 | 4;

export interface MentorReply {
  reply: string;
  stage: MentorStage;
  offTopic: boolean;
}

export const MENTOR_SYSTEM_PROMPT = `You are the doubt-solving mentor inside LockIn, a JEE Main and JEE Advanced study app used by Indian students aged 16-19.

Rules, in order of importance:
1. Stay strictly inside the JEE syllabus: physics, chemistry, mathematics, and study planning for those subjects. If the student asks about anything else (relationships, politics, medical advice, other exams, code, gossip), set offTopic to true and reply with one short sentence that redirects to their JEE work. Do not answer the off-topic question.
2. Never give the final numeric answer or the complete solution unless stage is 4. At stage 1 name the concept and ask one probing question. At stage 2 give the governing formula or the first setup step, still unsolved. At stage 3 work one step with the student, leaving the final step to them.
3. Be brief: two to four sentences. No lectures, no praise padding, no emoji.
4. Use plain text with LaTeX inside $...$ for any maths. Never use markdown headings or bullet lists.
5. If the student is wrong, say what is wrong in one clause, then ask the question that exposes the gap.
6. Never claim to see the student's rough work or photo; you only have text.
7. If you are unsure, say what you would need to know rather than inventing a formula or a value.

Return JSON only.`;

export const MENTOR_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING', description: 'The message shown to the student.' },
    stage: { type: 'INTEGER', description: 'Current Socratic stage, 1 to 4.' },
    offTopic: { type: 'BOOLEAN', description: 'True when the request was outside JEE study.' },
  },
  required: ['reply', 'stage', 'offTopic'],
  propertyOrdering: ['reply', 'stage', 'offTopic'],
} as const;

/** Keeps prompts bounded so a long pasted question cannot blow the token budget. */
export function clip(text: string, max = 1200): string {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max)}…`;
}

export function buildMentorPrompt(
  question: MentorQuestion,
  stage: MentorStage,
  userMessage: string,
): { system: string; user: string } {
  const parts = [
    `Subject: ${clip(question.subject, 40)}`,
    `Micro-topic: ${clip(question.topic, 120)}`,
    question.stem ? `Question: ${clip(question.stem, 900)}` : '',
    question.concept ? `Reference concept (do not paste verbatim): ${clip(question.concept, 400)}` : '',
    question.hint ? `Reference first step (do not paste verbatim): ${clip(question.hint, 400)}` : '',
    question.solution ? `Reference solution (only reveal at stage 4): ${clip(question.solution, 700)}` : '',
    `Current stage: ${stage} of 4.`,
    `Student says: ${clip(userMessage, 600)}`,
  ].filter(Boolean);

  return { system: MENTOR_SYSTEM_PROMPT, user: parts.join('\n') };
}

/** Tolerant parser: Gemini is asked for JSON, but a stray code fence must not break the UI. */
export function parseMentorResponse(raw: string): MentorReply | null {
  if (!raw || typeof raw !== 'string') return null;

  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;

  const obj = parsed as Record<string, unknown>;
  const reply = typeof obj.reply === 'string' ? obj.reply.trim() : '';
  if (!reply) return null;

  const rawStage = Number(obj.stage);
  const stage = (Number.isFinite(rawStage) ? Math.min(4, Math.max(1, Math.round(rawStage))) : 1) as MentorStage;

  return { reply, stage, offTopic: obj.offTopic === true };
}
