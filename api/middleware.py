"""Pure-ASGI middleware: path-aware request size caps, request IDs, and security headers."""

import json
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any
from uuid import uuid4

from starlette.types import ASGIApp, Receive, Scope, Send

from api.errors import error_body

Message = MutableMapping[str, Any]

# Path-aware body limits:
# - Anonymous UI & auth endpoints: 64 KB (unchanged v1 hardening).
# - Developer console (/api/dev/*): 256 KB (fits 32 KB guidelines comfortably).
# - Developer API (/api/v1/*): 4 MB (supports large mid-chat seedHistory payloads).
MAX_BODY_BYTES = 64 * 1024
MAX_DEV_CONSOLE_BODY_BYTES = 256 * 1024
MAX_DEV_API_BODY_BYTES = 4 * 1024 * 1024

TOO_LARGE = "The request is too large."


def _max_bytes_for_path(path: str, default_max: int) -> int:
    if path.startswith("/api/v1/"):
        return MAX_DEV_API_BODY_BYTES
    if path.startswith("/api/dev/"):
        return MAX_DEV_CONSOLE_BODY_BYTES
    return default_max


class BodySizeLimitMiddleware:
    """Reject request bodies over the route's limit with a 413 in our standard error shape."""

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_BODY_BYTES):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        limit = _max_bytes_for_path(scope.get("path", ""), self.max_bytes)
        request_id = scope.get("state", {}).get("request_id")
        length = dict(scope["headers"]).get(b"content-length")
        if length is not None and length.isdigit() and int(length) > limit:
            await _send_json(send, 413, error_body("payload_too_large", TOO_LARGE, request_id=request_id))
            return

        chunks: list[bytes] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] != "http.request":
                await self.app(scope, _replay([message]), send)
                return
            chunks.append(message.get("body", b""))
            size += len(chunks[-1])
            if size > limit:
                await _send_json(send, 413, error_body("payload_too_large", TOO_LARGE, request_id=request_id))
                return
            if not message.get("more_body", False):
                break

        body = {"type": "http.request", "body": b"".join(chunks), "more_body": False}
        await self.app(scope, _replay([body], then=receive), send)


def _replay(messages: list[Message], then: Receive | None = None) -> Receive:
    pending = list(messages)

    async def receive() -> Message:
        if pending:
            return pending.pop(0)
        if then is not None:
            return await then()
        return {"type": "http.disconnect"}

    return receive


BASE_SECURITY_HEADERS = {
    b"x-content-type-options": b"nosniff",
    b"x-frame-options": b"DENY",
    b"referrer-policy": b"strict-origin-when-cross-origin",
}
STRICT_API_CSP = b"frame-ancestors 'none'"
DOCS_PATHS = ("/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect")
CACHEABLE_API_PATHS = ("/api/health",)


class SecurityHeadersMiddleware:
    """Attach X-Request-Id, security headers, and Cache-Control: no-store on API responses."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        request_id = f"req_{uuid4().hex[:16]}"
        scope.setdefault("state", {})["request_id"] = request_id
        is_docs = path in DOCS_PATHS
        no_store = path.startswith("/api/") and path not in CACHEABLE_API_PATHS

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                blocked = set(BASE_SECURITY_HEADERS.keys()) | {b"x-request-id"}
                if not is_docs:
                    blocked.add(b"content-security-policy")
                if no_store:
                    blocked.add(b"cache-control")
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() not in blocked]
                headers.extend(BASE_SECURITY_HEADERS.items())
                headers.append((b"x-request-id", request_id.encode("ascii")))
                if not is_docs:
                    headers.append((b"content-security-policy", STRICT_API_CSP))
                if no_store:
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
