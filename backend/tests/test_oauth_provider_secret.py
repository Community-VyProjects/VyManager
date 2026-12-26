"""The stored OAuth client secret never leaves the backend."""

import asyncio
from collections import defaultdict

import pytest

from routers.oauth_config import oauth_config


class _Conn:
    row = defaultdict(lambda: None, providerId="corp", clientId="client-1", clientSecret="stored-secret")

    async def fetchrow(self, *args):
        return self.row

    async def fetch(self, *args):
        return [self.row]


@pytest.mark.parametrize("read", [
    lambda: oauth_config.list_providers(None, _Conn()),
    lambda: oauth_config.get_provider("corp", None, _Conn()),
])
def test_a_provider_read_leaves_the_client_secret_out(monkeypatch, read):
    async def allowed(request):
        return None

    monkeypatch.setattr(oauth_config, "require_super_admin", allowed)
    answer = str(asyncio.run(read()))
    assert "client-1" in answer
    assert "clientSecret" not in answer and "stored-secret" not in answer
