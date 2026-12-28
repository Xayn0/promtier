# Developing Promtier

The technical side: how the code is organised, how to test it, and the design system. For what Promtier is and how to run it, see the [README](../README.md).

## Folder layout
```
frontend/             React + Vite + TypeScript + Tailwind v4
  src/types.ts        request/response types (mirror of api/schemas.py: change both together)
  src/api/client.ts   typed calls to the anonymous backend; failures throw ApiError
  src/api/devClient.ts typed calls to /api/auth/* and /api/dev/* (Bearer JWT)
  src/developers/     /developers console (Auth, Profiles, API Keys, Playground)
  src/content/        all page copy as data (how it works, examples, mode names, errors)
  src/components/     page sections, shared UI (ui/ controls), toast/ (ToastProvider + useToast)
  src/hooks/          useAuth, useRouteView, useGenerate, useInterview, useNativeFlow,
                      useModeParam (?mode=), useDraft, useRecentPrompts, useStreamReveal
  src/lib/            plain helpers: storage.ts (safe localStorage), text.ts
  src/modes/          one component per anonymous input mode
  src/test/setup.ts   test setup; tests sit next to their code as *.test.ts(x)
  public/             static files served as-is (favicon.svg)
  e2e/                Playwright responsive & CSP check (npm run e2e); playwright.config.ts
  eslint.config.js    lint rules; .prettierrc is the formatting style
api/                  FastAPI (Python 3.12), Vercel Python + optional Docker/Railway
  index.py            app wiring: CORS outside body-size limit, security headers, routers, /api/health
  schemas.py          Pydantic v2 models (camelCase JSON) mirrored by frontend/src/types.ts
  errors.py           AppError + uniform {"error": {"code", "message", "requestId"}} handlers
  middleware.py       path-aware size caps (64KB/256KB/4MB), X-Request-Id, security headers
  ratelimit.py        thread-safe per-IP & per-API-key sliding-window limiters
  context_window.py   token estimation, JSON context validation, rolling compaction
  engine.py           prompt engine: anonymous flows + 3-tier isolated developer rewrite
  auth/               API key hashing (SHA-256), Supabase/Local auth providers, FastAPI deps
  storage/            Store ABC, MemoryStore (tests/offline), SupabaseStore (PostgREST + RPC)
  routes/             generate, next_question, translate, auth, dev_services, dev_console, v1
  llm/                LLMProvider, MockProvider, OpenAICompatProvider, token-aware ChainProvider
  prompts/            system prompts: generate, next_question, translate, developer_rewrite, summarize
  tests/              pytest tests (isolated from Supabase via conftest.py)
  requirements-dev.txt  test and lint tools (pytest, httpx, ruff); never deployed
supabase/             Supabase config + SQL migrations (0001_promtier_v2.sql)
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
- **Database:** Supabase (Auth + Postgres + RLS + transactional RPCs over HTTPS) powers developer accounts, custom guideline profiles, hashed API keys, persistent multi-turn conversations, and usage logs. Anonymous UI modes never touch the database.
- **Deploy:** live at https://promtier.vercel.app; see [docs/DEPLOY.md](DEPLOY.md) for Vercel + Supabase env vars and the optional Railway Dockerfile.
- **Rate limiting:** 20 req/min per IP on anonymous UI AI routes (`RATE_LIMIT_PER_MINUTE`), 10 req/min per IP on auth signup/signin (`AUTH_RATE_LIMIT_PER_MINUTE`), and per-API-key configurable limits (default 60 req/min, `DEV_RATE_LIMIT_PER_MINUTE`) on `/api/v1/*`. Thread-safe in-memory sliding window.
