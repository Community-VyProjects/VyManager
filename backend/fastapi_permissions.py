"""
FastAPI RBAC Permission Helpers

Helper functions and dependencies for checking permissions in FastAPI endpoints.
Integrates with the session-based architecture to check user permissions
on their active VyOS instance.
"""

import contextlib

from fastapi import Request, HTTPException
from typing import Any, Dict, Optional, Sequence

import candidate_state
from middleware.session import active_instance, uses_api_token
from org_scope import org_id_from_state, request_scoped_conn
from rbac_permissions import is_admin as _is_admin
from rbac_permissions import (
    FeatureGroup,
    PermissionLevel,
    check_permission,
    get_user_permissions,
    is_super_admin,
)


# ============================================================================
# Permission Checking Helpers
# ============================================================================

def is_read_only_token(request: Request) -> bool:
    """
    True if the request was authenticated with a read-only-scoped API token.

    Read-only tokens (scopes containing "read") can never perform writes,
    regardless of the owning user's role, so a read-only token can be handed to
    the MCP server safely.
    """
    scopes = getattr(request.state, "api_token_scopes", None)
    return bool(scopes) and "read" in scopes


def reject_read_only_token(
    request: Request,
    detail: str = "This API token is read-only and cannot perform write operations.",
) -> None:
    """403 if this request was authenticated with a read-only API token."""
    if is_read_only_token(request):
        raise HTTPException(status_code=403, detail=detail)


def reject_api_token(request: Request) -> None:
    """403 for an API token on a route that is about the browser's connection to an instance.

    A token client has no such connection: it names its instance in each request, and must
    not make, move or end the one its owner's browser holds.
    """
    if uses_api_token(request):
        raise HTTPException(
            status_code=403,
            detail="An API token has no instance connection. Name the instance in the X-VyOS-Instance-Id header of each request.",
        )


async def require_permission(
    request: Request,
    feature: FeatureGroup,
    level: PermissionLevel
) -> None:
    """
    Check that the authenticated user has required permission for a feature
    on their active instance. Raises 403 if permission denied.

    Site ADMIN users bypass all permission checks.

    Args:
        request: FastAPI request object (carries user and org context)
        feature: Feature group to check (e.g., FIREWALL, NAT)
        level: Required permission level (READ or WRITE)

    Raises:
        HTTPException(401): If user is not authenticated
        HTTPException(404): If user has no active instance
        HTTPException(403): If user lacks required permission
        HTTPException(500): If database query fails
    """
    # Get authenticated user
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")

    # Read-only API tokens cannot write — enforced before the site-ADMIN bypass
    # so even an admin's read-only token is denied write operations.
    if level == PermissionLevel.WRITE:
        reject_read_only_token(request)

    # The active instance is resolved by SessionMiddleware for both auth paths:
    # the browser cookie session, or (for token clients) the X-VyOS-Instance-Id
    # header validated against the user's grants. Checked before touching the
    # database so a missing instance stays a 404 and never costs a connection.
    instance = active_instance(request)

    # One unit of work: the whole permission check runs on one org-scoped
    # connection (the handler's org_conn transaction when one is open,
    # otherwise a short-lived one of its own — /vyos handlers hold no
    # connection across their VyOS HTTP call).
    async with request_scoped_conn(request) as conn:
        # Site ADMIN bypasses all permission checks
        if await is_super_admin(conn, user["id"]):
            _note_passed(feature, level)
            return

        if not instance:
            raise HTTPException(
                status_code=404,
                detail="No active VyOS instance. Please connect to an instance first."
            )

        has_permission = await check_permission(
            db_pool=conn,
            user_id=user["id"],
            instance_id=instance["id"],
            feature=feature,
            required_level=level,
            org_id=org_id_from_state(request),
        )

    if not has_permission:
        # Get feature name for error message
        feature_name = feature.value.replace("_", " ").title()
        level_name = level.value.lower()

        raise HTTPException(
            status_code=403,
            detail=f"Insufficient permissions. {level_name.capitalize()} access to {feature_name} required."
        )
    _note_passed(feature, level)


async def instance_permissions(request: Request, conn: Any, instance: Any) -> Dict[FeatureGroup, PermissionLevel]:
    """The signed-in user's level on each feature of the request's instance (``active_instance``).

    What the checks here decide by, and what the routes that list a user's own
    permissions answer with, so the two cannot differ.
    """
    return await get_user_permissions(
        conn, request.state.user["id"], instance["id"], org_id=org_id_from_state(request),
    )


def _note_passed(feature: FeatureGroup, level: PermissionLevel) -> None:
    """Keep the groups a request was allowed to write: a change it stages carries them (see candidate_state)."""
    if level == PermissionLevel.WRITE:
        candidate_state.note_write_check(feature.value)


async def require_every_permission(
    request: Request, features: Sequence[FeatureGroup], level: PermissionLevel,
) -> None:
    """
    Require this level on every one of the features: for an action that covers several pages.

    As ``require_permission`` for each of them, with the grants read once.
    """
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    if level == PermissionLevel.WRITE:
        reject_read_only_token(request)

    instance = active_instance(request)
    async with request_scoped_conn(request) as conn:
        if not await is_super_admin(conn, user["id"]):
            if not instance:
                raise HTTPException(
                    status_code=404,
                    detail="No active VyOS instance. Please connect to an instance first.",
                )
            permissions = await instance_permissions(request, conn, instance)
            enough = {level, PermissionLevel.WRITE}
            missing = [feature for feature in features if permissions.get(feature) not in enough]
            if missing:
                names = ", ".join(feature.value.replace("_", " ").title() for feature in missing)
                raise HTTPException(
                    status_code=403,
                    detail=f"Insufficient permissions. {level.value.capitalize()} access to {names} required.",
                )
    for feature in features:
        _note_passed(feature, level)


async def require_read_permission(request: Request, feature: FeatureGroup) -> None:
    """
    Require READ permission for a feature.
    Convenience wrapper around require_permission.
    """
    await require_permission(request, feature, PermissionLevel.READ)


async def require_any_read_permission(request: Request) -> None:
    """Require READ on at least one feature of the active instance."""
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")

    instance = active_instance(request)
    async with request_scoped_conn(request) as conn:
        if await is_super_admin(conn, user["id"]):
            return
        if not instance:
            raise HTTPException(
                status_code=404,
                detail="No active VyOS instance. Please connect to an instance first.",
            )
        permissions = await instance_permissions(request, conn, instance)

    if not any(
        level in (PermissionLevel.READ, PermissionLevel.WRITE)
        for level in permissions.values()
    ):
        raise HTTPException(
            status_code=403,
            detail="Insufficient permissions. Read access required.",
        )


async def require_any_write_permission(request: Request) -> None:
    """Require WRITE on at least one feature of the active instance, and no read-only token."""
    reject_read_only_token(request)
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")

    instance = active_instance(request)
    async with request_scoped_conn(request) as conn:
        if await is_super_admin(conn, user["id"]):
            return
        if not instance:
            raise HTTPException(
                status_code=404,
                detail="No active VyOS instance. Please connect to an instance first.",
            )
        permissions = await instance_permissions(request, conn, instance)

    if PermissionLevel.WRITE not in permissions.values():
        raise HTTPException(
            status_code=403,
            detail="Insufficient permissions. Write access required.",
        )


async def require_write_permission(request: Request, feature: FeatureGroup) -> None:
    """
    Require WRITE permission for a feature.
    Convenience wrapper around require_permission.
    """
    await require_permission(request, feature, PermissionLevel.WRITE)


async def has_permission(request: Request, feature: FeatureGroup, level: PermissionLevel) -> bool:
    """
    Soft permission check — returns True/False instead of raising.

    Use for optional data channels (e.g., SSE streams) where a missing
    permission should silently skip the channel rather than fail the request.
    """
    try:
        await require_permission(request, feature, level)
        return True
    except HTTPException:
        return False


# The methods that only read: a read-only API token may call an admin route with these.
_READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


async def require_super_admin(request: Request, conn: Optional[Any] = None) -> None:
    """
    Require user to be a Site ADMIN.
    Used for User Management and Site/Instance management endpoints.

    A read-only API token is refused for every other method than a read
    (``reject_read_only_token``), as ``require_permission`` refuses it for
    WRITE. ``conn`` is a connection the caller already holds; without one the
    role is read on the request's scoped connection.

    Raises:
        HTTPException(401): If user is not authenticated
        HTTPException(403): If user is not a Site ADMIN, or a read-only token asks to write
    """
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    if getattr(request, "method", None) not in _READ_METHODS:
        reject_read_only_token(request)

    async with contextlib.AsyncExitStack() as stack:
        db = conn if conn is not None else await stack.enter_async_context(request_scoped_conn(request))
        if not await is_super_admin(db, user["id"]):
            raise HTTPException(
                status_code=403,
                detail="Insufficient permissions. Site ADMIN role required."
            )


async def get_user_feature_permissions(request: Request) -> dict:
    """
    Get all feature permissions for the authenticated user on their active instance.
    Useful for frontend to conditionally show/hide features.

    Returns:
        Dictionary mapping feature groups to permission levels

    Raises:
        HTTPException(401): If user is not authenticated
        HTTPException(404): If user has no active instance
    """
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")

    # Active instance resolved by SessionMiddleware (cookie session or token header).
    instance = active_instance(request)
    if not instance:
        raise HTTPException(
            status_code=404,
            detail="No active VyOS instance"
        )

    # Get all permissions (one unit of work, org-scoped)
    async with request_scoped_conn(request) as conn:
        permissions = await instance_permissions(request, conn, instance)

    # Convert to JSON-serializable format
    return {
        feature.value: level.value
        for feature, level in permissions.items()
    }


# ============================================================================
# Feature Group Mapping
# ============================================================================

# Maps VyOS router prefixes to feature groups
ROUTER_FEATURE_MAP = {
    "/vyos/firewall": FeatureGroup.FIREWALL,
    "/vyos/nat": FeatureGroup.NAT,
    "/vyos/nat64": FeatureGroup.NAT64,
    "/vyos/nat66": FeatureGroup.NAT66,
    "/vyos/dhcp-server": FeatureGroup.DHCP,
    "/vyos/interfaces": FeatureGroup.INTERFACES,
    "/vyos/static-routes": FeatureGroup.STATIC_ROUTES,
    "/vyos/route": FeatureGroup.ROUTING_POLICIES,
    "/vyos/route-map": FeatureGroup.ROUTING_POLICIES,
    "/vyos/access-list": FeatureGroup.ROUTING_POLICIES,
    "/vyos/as-path-list": FeatureGroup.ROUTING_POLICIES,
    "/vyos/community-list": FeatureGroup.ROUTING_POLICIES,
    "/vyos/extcommunity-list": FeatureGroup.ROUTING_POLICIES,
    "/vyos/large-community-list": FeatureGroup.ROUTING_POLICIES,
    "/vyos/prefix-list": FeatureGroup.ROUTING_POLICIES,
    "/vyos/local-route": FeatureGroup.ROUTING_POLICIES,
    "/vyos/ospf": FeatureGroup.OSPF,
    "/vyos/system": FeatureGroup.SYSTEM,
    "/vyos/config": FeatureGroup.CONFIGURATION,
    "/vyos/power": FeatureGroup.SYSTEM,
    "/dashboard": FeatureGroup.DASHBOARD,
}


def get_feature_for_router(router_prefix: str) -> Optional[FeatureGroup]:
    """
    Get the feature group for a router prefix.

    Args:
        router_prefix: Router prefix (e.g., "/vyos/firewall")

    Returns:
        Feature group or None if not mapped
    """
    return ROUTER_FEATURE_MAP.get(router_prefix)


async def caller_is_administrator(request: Request) -> bool:
    """Whether the request's user is an administrator (``is_admin``); False for a request with no user."""
    user = getattr(request.state, "user", None)
    if not isinstance(user, dict) or not user.get("id"):
        return False
    async with request_scoped_conn(request) as conn:
        return await _is_admin(conn, user["id"])
