"""POST /api/translate."""


def test_translate(client):
    res = client.post("/api/translate", json={"text": "Schreib eine E-Mail", "language": "de"})
    assert res.status_code == 200
    assert res.json() == {"english": "[mock translation] Schreib eine E-Mail"}


def test_translate_needs_a_supported_language(client):
    res = client.post("/api/translate", json={"text": "Hola", "language": "es"})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "validation"
