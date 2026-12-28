# Deploying Promtier 2.0

Promtier runs live on **Vercel** (`https://promtier.vercel.app`) backed by **Supabase** (Auth + Postgres + RLS + transactional SQL RPCs over HTTPS). A `Dockerfile` + `railway.json` are also included in the repo if you ever want to host the FastAPI backend separately on Railway (for example, once a free-tier slot opens or on a paid plan).

## What's already set up in the repo

- `vercel.json`
  - Serves `frontend/dist` as static assets and routes `/api/*`, `/docs`, `/openapi.json`, and `/redoc` to `api/index.py` (max 30 s per request).
  - Keeps strict CSP headers on `/(.*)` and relaxes script/style CSP strictly on `/docs` so Swagger UI renders cleanly.
- `supabase/migrations/0001_promtier_v2.sql`
  - Creates `profiles`, `api_keys`, `conversations`, `conversation_messages`, and `api_usage_logs` with full owner-scoped RLS policies, a `before delete` trigger revoking pinned keys when a profile is deleted, and `service_role`-only transactional RPC functions (`append_conversation_messages`, `reset_conversation_messages`, `update_conversation_summary`, `rotate_api_key`).
- `Dockerfile`, `.dockerignore`, `railway.json`
  - Ready-to-deploy Python 3.12 container running `uvicorn api.index:app --workers 1` (single worker preserves in-memory per-IP/per-key rate-limit consistency).

## Environment Variables (Vercel → Settings → Environment Variables)

Set these for **Production** (and Preview if testing developer features on previews). Never commit real values.

| Variable | Value / Purpose |
| --- | --- |
| `LLM_PROVIDER` | `chain` |
| `LLM_CHAIN` | `groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-120b,openrouter:nvidia/nemotron-3.5-super-vl:free` |
| `GROQ_API_KEY` | Groq API key (`gsk_...`) |
| `LLM_API_KEY` | OpenRouter API key (`sk-or-v1-...`) |
| `LLM_FALLBACK_MODELS` | optional backup models for OpenRouter |
| `LLM_CHAIN_FAST` / `LLM_CHAIN_BALANCED` / `LLM_CHAIN_QUALITY` | optional per-tier chains for Developer API (unset tiers reuse `LLM_CHAIN`) |
| `MODEL_CONTEXT_WINDOWS` | optional overrides like `openrouter:google/gemini-2.5-flash=1000000` |
| `GROQ_MAX_INPUT_TOKENS` | optional input-token routing threshold for Groq free tier (default `6000`) |
| `SUPABASE_URL` | **Required for Developer Console & `/api/v1/*`** (`https://<ref>.supabase.co`) |
| `SUPABASE_ANON_KEY` | **Required for Developer Console & `/api/v1/*`** |
| `SUPABASE_SERVICE_ROLE_KEY` | **Required for Developer Console & `/api/v1/*`** (server-side only!) |
| `ALLOW_IMMEDIATE_SIGNUP` | `true` (default) to confirm accounts immediately, or `false` for email confirmation |
| `PUBLIC_API_BASE_URL` | optional, e.g. `https://promtier.vercel.app` (shown in `/api/health` & `/developers`) |
| `ALLOWED_ORIGINS` | `https://promtier.vercel.app` (never `*`) |
| `RATE_LIMIT_PER_MINUTE` | `20` (anonymous UI AI routes per IP) |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `10` (auth signup/signin per IP) |
| `DEV_RATE_LIMIT_PER_MINUTE` | `60` (default per-API-key limit on newly created keys) |

> **Fail-closed safety on Vercel:** If `VERCEL=1` and the three `SUPABASE_*` vars are not set yet, anonymous UI routes keep working normally, `/api/health` reports `"storage": "unconfigured"`, and `/api/auth/*`, `/api/dev/*`, `/api/v1/*` return `503 database_not_configured` instead of silently storing data in ephemeral serverless RAM.

## Supabase Setup

1. Create a Supabase project in `eu-central-1` (project `Promtier`, ref `skfdelfxhkecjgextpvq`, is already provisioned with `0001_promtier_v2.sql` applied).
2. To apply future migrations:
   ```bash
   supabase db push --remote=<project-ref> --yes
   ```
3. Copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` into Vercel Environment Variables and trigger a redeploy.

## Optional: Hosting the API Separately on Railway

1. Create a Railway project with a free slot and connect this repo (or run `railway up --service api`).
2. Railway builds `Dockerfile` automatically and health-checks `/api/health`.
3. Set the same environment variables above plus `ALLOWED_ORIGINS=https://promtier.vercel.app` and `PUBLIC_API_BASE_URL=https://<your-railway-domain>`.
4. Update `vercel.json` rewrites to proxy `/api/:path*` to `https://<your-railway-domain>/api/:path*`.

## Smoke Checklist

- [ ] `https://promtier.vercel.app/api/health` returns `200` with `version: "2.0.0"`, `storage: "supabase"`, `auth: "supabase"`.
- [ ] `https://promtier.vercel.app/` loads anonymously and generates a prompt.
- [ ] `https://promtier.vercel.app/developers` loads cleanly on desktop and 360px mobile.
- [ ] `https://promtier.vercel.app/openapi.json` includes `/api/v1/rewrite`.
- [ ] Create account → create profile → create key → multi-turn `/api/v1/rewrite` + `/messages` → rotate/revoke key → verify old key returns `401`.
