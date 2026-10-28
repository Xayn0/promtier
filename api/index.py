"""FastAPI app. Vercel serves it as a Python function; locally run:
uvicorn api.index:app --reload --port 8000
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.routes import generate

app = FastAPI(title="Promtier API")

# The Vite dev server proxies /api, but allow it directly too.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(generate.router)
# TODO (Step 2): include the questions and translate routers once they exist.


@app.get("/api/health")
def health():
    return {"status": "ok"}
