"""The FastAPI app (Promtier 2.0): anonymous UI routes + authenticated stateful Developer API.

Locally run from the repo root:
    uvicorn api.index:app --reload --port 8000
Interactive OpenAPI docs: http://localhost:8000/docs
"""

import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.auth import get_auth_provider
from api.errors import register_error_handlers
from api.llm import describe_provider
from api.middleware import BodySizeLimitMiddleware, SecurityHeadersMiddleware
from api.ratelimit import rate_limit
from api.routes import auth, dev_console, generate, next_question, translate, v1
from api.storage import get_store

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(ENV_FILE)

DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"


def allowed_origins() -> list[str]:
    raw = os.getenv("ALLOWED_ORIGINS", DEFAULT_ORIGINS)
    return [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]


app = FastAPI(
    title="Promtier API",
    version="2.0.0",
    description=(
        "Dual-use prompt engineering platform: anonymous prompt refinement for the web UI "
        "(`/api/generate`, `/api/next-question`, `/api/translate`) and authenticated stateful "
        "multi-turn prompt rewriting for applications (`/api/v1/*`)."
    ),
)

# Middleware execution order (outside-in) is REVERSE of add_middleware order:
#   SecurityHeadersMiddleware -> CORSMiddleware -> BodySizeLimitMiddleware -> routes
# Keeping CORSMiddleware outside BodySizeLimitMiddleware ensures 413 responses carry CORS headers.
app.add_middleware(BodySizeLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key"],
    expose_headers=["X-Request-Id", "Retry-After"],
)
app.add_middleware(SecurityHeadersMiddleware)

register_error_handlers(app)

# Anonymous UI routes (no sign-in required; per-IP rate limited).
for module in (generate, next_question, translate):
    app.include_router(module.router, prefix="/api", tags=["Public UI"], dependencies=[Depends(rate_limit)])

# Developer account authentication, console CRUD, and stateful Developer API v1.
app.include_router(auth.router, prefix="/api/auth", tags=["Auth"])
app.include_router(dev_console.router, prefix="/api/dev", tags=["Developer Console"])
app.include_router(v1.router, prefix="/api/v1", tags=["Developer API v1"])


@app.get("/api/health", tags=["Meta"])
def health():
    store = get_store()
    auth_provider = get_auth_provider()
    payload: dict = {
        "status": "ok",
        "version": "2.0.0",
        "storage": store.kind,
        "auth": auth_provider.kind,
        **describe_provider(),
    }
    public_url = os.getenv("PUBLIC_API_BASE_URL", "").strip().rstrip("/")
    if public_url:
        payload["apiBaseUrl"] = public_url
    return payload
