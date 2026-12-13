# Developing Promtier

The technical side: how the code is organised, how to test it, and the design system. For what Promtier is and how to run it, see the [README](../README.md).

## Folder layout
```
frontend/             React + Vite + TypeScript + Tailwind v4
  src/types.ts        request/response types (mirror of api/schemas.py: change both together)
  src/api/client.ts   typed calls to the backend; failures throw ApiError
  src/content/        all page copy as data (how it works, examples, mode names): edit text here
  src/components/     page sections, shared UI (ui/ controls), toast/ (ToastProvider + useToast)
  src/hooks/          custom hooks: useGenerate (the /generate call; latest request wins), useInterview,
                      useNativeFlow, useModeParam (?mode=), useDraft, useRecentPrompts, useStreamReveal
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
docs/DEPLOY.md        how it is deployed to Vercel
docs/LLM.md           the AI provider, model choice, call costs, how to switch models
.python-version       the Python version for Vercel (3.12)
.vscode/              format-on-save with Prettier, recommended extensions
vercel.json           deploy config
.env.example          environment variables to copy into .env
```

## Code style
From `frontend/`: `npm run lint` (ESLint), `npm run format` (Prettier rewrites files) and `npm run format:check` (Prettier checks only). In VS Code, install the recommended extensions and files format on save. `npm ci` installs exactly the versions in `package-lock.json`; use `npm install <package>` only when adding a dependency. The interactive API docs are at http://localhost:8000/docs while the backend runs.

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
- **LLM:** `LLM_PROVIDER` picks `mock`, `openrouter` (one OpenAI-compatible API) or `chain` (several tried in order); all implement the `LLMProvider` interface. The system prompts are `api/prompts/*.md`. See [docs/LLM.md](LLM.md).
- **Database:** Supabase isn't used in v1 (no accounts or history). It would be added later for saved prompts.
- **Deploy:** live at https://promtier.vercel.app; the steps, env vars, smoke checklist and rollback are in [docs/DEPLOY.md](DEPLOY.md).
- **Rate limiting:** 20 AI requests per minute per IP by default (`RATE_LIMIT_PER_MINUTE`). The in-memory limiter suits local dev; a public deploy needs a shared store (see DEPLOY.md).
