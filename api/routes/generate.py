from fastapi import APIRouter

router = APIRouter()

# TODO (Step 2): POST /api/generate
#   Body: { mode, answers?, text?, language? }  (see frontend/src/types.ts)
#   1. Translate native-language text to English if needed.
#   2. Merge MCQ answers and text into one description of what the user wants.
#   3. get_provider().complete(system=<prompts/system_prompt.md>, user=<description>)
#   4. Return { prompt: str }.
