from fastapi import APIRouter

router = APIRouter()

# TODO (Step 2): POST /api/translate
#   Body: { text: str, language: str }  (German "de" first, Arabic "ar" later)
#   Translate the text to English with the LLM (translation only, keep the meaning)
#   and return { english: str }.
