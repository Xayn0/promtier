"""Hybrid mode: the user's description is context, and the mock only asks about its gaps."""

from api.schemas import MAX_HISTORY


def _ask(client, context: str, history: list[dict] | None = None):
    body = {"mode": "hybrid", "contextText": context, "history": history or []}
    res = client.post("/api/next-question", json=body)
    assert res.status_code == 200
    return res.json()


def _run(client, context: str) -> list[str]:
    """Answer every question (first option, "yes", or some text) until done; return the ids."""
    history: list[dict] = []
    while True:
        body = _ask(client, context, history)
        if body["done"]:
            return [item["question"]["id"] for item in history]
        q = body["question"]
        if q["type"] in ("single", "multi"):
            answer = {"optionIds": [q["options"][0]["id"]]}
        elif q["type"] == "yesno":
            answer = {"optionIds": ["yes"]}
        else:
            answer = {"text": "Someone"}
        history.append({"question": q, "answer": answer})


def test_a_vague_description_starts_with_the_output_question(client):
    # Nothing says what to make, so the mock asks; answering Email leads to the email chain.
    assert _run(client, "Help me with something for work") == ["output", "tone", "recipient", "cta"]


def test_naming_the_output_skips_that_question(client):
    assert _run(client, "Write some code that sorts files") == ["language", "priorities"]


def test_saying_who_it_is_for_skips_the_audience_question(client):
    assert _run(client, "An email to my landlord about the heating") == ["tone", "cta"]


def test_a_detailed_description_needs_no_questions(client):
    detailed = " ".join(["I need a friendly but firm email to my landlord about the broken heating."] * 4)
    assert _ask(client, detailed) == {"done": True}


def test_the_25_question_cap_still_holds(client):
    filler = [
        {"question": {"id": f"q{i}", "type": "text", "text": "More?"}, "answer": {"text": "no"}}
        for i in range(MAX_HISTORY)
    ]
    assert _ask(client, "Help me with something", filler) == {"done": True}


def test_hybrid_needs_its_description_and_mcq_needs_its_goal(client):
    res = client.post("/api/next-question", json={"mode": "hybrid", "goal": "x"})
    assert res.status_code == 422
    assert res.json()["error"]["message"] == "hybrid mode needs `contextText`"

    res = client.post("/api/next-question", json={"mode": "mcq", "contextText": "x"})
    assert res.status_code == 422
    assert res.json()["error"]["message"] == "mcq mode needs `goal`"


def test_hybrid_generate_uses_the_text_and_the_answers(client):
    history = [
        {
            "question": {
                "id": "tone",
                "type": "single",
                "text": "What tone?",
                "options": [{"id": "f", "label": "Formal"}],
            },
            "answer": {"optionIds": ["f"]},
        }
    ]
    body = {"mode": "hybrid", "text": "An email to my landlord", "history": history}
    prompt = client.post("/api/generate", json=body).json()["prompt"]
    assert "## Task\nAn email to my landlord" in prompt
    assert "- What tone? Formal" in prompt
    assert "Originally written" not in prompt


def test_hybrid_generate_from_german_gets_the_note(client):
    body = {"mode": "hybrid", "text": "An email to my landlord", "language": "de", "history": []}
    prompt = client.post("/api/generate", json=body).json()["prompt"]
    assert "Originally written in German" in prompt
