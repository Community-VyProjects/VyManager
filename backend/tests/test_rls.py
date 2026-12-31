"""Row-level-security proof.

Requires DATABASE_URL and the ability to CREATE ROLE (superuser / CREATEROLE);
skips otherwise. Creates the low-privilege runtime role, applies the same
grants the ops step does, and verifies through it:

  - a request sees only its org's rows (app.org_id filter),
  - the operator bypass (app.is_system_admin) sees everything,
  - audit_logs is append-only for the runtime role.

The running app connects as the table owner, which bypasses ENABLEd
(non-FORCEd) RLS, so these policies are inert until the enforcement flip.
"""

import asyncio
import os
from types import SimpleNamespace
from typing import Any, cast

import pytest

from rbac_permissions import FeatureGroup
from site_access import readable_site_instances

requires_db = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="RLS proof needs DATABASE_URL")

RUNTIME = "vym_rls_proof_role"


@requires_db
def test_rls_org_isolation_and_audit_append_only():
    import asyncpg

    async def main():
        owner = await asyncpg.connect(os.environ["DATABASE_URL"])
        created = False
        try:
            try:
                await owner.execute(f"DROP ROLE IF EXISTS {RUNTIME}")
                await owner.execute(
                    f"CREATE ROLE {RUNTIME} NOLOGIN")
                created = True
            except asyncpg.InsufficientPrivilegeError:
                return "skip"

            # The ops-step grants (mirrors the migration's guarded block).
            await owner.execute(f"GRANT USAGE ON SCHEMA public TO {RUNTIME}")
            await owner.execute(
                "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES "
                f"IN SCHEMA public TO {RUNTIME}")
            await owner.execute(
                f'REVOKE UPDATE, DELETE ON "audit_logs" FROM {RUNTIME}')

            # Two orgs with a site + instance each.
            await owner.execute("DELETE FROM sites WHERE id IN ('rlsA','rlsB')")
            await owner.execute(
                "DELETE FROM organizations WHERE id IN ('rlsOA','rlsOB')")
            await owner.execute(
                'INSERT INTO organizations (id,name,"createdAt","updatedAt")'
                " VALUES ('rlsOA','A',NOW(),NOW()),('rlsOB','B',NOW(),NOW())")
            await owner.execute(
                'INSERT INTO sites (id,name,"orgId","createdAt","updatedAt")'
                " VALUES ('rlsA','SA','rlsOA',NOW(),NOW()),"
                "('rlsB','SB','rlsOB',NOW(),NOW())")
            await owner.execute(
                'INSERT INTO instances (id,"siteId",name,host,username,'
                'password,"createdAt","updatedAt") VALUES '
                "('rlsIA','rlsA','r','1.1.1.1','v','p',NOW(),NOW()),"
                "('rlsIB','rlsB','r','2.2.2.2','v','p',NOW(),NOW())")
            await owner.execute(
                "DELETE FROM users WHERE id = 'rlsU'")
            await owner.execute(
                'INSERT INTO users (id,email,name,role,"emailVerified",'
                '"createdAt","updatedAt") VALUES '
                "('rlsU','rls@u.test','U','VIEWER',true,NOW(),NOW())")
            await owner.execute(
                'INSERT INTO user_instance_roles (id,"userId","instanceId",'
                'role,"assignedBy","createdAt","updatedAt") VALUES '
                "('rlsGA','rlsU','rlsIA','OPERATOR','rlsU',NOW(),NOW()),"
                "('rlsGB','rlsU','rlsIB','VIEWER','rlsU',NOW(),NOW())")
            await owner.execute(
                'INSERT INTO user_feature_permissions (id,'
                '"userInstanceRoleId",feature,"canEdit","canView") VALUES '
                "('rlsFA','rlsGA','FIREWALL',true,true),"
                "('rlsFB','rlsGB','NAT',false,true)")

            async def as_runtime(setup_sql, query):
                conn = await asyncpg.connect(os.environ["DATABASE_URL"])
                try:
                    await conn.execute(f"SET ROLE {RUNTIME}")
                    await conn.execute(setup_sql)
                    return await conn.fetch(query)
                finally:
                    await conn.close()

            # app.org_id = rlsOA -> only org A's rows.
            a_sites = await as_runtime(
                "SET app.org_id = 'rlsOA'; SET app.is_system_admin = 'false'",
                "SELECT id FROM sites WHERE id IN ('rlsA','rlsB')")
            assert {r["id"] for r in a_sites} == {"rlsA"}

            a_inst = await as_runtime(
                "SET app.org_id = 'rlsOA'; SET app.is_system_admin = 'false'",
                "SELECT id FROM instances WHERE id IN ('rlsIA','rlsIB')")
            assert {r["id"] for r in a_inst} == {"rlsIA"}

            # Per-user authz tables are org-isolated too.
            a_grants = await as_runtime(
                "SET app.org_id = 'rlsOA'; SET app.is_system_admin = 'false'",
                "SELECT id FROM user_instance_roles WHERE id IN ('rlsGA','rlsGB')")
            assert {r["id"] for r in a_grants} == {"rlsGA"}

            a_perms = await as_runtime(
                "SET app.org_id = 'rlsOA'; SET app.is_system_admin = 'false'",
                "SELECT id FROM user_feature_permissions "
                "WHERE id IN ('rlsFA','rlsFB')")
            assert {r["id"] for r in a_perms} == {"rlsFA"}

            # Operator bypass sees both orgs.
            all_sites = await as_runtime(
                "SET app.org_id = ''; SET app.is_system_admin = 'true'",
                "SELECT id FROM sites WHERE id IN ('rlsA','rlsB')")
            assert {r["id"] for r in all_sites} == {"rlsA", "rlsB"}

            # No org context, not operator -> sees nothing (deny by default).
            none_sites = await as_runtime(
                "SET app.org_id = ''; SET app.is_system_admin = 'false'",
                "SELECT id FROM sites WHERE id IN ('rlsA','rlsB')")
            assert none_sites == []

            # The site a request names is read in its own organization, whatever router the
            # browser is connected to, and only by a member of it.
            await owner.execute(
                'INSERT INTO org_memberships (id,"userId","orgId","orgRole","createdAt","updatedAt")'
                " VALUES ('rlsMB','rlsU','rlsOB','MEMBER',NOW(),NOW())")

            # user_role ADMIN below is what the request began with; the database says VIEWER.
            async def runtime_role(conn):
                await conn.execute(f"SET ROLE {RUNTIME}")

            async with asyncpg.create_pool(
                os.environ["DATABASE_URL"], min_size=1, max_size=1, setup=runtime_role
            ) as pool:
                async def readable(site_id, connected_to):
                    request = SimpleNamespace(
                        app=SimpleNamespace(state=SimpleNamespace(db_pool=pool)),
                        state=SimpleNamespace(user={"id": "rlsU"}, org=connected_to, user_role="ADMIN"),
                    )
                    found = await readable_site_instances(
                        cast(Any, request), site_id, "rlsU", (FeatureGroup.NAT, FeatureGroup.FIREWALL_POLICIES))
                    return [one.row["instance_id"] for one in found]

                for connected_to in (None, {"id": "rlsOA"}, {"id": "rlsOB"}):
                    assert await readable("rlsB", connected_to) == ["rlsIB"]
                    assert await readable("rlsA", connected_to) == []
                    assert await readable("nowhere", connected_to) == []

            # audit_logs append-only for the runtime role.
            conn = await asyncpg.connect(os.environ["DATABASE_URL"])
            try:
                await conn.execute(f"SET ROLE {RUNTIME}")
                with pytest.raises(asyncpg.InsufficientPrivilegeError):
                    await conn.execute("UPDATE audit_logs SET action = 'x'")
                with pytest.raises(asyncpg.InsufficientPrivilegeError):
                    await conn.execute("DELETE FROM audit_logs")
            finally:
                await conn.close()
        finally:
            await owner.execute("DELETE FROM users WHERE id = 'rlsU'")
            await owner.execute("DELETE FROM sites WHERE id IN ('rlsA','rlsB')")
            await owner.execute(
                "DELETE FROM organizations WHERE id IN ('rlsOA','rlsOB')")
            if created:
                # Revoke the role's privileges so it can be dropped.
                await owner.execute(
                    "REVOKE ALL ON ALL TABLES IN SCHEMA public "
                    f"FROM {RUNTIME}")
                await owner.execute(
                    f"REVOKE USAGE ON SCHEMA public FROM {RUNTIME}")
                await owner.execute(f"DROP ROLE IF EXISTS {RUNTIME}")
            await owner.close()
        return "ok"

    if asyncio.run(main()) == "skip":
        pytest.skip("no privilege to CREATE ROLE for the RLS proof")
