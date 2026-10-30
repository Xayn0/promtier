"""Middleware for the whole API: a request size cap and security headers (Phase 8 of the plan).

Middleware wraps the app: every request passes through it on the way in and every response on
the way out, whatever the route. That makes it the place for rules that apply everywhere.

These two are "pure ASGI" middleware. ASGI is the interface between the server (uvicorn, or
Vercel) and the app: the app is called with `scope` (the request's method, path and headers),
`receive` (a function that hands over the body in chunks) and `send` (a function that sends the
response, first its status and headers, then its body). Wrapping `receive` or `send` lets a
middleware look at the body or change the headers without buffering everything.
"""

import json
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

from starlette.types import ASGIApp, Receive, Scope, Send

from api.errors import error_body

Message = MutableMapping[str, Any]

# The biggest request body accepted. The largest valid request (4000 characters of text plus 25
# answered questions) is well under this; anything bigger is a mistake or abuse.
MAX_BODY_BYTES = 64 * 1024

TOO_LARGE = "The request is too large."


class BodySizeLimitMiddleware:
    """Reject request bodies over MAX_BODY_BYTES with a 413 in our error shape.

    Two checks: the Content-Length header (if the client says the body is too big, answer before
    reading any of it), and the bytes actually received (a client can leave the header out, or
    lie). The body is read here first, stopping as soon as it passes the limit, and then handed
    to the app. Bodies are at most 64 KB, so holding one in memory is fine.
    """

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_BODY_BYTES):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        length = dict(scope["headers"]).get(b"content-length")
        if length is not None and length.isdigit() and int(length) > self.max_bytes:
            await _send_json(send, 413, error_body("payload_too_large", TOO_LARGE))
            return

        # Read the body chunk by chunk ("http.request" messages) until the last one.
        chunks: list[bytes] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] != "http.request":  # the client went away
                await self.app(scope, _replay([message]), send)
                return
            chunks.append(message.get("body", b""))
            size += len(chunks[-1])
            if size > self.max_bytes:
                await _send_json(send, 413, error_body("payload_too_large", TOO_LARGE))
                return
            if not message.get("more_body", False):
                break

        body = {"type": "http.request", "body": b"".join(chunks), "more_body": False}
        await self.app(scope, _replay([body], then=receive), send)


def _replay(messages: list[Message], then: Receive | None = None) -> Receive:
    """A `receive` that hands out the messages already read, then (if given) the real one."""
    pending = list(messages)

    async def receive() -> Message:
        if pending:
            return pending.pop(0)
        if then is not None:
            return await then()
        return {"type": "http.disconnect"}

    return receive


# Security headers on every API response. Each one tells the browser to refuse something:
# - X-Content-Type-Options: nosniff — treat the response as the type it says (JSON), never guess
#   it might be HTML or a script.
# - Content-Security-Policy: frame-ancestors 'none' and X-Frame-Options: DENY (the older name for
#   the same rule) — no other site may show these responses inside a frame.
# - Referrer-Policy — when a link is followed, only send our origin, never full URLs.
SECURITY_HEADERS = {
    b"x-content-type-options": b"nosniff",
    b"content-security-policy": b"frame-ancestors 'none'",
    b"x-frame-options": b"DENY",
    b"referrer-policy": b"strict-origin-when-cross-origin",
}

# The routes that answer with the user's own text and the AI's reply. Cache-Control: no-store
# tells browsers and any proxy in between never to keep a copy.
NO_STORE_PATHS = ("/api/generate", "/api/next-question", "/api/translate")


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        no_store = scope["path"] in NO_STORE_PATHS

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() not in SECURITY_HEADERS]
                headers += list(SECURITY_HEADERS.items())
                if no_store:
                    headers = [(k, v) for k, v in headers if k.lower() != b"cache-control"]
                    headers.append((b"cache-control", b"no-store"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_headers)


async def _send_json(send: Callable[[Message], Awaitable[None]], status: int, body: dict) -> None:
    data = json.dumps(body).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(data)).encode())],
        }
    )
    await send({"type": "http.response.body", "body": data})
