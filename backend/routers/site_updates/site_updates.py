"""
Site Updates Router — fleet-level update visibility.

Fans out ``show system updates`` across all instances in a site that the
calling user is permitted to see, and returns a per-instance rollup plus a
summary count. Read-only and op-mode only: this endpoint never applies an
update and never fetches the reported ISO URL.

Security / safety notes:
- Authorization reuses the exact RBAC-filtered instance query used by
  ``/session/sites/{site_id}/instances`` (site ADMIN sees all; everyone else
  is restricted to ``user_instance_roles`` matching instanceId or siteId), then
  additionally requires SYSTEM read on the active instance and, for everyone
  but a site or org ADMIN, on each listed instance. A foreign/invalid site_id
  yields an empty list, not data.
- The fan-out is the only new resource risk, so it is bounded: per-instance
  timeout (each instance's configured timeout), a concurrency semaphore, and a
  short server-side TTL cache keyed by instance id (shared across users/sites)
  with ``?refresh=true`` to force. This protects both VyManager and the routers.
- Credentials (VyOS API keys) are used to build each instance's service and are
  never logged or returned. Per-instance failures are reported coarsely.
"""

import asyncio
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Mapping, Optional, Tuple, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import device_keys
from fastapi_permissions import require_read_permission
from middleware.session import SERVICE_SELECT, service_instance
from org_scope import org_enforcement_enabled, org_id_from_state, request_scoped_conn
from rbac_permissions import FeatureGroup, PermissionLevel, check_permission
from session_vyos_service import instance_service
from system_updates import SystemUpdatesInfo, parse_system_updates
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system.updates import SystemUpdatesMapper

import logging

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/sites", tags=["site-updates"])


# ========================================================================
# Tunables
# ========================================================================

# How long a per-instance result is reused before we re-poll the router.
_CACHE_TTL_SECONDS = 60
# Max simultaneous outbound show calls during a single fan-out.
_MAX_CONCURRENCY = 8

# instance_id -> (fetched_at_monotonic, row_read, InstanceUpdateStatus)
_cache: Dict[str, Tuple[float, int, "InstanceUpdateStatus"]] = {}


# ========================================================================
# Models
# ========================================================================


class InstanceUpdateStatus(BaseModel):
    """Update status for a single instance within the fan-out."""

    instance_id: str
    name: str
    host: str
    is_active: bool
    # one of: ok | not_configured | unreachable | error | inactive
    status: str
    current_version: Optional[str] = None
    update_available: bool = False
    available_version: Optional[str] = None
    update_url: Optional[str] = None
    checked_at: datetime
    cached: bool = False


class SiteUpdatesSummary(BaseModel):
    """Aggregated update rollup for a site."""

    site_id: str
    total: int = 0
    with_updates: int = 0
    up_to_date: int = 0
    not_configured: int = 0
    unreachable: int = 0
    inactive: int = 0
    instances: List[InstanceUpdateStatus] = []
    generated_at: datetime


# ========================================================================
# Fan-out helpers
# ========================================================================


def _described(inst: Mapping[str, Any]) -> Dict[str, Any]:
    """What a status says of the instance itself."""
    return dict(
        instance_id=inst["instance_id"],
        name=inst["instance_name"],
        host=inst["host"],
        is_active=inst["is_active"],
        checked_at=datetime.now(timezone.utc),
    )


def _check_one_instance(inst: Mapping[str, Any], row_read: int) -> InstanceUpdateStatus:
    """Blocking: poll a single instance for update info. Runs in a threadpool.

    ``row_read`` is ``device_keys.read_time()`` from before the row was read.
    Any failure is mapped to a coarse status; exception detail is logged by
    type only and never surfaced to the caller. Only the 409 of an instance
    that was edited is raised: it says nothing about the router.
    """
    base = _described(inst)

    try:
        service = instance_service(service_instance(inst, row_read), inst["org_id"])
        mapper = cast(
            SystemUpdatesMapper,
            CommandMapperRegistry.get_mapper("system_updates", service.get_version()),
        )
        response = service.device.show(path=mapper.get_updates_show_path())

        # pyvyos sets ``error`` on an HTTP 200 the device refused and unwraps
        # the reply's ``data`` into ``result``, a str for op commands.
        if response.status != 200 or response.error:
            logger.warning(
                "Update check refused for instance %s (status %s): %s",
                inst["instance_id"],
                response.status,
                response.error,
            )
            return InstanceUpdateStatus(status="error", **base)

        output = response.result if isinstance(response.result, str) else ""

        info: SystemUpdatesInfo = parse_system_updates(output)
        if not info.configured:
            return InstanceUpdateStatus(status="not_configured", **base)

        return InstanceUpdateStatus(
            status="ok",
            current_version=info.current_version,
            update_available=info.update_available,
            available_version=info.available_version,
            update_url=info.update_url,
            **base,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(
            "Update check failed for instance %s: %s", inst["instance_id"], type(e).__name__
        )
        return InstanceUpdateStatus(status="unreachable", **base)


async def _fetch_with_limit(
    inst: Mapping[str, Any], row_read: int, sem: asyncio.Semaphore
) -> InstanceUpdateStatus:
    """Run a single instance check under the concurrency semaphore, then cache it."""
    async with sem:
        try:
            result = await run_in_threadpool(_check_one_instance, inst, row_read)
        except HTTPException:
            # Not cached: the next request checks the instance as it is then.
            return InstanceUpdateStatus(status="unreachable", **_described(inst))
    _cache[result.instance_id] = (time.monotonic(), row_read, result)
    return result


# ========================================================================
# Endpoint
# ========================================================================


@router.get("/{site_id}/updates", response_model=SiteUpdatesSummary)
async def get_site_updates(request: Request, site_id: str, refresh: bool = False):
    """
    Fleet-wide ``show system updates`` rollup for one site.

    Only instances the user is permitted to see are included. Results are served
    from a short-lived cache unless ``refresh=true`` is passed.
    """
    await require_read_permission(request, FeatureGroup.SYSTEM)

    if not getattr(request.state, "user", None):
        raise HTTPException(status_code=401, detail="Not authenticated")
    user_id = request.state.user["id"]

    row_read = device_keys.read_time()
    async with request_scoped_conn(request) as conn:
        # Reuse the proven RBAC-filtered enumeration: site ADMIN sees all
        # instances in the site; everyone else is limited to instances they
        # have an explicit role on (instance- or site-scoped grant).
        user_site_role = await conn.fetchval(
            "SELECT role FROM users WHERE id = $1", user_id
        )

        # Under org enforcement, an org ADMIN/OWNER of the site's organization
        # also sees all of its instances (mirrors the site/instance listings
        # and the permission layer). Inert while enforcement is off.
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
            instances = await conn.fetch(
                f"""
                SELECT {SERVICE_SELECT}, s."orgId" as org_id
                FROM instances i
                JOIN sites s ON i."siteId" = s.id
                WHERE i."siteId" = $1
                ORDER BY i.name
                """,
                site_id,
            )
        else:
            instances = await conn.fetch(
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
            # A role on the instance or its site is not SYSTEM read: an
            # OPERATOR/VIEWER's feature grants decide, per instance, as
            # require_read_permission does for the active instance.
            org_id = org_id_from_state(request)
            instances = [
                inst
                for inst in instances
                if await check_permission(
                    conn,
                    user_id,
                    inst["instance_id"],
                    FeatureGroup.SYSTEM,
                    PermissionLevel.READ,
                    org_id=org_id,
                )
            ]

    now = time.monotonic()
    to_fetch: List[Mapping[str, Any]] = []
    results: List[InstanceUpdateStatus] = []

    for inst in instances:
        if not inst["is_active"]:
            # Don't poll inactive instances.
            results.append(
                InstanceUpdateStatus(
                    instance_id=inst["instance_id"],
                    name=inst["instance_name"],
                    host=inst["host"],
                    is_active=False,
                    status="inactive",
                    checked_at=datetime.now(timezone.utc),
                )
            )
            continue

        cached = _cache.get(inst["instance_id"])
        # A check of a row edited since is not one of the instance as it is now.
        if (
            not refresh and cached and (now - cached[0]) < _CACHE_TTL_SECONDS
            and not device_keys.changed_since(inst["instance_id"], cached[1])
        ):
            hit = cached[2].model_copy(update={"cached": True})
            results.append(hit)
        else:
            to_fetch.append(inst)

    if to_fetch:
        sem = asyncio.Semaphore(_MAX_CONCURRENCY)
        fetched = await asyncio.gather(
            *(_fetch_with_limit(inst, row_read, sem) for inst in to_fetch)
        )
        results.extend(fetched)

    # Stable ordering by name for the UI.
    results.sort(key=lambda r: r.name.lower())

    summary = SiteUpdatesSummary(
        site_id=site_id,
        total=len(results),
        with_updates=sum(1 for r in results if r.status == "ok" and r.update_available),
        up_to_date=sum(
            1 for r in results if r.status == "ok" and not r.update_available
        ),
        not_configured=sum(1 for r in results if r.status == "not_configured"),
        unreachable=sum(1 for r in results if r.status in ("unreachable", "error")),
        inactive=sum(1 for r in results if r.status == "inactive"),
        instances=results,
        generated_at=datetime.now(timezone.utc),
    )
    return summary
