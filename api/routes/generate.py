"""POST /api/generate: the plan's main route. Turns what the user gave us into a prompt.

Every route file is an APIRouter: a small group of routes that index.py plugs into the app
with include_router(..., prefix="/api"). The routes themselves stay thin; the work happens
in api/engine.py.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from api import engine
from api.llm import get_provider
from api.llm.provider import LLMProvider
from api.schemas import GenerateRequest, GenerateResponse

router = APIRouter()


# `body: GenerateRequest` makes FastAPI validate the JSON body against that schema (or answer
# 422). `llm: ... Depends(get_provider)` is dependency injection: instead of the route creating
# its own provider, FastAPI calls get_provider() and passes the result in. The route doesn't
# know or care whether it got the mock or a real model, and tests could swap in another one.
@router.post("/generate", response_model=GenerateResponse)
def generate(body: GenerateRequest, llm: Annotated[LLMProvider, Depends(get_provider)]) -> GenerateResponse:
    return engine.generate_prompt(body, llm)
