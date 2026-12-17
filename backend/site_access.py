"""
Which instances of a site a user may see, for the site-level fan-out endpoints.

Shared by the site updates rollup and the site dashboard stream so the two
cannot drift apart on authorization. A site ADMIN (or, under org enforcement,
an org ADMIN/OWNER of the site's organization) sees every instance in the
site. Everyone else sees only instances they hold a role on, directly or via
the site, and the caller then checks the feature grant it needs per instance.
A foreign or unknown ``site_id`` yields no rows, never an error.
"""

from typing import List, Tuple

import asyncpg

from org_scope import org_enforcement_enabled

# Every column the fan-out endpoints need to build a transient VyOS service.
_COLUMNS = (
    'i.id, i.name, i.host, i.port, i."apiKey", i.protocol, i."verifySsl", '
    'i."vyosVersion", i."isActive", i.timeout'
)


async def site_instances_for_user(
    conn: asyncpg.Connection, site_id: str, user_id: str
) -> Tuple[List[asyncpg.Record], bool]:
    """Return ``(instances, sees_all)`` for this user in this site.

    ``sees_all`` is True for a site ADMIN or org ADMIN/OWNER. Those users see
    every instance with every feature, so callers skip per-instance feature
    checks for them, as the permission layer does.
    """
    user_site_role = await conn.fetchval("SELECT role FROM users WHERE id = $1", user_id)
    org_admin = org_enforcement_enabled() and await conn.fetchval(
        """
        SELECT 1 FROM sites s
        JOIN org_memberships m ON m."orgId" = s."orgId"
        WHERE s.id = $1 AND m."userId" = $2
              AND m."orgRole" IN ('ADMIN', 'OWNER')
        """,
        site_id,
        user_id,
    )
    if user_site_role == "ADMIN" or org_admin:
        rows = await conn.fetch(
            f'SELECT {_COLUMNS} FROM instances i WHERE i."siteId" = $1 ORDER BY i.name',
            site_id,
        )
        return list(rows), True

    rows = await conn.fetch(
        f"""
        SELECT DISTINCT {_COLUMNS}
        FROM instances i
        JOIN user_instance_roles uir
            ON (uir."instanceId" = i.id OR uir."siteId" = i."siteId")
            AND uir."userId" = $2
        WHERE i."siteId" = $1
        ORDER BY i.name
        """,
        site_id,
        user_id,
    )
    return list(rows), False
