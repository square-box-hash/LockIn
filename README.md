# LockIn

An offline-first desktop study suite for JEE Main & Advanced aspirants: a syllabus
tracker with spaced repetition, a dynamic SWOT engine, a timed PYQ practice bank,
and a Study Mode you cannot casually cancel.

Built with React + TypeScript + SQLite (WASM). Runs in a browser today, and as a
native **pure-Rust Windows app** in [`desktop/`](desktop/README.md).

[![Download LockIn Desktop for Windows](https://img.shields.io/badge/Download%20.exe-Windows%20(64--bit)-2ea44f?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/square-box-hash/LockIn/releases/latest/download/lockin-desktop.exe)

The button downloads the latest `lockin-desktop.exe` — a single self-contained file, no
installer. Every push to `main` rebuilds and republishes it (see
[`.github/workflows/desktop.yml`](.github/workflows/desktop.yml)).

---

## What works in v0.1.0

| Module | Status | Where |
| --- | --- | --- |
| **A. Syllabus + spaced repetition** | Working | `#/syllabus`, `#/dashboard` |
| **B. Dynamic SWOT engine** | Working | `#/swot` |
| **C. PYQ practice engine** | Working | `#/practice` |
| **D. AI mentor** | Working in two modes: offline staged hints, or live Gemini once `GEMINI_API_KEY` is set on the server | `#/mentor` |
| **E. Study Mode** | Working in-app (timer, commitment lock, threat log); OS blocking pending Tauri | `#/focus` |

### Module A — syllabus and spaced repetition
- Three levels: subject → chapter → micro-topic (66 chapters, 248 micro-topics seeded from the JEE Main + Advanced syllabus: 18/75 Physics, 28/100 Chemistry, 20/73 Mathematics).
- Per micro-topic: status (Not started / In progress / Revised / Mastered) and confidence 1-5.
- Fixed interval ladder **1 → 3 → 7 → 21 → 45 days**, modulated by an SM-2 ease factor. Wrong answers and lucky guesses reset the topic to rung 1; low-confidence correct answers keep the rung but halve the wait.
- **Backlog Redistributor**: missed tasks are spread across the next 3-7 days within a daily minute capacity. Nothing is deleted; days that must go over capacity are reported.

### Module B — dynamic SWOT
Four quadrants recomputed on every render from real data, never a static text box:

| Quadrant | Rule |
| --- | --- |
| Strengths | Status `mastered`, or ≥80% accuracy over ≥15 attempts |
| Weaknesses | <50% accuracy over ≥5 attempts, or confidence ≤2, or one error tag repeated ≥3× |
| Opportunities | High-weightage chapters (weightage 3) with not-started or needs-revision micro-topics |
| Threats | Backlog >20%, ≥2 emergency exits in 7 days, ≥3 sessions started after 23:00 in 14 days |

Every weakness and opportunity has a one-click **Schedule a block** action that
writes a 45-minute task into today's plan. Thresholds live in one `RULES` object
in `src/domain/swot.ts`.

### Module C — practice engine
- Four modes: **SWOT targeted set**, **Speed drill** (2:00-4:00 per question by difficulty), **Deep-dive archive**, **Error re-attempt queue** (a missed question returns after 7 days).
- Per-question timer is always visible and never hidden.
- **Mandatory mistake tagging** after any wrong answer or self-declared guess: Conceptual Gap, Silly Error, Time Pressure, Formula Forgotten. Tags feed the SWOT weakness log.
- KaTeX rendering for LaTeX stems and options.
- Session summary closes the loop: rate confidence per topic, and the next review date is scheduled.

### Module E — Study Mode
- Fullscreen timer with no cancel button.
- **Emergency exit**: 5-minute waiting period, then you must type a ~200-character commitment phrase exactly. Every early exit is logged and shows up in the Threats quadrant.
- Brain-dump scratchpad (persisted), brown-noise generator (WebAudio, no assets).
- Crash recovery: a session left open by a closed tab is closed on next launch and the blocker is released.
- Process/network blocking: **not possible from a browser**. The `BlockerBridge` contract and the Rust implementation sketch are in `docs/tauri-roadmap.md`. The UI states this plainly instead of pretending.

---

## AI mentor (optional)

The mentor answers in stages — concept, then first step, then worked step, then full solution — and refuses anything outside the JEE syllabus. It runs **offline by default** using the hints stored on each question.

To switch on the live model, set one server-side variable in Vercel and redeploy:

| Name | Where | Value |
| --- | --- | --- |
| `GEMINI_API_KEY` | Vercel env vars (server only) | your key |
| `GEMINI_MODEL` | optional | `gemini-3.8-flash` |

That is the whole setup — no code change. Full walkthrough, guardrails and troubleshooting: [`docs/ai-setup.md`](docs/ai-setup.md).

**Never use a `VITE_` prefix.** Vite inlines `VITE_*` variables into the public bundle, which would publish your key to every visitor. The key stays inside `api/mentor.ts`, a serverless function; the browser only calls `/api/mentor`.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm test           # 51 unit tests across the engines and the mentor prompt/parser
npm run build      # type-check + production bundle in dist/
npm run preview    # serve the production build
```

Optional end-to-end check in a real browser (needs `puppeteer-core` and a Chrome
binary):

```bash
npm i -D puppeteer-core
CHROME_PATH=/usr/bin/chromium npm run smoke
```

It serves `dist/`, walks every page, runs one practice question through the
Socratic ladder, starts a Study Mode block, and fails on any console error.

No API key needed: without one the app is fully offline and the mentor uses the local hint bank. `npm run dev` serves the SPA only — use `vercel dev` if you want `/api` locally. Data lives in the
browser's SQLite file (persisted to `localStorage`), so a hard refresh keeps
everything. Use **Settings → Download JSON backup** before clearing site data.

---

## Design

The UI follows a single system, taken from the reference boards in the project brief:

- cream canvas (`#faf9f5`) with peach, lilac and green radial washes
- floating white sidebar card, black pill for the active route
- lime hero card, peach for "needs work", lavender for opportunities, grey for warnings
- 26px card radii, pill buttons, 8px progress bars, confidence dots
- Practice runs as a full-width CBT screen (no sidebar) with a question palette
- Study Mode is the one dark surface: `#121212`, thin 190px timer, lime progress

Every colour and radius is a CSS custom property at the top of `src/styles.css`.

## Architecture

```
src/
  domain/        pure logic, no DB and no React — fully unit-tested
    srs.ts         interval ladder + ease, due-date maths
    backlog.ts     redistributor
    swot.ts        the four quadrant rules
    practice.ts    set selection, answer checking, time limits
    planner.ts     adaptive daily plan
  db/
    api.ts       SQLite schema, seeding, every query
  platform/
    blocker.ts   BlockerBridge contract + honest browser implementation
  seed/
    syllabus.ts  JEE syllabus tree with editorial weightage
    questions.ts 31 original demo questions (NOT real PYQs)
  pages/         Dashboard, Syllabus, Practice, Swot, StudyMode, Mentor, Settings
```

Why this split: the engines are pure functions, so they can be tested without a
DOM, reused by the Tauri shell, and tuned without touching the UI. The UI never
computes a due date or a quadrant rule itself.

**Database**: real SQLite via `sql.js` (WASM). The schema is deliberately
driver-agnostic so the Tauri build can swap in `tauri-plugin-sql` with no changes
above `src/db/api.ts`.

### Tables
`nodes` (syllabus tree), `progress` (status, confidence, SRS state), `questions`,
`attempts`, `tasks`, `sessions`, `swot_notes`, `meta`.

---

## Honest notes

- **The bundled questions are original demo items written for this project, not real JEE papers.** They are badged "demo question" in the UI. Import your own archive in Settings → Import ([format](docs/pyq-import-format.md)).
- **Weightage scores are editorial** (1 = low, 3 = high yield), a planning aid for the Opportunities quadrant, not official NTA data.
- **The AI layer is not wired.** There is a key field and a defined interface, but no network code. Nothing in this build calls an external API.
- **A browser cannot block processes or rewrite hosts.** Study Mode enforces the timer, commitment lock and threat log; closing the tab is not prevented.

---

## Desktop app (pure Rust)

`desktop/` is a native Windows app in Rust — egui/eframe, no Tauri and no webview. Hard test mode (fullscreen,
always on top, whitelist-only apps, close refused), a large countdown, `Ctrl +` / `Ctrl -` zoom, notes typed during
the test, downloaded papers with scores and progress, and retake. See [desktop/README.md](desktop/README.md).

## Roadmap

1. ~~Tauri v2 shell~~ — built as a pure-Rust desktop app instead ([desktop/](desktop/)); the blocker spec in
   [docs/tauri-roadmap.md](docs/tauri-roadmap.md) is the reference for the process rules.
2. Gemini adapter for the Socratic solver on questions with no prepared solution.
3. Rough-work analyzer (vision) → automatic mistake tagging.
4. PYQ archive importer UI with a topic matcher and a preview before commit.
5. Charted progress: accuracy over time per chapter, time-per-question distribution.

## Licence

Not chosen yet — add one before distributing. The code is currently
"all rights reserved" by default.
