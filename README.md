# Promtier

Helps you write better prompts for LLMs. You tell Promtier what you want in one of several modes, and an LLM turns it into a clear, well-structured English prompt.

**Status:** skeleton only. Each file holds a minimal start plus TODO comments for later steps:
- Step 2: the prompt engine (LLM provider + system prompt + API endpoints)
- Step 3: the modes UI
- Step 4: polish and deploy

## Input modes
1. **MCQ**: answer multiple-choice questions about your goal.
2. **Text**: describe what you want in English.
3. **Native language**: write in your own language (German first, Arabic later); it's translated to English first.
4. **Hybrid**: any mix of the above.

## Folder layout
```
frontend/          React + Vite + TypeScript + Tailwind v4
  src/api/         calls to the backend
  src/components/  shared UI (mode picker, result view)
  src/modes/       one component per input mode
api/               FastAPI (Python), in Vercel's Python layout
  index.py         the app; all routes live under /api
  routes/          questions, translate, generate
  llm/             LLM provider abstraction (Gemini first, Claude later)
  prompts/         the system prompt
vercel.json        deploy config
.env.example       environment variables to copy into .env
```

## Run locally
Copy `.env.example` to `.env` and fill it in.

Backend (from the repo root):
```
pip install -r api/requirements.txt
uvicorn api.index:app --reload --port 8000
```

Frontend (in a second terminal):
```
cd frontend
npm install
npm run dev
```
The Vite dev server proxies `/api` to `http://localhost:8000`.

## Notes
- **LLM:** Gemini first (free tier). A Claude provider gets added later through the same `LLMProvider` interface. The Claude API is billed separately from a claude.ai subscription.
- **Database:** Supabase isn't used in v1 (no accounts or history). It would be added later for saved prompts.
- TODO (Step 4): verify `vercel.json` (build command, output dir, `/api` rewrite) with a real Vercel deploy.
