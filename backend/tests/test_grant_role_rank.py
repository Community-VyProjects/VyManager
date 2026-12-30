"""One order of the instance roles, wherever several grants reach one place (#2332).

``highest_grant_role`` in ``rbac_permissions`` decides it for the site list, the instance
users list and the SSO merge. EDITOR is the stored old name of OPERATOR and outranks VIEWER.
"""

import asyncio
import os
import re
from datetime import datetime
from itertools import permutations
from pathlib import Path
from types import SimpleNamespace

import pytest

from middleware.session import granted_connection, granted_instance
from rbac_permissions import highest_grant_role
from routers.internal.sso_reconcile import _reconcile_grants, resolve_role_mapping
from routers.session.session import list_user_sites

BACKEND = Path(__file__).resolve().parent.parent

requires_db = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"), reason="the grant lookups need DATABASE_URL")

HIGHEST = [
    (["VIEWER", "EDITOR"], "EDITOR"),
    (["EDITOR", "OPERATOR"], "OPERATOR"),
    (["VIEWER", "OPERATOR"], "OPERATOR"),
    (["VIEWER", "EDITOR", "OPERATOR", "ADMIN"], "ADMIN"),
    (["VIEWER"], "VIEWER"),
]


def _request():
    return SimpleNamespace(state=SimpleNamespace(user={"id": "u_rank"}))


@pytest.mark.parametrize("roles, highest", HIGHEST)
def test_the_highest_role_does_not_depend_on_the_order_of_the_grants(roles, highest):
    assert {highest_grant_role(order) for order in permutations(roles)} == {highest}


class _SiteConn:
    def __init__(self, roles):
        self.roles = roles

    async def fetchval(self, query, *args):
        return "VIEWER"

    async def fetch(self, query, *args):
        now = datetime(2026, 1, 1)
        return [{"id": "s", "name": "Lab", "description": None, "orgId": None, "org_name": None,
                 "createdAt": now, "updatedAt": now, "roles": self.roles}]


@pytest.mark.parametrize("roles, highest", HIGHEST)
def test_the_site_list_shows_the_highest_role(roles, highest):
    for order in permutations(roles):
        (site,) = asyncio.run(list_user_sites(_request(), _SiteConn(list(order))))
        assert site.role == highest


@pytest.mark.parametrize("target", ["instanceId", "siteId"])
@pytest.mark.parametrize("roles, highest", HIGHEST)
def test_the_sso_merge_of_the_rules_of_one_target_keeps_the_highest_role(target, roles, highest):
    for order in permutations(roles):
        rules = [{"claimValue": "ops", "siteRole": None, "instanceId": None, "siteId": None,
                  "instanceRole": role, "featurePermissions": None, target: "t"} for role in order]
        resolved = resolve_role_mapping(True, rules, ["ops"])
        (grant,) = resolved["instanceGrants" if target == "instanceId" else "siteGrants"]
        assert grant["instanceRole"] == highest


class _GrantConn:
    """One instance in one site; keeps the role stored for it."""

    def __init__(self):
        self.stored = []

    async def fetch(self, query, *args):
        if 'SELECT id, "siteId" FROM instances' in query:
            return [{"id": "i", "siteId": "s"}]
        return [{"id": "i"}] if "FROM instances" in query else []

    async def fetchval(self, query, *args):
        assert "INSERT INTO user_instance_roles" in query
        self.stored.append(args)
        return "grant"

    async def execute(self, query, *args):
        assert query.startswith("DELETE FROM")


@pytest.mark.parametrize("site_role, instance_role, highest", [
    ("VIEWER", "EDITOR", "EDITOR"),
    ("EDITOR", "VIEWER", "EDITOR"),
    ("EDITOR", "OPERATOR", "OPERATOR"),
    ("OPERATOR", "EDITOR", "OPERATOR"),
])
def test_the_sso_merge_of_a_site_and_an_instance_grant_stores_the_highest_role(site_role, instance_role, highest):
    conn = _GrantConn()
    asyncio.run(_reconcile_grants(
        conn, "u",
        [{"instanceId": "i", "instanceRole": instance_role, "featurePermissions": []}],
        [{"siteId": "s", "instanceRole": site_role, "featurePermissions": []}],
    ))
    (stored,) = conn.stored
    assert highest in stored


_ROLE = r"['\"](?:OPERATOR|EDITOR)['\"]"
# The forms a second ranking of the instance roles takes: a CASE over their names, an order or a
# MAX of the column (the enum's own order puts EDITOR and OPERATOR elsewhere), a position in a
# list, and a table of numbers.
RANKING = re.compile(
    r"\bWHEN\b[^\n]*" + _ROLE + r"[^\n]*\bTHEN\b"
    r"|\bORDER\s+BY\s+\(?(?:uir\.)?role\b"
    r"|\bMAX\(\s*(?:uir\.)?role\b"
    r"|\barray_position\([^)]*" + _ROLE +
    r"|" + _ROLE + r"\s*:\s*\d",
    re.IGNORECASE,
)


@pytest.mark.parametrize("source", [
    "CASE uir.role WHEN 'ADMIN' THEN 3 WHEN 'OPERATOR' THEN 2 END",
    "CASE WHEN uir.role = 'OPERATOR' THEN 2 END",
    "ORDER BY uir.role DESC",
    "MAX(uir.role)",
    "array_position(ARRAY['VIEWER', 'EDITOR'], uir.role::text)",
    'RANK = {"ADMIN": 3, "OPERATOR": 2}',
])
def test_the_scan_knows_the_forms_of_a_ranking(source):
    assert RANKING.search(source)


def test_only_the_shared_table_ranks_the_roles():
    ranked = [
        str(path.relative_to(BACKEND)) for path in BACKEND.rglob("*.py")
        if "tests" not in path.relative_to(BACKEND).parts and RANKING.search(path.read_text())
    ]
    assert ranked == ["rbac_permissions.py"]


async def _clear(conn):
    await conn.execute("DELETE FROM users WHERE id = 'u_rank'")
    await conn.execute("DELETE FROM sites WHERE id = 's_rank'")
    await conn.execute("DELETE FROM organizations WHERE id = 'o_rank'")


@requires_db
@pytest.mark.parametrize("on_instance, on_site, shown", [
    ("VIEWER", "EDITOR", "EDITOR"),
    ("EDITOR", "VIEWER", "EDITOR"),
    ("OPERATOR", "EDITOR", "OPERATOR"),
    (None, "VIEWER", "VIEWER"),
    (None, None, None),
])
def test_the_stored_grants_give_the_site_role_and_one_instance_row(on_instance, on_site, shown):
    import asyncpg

    async def run():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            await _clear(conn)
            await conn.execute(
                'INSERT INTO organizations (id, name, "createdAt", "updatedAt")'
                " VALUES ('o_rank', 'Rank', NOW(), NOW())")
            await conn.execute(
                'INSERT INTO users (id, email, name, role, "emailVerified", "createdAt", "updatedAt")'
                " VALUES ('u_rank', 'rank@t.test', 'Rank', 'VIEWER', true, NOW(), NOW())")
            await conn.execute(
                'INSERT INTO sites (id, name, "orgId", "createdAt", "updatedAt")'
                " VALUES ('s_rank', 'Rank', 'o_rank', NOW(), NOW())")
            await conn.execute(
                'INSERT INTO instances (id, "siteId", name, host, username, password, "createdAt", "updatedAt")'
                " VALUES ('i_rank', 's_rank', 'r', '1.1.1.1', 'v', 'p', NOW(), NOW()),"
                " ('i_rank2', 's_rank', 'r2', '1.1.1.2', 'v', 'p', NOW(), NOW())")
            for ident, column, target, role in (
                ("g_rank1", "instanceId", "i_rank", on_instance), ("g_rank2", "siteId", "s_rank", on_site),
            ):
                if role:
                    await conn.execute(
                        f'INSERT INTO user_instance_roles (id, "userId", "{column}", role, "createdAt", "updatedAt",'
                        ' "assignedBy") VALUES ($1, \'u_rank\', $2, $3, NOW(), NOW(), \'u_rank\')',
                        ident, target, role)
            await conn.execute(
                'INSERT INTO active_sessions (id, "userId", "instanceId", "sessionToken", "connectedAt", "lastActivityAt")'
                " VALUES ('a_rank', 'u_rank', 'i_rank', 'login', NOW(), NOW())")
            return (
                [site.role for site in await list_user_sites(_request(), conn)],
                await granted_instance(conn, "u_rank", "VIEWER", "i_rank"),
                await granted_connection(conn, "u_rank", "VIEWER"),
            )
        finally:
            await _clear(conn)
            await conn.close()

    roles, instance, connection = asyncio.run(run())
    assert roles == ([shown] if shown else [])
    for row in (instance, connection):
        assert (row and row["instance_id"]) == ("i_rank" if shown else None)
