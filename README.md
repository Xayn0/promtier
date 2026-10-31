# Promtier

Helps you write better prompts for LLMs. You tell Promtier what you want in one of several modes, and an LLM turns it into a clear, well-structured English prompt.

**Status:** all eight phases and the LLM step are done: the app runs on a real model through OpenRouter (free tier), or on the mock. Not deployed yet; the steps are in [docs/DEPLOY.md](docs/DEPLOY.md). All four modes work: Free text; Multiple choice (the AI picks each next question from your answers, as many as it needs); Your language (write in German, check the English); and Hybrid (describe it in English or German, and the AI asks only about what's missing). The UI works on phones and desktops: header links to "How it works" and "Examples", example cards and chips that prefill the input, Ctrl/⌘+Enter to generate, a draft that survives a refresh, Regenerate, toasts, a loading skeleton, a Recent list of the last 10 prompts (kept in this browser only), and the mode kept in the URL (`?mode=mcq`). The backend has the plan's three routes (`/api/generate`, `/api/next-question`, `/api/translate`) with validation and one error shape, backed by a **mock LLM** that returns canned, deterministic replies (marked `[mock]`). Arabic is listed as coming soon. Tests and CI now ship with every phase. What comes next is in [docs/PLAN.md](docs/PLAN.md).

## Input modes
1. **MCQ**: answer multiple-choice questions about your goal.
2. **Text**: describe what you want in English.
3. **Your language** (mode id `native`): write in your own language (German first, Arabic later); it's translated to English, you check the English, then the prompt is written from it.
4. **Hybrid**: describe it in your own words (English or German), then answer follow-up questions about only what's missing.

## Folder layout
```
frontend/             React + Vite + TypeScript + Tailwind v4
  src/types.ts        request/response types (mirror of api/schemas.py: change both together)
  src/api/client.ts   typed calls to the backend; failures throw ApiError
  src/content/        all page copy as data (how it works, examples, mode names): edit text here
  src/components/     page sections, shared UI (ui/ controls), toast/ (ToastProvider + useToast)
  src/hooks/          custom hooks: useModeParam (?mode=), useDraft, useRecentPrompts
  src/lib/            plain helpers: storage.ts (safe localStorage), text.ts
  src/modes/          one component per input mode
  src/test/setup.ts   test setup; tests sit next to their code as *.test.ts(x)
  public/             static files served as-is (favicon.svg)
  e2e/                Playwright responsive check (npm run e2e); playwright.config.ts
  eslint.config.js    lint rules; .prettierrc is the formatting style
api/                  FastAPI (Python), in Vercel's Python layout
  index.py            the app: routers under /api, error handlers, CORS, /api/health
  schemas.py          Pydantic models for every request/response (the API contract)
  errors.py           AppError and the {"error": {"code", "message"}} handlers
  middleware.py       request size cap (413) and security headers on every response
  ratelimit.py        per-IP rate limit for the AI routes (RATE_LIMIT_* env vars)
  engine.py           the prompt engine; the only code that calls the LLM provider
  routes/             thin routers: generate, next_question, translate
  llm/                LLMProvider, the mock, openai_compat.py (OpenRouter, Groq, ...), chain.py, get_provider()
  prompts/            the system prompt for each task: generate, next_question, translate
  tests/              pytest tests; conftest.py has the shared `client` fixture
  requirements-dev.txt  test and lint tools (pytest, httpx, ruff); never deployed
pyproject.toml        ruff and pytest settings
.github/workflows/    ci.yml: lint, tests and build on every push and PR to main
docs/PLAN.md          the phases, short version
docs/DEPLOY.md        how to deploy to Vercel (not done yet)
docs/LLM.md           the AI provider, model choice, call costs, how to switch models
.python-version       the Python version for Vercel (3.12)
.vscode/              format-on-save with Prettier, recommended extensions
vercel.json           deploy config
.env.example          environment variables to copy into .env
```

## Run locally
You need Node 22.12+ and Python 3.10+. Without a `.env`, `LLM_PROVIDER` is `mock`: canned replies, no API key. To use real models, copy `.env.example` to `.env`, set `LLM_PROVIDER=chain` and put your keys in `GROQ_API_KEY` (Groq) and `LLM_API_KEY` (OpenRouter); [docs/LLM.md](docs/LLM.md) has the details, the model choice and what each prompt costs in free-tier calls. Use the mock for UI work so the free quota lasts.

Backend, in a terminal at the repo root (Windows PowerShell):
```
python -m venv api\.venv
api\.venv\Scripts\Activate.ps1
pip install -r api\requirements-dev.txt
uvicorn api.index:app --reload --port 8000
```
On macOS/Linux, activate with `source api/.venv/bin/activate`. Check it at http://localhost:8000/api/health and try every route from the interactive API docs at http://localhost:8000/docs.

Frontend, in a second terminal:
```
cd frontend
npm ci
npm run dev
```
`npm ci` installs exactly the versions in `package-lock.json`; use `npm install <package>` only when adding a dependency. Open http://localhost:5173. The Vite dev server proxies `/api` to `http://localhost:8000`, so start the backend first. To try it on your phone, run `npm run dev -- --host` and open the Network URL it prints (same Wi-Fi).

Code style, from `frontend/`: `npm run lint` (ESLint), `npm run format` (Prettier rewrites files) and `npm run format:check` (Prettier checks only). In VS Code, install the recommended extensions and files format on save.

## Running tests
Every phase ships with tests. GitHub runs all of the checks below on each push and pull request to `main` (`.github/workflows/ci.yml`; results are in the repo's **Actions** tab), so run them locally before pushing.

Backend, from the repo root with the venv active (`requirements-dev.txt` installs pytest, httpx and ruff):
```
pytest            # all tests in api/tests; add -v to list each one
ruff check        # lint; `ruff check --fix` fixes what it can
ruff format       # format the Python code; `ruff format --check` only checks
```
The tests use FastAPI's `TestClient` with the mock LLM (its delay turned off), so they need no server, no network and no API key.

Frontend, from `frontend/`:
```
npm test          # Vitest, once; `npm run test:watch` re-runs on every save
npm run lint
npm run format:check
npm run build
```
Frontend tests run in jsdom (a fake browser inside Node) with Testing Library and a mocked `fetch`, so the backend doesn't need to be running.

The frontend tests also include an accessibility scan of every mode with axe (`src/test/a11y.test.tsx`) and a colour-contrast check of the design tokens against WCAG AA (`src/test/contrast.test.ts`).

Responsive check, from `frontend/` (a real Chromium browser via Playwright; the API is faked, so only the dev server is needed and Playwright starts it itself on port 4173):
```
npx playwright install chromium   # once, downloads the browser
npm run e2e
```
It also serves the production build with `vercel.json`'s security headers and fails on any Content-Security-Policy violation (`e2e/csp.spec.ts`). The responsive part opens every mode plus the result state at 360, 390, 768, 1024 and 1280px, fails on sideways scrolling or on tap targets under 44px at phone widths, and saves screenshots to `frontend/e2e/screenshots/` (gitignored). CI runs it too and keeps the screenshots as a download on the run's page.

## Design
Warm dark theme with the prompt on a paper panel: Newsreader headlines, Inter UI, JetBrains Mono for prompts. The tokens are a Tailwind v4 `@theme` in `frontend/src/index.css` (class names match token names, e.g. `bg-surface`, `text-fg-muted`, `bg-paper text-ink`). Shared controls are in `frontend/src/components/ui/`.

## Notes
- **LLM:** `LLM_PROVIDER` picks `mock` or `openrouter` (any OpenAI-compatible API); both implement the `LLMProvider` interface. The system prompts are `api/prompts/*.md`. See [docs/LLM.md](docs/LLM.md).
- **Database:** Supabase isn't used in v1 (no accounts or history). It would be added later for saved prompts.
- **Deploy:** not done yet; the steps, env vars, smoke checklist and rollback are in [docs/DEPLOY.md](docs/DEPLOY.md).
- **Rate limiting:** 20 AI requests per minute per IP by default (`RATE_LIMIT_PER_MINUTE`). The in-memory limiter suits local dev; a public deploy needs a shared store (see DEPLOY.md).

## License
MIT, see [LICENSE](LICENSE).
