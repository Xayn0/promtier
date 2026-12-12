# Security

Promtier runs publicly at https://promtier.vercel.app. If you find a vulnerability (for example
a way around the rate limit, the request-size cap or the CSP, or a way to make the API leak
configuration), please report it privately through GitHub's
[private vulnerability reporting](https://github.com/Xayn0/promtier/security/advisories/new)
rather than in a public issue. I will reply as soon as I can.

Out of scope: the third-party model providers themselves, and prompt outputs that are merely
low quality. Prompt-injection cases that make Promtier answer a request instead of writing a
prompt are welcome as normal issues; `api/evals/prompt_safety.py` collects them.

No API keys live in this repository. They are set as Vercel environment variables only.
