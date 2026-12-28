"""One error shape for the whole API: {"error": {"code": ..., "message": ..., "requestId": ...}}."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("promtier")

STATUS = {
    "validation": 422,
    "payload_too_large": 413,
    "rate_limited": 429,
    "unauthorized": 401,
    "invalid_api_key": 401,
    "invalid_credentials": 401,
    "forbidden": 403,
    "not_found": 404,
    "profile_not_found": 404,
    "conversation_not_found": 404,
    "method_not_allowed": 405,
    "conflict": 409,
    "email_taken": 409,
    "conversation_already_seeded": 409,
    "missing_key": 503,
    "database_not_configured": 503,
    "upstream": 502,
    "timeout": 504,
}


class AppError(Exception):
    """An expected error whose `message` is safe to return to the caller."""

    def __init__(self, code: str, message: str, status: int | None = None, headers: dict[str, str] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status or STATUS.get(code, 500)
        self.headers = headers or {}


def error_body(code: str, message: str, *, request_id: str | None = None, **extra) -> dict:
    payload: dict = {"code": code, "message": message, **extra}
    if request_id:
        payload["requestId"] = request_id
    return {"error": payload}


def _request_id(request: Request) -> str | None:
    return getattr(request.state, "request_id", None)


async def _app_error(request: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(
        error_body(exc.code, exc.message, request_id=_request_id(request)),
        status_code=exc.status,
        headers=exc.headers,
    )


def _field(err: dict) -> str:
    if err["type"] == "json_invalid":
        return "body"
    return ".".join(str(part) for part in err["loc"])


async def _validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    details = [{"field": _field(err), "message": err["msg"].removeprefix("Value error, ")} for err in exc.errors()]
    message = details[0]["message"] if len(details) == 1 else "Some fields are invalid."
    return JSONResponse(
        error_body("validation", message, request_id=_request_id(request), details=details),
        status_code=422,
    )


async def _http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    code_map = {
        401: "unauthorized",
        403: "forbidden",
        404: "not_found",
        405: "method_not_allowed",
        409: "conflict",
        413: "payload_too_large",
        429: "rate_limited",
    }
    code = code_map.get(exc.status_code, "internal" if exc.status_code >= 500 else "validation")
    message = str(exc.detail) if exc.detail else "Request failed."
    return JSONResponse(
        error_body(code, message, request_id=_request_id(request)),
        status_code=exc.status_code,
        headers=getattr(exc, "headers", None) or {},
    )


async def _unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    log.exception("Unhandled error", exc_info=exc)
    return JSONResponse(
        error_body("internal", "Something went wrong on our side.", request_id=_request_id(request)),
        status_code=500,
    )


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _app_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(StarletteHTTPException, _http_error)
    app.add_exception_handler(Exception, _unexpected_error)
