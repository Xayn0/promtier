"""POST /api/translate: turns the user's own-language text into English (Native mode)."""

from typing import Annotated

from fastapi import APIRouter, Depends

from api import engine
from api.llm import get_provider
from api.llm.provider import LLMProvider
from api.schemas import TranslateRequest, TranslateResponse

router = APIRouter()


# Same pattern as routes/generate.py.
@router.post("/translate", response_model=TranslateResponse)
def translate(body: TranslateRequest, llm: Annotated[LLMProvider, Depends(get_provider)]) -> TranslateResponse:
    return engine.translate(body, llm)
