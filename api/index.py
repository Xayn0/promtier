"""FastAPI app. Vercel serves it as a Python function; locally run:
uvicorn api.index:app --reload --port 8000
"""

from fastapi import FastAPI

app = FastAPI(title="Promtier API")

# TODO (Step 2): include the routers:
#   from api.routes import questions, translate, generate
#   app.include_router(questions.router); app.include_router(translate.router); app.include_router(generate.router)
# TODO (Step 2): CORS middleware (only needed if the frontend is served from another origin;
#   in dev the Vite proxy makes it same-origin).


@app.get("/api/health")
def health():
    return {"status": "ok"}
