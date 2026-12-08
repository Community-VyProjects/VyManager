"""Stub-service TestClient for the system router, shared by the system router tests."""

from types import SimpleNamespace
from typing import Any, Dict, List, Optional

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROUTER = "routers.system.system"


class SystemService:
    """A device that records each committed batch; ``status``/``error`` shape the commit reply."""

    def __init__(self, version: str = "1.5", status: int = 200, error: Optional[str] = None, config=None):
        self.version = version
        self.status = status
        self.error = error
        self.config: Dict[str, Any] = config or {}
        self.batches: List[List[Dict[str, Any]]] = []

    def get_version(self):
        return self.version

    def get_full_config(self, refresh=False):
        return self.config

    def execute_batch(self, batch):
        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")
        self.batches.append(batch.get_operations())
        return SimpleNamespace(status=self.status, result="", error=self.error)


def system_client(monkeypatch, service, *, read=None, write=None, session=None):
    """App with the system router; permissions allowed unless given, both service lookups return ``service``."""

    async def allow(*_args, **_kwargs):
        return None

    lookup = session or (lambda _req: service)
    monkeypatch.setattr(f"{ROUTER}.require_read_permission", read or allow)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", write or allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lookup)
    monkeypatch.setattr(f"{ROUTER}.get_live_vyos_service", lookup)

    from routers.system.system import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app)
