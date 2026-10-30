"""Rate limiting (api/ratelimit.py): per IP, sliding window, 429 with Retry-After."""

from api.index import app
from api.ratelimit import MemoryRateLimiter, get_rate_limiter

BODY = {"mode": "text", "text": "Write a haiku"}


class FakeClock:
    """A clock the test moves by hand, so the window can pass without waiting a minute."""

    def __init__(self):
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def use_limiter(per_minute: int) -> FakeClock:
    clock = FakeClock()
    limiter = MemoryRateLimiter(per_minute, clock=clock)
    app.dependency_overrides[get_rate_limiter] = lambda: limiter
    return clock


def test_over_the_limit_gets_429_with_retry_after(client):
    clock = use_limiter(3)
    for _ in range(3):
        assert client.post("/api/generate", json=BODY).status_code == 200

    clock.now += 10  # 10 s after the first request, so 50 s until it leaves the window
    res = client.post("/api/generate", json=BODY)
    assert res.status_code == 429
    assert res.json()["error"]["code"] == "rate_limited"
    assert res.headers["retry-after"] == "50"


def test_the_limit_covers_all_three_ai_routes_but_not_health(client):
    use_limiter(2)
    assert client.post("/api/translate", json={"text": "Hallo", "language": "de"}).status_code == 200
    assert client.post("/api/next-question", json={"mode": "mcq", "goal": "x"}).status_code == 200
    assert client.post("/api/generate", json=BODY).status_code == 429
    assert client.get("/api/health").status_code == 200


def test_the_window_slides_open_again(client):
    clock = use_limiter(2)
    client.post("/api/generate", json=BODY)
    clock.now += 30
    client.post("/api/generate", json=BODY)
    assert client.post("/api/generate", json=BODY).status_code == 429

    clock.now += 31  # the first request is now more than 60 s old
    assert client.post("/api/generate", json=BODY).status_code == 200
    assert client.post("/api/generate", json=BODY).status_code == 429  # the second is still inside


def test_different_ips_are_counted_separately():
    limiter = MemoryRateLimiter(1, clock=FakeClock())
    assert limiter.hit("1.1.1.1") is None
    assert limiter.hit("2.2.2.2") is None
    assert limiter.hit("1.1.1.1") is not None


def test_on_vercel_the_ip_comes_from_x_forwarded_for(client, monkeypatch):
    use_limiter(1)
    monkeypatch.setenv("VERCEL", "1")
    first = {"x-forwarded-for": "203.0.113.5, 10.0.0.1"}
    second = {"x-forwarded-for": "198.51.100.7"}
    assert client.post("/api/generate", json=BODY, headers=first).status_code == 200
    assert client.post("/api/generate", json=BODY, headers=second).status_code == 200
    assert client.post("/api/generate", json=BODY, headers=first).status_code == 429


def test_locally_x_forwarded_for_is_ignored(client, monkeypatch):
    # Without VERCEL set, a made-up header can't be used to get a fresh limit.
    use_limiter(1)
    monkeypatch.delenv("VERCEL", raising=False)
    assert client.post("/api/generate", json=BODY, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 200
    assert client.post("/api/generate", json=BODY, headers={"x-forwarded-for": "2.2.2.2"}).status_code == 429
