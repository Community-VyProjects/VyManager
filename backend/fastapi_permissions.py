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
from middleware.session import active_instance, no_instance_hint, token_is_limited, uses_api_token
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


def require_instance(request: Request) -> Dict[str, Any]:
    """The instance the request acts on (``active_instance``), or the 404 that says what that client has to do.

    For a handler that needs the instance after its permission check, which lets a site
    administrator through without one. A handler that uses the router's API gets its service
    from ``session_vyos_service``, which refuses first.
    """
    instance = active_instance(request)
    if not instance:
        raise HTTPException(status_code=404, detail=f"No active VyOS instance. {no_instance_hint(request)}")
    return instance


def require_browser_login(request: Request) -> None:
    """403 for an API token on a route that is only for its owner, signed in to a browser.

    That is a route that changes who can sign in or what they may do, or that uses something
    the owner connected in the browser for themselves (their GitHub account, for bug reports).

    A token can be limited to some instances, expire and be revoked. A user, a grant, a
    login provider, a restored database or another token has none of those limits, so a
    token that could make one would leave its owner something that outlives them.

    A route takes it as a decorator dependency, or its router does for all of them: FastAPI
    runs it before the connection the handler depends on is opened.
    """
    if uses_api_token(request):
        raise HTTPException(
            status_code=403,
            detail="An API token cannot do this. Sign in to VyManager in a browser.",
        )


def reject_limited_token(request: Request) -> None:
    """403 for an API token limited to some instances or sites, on a route that reaches past them.

    Such a route covers the whole deployment (its users, organizations, a backup), or changes
    the sites and instances themselves: an instance the token is limited to is what its owner
    made it, so the token does not edit it either. A list a limited token may read is filtered
    instead (``token_allows_instance``, ``token_sites``).

    A route takes it as a decorator dependency, as ``require_browser_login``.
    """
    if token_is_limited(request):
        raise HTTPException(
            status_code=403,
            detail="This API token is limited to some instances or sites and cannot do this.",
        )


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

    # One unit of work: the whole permission check runs on one org-scoped
    # connection (the handler's org_conn transaction when one is open,
    # otherwise a short-lived one of its own — /vyos handlers hold no
    # connection across their VyOS HTTP call).
    async with request_scoped_conn(request) as conn:
        # Site ADMIN bypasses all permission checks
        if await is_super_admin(conn, user["id"]):
            _note_passed(feature, level)
            return

        instance = require_instance(request)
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

    What the checks here decide by, and what the route that lists a user's own
    permissions answers with, so the two cannot differ.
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

    async with request_scoped_conn(request) as conn:
        if not await is_super_admin(conn, user["id"]):
            instance = require_instance(request)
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

    async with request_scoped_conn(request) as conn:
        if await is_super_admin(conn, user["id"]):
            return
        instance = require_instance(request)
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

    async with request_scoped_conn(request) as conn:
        if await is_super_admin(conn, user["id"]):
            return
        instance = require_instance(request)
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


async def caller_is_administrator(request: Request) -> bool:
    """Whether the request's user is an administrator (``is_admin``); False for a request with no user."""
    user = getattr(request.state, "user", None)
    if not isinstance(user, dict) or not user.get("id"):
        return False
    async with request_scoped_conn(request) as conn:
        return await _is_admin(conn, user["id"])
