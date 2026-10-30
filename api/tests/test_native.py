"""Native ("Your language") mode: translate first, then generate from the checked English."""

from api.engine import build_brief
from api.schemas import GenerateRequest


def test_brief_treats_native_text_as_english():
    brief = build_brief(GenerateRequest(mode="native", text="Plan a surprise party", language="de"))
    assert "Originally written in: German (the text below is the English version)" in brief
    assert "<user_request>\nPlan a surprise party\n</user_request>" in brief


def test_generate_native_works_from_the_english_text(client):
    # The flow the frontend follows: /translate, the user edits the English, then /generate.
    german = "Hilf mir, eine Party zu planen"
    translated = client.post("/api/translate", json={"text": german, "language": "de"}).json()["english"]
    edited = "Help me plan a surprise party for my sister's 30th birthday."
    assert translated != edited

    res = client.post("/api/generate", json={"mode": "native", "text": edited, "language": "de"})
    assert res.status_code == 200
    prompt = res.json()["prompt"]
    assert f"## Task\n{edited}" in prompt
    assert "Originally written in German" in prompt
    # The German original never reaches /generate, so it can't show up in the prompt.
    assert german not in prompt


def test_other_modes_have_no_language_note(client):
    prompt = client.post("/api/generate", json={"mode": "text", "text": "Write a haiku"}).json()["prompt"]
    assert "Originally written" not in prompt
