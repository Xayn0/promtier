# How Promtier was built

The project was built in phases, one commit each (see `git log`). This is the one-line-per-phase
map; code comments that mention "Phase N" refer to it. Phases 2-8 are built on the mock LLM; the
real model comes after them.

**Tests ship with every phase from Phase 2 on**, and CI (`.github/workflows/ci.yml`) runs them
on every push and pull request to `main`.

| Phase | What | Status |
| --- | --- | --- |
| 1 | **API layer and mock LLM:** `/generate`, `/next-question`, `/translate` with Pydantic schemas, one error shape, the `LLMProvider` interface + `MockProvider`, mirrored TS types and `client.ts`. | Done |
| 2 | **App shell:** nav anchors, How it works and Examples sections from content data, footer, toasts, skeletons, `?mode=` in the URL, meta tags and favicon. Plus the test and CI tooling pulled forward from Phase 7. | Done |
| 3 | **Free text complete:** example chips, Ctrl/Cmd+Enter, the draft kept in localStorage, Regenerate, a word count, and the last 10 prompts kept in the browser only. | Done: chips, shortcut + hint, debounced draft with Clear, Regenerate, word/character counts, a Recent list in localStorage (`lib/storage.ts`, `hooks/useRecentPrompts.ts`). |
| 4 | **Your language:** `/translate` fills an editable English preview, then `/generate` runs on it. German now; RTL-ready layout (CSS logical properties, `dir`) for Arabic later. | Done: German → editable English → prompt as a `useNativeFlow` state machine; languages in `content/languages.ts` (Arabic listed, disabled; checklist there). |
| 5 | **Adaptive interview (MCQ):** the client keeps the goal + Q/A history and calls `/next-question` each turn; typed questions (single/multi/text/yesno) or done. `useInterview` reducer + `QuestionCard`. Editing an answer drops the later ones; Stop button; 25-question cap on the server. | Done: `useInterview` state machine (truncating Back/jump, Skip, Generate now, stale requests aborted), `QuestionCard` renders by type, "Question N" + answered trail, never a fixed count. |
| 6 | **Hybrid:** free text (translated if needed) becomes context for the same interview loop; the LLM asks only about gaps, then `/generate` runs on text + answers. | Done: `useInterview` takes a `{ mode }` config and `InterviewPanel` is shared with MCQ; the translate step (`TranslateStep` + `useNativeFlow`) is shared with Your language; no gaps means no questions. |
| 7 | **Quality pass:** accessibility (keyboard, focus, labels, contrast), responsive checks at 360-1280px, empty and error states everywhere. | Done: axe scan per mode, token contrast test (2 token changes), skip link, reduced motion, Playwright widths check in CI, error copy in `content/errors.ts`, empty states. |
| 8 | **Hardening (no deploy):** input limits, per-IP rate limiting (a shared store such as Upstash Redis, decided at deploy), CORS locked to the deployed origin, security headers, `DEPLOY.md`. | Done: 64 KB body cap (413), field caps, per-IP sliding-window rate limit (in-memory; Upstash stub), CORS from `ALLOWED_ORIGINS`, security headers in the API and `vercel.json` (CSP checked by Playwright), pinned requirements, `docs/DEPLOY.md`. |

**LLM step: done.** OpenAI-compatible provider (`api/llm/openai_compat.py`) with a fallback chain (`api/llm/chain.py`): Groq first, OpenRouter as the backup, the three real system prompts in `api/prompts/`, `isLast` to save a call per interview, and the model eval in [LLM.md](LLM.md). The mock stays the default for UI work, tests and CI.

**Deploy: done.** Live at https://promtier.vercel.app, set up following [DEPLOY.md](DEPLOY.md).

**Promtier 2.0 (dual-use platform): done.**
- Anonymous UI stays sign-in free at `/`.
- Developer accounts (Supabase Auth), custom guideline profiles (`outputMode: instruction | structured_prompt`, `languageMode: preserve | english | guideline`, `defaultTier`, `maxContextTokens`), SHA-256 hashed API keys (create, pin, rotate, revoke; profile delete revokes pinned keys).
- Stateful server-to-server Developer API (`/api/v1/*`) backed by Supabase Postgres + RLS + transactional SQL RPCs (`supabase/migrations/0001_promtier_v2.sql`), rolling context-window compaction (100K–1M target), token-aware `ChainProvider`, 3-tier prompt-injection isolation, fail-closed guideline-leak guard, path-aware body limits (64 KB / 256 KB / 4 MB), thread-safe per-IP & per-API-key rate limiters, and unified `{"error": {"code", "message", "requestId"}}` envelope.
- Developer Console UI at `/developers` (Auth, Profiles, API keys, Playground).
- Deployment: Vercel + Supabase (with fail-closed `503 database_not_configured` guard if `SUPABASE_*` vars aren't set yet) plus optional `Dockerfile` + `railway.json` for Railway.

**What's left:** a shared rate-limit store (Upstash; the in-memory limiter only partly works across serverless instances), pasting the three `SUPABASE_*` env vars into Vercel to enable production Developer persistence, and a paid or faster model if free-tier limits get in the way.
