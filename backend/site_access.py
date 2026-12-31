"""
Which instances of a site a user may see, and what of them, for the site-level fan-out endpoints.

Shared by the site updates rollup and the site overview stream, so the two
cannot drift apart on authorization. A site ADMIN (or, under org enforcement,
an org ADMIN/OWNER of the site's organization) sees every instance of the site
with every feature. Everyone else sees the instances they hold a role on,
directly or through the site, and of those only the ones whose grants let them
read a feature the endpoint shows. An API token limited to sites or instances
gets those of them only. A foreign or unknown ``site_id`` yields no instance,
never an error.
"""

from typing import Any, Collection, FrozenSet, List, Mapping, NamedTuple

import asyncpg
from fastapi import Request

from middleware.session import SERVICE_SELECT, token_allows_instance
from org_scope import org_enforcement_enabled, site_conn
from rbac_permissions import FeatureGroup, PermissionLevel, get_user_permissions


class SiteInstance(NamedTuple):
    """A row that holds ``SERVICE_SELECT`` and ``org_id``, with the asked features the user may read of it."""

    row: Mapping[str, Any]
    features: FrozenSet[FeatureGroup]


async def readable_site_instances(
    request: Request, site_id: str, user_id: str, features: Collection[FeatureGroup]
) -> List[SiteInstance]:
    """The site's instances of which this user may read at least one of ``features``, by name."""
    async with site_conn(request, site_id) as conn:
        return await _readable(conn, request, site_id, user_id, features)


async def _readable(
    conn: asyncpg.Connection, request: Request, site_id: str, user_id: str, features: Collection[FeatureGroup]
) -> List[SiteInstance]:
    role = await conn.fetchval("SELECT role FROM users WHERE id = $1", user_id)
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
    found: List[SiteInstance] = []
    if role == "ADMIN" or org_admin:
        rows = await conn.fetch(
            f"""
            SELECT {SERVICE_SELECT}, s."orgId" as org_id
            FROM instances i
            JOIN sites s ON i."siteId" = s.id
            WHERE i."siteId" = $1
            ORDER BY i.name
            """,
            site_id,
        )
        found = [SiteInstance(row, frozenset(features)) for row in rows]
    else:
        rows = await conn.fetch(
            f"""
            SELECT DISTINCT {SERVICE_SELECT}, s."orgId" as org_id
            FROM instances i
            JOIN sites s ON i."siteId" = s.id
            JOIN user_instance_roles uir
                ON (uir."instanceId" = i.id OR uir."siteId" = i."siteId")
                AND uir."userId" = $2
            WHERE i."siteId" = $1
            ORDER BY i.name
            """,
            site_id,
            user_id,
        )
        # A role on the instance or its site is not a feature grant: those decide per
        # instance, as require_read_permission does for the active one.
        for row in rows:
            granted = await get_user_permissions(conn, user_id, row["instance_id"], org_id=row["org_id"])
            readable = frozenset(f for f in features if granted.get(f, PermissionLevel.NONE) != PermissionLevel.NONE)
            if readable:
                found.append(SiteInstance(row, readable))
    return [one for one in found if token_allows_instance(request, one.row["instance_id"], one.row["site_id"])]
