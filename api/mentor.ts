// Vercel serverless function: the only place the Gemini key exists.
//
// The browser never sees the key. It calls POST /api/mentor, this function adds
// the key server-side and forwards a tightly scoped request to Gemini.
//
// Required env var: GEMINI_API_KEY
// Optional:         GEMINI_MODEL (default gemini-3.8-flash)
//
// Deploy note: this is a Node function, not part of the Vite bundle. `npm run
// dev` (plain Vite) does not serve /api — use `vercel dev` to exercise it
// locally. Without a key the endpoint reports configured:false and the app
// falls back to its offline staged hints.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildMentorPrompt, MENTOR_SCHEMA, parseMentorResponse, type MentorStage } from '../src/domain/mentor';

const DEFAULT_MODEL = 'gemini-3.8-flash';
const MAX_BODY_BYTES = 16_000;
const RATE_LIMIT = 40; // requests per IP per hour, best-effort per instance
const RATE_WINDOW_MS = 60 * 60 * 1000;

const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now > entry.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;

  // The UI probes this to decide between "AI connected" and "Offline mode".
  if (req.method === 'GET') {
    send(res, 200, { configured: Boolean(key), model: key ? model : null });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    send(res, 405, { error: 'method_not_allowed' });
    return;
  }

  if (!key) {
    send(res, 503, {
      error: 'not_configured',
      message: 'Set GEMINI_API_KEY in the Vercel project environment variables.',
    });
    return;
  }

  const ip =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown';

  if (rateLimited(ip)) {
    send(res, 429, { error: 'rate_limited', message: 'Too many mentor requests. Try again later.' });
    return;
  }

  const body = await readJson(req);
  if (!body) {
    send(res, 400, { error: 'bad_request', message: 'Expected a JSON body under 16 KB.' });
    return;
  }

  const q = (body.question ?? {}) as Record<string, unknown>;
  const question = {
    subject: typeof q.subject === 'string' ? q.subject : '',
    topic: typeof q.topic === 'string' ? q.topic : '',
    stem: typeof q.stem === 'string' ? q.stem : '',
    concept: typeof q.concept === 'string' ? q.concept : '',
    hint: typeof q.hint === 'string' ? q.hint : '',
    solution: typeof q.solution === 'string' ? q.solution : '',
  };
  const message = typeof body.message === 'string' ? body.message : '';
  if (!message.trim()) {
    send(res, 400, { error: 'bad_request', message: 'A message is required.' });
    return;
  }

  const stageRaw = Number(body.stage);
  const stage = (Number.isFinite(stageRaw) ? Math.min(4, Math.max(1, Math.round(stageRaw))) : 1) as MentorStage;
  const { system, user } = buildMentorPrompt(question, stage, message);

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(key)}`;

  let upstream: Response;
  try {
    upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 700,
          responseMimeType: 'application/json',
          responseSchema: MENTOR_SCHEMA,
        },
      }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch (err) {
    // Distinguish "took too long" from "could not reach Google at all": the fix
    // is different, so the operator should not have to guess.
    const name = err instanceof Error ? err.name : '';
    const timedOut = name === 'AbortError' || name === 'TimeoutError';
    send(res, timedOut ? 504 : 502, {
      error: timedOut ? 'upstream_timeout' : 'upstream_unreachable',
      message: timedOut
        ? 'Gemini did not respond in time.'
        : 'Could not reach generativelanguage.googleapis.com.',
    });
    return;
  }

  const payload = (await upstream.json().catch(() => ({}))) as GeminiResponse;

  if (!upstream.ok) {
    const upstreamMessage = payload.error?.message ?? `HTTP ${upstream.status}`;
    // 404 usually means the model id is retired; tell the operator what to do.
    const hint =
      upstream.status === 404
        ? `Model "${model}" was not found. Set GEMINI_MODEL to a model your key can use.`
        : upstream.status === 429
          ? 'Gemini rate limit or quota reached for this key.'
          : undefined;
    send(res, upstream.status === 429 ? 429 : 502, {
      error: 'upstream_error',
      message: hint ?? upstreamMessage,
    });
    return;
  }

  if (payload.promptFeedback?.blockReason) {
    send(res, 200, {
      reply: 'That request was blocked by the safety filter. Ask me something from your JEE syllabus instead.',
      stage,
      offTopic: true,
    });
    return;
  }

  const raw = (payload.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('')
    .trim();

  const parsed = parseMentorResponse(raw);
  if (!parsed) {
    send(res, 502, { error: 'unparseable', message: 'The model reply was not valid JSON.' });
    return;
  }

  send(res, 200, { ...parsed, model });
}
