"""A cleared description or SSH username is written as NULL (#2141).

The site and instance dialogs send ``null`` for a field the user emptied. The
update handlers used to write a field only when it ``is not None``, so the
cleared value was dropped, the save reported success and the old text stayed.
They now tell "not sent" from "sent as null" by ``model_fields_set``.
"""

import asyncio
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import Request

from routers.session import session as session_router

NOT_SET = "not set"

INSTANCE_ROW = {
    "id": "inst-1",
    "siteId": "site-1",
    "name": "edge",
    "description": "old text",
    "host": "192.0.2.1",
    "port": 443,
    "protocol": "https",
    "verifySsl": False,
    "vyosVersion": "1.5",
    "isActive": True,
    "sshPort": 22,
    "sshUsername": "monitor",
    "sshKeyConfigured": False,
    "commitConfirmEnabled": False,
    "commitConfirmMinutes": 5,
    "timeout": 10,
    "createdAt": "2026-01-01T00:00:00Z",
    "updatedAt": "2026-01-01T00:00:00Z",
}

SITE_ROW = {
    "id": "site-1",
    "name": "HQ",
    "description": "old text",
    "createdAt": "2026-01-01T00:00:00Z",
    "updatedAt": "2026-01-01T00:00:00Z",
}


class _Conn:
    """Answers the handlers' lookups and records each UPDATE with its parameters."""

    def __init__(self, row: dict):
        self.row = row
        self.updates: list[tuple[str, tuple]] = []

    async def fetchval(self, query, *args):
        if query.lstrip().startswith("UPDATE"):
            self.updates.append((query, args))
            return self.row["id"]
        return "org-1" if '"orgId"' in query else "ADMIN"

    async def fetchrow(self, query, *args):
        if "org_id" in query:
            return {**self.row, "org_id": "org-1"}
        if query.lstrip().startswith("UPDATE"):
            self.updates.append((query, args))
        elif '"sshUsername"' not in query:
            # The columns a SELECT does not name are not in its row.
            return {column: value for column, value in self.row.items() if column != "sshUsername"}
        return self.row

    def written(self, column: str) -> object:
        """The value the one UPDATE binds to ``column``, or NOT_SET when it leaves the column alone."""
        assert len(self.updates) <= 1
        for query, args in self.updates:
            set_clause = query.split("SET", 1)[1].split("WHERE", 1)[0]
            for clause in set_clause.split(","):
                name, _, placeholder = clause.partition("=")
                if name.strip().strip('"') == column and "$" in placeholder:
                    return args[int(placeholder.split("$", 1)[1].split()[0]) - 1]
        return NOT_SET


@pytest.fixture(autouse=True)
def _session_stubs(monkeypatch):
    async def _same_org(request, conn, org_id):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", _same_org)

    async def _no_pin_change(*args, **kwargs):
        return None

    monkeypatch.setattr(session_router, "forget_replaced_router_pin", _no_pin_change)


def _request() -> Request:
    return cast(Request, SimpleNamespace(state=SimpleNamespace(user={"id": "user-1"})))


def _update_instance(row: dict = INSTANCE_ROW, /, **fields) -> _Conn:
    conn = _Conn(row)
    body = session_router.InstanceUpdateRequest(**fields)
    asyncio.run(session_router.update_instance(_request(), "inst-1", body, cast(Any, conn)))
    return conn


def _update_site(**fields) -> _Conn:
    conn = _Conn(SITE_ROW)
    body = session_router.SiteUpdateRequest(**fields)
    asyncio.run(session_router.update_site(_request(), "site-1", body, cast(Any, conn)))
    return conn


@pytest.mark.parametrize(
    ("field", "column"),
    [("description", "description"), ("ssh_username", "sshUsername")],
)
def test_instance_field_sent_as_null_is_cleared(field, column):
    assert _update_instance(**{field: None}).written(column) is None


@pytest.mark.parametrize(
    ("field", "column"),
    [("description", "description"), ("ssh_username", "sshUsername")],
)
def test_instance_field_sent_with_text_is_written(field, column):
    assert _update_instance(**{field: "new text"}).written(column) == "new text"


@pytest.mark.parametrize("column", ["description", "sshUsername"])
def test_instance_field_not_sent_is_left_alone(column):
    conn = _update_instance(name="edge-renamed")
    assert conn.written("name") == "edge-renamed"
    assert conn.written(column) == NOT_SET


@pytest.mark.parametrize("stored, sent, reset", [
    ("vymanager", None, True), ("vymanager", "ops", True), (None, "ops", True),
    ("ops", "ops", False), (None, None, False), (None, "", False), ("", None, False),
    (None, "vyos", False), ("vyos", None, False), ("vyos", "", False),  # no name logs in as vyos
])
def test_a_key_is_not_known_to_work_for_another_ssh_user(stored, sent, reset):
    conn = _update_instance({**INSTANCE_ROW, "sshUsername": stored, "sshKeyConfigured": True}, ssh_username=sent)

    assert conn.written("sshKeyConfigured") == (False if reset else NOT_SET)
    assert conn.written("sshUsername") == (sent if (sent or "") != (stored or "") else NOT_SET)
    # The keypair stays: it can be installed for the new user.
    assert conn.written("sshPublicKey") == NOT_SET


def test_instance_update_with_nothing_sent_writes_nothing():
    assert _update_instance().updates == []


def test_site_description_sent_as_null_is_cleared():
    assert _update_site(description=None).written("description") is None


def test_site_description_sent_with_text_is_written():
    assert _update_site(description="new text").written("description") == "new text"


def test_site_description_not_sent_is_left_alone():
    conn = _update_site(name="HQ-renamed")
    assert conn.written("name") == "HQ-renamed"
    assert conn.written("description") == NOT_SET


def test_site_update_with_nothing_sent_writes_nothing():
    assert _update_site().updates == []


def test_null_still_means_not_sent_for_the_fields_that_cannot_be_cleared():
    """Only the two nullable text columns read ``model_fields_set``; a null name or host is ignored as before."""
    conn = _update_instance(name=None, host=None, ssh_port=None, description=None)
    assert conn.written("description") is None
    for column in ("name", "host", "sshPort"):
        assert conn.written(column) == NOT_SET
