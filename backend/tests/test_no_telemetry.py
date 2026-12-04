"""VyManager sends no telemetry: not from the backend, not from the frontend build or image."""

import ast
import re
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]

OFF = {
    "tracing": False,
    "metrics": False,
    "logs": False,
    "operation_spans": False,
    "auto_configure": False,
}


def _app_telemetry() -> dict:
    """The `telemetry=` argument of the `FastAPI(...)` call in app.py."""
    tree = ast.parse((ROOT / "backend/app.py").read_text())
    calls = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "FastAPI"
    ]
    assert len(calls) == 1
    given = [keyword.value for keyword in calls[0].keywords if keyword.arg == "telemetry"]
    assert len(given) == 1, "app.py passes telemetry= to FastAPI"
    return ast.literal_eval(given[0])


def test_the_backend_turns_every_fastapi_telemetry_signal_off():
    assert _app_telemetry() == OFF


def test_an_app_built_that_way_has_no_telemetry_whatever_the_environment(monkeypatch):
    monkeypatch.setenv("FASTAPI_OTEL_AUTO_CONFIGURE", "true")
    monkeypatch.setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://collector.invalid:4318")
    app = FastAPI(telemetry=_app_telemetry())

    @app.get("/x")
    def x():
        return {"ok": True}

    assert app._telemetry["auto_configure"] is False
    assert app._native_telemetry.enabled() is False
    with TestClient(app) as client:
        assert client.get("/x").json() == {"ok": True}
    assert app._native_telemetry.enabled() is False


def test_no_opentelemetry_sdk_or_exporter_is_installed_or_imported():
    lines = [
        line.split("#")[0].strip().lower()
        for line in (ROOT / "backend/requirements.txt").read_text().splitlines()
    ]
    named = [line for line in lines if "opentelemetry" in line]
    # The API package alone records and sends nothing; FastAPI cannot be imported without it.
    assert len(named) == 1 and re.fullmatch(r"opentelemetry-api==[0-9.]+", named[0]), named
    for path in (ROOT / "backend").rglob("*.py"):
        if "tests" in path.parts or "venv" in path.parts or ".venv" in path.parts:
            continue
        assert not re.search(r"^\s*(import|from)\s+opentelemetry\b", path.read_text(), re.M), path


def test_the_frontend_images_build_and_run_with_telemetry_off():
    for name in ("Dockerfile.frontend", "frontend/Dockerfile"):
        stages = re.split(r"^FROM ", (ROOT / name).read_text(), flags=re.M)[1:]
        assert len(stages) == 2, name
        for stage in stages:
            # Set before anything in the stage runs.
            first_run = re.search(r"^(RUN|ENTRYPOINT|CMD) ", stage, re.M)
            assert first_run, name
            before = stage[: first_run.start()]
            assert re.search(r"^ENV NEXT_TELEMETRY_DISABLED=1$", before, re.M), name
            assert re.search(r"^ENV CHECKPOINT_DISABLE=1$", before, re.M), name
