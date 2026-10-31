# Promtier

Promtier turns what you want into a clear, ready-to-paste English prompt for any AI.

## Why use it

Most disappointing AI answers come from vague prompts. People either type a quick one-liner and
get a generic reply, or spend minutes wondering how to phrase things and what to include.
Promtier takes that work off you:

- **Say it the easy way.** A rough sentence, a few multiple-choice answers, or your own language:
  whatever is quickest for you.
- **It adds the structure.** Every prompt gets what good prompts have: a role for the AI, the
  task stated precisely, the context, constraints, and the output format you want.
- **It asks only what's missing.** Instead of you trying to think of everything, Promtier asks
  short follow-up questions about the gaps, one at a time, and stops as soon as it has enough.
- **Your language, English results.** Write in German and get an English prompt, the language AI
  models handle best. You check the translation before anything else happens.
- **It never does the task itself.** You get a prompt to use wherever you like, not a canned
  answer.

## How to use it

Pick a mode at the top of the page:

- **Free text:** you already know what you want. Describe it in a sentence or two and press
  Generate prompt (or Ctrl/⌘+Enter).
- **Your language:** it's easier to say in German. Write it, press Translate, fix the English if
  anything's off, then generate.
- **Multiple choice:** you only have a rough idea. Type a one-line goal; Promtier asks a few quick
  questions, each based on your previous answers, then writes the prompt.
- **Hybrid:** you have notes but they're incomplete. Write what you have (English or German);
  Promtier asks only about what's missing, or nothing if your text already covers it.

Then copy the prompt into ChatGPT, Claude, Gemini or any other AI. Regenerate gives you a fresh
version, and your last 10 prompts stay in the Recent list (in your browser only).

## Run it locally

You need **Python 3.12** and **Node 22.12+**.

```
git clone https://github.com/Xayn0/promtier.git
cd promtier
```

**Backend**, in one terminal from the `promtier` folder. On Windows:

```
python -m venv api\.venv
api\.venv\Scripts\activate
pip install -r api\requirements.txt
uvicorn api.index:app --reload --port 8000
```

On macOS/Linux, the same with `python3 -m venv api/.venv`, `source api/.venv/bin/activate` and
`pip install -r api/requirements.txt`.

**Frontend**, in a second terminal:

```
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173.

**The AI.** Copy `.env.example` to `.env` in the `promtier` folder (`copy` on Windows, `cp` on
macOS/Linux). With `LLM_PROVIDER=mock` it works straight away with no keys, using canned
replies: good for trying the interface. For real prompts:

1. Get a free API key at https://console.groq.com/keys (and optionally one at
   https://openrouter.ai/settings/keys as a backup).
2. In `.env`, set:
   ```
   LLM_PROVIDER=chain
   LLM_CHAIN=groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-120b,openrouter:nvidia/nemotron-3.5-super-vl:free
   GROQ_API_KEY=gsk_...
   # Optional backup: your OpenRouter key
   LLM_API_KEY=sk-or-v1-...
   ```
3. Restart the backend and open http://localhost:8000/api/health: it shows which AI is in use.

Keep your keys in `.env` only; it is never committed.

## More

[docs/PLAN.md](docs/PLAN.md) (how it was built) · [docs/LLM.md](docs/LLM.md) (models, free
limits, switching providers) · [docs/DEPLOY.md](docs/DEPLOY.md) (putting it online) ·
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (code structure, tests, CI)

## License

MIT, see [LICENSE](LICENSE).
