# Promtier

Helps you write better prompts for LLMs. You tell Promtier what you want in one of several modes, and an LLM turns it into a clear, well-structured English prompt.

**Status:** preMVP. The full UI is built and works on phones and desktops. Only the **Free text** mode works: `POST /api/generate` echoes your text back as the prompt (no LLM yet). Multiple choice, Deutsch and Hybrid show "Coming soon". Next steps:
- Step 2: the prompt engine (LLM provider + system prompt) behind `/api/generate`, plus the questions and translate endpoints
- Step 3: the remaining modes UI
- Step 4: deploy to Vercel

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
You need Node 20+ and Python 3.10+. No `.env` is needed for the preMVP (there's no LLM call yet).

Backend, in a terminal at the repo root (Windows PowerShell):
```
python -m venv api\.venv
api\.venv\Scripts\Activate.ps1
pip install -r api\requirements.txt
uvicorn api.index:app --reload --port 8000
```
On macOS/Linux, activate with `source api/.venv/bin/activate`. Check it at http://localhost:8000/api/health (and the API docs at http://localhost:8000/docs).

Frontend, in a second terminal:
```
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. The Vite dev server proxies `/api` to `http://localhost:8000`, so start the backend first. To try it on your phone, run `npm run dev -- --host` and open the Network URL it prints (same Wi-Fi).

## Design
Warm dark theme with the prompt on a paper panel: Newsreader headlines, Inter UI, JetBrains Mono for prompts. The tokens are a Tailwind v4 `@theme` in `frontend/src/index.css` (class names match token names, e.g. `bg-surface`, `text-fg-muted`, `bg-paper text-ink`). Shared controls are in `frontend/src/components/ui/`.

## Notes
- **LLM:** Gemini first (free tier). A Claude provider gets added later through the same `LLMProvider` interface. The Claude API is billed separately from a claude.ai subscription.
- **Database:** Supabase isn't used in v1 (no accounts or history). It would be added later for saved prompts.
- TODO (Step 4): verify `vercel.json` (build command, output dir, `/api` rewrite) with a real Vercel deploy.
