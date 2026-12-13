# Deploying Promtier to Vercel

Promtier runs at https://promtier.vercel.app. This is the checklist used to deploy it, and to
redeploy or set up another instance. One Vercel project serves both halves from one domain: the
React build as static files, and the FastAPI app in `api/` as a Python serverless function under
`/api`.

## What's already set up in the repo

- `vercel.json`
  - `buildCommand`: `cd frontend && npm ci && npm run build`, and `outputDirectory`: `frontend/dist`.
  - `functions` → `api/index.py`: up to 30 s per request (AI calls can be slow); tests, the
    venv and caches are left out of the bundle.
  - `rewrites`: every `/api/...` request goes to the FastAPI app (`api/index.py`).
  - `headers`: the security headers for the whole site (CSP, nosniff, Referrer-Policy,
    X-Frame-Options, Permissions-Policy, HSTS). `npm run e2e` checks that the CSP doesn't
    break the production build (`frontend/e2e/csp.spec.ts`).
- `.python-version`: Python 3.12, the same version CI tests with.
- `api/requirements.txt`: pinned dependencies for the function.
- `.env.example`: every environment variable, with comments.

## 1. Before the first deploy

1. CI is green on `main` (GitHub → Actions).
2. The LLM step is done (it is): OpenRouter works locally with your key in `.env`. For real users the free tier (~50 requests a day per account) is too small; see [LLM.md](LLM.md).
3. Decide the rate-limit backend (see step 4 below). For a first private test, `memory` is OK.
4. Make sure nothing secret is in git: `git log -p | grep -iE "api[_-]?key|secret|token"` should
   only show empty placeholders. `.env` is gitignored and has never been committed.

## 2. Import the project in Vercel

1. vercel.com → Add New → Project → Import `Xayn0/promtier` (grant Vercel access to that repo only).
2. Framework preset: **Other**. Root directory: the repo root (leave it empty). Build and output
   settings come from `vercel.json`; leave the overrides off.
3. Don't deploy yet: open Environment Variables first (step 3), then deploy.

## 3. Environment variables (Settings → Environment Variables)

Set these for **Production** and **Preview**. Never put them in the code or in the frontend.

| Variable | Value |
| --- | --- |
| `LLM_PROVIDER` | `chain` (or `openrouter` for one provider; `mock` only for a dry run) |
| `LLM_CHAIN` | `groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-120b,openrouter:nvidia/nemotron-3.5-super-vl:free` |
| `GROQ_API_KEY` | a Groq key made for Vercel (`gsk_...`) |
| `LLM_API_KEY` | OpenRouter's key (`sk-or-v1-...`), a separate one for Vercel |
| `LLM_BASE_URL` | `https://openrouter.ai/api/v1` (the default if empty) |
| `LLM_MODEL` | the model name, see [LLM.md](LLM.md) |
| `LLM_FALLBACK_MODELS` | optional, comma-separated backup models |
| `ALLOWED_ORIGINS` | the deployed URL(s), comma-separated, e.g. `https://promtier.vercel.app`. Never `*` |
| `RATE_LIMIT_PER_MINUTE` | `20` (AI requests per minute per IP; `0` turns it off) |
| `RATE_LIMIT_BACKEND` | `memory` for now, `upstash` once it exists (below) |

Vercel sets `VERCEL=1` itself; the rate limiter uses it to trust `X-Forwarded-For`.

## 4. Choosing the rate-limit backend

- `memory` counts requests inside one function instance. On Vercel, requests are spread over
  many short-lived instances, each starting with empty memory, so the limit is only partly
  enforced. Fine for a private preview, not enough for a public launch.
- `upstash` (to build before a public launch): a hosted Redis that every instance shares.
  1. Create a free Redis database at upstash.com (or via Vercel's Marketplace integration).
  2. Add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the Vercel env vars.
  3. Implement `UpstashRateLimiter` where the TODO is in `api/ratelimit.py`, add its package to
     `api/requirements.txt`, and set `RATE_LIMIT_BACKEND=upstash`.

## 5. Preview → test → production

1. Push to a branch (or open a pull request): Vercel builds a **preview** with its own URL.
   Add that URL to `ALLOWED_ORIGINS` for Preview if you call the API from elsewhere.
2. Open the build log and check: the frontend build passed, and the Python function installed
   `api/requirements.txt` with Python 3.12. If the dependencies were not picked up from `api/`,
   move or copy `requirements.txt` to the repo root.
3. Run the smoke checklist below on the preview URL.
4. Merge to `main`: Vercel deploys to **production**. Run the checklist again there.

## 6. Smoke checklist (after every deploy)

- [ ] `https://<url>/api/health` returns `{"status":"ok"}`.
- [ ] The page loads with the right fonts and colours, and the browser console shows no CSP errors.
- [ ] Free text: generate a prompt, Copy, Regenerate.
- [ ] Multiple choice: start a goal, answer two questions, Generate now.
- [ ] Your language: German in, translate, edit, generate.
- [ ] Hybrid: a short description asks questions; a detailed one generates straight away.
- [ ] The prompt shows in Recent, and survives a refresh.
- [ ] Rapid-fire 21+ generate requests in a minute: the "Too many requests" toast appears.
- [ ] Response headers (browser DevTools → Network): `content-security-policy`,
      `strict-transport-security` and `x-content-type-options` on the page; `cache-control: no-store`
      on `/api/generate`.
- [ ] The provider's dashboard shows the requests and a sensible cost.

## 7. Rollback

- Vercel → Deployments → pick the last good deployment → **Promote to Production**
  (or "Instant Rollback"). It's immediate; no rebuild.
- Then fix on a branch, check the preview, and merge again.
- If a key leaked: revoke it in the provider's dashboard first, set the new one in Vercel's
  env vars, and redeploy (env changes only apply to new deployments).
