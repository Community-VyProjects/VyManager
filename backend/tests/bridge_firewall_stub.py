"""Stub VyOS service and app for the bridge firewall router tests."""

import threading
from types import SimpleNamespace
from typing import Any, Dict, Optional

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

ROUTER = "routers.firewall.bridge"
BASE = "/vyos/firewall/bridge"
RULE = ["firewall", "bridge", "forward", "filter", "rule", "10"]


class Service:
    """Records committed batches and the threads device I/O ran on."""

    def __init__(self, version: str = "1.5", status: int = 200, error: Optional[str] = None,
                 config: Optional[Dict[str, Any]] = None):
        self.version = version
        self.status = status
        self.error = error
        self.config = config or {}
        self.executed: list = []
        self.device_threads: list = []

    def get_version(self):
        return self.version

    def get_full_config(self, refresh=False):
        self.device_threads.append(threading.current_thread())
        return self.config

    def execute_batch(self, batch):
        self.device_threads.append(threading.current_thread())
        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")
        self.executed.append(batch.get_operations())
        return SimpleNamespace(status=self.status, result="", error=self.error)


def client_for(monkeypatch, service: Service):
    """TestClient on the bridge router; returns (client, loop_threads)."""

    async def allow(*_args, **_kwargs):
        return None

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: service)

    from routers.firewall.bridge import router

    loop_threads: set = set()
    app = FastAPI()

    @app.middleware("http")
    async def record_loop_thread(request: Request, call_next):
        loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(router)
    return TestClient(app), loop_threads


def batch(client, operations, chain="forward", **extra):
    body = {"chain": chain, "operations": operations}
    body.update(extra)
    return client.post(f"{BASE}/batch", json=body)
