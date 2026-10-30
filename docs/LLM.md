# The AI behind Promtier

Promtier talks to the AI through one interface (`LLMProvider` in `api/llm/provider.py`), chosen
with `LLM_PROVIDER` in `.env`:

- `mock`: canned replies, no network, no key. **Use it for UI work** and it's what the tests and
  CI use, so building the app never spends the free quota.
- `openrouter`: a real model through any OpenAI-compatible API (`api/llm/openrouter.py`),
  OpenRouter by default. Switch to it to check how prompts read, then back to `mock`.

## Setup (local)

In `promtier/.env` (gitignored; never commit it or paste the key anywhere):

```
LLM_PROVIDER=openrouter
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=sk-or-v1-...            # openrouter.ai/settings/keys
LLM_MODEL=nvidia/nemotron-3.5-super-vl:free
LLM_FALLBACK_MODELS=dots-studio/dots-3-note-preview:free
LLM_TIMEOUT_SECONDS=60              # local only; see "Timeouts" below
```

Free models also need "allow free models" (model training) switched on at
openrouter.ai/settings/privacy. The providers may use what you send, so don't send anything private.

## How many AI calls one prompt costs

The free tier allows about 20 requests a minute and about 50 a day (more after a one-time credit
purchase; check openrouter.ai/docs/api-reference/limits). Per finished prompt:

| Mode | Calls |
| --- | --- |
| Free text | 1 (generate) |
| Your language | 2 (translate + generate) |
| Multiple choice | N questions + 1 generate. The AI marks its final question `isLast`, so there's no extra call just to hear "done". |
| Hybrid | N questions (often 0-3, only the gaps) + 1 generate; in German +1 translate |

So a 4-question interview is 5 calls, and 50 a day is roughly 10 interviews. Regenerate costs one
more generate. Going Back and changing an answer asks again from that point.

## Model choice (eval of 30 October 2026)

The free list changes often. Today's had 16 `:free` models, none of them GLM or Kimi. Shortlist:
general-purpose, non-Google models. Each one was run through Promtier's own engine and prompts:
an MCQ chain, a hybrid chain, one German→English translation and one generate.

| Model | Valid JSON | Questions | Translation | Prompt quality | Speed | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `nvidia/nemotron-3.5-super-vl:free` | all | adaptive, used `isLast` (MCQ 2, hybrid 3) | faithful | good: role/task/constraints, placeholders, honoured "no reason" | 1-7 s per call, 15-40 s for a generate at busy times | **chosen** |
| `nvidia/nemotron-3-ultra-550b-a55b:free` | all | slightly richer | faithful | good, more detailed | ~40 s per call | too slow for serverless (always over the 25 s deadline) |
| `dots-studio/dots-3-note-preview:free` | yes (1 probe) | sensible | not tested | not tested | ~11 s | **fallback** |
| `thinkingmachines/inkling:free` | – | – | – | – | – | not usable: 403, only through agent apps |
| `xingchen-agi/xing4.0-29b-a4b:free` | – | – | – | – | – | rate-limited upstream when probed |

Lessons, already handled in the code:
- These are reasoning models: left on, the "thinking" used the whole token budget and the reply
  came back empty. Reasoning is switched off (`openrouter.py`, `request_body`), which also made
  calls far faster (about 1 s for a question).
- Free models are slow at busy times, so there is a hard total deadline per call (below).

Real calls used for the whole LLM step (probes, eval, smoke test): about 33 of the ~50/day.

## Timeouts

Vercel stops a function after 30 s, so one AI call gets at most `LLM_TIMEOUT_SECONDS` (default
25) in total; after that the user sees "The AI took too long" and can retry. Locally there's no
such limit, so `.env` sets 60. On a public deploy a 25 s cap will sometimes cut off a slow free
model: a paid model, or a faster free one, fixes that.

## Switching models

1. List today's free models (no quota cost):
   `curl -s https://openrouter.ai/api/v1/models` and look for ids ending in `:free`.
2. Change `LLM_MODEL` (and `LLM_FALLBACK_MODELS`) in `.env`, then restart the backend.
3. Try one prompt in each mode. Watch for: valid questions (no "The AI returned an invalid
   question"), sensible stopping, and prompts that describe the task rather than doing it.

## Switching to Claude later

Either through OpenRouter (keep `LLM_PROVIDER=openrouter`, set `LLM_MODEL` to an Anthropic model
id; OpenRouter bills it from your OpenRouter credits), or directly: add `api/llm/claude.py`
implementing `LLMProvider` with Anthropic's SDK, select it in `get_provider()` with
`LLM_PROVIDER=claude`, and put an Anthropic API key from console.anthropic.com in `LLM_API_KEY`.
The Anthropic API is billed separately from a claude.ai subscription.

## The prompts

`api/prompts/generate.md`, `next_question.md` and `translate.md`. Each starts with an
`<!-- ... -->` note for editors that the loader strips before sending. The engine
(`api/engine.py`) is the only code that calls the model; it validates every question against
`api/schemas.py` and asks once more if the JSON is invalid.
