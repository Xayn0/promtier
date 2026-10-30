"""POST /api/next-question: the question-by-question loop for the MCQ and Hybrid modes.

The frontend sends everything answered so far and gets back either the next question or
{"done": true}. See engine.next_question for the 25-question cap and the JSON parsing.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from api import engine
from api.llm import get_provider
from api.llm.provider import LLMProvider
from api.schemas import NextQuestionRequest, NextQuestionResponse

router = APIRouter()


# Same pattern as routes/generate.py: the body is validated by its schema, and the
# provider is injected with Depends(get_provider).
@router.post("/next-question", response_model=NextQuestionResponse)
def next_question(
    body: NextQuestionRequest, llm: Annotated[LLMProvider, Depends(get_provider)]
) -> NextQuestionResponse:
    return engine.next_question(body, llm)
