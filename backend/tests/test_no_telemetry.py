"""VyManager sends no telemetry: not from the backend, not from the frontend build or image."""

import re
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import app

ROOT = Path(__file__).resolve().parents[2]

OFF = {
    "tracing": False,
    "metrics": False,
    "logs": False,
    "operation_spans": False,
    "auto_configure": False,
}


def test_the_backend_turns_every_fastapi_telemetry_signal_off():
    assert {key: app._telemetry[key] for key in OFF} == OFF
    for provider in ("tracer_provider", "meter_provider", "logger_provider"):
        assert app._telemetry[provider] is None
    assert app._native_telemetry.enabled() is False


def test_an_app_built_that_way_has_no_telemetry_whatever_the_environment(monkeypatch):
    monkeypatch.setenv("FASTAPI_OTEL_AUTO_CONFIGURE", "true")
    monkeypatch.setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://collector.invalid:4318")
    built = FastAPI(telemetry=OFF)

    @built.get("/x")
    def x():
        return {"ok": True}

    assert built._telemetry["auto_configure"] is False
    assert built._native_telemetry.enabled() is False
    with TestClient(built) as client:
        assert client.get("/x").json() == {"ok": True}
    assert built._native_telemetry.enabled() is False


def test_an_app_built_with_fastapi_defaults_answers_with_the_pinned_opentelemetry_api():
    # The two pinned versions must work together: on FastAPI 0.162 with opentelemetry-api
    # 1.46.0 this request raised a TypeError, and the tests build their apps this way.
    built = FastAPI()

    @built.get("/x")
    def x():
        return {"ok": True}

    assert TestClient(built).get("/x").json() == {"ok": True}
    assert built._native_telemetry.enabled() is False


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
            assert re.search(r"^ENV NPM_CONFIG_UPDATE_NOTIFIER=false$", before, re.M), name
