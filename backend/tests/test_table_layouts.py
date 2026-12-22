"""Column layout HTTP behavior that does not need a database.

Merge, delete, and user isolation run against Postgres in
test_table_layouts_db.py. This file does not reimplement that SQL.
"""

from fastapi import FastAPI
from fastapi.testclient import TestClient

import routers.table_layouts as table_layouts

POLICIES = {
    "visible": ["action", "protocol"],
    "order": ["action", "protocol", "log"],
}


class _Conn:
    def __init__(self, fail=False, row=None):
        self.fail = fail
        self.row = row
        self.calls = 0

    async def fetchrow(self, sql, *args):
        self.calls += 1
        if self.fail:
            raise RuntimeError("database unavailable")
        return self.row


def _build(user_id, conn=None, scopes=None):
    conn = conn or _Conn()

    async def _override():
        yield conn

    app = FastAPI()
    app.dependency_overrides[table_layouts.org_conn_self] = _override

    @app.middleware("http")
    async def _inject_state(request, call_next):
        if user_id is not None:
            request.state.user = {"id": user_id, "email": f"{user_id}@example.com"}
        else:
            request.state.user = None
        if scopes is not None:
            request.state.api_token_scopes = scopes
        return await call_next(request)

    app.include_router(table_layouts.router)
    return TestClient(app), conn


def test_get_without_a_user_is_401():
    client, conn = _build(None)
    resp = client.get("/user/table-layouts")
    assert resp.status_code == 401
    assert resp.json()["detail"] == "Not authenticated"
    assert conn.calls == 0


def test_read_for_a_different_user_is_403():
    client, conn = _build("alice")
    resp = client.get("/user/table-layouts?asUser=bob")
    assert resp.status_code == 403
    assert resp.json()["detail"] == "Signed-in user changed"
    assert conn.calls == 0


def test_missing_row_is_empty_not_an_error():
    client, _conn = _build("u1")
    resp = client.get("/user/table-layouts")
    assert resp.status_code == 200
    assert resp.json()["layouts"] == {}
    assert resp.json()["exists"] is False
    assert resp.json()["userId"] == "u1"


def test_body_cannot_name_the_owner():
    client, conn = _build("alice")
    resp = client.put(
        "/user/table-layouts/firewall-policies-columns",
        json={**POLICIES, "userId": "bob"},
    )
    assert resp.status_code == 422
    assert conn.calls == 0


def test_unknown_key_is_422():
    client, conn = _build("alice")
    resp = client.put("/user/table-layouts/not-a-table", json=POLICIES)
    assert resp.status_code == 422
    assert conn.calls == 0


def test_write_for_a_different_user_is_403():
    client, conn = _build("alice")
    saved = client.put(
        "/user/table-layouts/firewall-policies-columns?asUser=bob",
        json=POLICIES,
    )
    assert saved.status_code == 403
    assert conn.calls == 0
    deleted = client.delete("/user/table-layouts/firewall-policies-columns?asUser=bob")
    assert deleted.status_code == 403
    assert conn.calls == 0


def test_stale_save_does_not_write():
    from datetime import datetime

    conn = _Conn(row={
        "layouts": {"firewall-policies-columns": {**POLICIES, "updatedAt": "t1"}},
        "updatedAt": datetime(2026, 1, 1),
    })
    client, conn = _build("alice", conn=conn)
    resp = client.put("/user/table-layouts/firewall-policies-columns", json=POLICIES)
    assert resp.status_code == 409
    assert resp.json()["detail"]["layouts"]["firewall-policies-columns"]["visible"] == ["action", "protocol"]
    assert conn.calls == 1
    client, conn = _build("alice")
    bad_key = client.put("/user/table-layouts/Firewall_Policies", json=POLICIES)
    assert bad_key.status_code == 422
    incoherent = client.put(
        "/user/table-layouts/firewall-policies-columns",
        json={"visible": ["missing"], "order": ["action"]},
    )
    assert incoherent.status_code == 422
    assert conn.calls == 0


class _Script:
    def __init__(self, rows):
        self.rows = list(rows)
        self.calls = 0
        self.sql = []

    async def fetchrow(self, sql, *args):
        self.calls += 1
        self.sql.append(sql)
        if not self.rows:
            return None
        return self.rows.pop(0)


def test_insert_race_on_a_different_table_merges_instead_of_409():
    bridge = {
        "layouts": {
            "firewall-bridge-columns": {
                "visible": ["action"],
                "order": ["action"],
                "updatedAt": "t1",
            }
        },
        "updatedAt": None,
    }
    merged = {
        "layouts": {
            "firewall-bridge-columns": bridge["layouts"]["firewall-bridge-columns"],
            "firewall-policies-columns": {**POLICIES, "updatedAt": "t2"},
        },
        "updatedAt": None,
    }
    conn = _Script([None, None, bridge, merged])
    client, conn = _build("alice", conn=conn)
    resp = client.put("/user/table-layouts/firewall-policies-columns", json=POLICIES)
    assert resp.status_code == 200, resp.text
    assert "firewall-policies-columns" in resp.json()["layouts"]
    assert any("NOT (layouts ?" in sql for sql in conn.sql)


def test_read_only_token_cannot_write_or_delete():
    client, conn = _build("alice", scopes=["read"])
    saved = client.put("/user/table-layouts/firewall-policies-columns", json=POLICIES)
    assert saved.status_code == 403
    assert "read-only" in saved.json()["detail"]
    deleted = client.delete("/user/table-layouts/firewall-policies-columns")
    assert deleted.status_code == 403
    assert conn.calls == 0


def test_read_only_token_can_read():
    client, _conn = _build("alice", scopes=["read"])
    resp = client.get("/user/table-layouts")
    assert resp.status_code == 200
    assert resp.json()["exists"] is False


def test_database_error_is_500_without_the_exception_text():
    client, _conn = _build("alice", conn=_Conn(fail=True))
    resp = client.get("/user/table-layouts")
    assert resp.status_code == 500
    assert resp.json() == {"detail": "Unable to read table layouts"}
    saved = client.put("/user/table-layouts/firewall-policies-columns", json=POLICIES)
    assert saved.status_code == 500
    assert saved.json() == {"detail": "Unable to save table layout"}


def test_malformed_stored_key_is_omitted():
    conn = _Conn(row={
        "layouts": {
            "firewall-policies-columns": POLICIES,
            "not a key": {"visible": ["action"], "order": ["action"]},
            "firewall-bridge-columns": {"visible": "nope", "order": []},
        },
        "updatedAt": None,
    })
    client, _conn = _build("alice", conn=conn)
    resp = client.get("/user/table-layouts")
    assert resp.status_code == 200
    assert list(resp.json()["layouts"]) == ["firewall-policies-columns"]


def test_malformed_stored_key_can_be_replaced_and_deleted():
    broken = {
        "layouts": {
            "firewall-policies-columns": {"visible": "nope", "order": [], "updatedAt": "t-bad"},
        },
        "updatedAt": None,
    }
    replaced = {
        "layouts": {"firewall-policies-columns": {**POLICIES, "updatedAt": "t2"}},
        "updatedAt": None,
    }
    conn = _Script([broken, replaced])
    client, conn = _build("alice", conn=conn)
    saved = client.put("/user/table-layouts/firewall-policies-columns", json=POLICIES)
    assert saved.status_code == 200, saved.text
    assert any("layouts->$2 = $4::jsonb" in sql for sql in conn.sql)

    cleared = {"layouts": {}, "updatedAt": None}
    conn = _Script([broken, cleared])
    client, conn = _build("alice", conn=conn)
    deleted = client.delete("/user/table-layouts/firewall-policies-columns")
    assert deleted.status_code == 200, deleted.text
    assert any("layouts - $2" in sql for sql in conn.sql)


def test_backup_keeps_host_key_pins_with_instances():
    from routers.session.session import BACKUP_EXCLUDED_TABLES, BACKUP_TABLES

    assert "ssh_host_keys" in BACKUP_TABLES
    assert "ssh_host_keys" not in BACKUP_EXCLUDED_TABLES
    assert BACKUP_TABLES.index("ssh_host_keys") > BACKUP_TABLES.index("instances")


def test_replace_restore_reinserts_pins_after_instance_cascade():
    """A replace restore deletes instances, which cascades the pins.

    The backup must insert the pins again after the instances exist.
    """
    import asyncio
    from types import SimpleNamespace
    from typing import cast

    import asyncpg
    from fastapi import Request, UploadFile
    from backup_crypto import encrypt_backup
    from routers.session.session import restore_backup

    payload = {
        "format_version": 1,
        "tables": {
            "users": [{"id": "admin", "email": "a@example.com", "role": "ADMIN"}],
            "sites": [{"id": "site-1", "name": "lab", "orgId": "default"}],
            "instances": [{
                "id": "inst-1",
                "siteId": "site-1",
                "name": "lab",
                "host": "10.0.0.1",
            }],
            "ssh_host_keys": [{
                "instanceId": "inst-1",
                "host": "10.0.0.1",
                "port": 22,
                "hostKey": "ssh-ed25519 AAAA",
            }],
        },
    }
    blob = encrypt_backup(payload, "pw")

    class _Upload:
        async def read(self):
            return blob

    class _Conn:
        def __init__(self):
            self.sites = set()
            self.instances = {"old"}
            self.pins = {("old", "9.9.9.9", 22): "stale"}
            self.cascaded = False
            self.pin_after_cascade = False

        def transaction(self):
            conn = self

            class _Tx:
                async def __aenter__(self):
                    return conn

                async def __aexit__(self, *args):
                    return False

            return _Tx()

        async def fetchval(self, query, *args):
            if "SELECT role" in query:
                return "ADMIN"
            if "COUNT" in query:
                return 1
            if "INSERT INTO" in query:
                self._insert(query, args)
                return True
            return None

        async def fetch(self, query, *args):
            if query == 'SELECT id FROM "instances"':
                return [{"id": instance_id} for instance_id in sorted(self.instances)]
            columns = {
                "users": [("id", "text"), ("email", "text"), ("role", "text")],
                "sites": [("id", "text"), ("name", "text"), ("orgId", "text")],
                "instances": [
                    ("id", "text"), ("siteId", "text"), ("name", "text"), ("host", "text"),
                ],
                "ssh_host_keys": [
                    ("instanceId", "text"), ("host", "text"),
                    ("port", "int4"), ("hostKey", "text"),
                ],
            }
            table = args[0] if args else ""
            return [
                {"column_name": name, "udt_name": udt}
                for name, udt in columns.get(table, [("id", "text")])
            ]

        async def execute(self, query, *args):
            if 'DELETE FROM "instances"' in query:
                self.instances.clear()
                self.pins.clear()
                self.cascaded = True
            elif 'DELETE FROM "ssh_host_keys"' in query:
                self.pins.clear()
            elif 'DELETE FROM "sites"' in query:
                self.sites.clear()

        def _insert(self, query, args):
            if 'INSERT INTO "sites"' in query:
                self.sites.add(args[0])
            elif 'INSERT INTO "instances"' in query:
                if args[1] not in self.sites:
                    raise RuntimeError("instance inserted before its site")
                self.instances.add(args[0])
            elif 'INSERT INTO "ssh_host_keys"' in query:
                if args[0] not in self.instances:
                    raise RuntimeError("pin inserted before its instance")
                self.pins[(args[0], args[1], int(args[2]))] = args[3]
                self.pin_after_cascade = self.cascaded

    conn = _Conn()
    request = SimpleNamespace(state=SimpleNamespace(user={"id": "admin"}))
    result = asyncio.run(restore_backup(
        cast(Request, request),
        file=cast(UploadFile, _Upload()),
        passphrase="pw",
        mode="replace",
        confirm="replace",
        conn=cast(asyncpg.Connection, conn),
    ))
    assert result.success is True
    # The pinned API certificates are read again once the restore is committed, and a backup
    # from before they were kept says that every router is pinned anew.
    from utils import api_cert

    assert request.state.after_commit.count(api_cert.reload) == 1
    assert result.data is not None
    assert any("holds no pinned API certificates" in warning for warning in result.data["warnings"])
    assert conn.cascaded is True
    assert conn.pin_after_cascade is True
    assert ("old", "9.9.9.9", 22) not in conn.pins
    assert conn.pins[("inst-1", "10.0.0.1", 22)] == "ssh-ed25519 AAAA"


def test_merge_restore_upserts_pins_on_the_composite_key():
    """Merge restore must conflict on the pin key, not a missing id column."""
    import asyncio
    from types import SimpleNamespace
    from typing import cast

    import asyncpg
    from fastapi import Request, UploadFile
    from backup_crypto import encrypt_backup
    from routers.session.session import restore_backup

    payload = {
        "format_version": 1,
        "tables": {
            "users": [{"id": "admin", "email": "a@example.com", "role": "ADMIN"}],
            "sites": [{"id": "site-1", "name": "lab", "orgId": "default"}],
            "instances": [{
                "id": "inst-1",
                "siteId": "site-1",
                "name": "lab",
                "host": "10.0.0.1",
            }],
            "ssh_host_keys": [{
                "instanceId": "inst-1",
                "host": "10.0.0.1",
                "port": 22,
                "hostKey": "ssh-ed25519 BBBB",
            }],
        },
    }
    blob = encrypt_backup(payload, "pw")

    class _Upload:
        async def read(self):
            return blob

    class _Conn:
        def __init__(self):
            self.sites = {"site-1"}
            self.instances = {"inst-1"}
            self.pins = {("inst-1", "10.0.0.1", 22): "old-key"}
            self.host_key_sql = ""

        def transaction(self):
            conn = self

            class _Tx:
                async def __aenter__(self):
                    return conn

                async def __aexit__(self, *args):
                    return False

            return _Tx()

        async def fetchval(self, query, *args):
            if "SELECT role" in query:
                return "ADMIN"
            if "COUNT" in query:
                return 1
            if "INSERT INTO" in query:
                updated = self._insert(query, args)
                return not updated
            return None

        async def fetch(self, query, *args):
            columns = {
                "users": [("id", "text"), ("email", "text"), ("role", "text")],
                "sites": [("id", "text"), ("name", "text"), ("orgId", "text")],
                "instances": [
                    ("id", "text"), ("siteId", "text"), ("name", "text"), ("host", "text"),
                ],
                "ssh_host_keys": [
                    ("instanceId", "text"), ("host", "text"),
                    ("port", "int4"), ("hostKey", "text"),
                ],
            }
            table = args[0] if args else ""
            return [
                {"column_name": name, "udt_name": udt}
                for name, udt in columns.get(table, [("id", "text")])
            ]

        async def execute(self, query, *args):
            return None

        def _insert(self, query, args):
            if 'INSERT INTO "ssh_host_keys"' in query:
                self.host_key_sql = query
                if 'ON CONFLICT ("instanceId", "host", "port")' not in query:
                    raise RuntimeError("ssh_host_keys merge did not use the composite key")
                if 'ON CONFLICT ("id")' in query or "ON CONFLICT (id)" in query:
                    raise RuntimeError("ssh_host_keys merge used id")
                self.pins[(args[0], args[1], int(args[2]))] = args[3]
                return True
            return False

    conn = _Conn()
    request = SimpleNamespace(state=SimpleNamespace(user={"id": "admin"}))
    result = asyncio.run(restore_backup(
        cast(Request, request),
        file=cast(UploadFile, _Upload()),
        passphrase="pw",
        mode="merge",
        confirm="merge",
        conn=cast(asyncpg.Connection, conn),
    ))
    assert result.success is True
    restored = result.data
    assert restored is not None
    from utils import api_cert

    assert request.state.after_commit.count(api_cert.reload) == 1
    # A merge deletes no pin, so it has nothing to say about a backup without them.
    assert not any("pinned API certificates" in warning for warning in restored["warnings"])
    assert restored["updated"]["ssh_host_keys"] == 1
    assert conn.pins[("inst-1", "10.0.0.1", 22)] == "ssh-ed25519 BBBB"
    assert 'ON CONFLICT ("id")' not in conn.host_key_sql


def test_host_key_merge_conflicts_on_the_composite_key():
    from routers.session.session import _build_insert

    sql = _build_insert(
        "ssh_host_keys",
        ["instanceId", "host", "port", "hostKey"],
        {"instanceId": "text", "host": "text", "port": "int4", "hostKey": "text"},
        merge=True,
        conflict=["instanceId", "host", "port"],
    )
    assert 'ON CONFLICT ("instanceId", "host", "port")' in sql
    assert "ON CONFLICT (id)" not in sql


def test_backup_keeps_api_certificate_pins_with_instances():
    from routers.session.session import BACKUP_CONFLICT_KEYS, BACKUP_EXCLUDED_TABLES, BACKUP_TABLES, _build_insert

    assert "api_certificate_pins" in BACKUP_TABLES
    assert "api_certificate_pins" not in BACKUP_EXCLUDED_TABLES
    assert BACKUP_TABLES.index("api_certificate_pins") > BACKUP_TABLES.index("instances")
    sql = _build_insert(
        "api_certificate_pins",
        ["instanceId", "host", "port", "fingerprint"],
        {"instanceId": "text", "host": "text", "port": "int4", "fingerprint": "text"},
        merge=True,
        conflict=BACKUP_CONFLICT_KEYS["api_certificate_pins"],
    )
    assert 'ON CONFLICT ("instanceId", "host", "port")' in sql


def test_a_replace_restore_with_pinned_certificates_has_no_pin_warning():
    """Only a backup without the table (made before the pins were kept) gets the warning."""
    import asyncio
    from types import SimpleNamespace
    from typing import Any, cast

    import asyncpg
    from fastapi import Request, UploadFile
    from backup_crypto import encrypt_backup
    from routers.session.session import restore_backup

    blob = encrypt_backup({
        "format_version": 1,
        "tables": {
            "users": [{"id": "admin", "email": "a@example.com", "role": "ADMIN"}],
            "sites": [{"id": "site-1", "name": "lab", "orgId": "default"}],
            "instances": [{"id": "inst-1", "siteId": "site-1", "name": "lab", "host": "10.0.0.1"}],
            "api_certificate_pins": [
                {"instanceId": "inst-1", "host": "10.0.0.1", "port": 443, "fingerprint": "AA:BB"},
            ],
        },
    }, "pw")

    class _Upload:
        async def read(self):
            return blob

    class _Conn:
        def __init__(self):
            self.pins: list = []

        def transaction(self):
            conn = self

            class _Tx:
                async def __aenter__(self):
                    return conn

                async def __aexit__(self, *args):
                    return False

            return _Tx()

        async def fetchval(self, query, *args):
            if "SELECT role" in query:
                return "ADMIN"
            if "COUNT" in query:
                return 1
            if 'INSERT INTO "api_certificate_pins"' in query:
                self.pins.append(args)
            return True

        async def fetch(self, query, *args):
            if query == 'SELECT id FROM "instances"':
                return []
            columns = {
                "api_certificate_pins": [
                    ("instanceId", "text"), ("host", "text"), ("port", "int4"), ("fingerprint", "text"),
                ],
            }
            table = args[0] if args else ""
            return [
                {"column_name": name, "udt_name": udt}
                for name, udt in columns.get(table, [("id", "text")])
            ]

        async def execute(self, query, *args):
            return None

    conn = _Conn()
    request = SimpleNamespace(state=SimpleNamespace(user={"id": "admin"}))
    result = asyncio.run(restore_backup(
        cast(Request, request),
        file=cast(UploadFile, _Upload()),
        passphrase="pw",
        mode="replace",
        confirm="replace",
        conn=cast(asyncpg.Connection, cast(Any, conn)),
    ))
    assert result.data is not None
    assert not any("pinned API certificates" in warning for warning in result.data["warnings"])
    assert [tuple(str(value) for value in pin) for pin in conn.pins] == [("inst-1", "10.0.0.1", "443", "AA:BB")]


def test_backup_lists_layouts_after_users():
    from routers.session.session import BACKUP_TABLES

    assert "user_table_layouts" in BACKUP_TABLES
    assert BACKUP_TABLES.index("user_table_layouts") > BACKUP_TABLES.index("users")
