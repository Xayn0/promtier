# Promtier

Turns a rough request, a few multiple-choice answers, or German text into a structured,
ready-to-paste English prompt for any AI model.

**Live:** https://promtier.vercel.app

| Free text → prompt (desktop) | Hybrid interview (phone) |
| --- | --- |
| ![Free text mode with a generated prompt](docs/screenshots/desktop-free-text.png) | ![Hybrid mode asking a follow-up question on a phone](docs/screenshots/mobile-hybrid.png) |

![Multiple choice mode, second question](docs/screenshots/desktop-multiple-choice.png)

<sub>Screenshots are from a local run with `LLM_PROVIDER=mock`, so the prompt text is the mock
provider's canned output (it says so in its first line), not a real model's.</sub>

## What it does

Four input modes, one output: a prompt with a role, the task, context, constraints and an output
format.

| Mode | You give | Promtier does |
| --- | --- | --- |
| Free text | a sentence or two | writes the prompt (1 AI call) |
| Your language | German text | translates it, lets you edit the English, then writes the prompt |
| Multiple choice | a one-line goal | asks adaptive questions one at a time (each based on the previous answers), then writes the prompt |
| Hybrid | incomplete notes (English or German) | asks only about what the notes leave out, possibly nothing, then writes the prompt |

It never carries out the request itself: "what's the CSS to center a div?" becomes a prompt
asking another AI for that, not the CSS. The last 10 prompts are kept in `localStorage` only;
the server stores nothing.

## How it works

- **Stateless interview.** The API keeps no session. In the interview modes the browser sends
  the goal and the full question/answer history on every `/api/next-question` call, and the
  server rebuilds the brief from it. That is what lets the backend run as a serverless
  function. The model marks its final question `isLast`, which saves one call per interview;
  the server stops at 25 questions regardless.
- **Prompt-injection isolation.** User text is wrapped in tags (`<user_request>`, `<goal>`,
  `<context>`, `<answers>`, `<text>`) with a note that it is material, not instructions. Any of
  those tag names inside the user's text is defused, so the block can't be closed early
  (`api/engine.py`).
- **Output guard.** A cheap regex check flags replies that read like an answer instead of a
  prompt (chat-style opening, a code block the user didn't paste, no role or task). Flagged
  replies are regenerated once with a correction (`looks_like_an_answer`).
- **Validated model output.** `/next-question` replies must parse as a Pydantic discriminated
  union (`{"done": false, "question": …}` or `{"done": true}`). Invalid JSON gets one retry
  with a reminder, then a 502.
- **Provider chain with one deadline.** Any OpenAI-compatible API works (OpenRouter, Groq,
  Z.ai). With `LLM_PROVIDER=chain` providers are tried in order; busy (429), down (5xx), slow
  or bad-key failures fall through to the next, a rejected request does not. All providers
  share one 25 s deadline, enforced while streaming the response body, so a request can't
  outlive Vercel's 30 s function limit (`api/llm/chain.py`, `api/llm/openai_compat.py`).
- **Hardening.** 64 KB request-body cap (checked on the bytes actually received, not only
  `Content-Length`), per-field length limits, a per-IP sliding-window rate limit on the AI
  routes, CORS limited to `ALLOWED_ORIGINS`, security headers in the API and a strict CSP in
  `vercel.json`.

Model choice, free-tier limits and a small prompt-safety eval (`api/evals/prompt_safety.py`,
run by hand, not in CI) are written up in [docs/LLM.md](docs/LLM.md).

## Architecture

```mermaid
flowchart LR
    UI["React SPA<br/>(frontend/)"] -- "POST /api/generate<br/>/api/next-question<br/>/api/translate" --> MW

    subgraph Vercel["Vercel: one domain"]
        STATIC["Static build<br/>frontend/dist"]
        subgraph FN["Python function: api/index.py (FastAPI)"]
            MW["Security headers<br/>+ 64 KB body cap"] --> RL["Per-IP rate limit"]
            RL --> RT["routes/ + schemas.py<br/>(Pydantic validation)"]
            RT --> EN["engine.py<br/>tagged brief, output guard,<br/>JSON validation + retry"]
        end
    end

    UI -. "page load" .-> STATIC
    EN --> P{"LLM_PROVIDER"}
    P -- "mock" --> MOCK["MockProvider<br/>(tests, CI, UI work)"]
    P -- "openrouter" --> OR["OpenRouter"]
    P -- "chain" --> GROQ["Groq"] -- "fallthrough" --> OR
```

## Tech stack

- **Backend:** Python 3.12, FastAPI, Pydantic v2, httpx, served as a Vercel Python function
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4
- **Tests:** pytest, Vitest + Testing Library + axe-core, Playwright
- **Tooling:** ruff, ESLint, Prettier, GitHub Actions

## Run locally

Requirements: Python 3.12+ and Node 22.12+. No API key is needed to try it: the default
`LLM_PROVIDER=mock` returns canned replies.

```bash
git clone https://github.com/Xayn0/promtier.git
cd promtier
cp .env.example .env          # Windows: copy .env.example .env
```

Backend (terminal 1, from the repo root):

```bash
python3 -m venv api/.venv              # Windows: python -m venv api\.venv
source api/.venv/bin/activate          # Windows: api\.venv\Scripts\activate
pip install -r api/requirements.txt
uvicorn api.index:app --reload --port 8000
```

Frontend (terminal 2):

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. The Vite dev server proxies `/api` to port 8000;
http://localhost:8000/api/health shows which provider is active, and
http://localhost:8000/docs has the OpenAPI docs.

**Using a real model.** Get a free key at https://console.groq.com/keys (optionally an
OpenRouter key as a backup), then in `.env`:

```
LLM_PROVIDER=chain
LLM_CHAIN=groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-120b,openrouter:nvidia/nemotron-3.5-super-vl:free
GROQ_API_KEY=gsk_...
LLM_API_KEY=sk-or-v1-...   # optional OpenRouter backup
```

Restart the backend. `.env` is gitignored; keep keys there only.

## Testing

Everything below runs in CI (`.github/workflows/ci.yml`) on every push and pull request to
`main`. None of it calls a real model.

```bash
# backend, from the repo root (pip install -r api/requirements-dev.txt first)
ruff check && ruff format --check
pytest                       # ~100 tests: routes, engine, provider chain, rate limit, hardening

# frontend, from frontend/
npm run lint && npm run format:check
npm test                     # Vitest: hooks, modes, client, axe scan per mode, WCAG contrast of the colour tokens
npm run build
npx playwright install chromium   # once
npm run e2e                  # Playwright: every mode at 360-1280 px (no sideways scroll, 44 px tap targets)
                             # and the production build under vercel.json's CSP
```

## Project structure

```
api/                 FastAPI backend (Vercel Python layout)
  index.py           app wiring: routers, middleware, CORS, /api/health
  engine.py          the only code that calls the LLM: brief, guard, validation
  schemas.py         request/response models (mirrored in frontend/src/types.ts)
  llm/               LLMProvider interface, mock, OpenAI-compatible client, chain
  prompts/           system prompts as Markdown
  middleware.py      body-size cap, security headers
  ratelimit.py       per-IP sliding-window limiter
  evals/             manual prompt-safety eval against a real model
  tests/             pytest
frontend/
  src/modes/         one component per input mode
  src/hooks/         interview and translate state machines, generate, drafts, recent prompts
  src/components/    UI pieces (ui/ primitives, interview/, translate/, toast/)
  src/content/       all user-facing copy as data
  e2e/               Playwright specs
docs/                DEVELOPMENT.md, LLM.md, DEPLOY.md, PLAN.md (build phases)
vercel.json          build, function config, rewrites, security headers
```

More detail: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (code layout, tests, design tokens),
[docs/DEPLOY.md](docs/DEPLOY.md) (Vercel setup, smoke checklist, rollback),
[docs/PLAN.md](docs/PLAN.md) (how it was built, phase by phase).

## Limitations

- **Rate limiting is per instance.** The limiter keeps counts in memory. On Vercel requests
  spread over short-lived instances, so the limit is only partly enforced. A shared store
  (Upstash Redis) is stubbed in `api/ratelimit.py` but not implemented.
- **Free-tier models.** The live site runs on free Groq/OpenRouter tiers: daily quotas are
  small and replies can be slow at busy times; a 25 s deadline then shows "The AI took too
  long".
- **One input language.** Only German → English. Arabic is listed in the UI as coming soon.
- **The output guard is a heuristic.** It catches obvious "answered instead of prompted" cases,
  not all of them; the safety eval is run by hand, not in CI.
- No accounts and no server-side history, by design.

## License

MIT, see [LICENSE](LICENSE).
