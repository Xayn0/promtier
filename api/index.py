"""The FastAPI app: wires the routers, error handlers and CORS together.

Vercel serves it as a Python function; locally run (from the repo root):
uvicorn api.index:app --reload --port 8000
Then the interactive API docs are at http://localhost:8000/docs.
"""

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.errors import register_error_handlers
from api.routes import generate, next_question, translate

# Read .env (if there is one) into environment variables, e.g. LLM_PROVIDER.
load_dotenv()

app = FastAPI(
    title="Promtier API",
    version="0.2.0",
    description="Turns what the user wants into a clear English prompt. Phase 1: backed by a mock LLM.",
)

# The Vite dev server proxies /api, but allow it directly too.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Turn every error into the plan's {"error": {"code", "message"}} shape (see api/errors.py).
register_error_handlers(app)

# The three routes from the plan's API contract table, all under /api.
app.include_router(generate.router, prefix="/api", tags=["prompt"])
app.include_router(next_question.router, prefix="/api", tags=["prompt"])
app.include_router(translate.router, prefix="/api", tags=["prompt"])


@app.get("/api/health", tags=["meta"])
def health():
    return {"status": "ok"}
