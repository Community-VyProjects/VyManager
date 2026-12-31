"""What a request that fails its model is answered with.

FastAPI's own 422 repeats what was sent beside each error (``input``), and for
a missing field that is the whole body: a request refused for one field came
back with its password, API key or client secret in it. The answer here says
where the error is and why, and never what was sent.
"""

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


async def request_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    errors = [{key: value for key, value in error.items() if key != "input"} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})


def install(app: FastAPI) -> None:
    """Answer every refused request of the application this way."""
    app.add_exception_handler(RequestValidationError, request_validation_error)
