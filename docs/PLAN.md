# Promtier plan (short version)

The full plan lives in the project's plan doc. This is the one-line-per-phase map, so the repo
says where it stands. Phases 2-8 are built on the mock LLM; the real model comes after them.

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

**What's left** (both need the user):

- **LLM step:** the user picks the provider: Claude through a paid Anthropic API key (billed separately from the €20 claude.ai plan), or a free OpenAI-compatible provider; not Gemini. The key goes into `.env` (`LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`). Then the real provider in `api/llm/` behind the `LLMProvider` interface, the three system prompts in `api/prompts/`, and the model settings.
- **Deploy:** following [DEPLOY.md](DEPLOY.md): Vercel import, env vars, preview, test, production.
