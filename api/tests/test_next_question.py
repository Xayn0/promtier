"""POST /api/next-question: the mock's question chains and the 25-question cap."""

import pytest

from api.schemas import MAX_HISTORY


def _answer(question: dict, first_choice: str | None = None) -> dict:
    """Answer a question the way the frontend would: pick an option, type text, or say yes."""
    if question["type"] in ("single", "multi"):
        return {"optionIds": [first_choice or question["options"][0]["id"]]}
    if question["type"] == "yesno":
        return {"optionIds": ["yes"]}
    return {"text": "A short answer"}


def _run_chain(client, first_choice: str) -> list[str]:
    """Play the MCQ loop to the end: ask, answer, send the history back, repeat until done.
    Returns the ids of the questions asked, in order."""
    history: list[dict] = []
    while True:
        res = client.post("/api/next-question", json={"mode": "mcq", "goal": "Help me", "history": history})
        assert res.status_code == 200
        body = res.json()
        if body["done"]:
            return [item["question"]["id"] for item in history]
        question = body["question"]
        history.append({"question": question, "answer": _answer(question, first_choice if not history else None)})
        assert len(history) <= 10, "the chain should have ended long ago"


# Each Q1 answer leads to a chain of a different length (see FOLLOW_UPS in api/llm/mock.py).
@pytest.mark.parametrize(
    ("first_choice", "expected"),
    [
        ("email", ["output", "tone", "recipient", "cta"]),
        ("code", ["output", "language", "priorities"]),
        ("essay", ["output", "details"]),  # anything but Email or Code
    ],
    ids=["email-4", "code-3", "other-2"],
)
def test_question_chains_end_in_done(client, first_choice, expected):
    assert _run_chain(client, first_choice) == expected


def test_first_question_shape(client):
    res = client.post("/api/next-question", json={"mode": "hybrid", "contextText": "Some notes"})
    assert res.status_code == 200
    body = res.json()
    assert body["done"] is False
    assert body["question"]["id"] == "output"
    assert body["question"]["allowOther"] is True


def _filler_history(n: int) -> list[dict]:
    question = {"id": "details", "type": "text", "text": "Anything else?"}
    return [{"question": {**question, "id": f"q{i}"}, "answer": {"text": "no"}} for i in range(n)]


def test_cap_at_25_answers_returns_done(client):
    res = client.post(
        "/api/next-question", json={"mode": "mcq", "goal": "Help me", "history": _filler_history(MAX_HISTORY)}
    )
    assert res.status_code == 200
    assert res.json() == {"done": True}


def test_26_answers_is_a_validation_error(client):
    res = client.post(
        "/api/next-question", json={"mode": "mcq", "goal": "Help me", "history": _filler_history(MAX_HISTORY + 1)}
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "validation"


def test_text_mode_is_not_allowed(client):
    res = client.post("/api/next-question", json={"mode": "text"})
    assert res.status_code == 422


def test_mock_chains_cover_every_question_type(client):
    # Between them, the Email, Code and Other chains use all four types the UI must render.
    seen = set()
    for first_choice in ("email", "code", "essay"):
        history: list[dict] = []
        while True:
            body = client.post("/api/next-question", json={"mode": "mcq", "goal": "x", "history": history}).json()
            if body["done"]:
                break
            question = body["question"]
            seen.add(question["type"])
            history.append({"question": question, "answer": _answer(question, first_choice if not history else None)})
    assert seen == {"single", "multi", "text", "yesno"}


def test_a_skipped_answer_is_accepted(client):
    # Skip sends the empty answer {"optionIds": []}. A skipped first question leads to the short
    # default chain, and /generate shows it as "(skipped)".
    first = client.post("/api/next-question", json={"mode": "mcq", "goal": "x"}).json()["question"]
    history = [{"question": first, "answer": {"optionIds": []}}]

    res = client.post("/api/next-question", json={"mode": "mcq", "goal": "x", "history": history})
    assert res.status_code == 200
    assert res.json()["question"]["id"] == "details"

    prompt = client.post("/api/generate", json={"mode": "mcq", "goal": "x", "history": history}).json()["prompt"]
    assert "What should the AI produce? (skipped)" in prompt


def test_the_last_question_of_a_known_chain_is_marked(client):
    # isLast lets the frontend skip the extra call that would only return {"done": true}.
    first = client.post("/api/next-question", json={"mode": "mcq", "goal": "x"}).json()["question"]
    assert first["isLast"] is False  # the chain depends on this answer, so the mock can't know yet

    history = [{"question": first, "answer": {"optionIds": ["code"]}}]
    second = client.post("/api/next-question", json={"mode": "mcq", "goal": "x", "history": history}).json()
    assert second["question"]["id"] == "language" and second["question"]["isLast"] is False

    history.append({"question": second["question"], "answer": {"optionIds": ["python"]}})
    third = client.post("/api/next-question", json={"mode": "mcq", "goal": "x", "history": history}).json()
    assert third["question"]["id"] == "priorities" and third["question"]["isLast"] is True
