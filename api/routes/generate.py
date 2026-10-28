from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, StringConstraints

router = APIRouter()


class GenerateRequest(BaseModel):
    mode: Literal["text", "mcq", "native", "hybrid"]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class GenerateResponse(BaseModel):
    prompt: str


@router.post("/api/generate", response_model=GenerateResponse)
def generate(body: GenerateRequest) -> GenerateResponse:
    if body.mode != "text":
        raise HTTPException(status_code=501, detail="Coming soon")

    # TODO (Step 2): replace this echo with the real prompt engine:
    #   get_provider().complete(system=<prompts/system_prompt.md>, user=body.text)
    # For the preMVP the API just returns the user's text unchanged.
    return GenerateResponse(prompt=body.text)
