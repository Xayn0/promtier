"""The FastAPI app: wires the routers, error handlers, middleware and CORS together.

Vercel serves it as a Python function; locally run (from the repo root):
uvicorn api.index:app --reload --port 8000
Then the interactive API docs are at http://localhost:8000/docs.
"""

import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.errors import register_error_handlers
from api.middleware import BodySizeLimitMiddleware, SecurityHeadersMiddleware
from api.ratelimit import rate_limit
from api.routes import generate, next_question, translate

# Read .env (if there is one) into environment variables, e.g. LLM_PROVIDER. The path is the repo
# root, worked out from this file's location, so it's found whatever folder uvicorn starts in.
# Variables already set in the environment win (that's how Vercel's settings take effect).
ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(ENV_FILE)

# The local Vite dev server, under both names a browser may use for it.
DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"


def allowed_origins() -> list[str]:
    """The origins allowed to call the API from a browser, from ALLOWED_ORIGINS (comma-separated).

    On Vercel the frontend and the API share one origin (same domain), and same-origin requests
    don't need CORS at all, so in production this is just the deployed URL(s) as a safety net.
    Never "*": that would let any website call the API from its visitors' browsers.
    """
    raw = os.getenv("ALLOWED_ORIGINS", DEFAULT_ORIGINS)
    return [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]


app = FastAPI(
    title="Promtier API",
    version="0.2.0",
    description="Turns what the user wants into a clear English prompt. Backed by a mock LLM until the LLM step.",
)

# CORS (Cross-Origin Resource Sharing): browsers block a page on one origin from reading
# responses from another unless the server says it's allowed. For a JSON POST the browser
# first sends a "preflight" OPTIONS request asking permission; CORSMiddleware answers it, and adds
# Access-Control-Allow-Origin to real responses, but only for the origins listed. The Vite dev
# server proxies /api (same origin), so this matters for direct calls and for other origins.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
# Middleware runs outside-in in reverse order of adding: the last one added sees the request
# first. So: security headers on everything, then the size cap, then CORS, then the routes.
app.add_middleware(BodySizeLimitMiddleware)
app.add_middleware(SecurityHeadersMiddleware)

# Turn every error into the plan's {"error": {"code", "message"}} shape (see api/errors.py).
register_error_handlers(app)

# The three routes from the plan's API contract table, all under /api. They call the AI, so each
# is rate limited (api/ratelimit.py); /api/health below isn't.
for module in (generate, next_question, translate):
    app.include_router(module.router, prefix="/api", tags=["prompt"], dependencies=[Depends(rate_limit)])


@app.get("/api/health", tags=["meta"])
def health():
    # Which AI the server is using, so "is it the mock or the real model?" is one click to answer
    # (http://localhost:8000/api/health). Only names, never the key.
    provider = os.getenv("LLM_PROVIDER", "mock").strip().lower() or "mock"
    model = os.getenv("LLM_MODEL", "").strip() if provider != "mock" else None
    return {"status": "ok", "provider": provider, "model": model or None}
