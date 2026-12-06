// Client side of the mentor API. Every call fails soft: if the function is not
// deployed, not configured, offline or slow, the caller falls back to the
// offline staged hints and the app keeps working.

import type { MentorQuestion, MentorStage } from '../domain/mentor';

export interface AiStatus {
  configured: boolean;
  model: string | null;
}

export interface AiReply {
  reply: string;
  stage: MentorStage;
  offTopic: boolean;
  model?: string;
}

const STATUS_TIMEOUT_MS = 3000;
const ASK_TIMEOUT_MS = 25_000;

async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAiStatus(): Promise<AiStatus> {
  try {
    return await withTimeout(async (signal) => {
      const res = await fetch('/api/mentor', { signal, headers: { Accept: 'application/json' } });
      if (!res.ok) return { configured: false, model: null };
      const data = (await res.json()) as Partial<AiStatus>;
      return { configured: data.configured === true, model: data.model ?? null };
    }, STATUS_TIMEOUT_MS);
  } catch {
    // no /api route (plain `vite dev`), offline, or blocked — all mean "offline mode"
    return { configured: false, model: null };
  }
}

export async function askMentor(input: {
  question: MentorQuestion;
  stage: MentorStage;
  message: string;
}): Promise<AiReply | null> {
  try {
    return await withTimeout(async (signal) => {
      const res = await fetch('/api/mentor', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<AiReply>;
      if (typeof data.reply !== 'string' || data.reply.trim() === '') return null;
      const stage = Number(data.stage);
      return {
        reply: data.reply,
        stage: (Number.isFinite(stage) ? Math.min(4, Math.max(1, stage)) : input.stage) as MentorStage,
        offTopic: data.offTopic === true,
        model: data.model,
      };
    }, ASK_TIMEOUT_MS);
  } catch {
    return null;
  }
}
