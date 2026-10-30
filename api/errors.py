"""One error shape for the whole API: {"error": {"code": ..., "message": ...}}.

The plan's error table lists the codes. Code anywhere in the backend can `raise AppError(...)`,
and the exception handlers below turn it into that JSON. The frontend's ApiError class
(frontend/src/api/client.ts) reads the same shape, so the UI can branch on `code`.

An exception handler is a function FastAPI calls when a route raises a given exception type,
instead of crashing the request. index.py registers them with register_error_handlers(app).
"""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

log = logging.getLogger("promtier")

# code -> HTTP status, from the plan's error table.
STATUS = {
    "validation": 422,  # the request body broke a rule in schemas.py
    "payload_too_large": 413,  # the request body is bigger than MAX_BODY_BYTES (api/middleware.py)
    "rate_limited": 429,  # too many requests from one IP (api/ratelimit.py)
    "missing_key": 503,  # no LLM provider / API key configured
    "upstream": 502,  # the LLM failed or returned something unusable
}


class AppError(Exception):
    """An error we expect and want the user to see. `message` is shown in the UI."""

    def __init__(self, code: str, message: str, status: int | None = None, headers: dict[str, str] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status or STATUS.get(code, 500)
        # Extra response headers, e.g. Retry-After on a 429.
        self.headers = headers or {}


def error_body(code: str, message: str, **extra) -> dict:
    return {"error": {"code": code, "message": message, **extra}}


async def _app_error(_: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(error_body(exc.code, exc.message), status_code=exc.status, headers=exc.headers)


def _field(err: dict) -> str:
    # For a body that isn't valid JSON at all, the loc is ("body", <character position>), which
    # would read as "body.1". There's no field to point at, so just say "body".
    if err["type"] == "json_invalid":
        return "body"
    return ".".join(str(part) for part in err["loc"])


async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # Pydantic's own errors are long (input values, URLs to docs). Keep just where and what,
    # e.g. {"field": "body.text", "message": "String should have at most 4000 characters"}.
    details = [{"field": _field(err), "message": err["msg"].removeprefix("Value error, ")} for err in exc.errors()]
    message = details[0]["message"] if len(details) == 1 else "Some fields are invalid."
    return JSONResponse(error_body("validation", message, details=details), status_code=422)


async def _unexpected_error(_: Request, exc: Exception) -> JSONResponse:
    # A bug, not a user mistake. Log the traceback for us, but never send internals
    # (stack traces, file paths, keys) to the client.
    log.exception("Unhandled error", exc_info=exc)
    return JSONResponse(error_body("internal", "Something went wrong on our side."), status_code=500)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _app_error)
    # RequestValidationError is what FastAPI raises when a body fails its Pydantic model.
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(Exception, _unexpected_error)
