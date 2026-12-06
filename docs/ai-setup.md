# Switching the AI mentor on

The mentor works in two modes:

| Mode | When | Where answers come from |
| --- | --- | --- |
| **Offline** (default) | No key on the server | The three prepared stages stored on each question in the local SQLite bank |
| **AI** | `GEMINI_API_KEY` set on the server | A Vercel function calls Gemini with a locked-down Socratic prompt |

Both modes use the same UI, the same 4-step help ladder and the same rule: the full solution is not shown until step 4. Switching is automatic — the Mentor page probes `GET /api/mentor` on load and shows **AI connected** or **Offline mode**.

## The one thing that matters

**Do not put the key in a `VITE_` variable.** Vite inlines every `VITE_*` variable into the public JavaScript bundle, so `VITE_GEMINI_API_KEY` would ship your key to every visitor, readable in DevTools, and it would be scraped within hours of the site being public.

The key must live in a **server-only** variable and be used by a function:

```
browser  →  POST /api/mentor  →  api/mentor.ts (has the key)  →  Gemini
                                     ↑ key never leaves this box
```

That is exactly how this repo is wired: `api/mentor.ts` reads `process.env.GEMINI_API_KEY` and the browser only ever calls `/api/mentor`.

## Enable it on Vercel

1. Get a key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Vercel → your project → **Settings → Environment Variables**.
3. Add:

   | Name | Value | Environments |
   | --- | --- | --- |
   | `GEMINI_API_KEY` | your key | Production, Preview, Development |
   | `GEMINI_MODEL` | `gemini-3.8-flash` (optional) | all |

4. **Redeploy.** Environment variables only reach a deployment at build time, so an existing deployment will keep reporting `configured: false` until you redeploy (Deployments → ⋯ → Redeploy).
5. Open **Mentor**. The chip should read *AI connected*; hover it to see the model id.

That is the whole setup. No code change, no rebuild locally.

## Model ids go stale

Model ids are retired regularly, and a retired id does not always error — Google may silently reroute it to another model. If a call returns 404, the function replies with:

> Model "gemini-x" was not found. Set GEMINI_MODEL to a model your key can use.

Fix it by changing `GEMINI_MODEL` in the dashboard and redeploying — no code edit. Check the current list with:

```bash
curl "https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY" | jq -r '.models[].name'
```

## Local development

```bash
npm run dev          # Vite only: /api does not exist, app runs in Offline mode
vercel dev           # serves the Vite app AND api/mentor.ts with .env loaded
```

With `vercel dev`, put the key in `.env` (gitignored):

```
GEMINI_API_KEY=your-key
GEMINI_MODEL=gemini-3.8-flash
```

## Testing without a key

```bash
npm run test:api
```

Bundles `api/mentor.ts` and drives it with a real HTTP server: no-key → `503 not_configured`, wrong method → `405`, bad body → `400`, invalid key → `502` carrying Google's own message, and a stubbed Gemini → `200` with the parsed reply. It also asserts the outgoing request contains the key, the model path, the system instruction, the JSON schema and the stage.

What it cannot test is a real, valid Gemini response — that needs your key.

## Guardrails already in the function

- **Stage lock**: the prompt forbids the final answer below stage 4; the model returns `stage`, and the UI advances the ladder from it.
- **Scope lock**: anything outside the JEE syllabus is refused and flagged `offTopic: true`.
- **Body cap**: 16 KB, so nobody can push a 200-page document through your quota.
- **Rate limit**: 40 requests per IP per hour, in memory per function instance. Best effort — for hard limits use Vercel's own rate limiting or a KV counter.
- **Timeout**: 25 s upstream, so a hung call cannot hold the function open.
- **No key echo**: `GET` returns only `{configured, model}`; the key is never in a response or a log line.
- **Study Mode**: the Mentor page refuses to send while a focus block is running.

## Cost

Flash-class models are the cheap tier; a mentor exchange is roughly 600 input and 200 output tokens. At the rates published for the current flash family that is well under a rupee per conversation. Set a budget alert in Google Cloud if the key is public-facing, and keep the rate limit.

## What is still missing

- **Rough-work photo analysis** — needs a vision-capable model plus a file picker in the desktop shell. The card is in the UI, disabled and honest about it.
- **Streaming** — replies arrive whole. Fine at 2-4 sentences; worth streaming if the prompt ever grows.
- **Per-user memory** — no conversation history is sent, so each request is stateless. Cheap and private, but the model cannot refer back to an earlier hint.
