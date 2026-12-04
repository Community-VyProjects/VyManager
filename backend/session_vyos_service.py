"""
Session-Aware VyOS Service

Provides VyOS service instances based on the user's active session.
Replaces the single-device pattern with dynamic multi-instance support.
"""

from typing import Optional

from fastapi import Request, HTTPException
from vyos_service import VyOSService, VyOSDeviceConfig, VyOSDeviceRegistry, settings_changed
import appliance_mode
import candidate_state
import commit_confirm_state
import config_revisions
import device_keys
import logging

logger = logging.getLogger(__name__)


# Global registry for session-based VyOS services
# Key format: "instance_id"
_session_device_registry = VyOSDeviceRegistry()


def require_session_instance(request: Request) -> dict:
    """Return the request's active instance, or raise the no-instance 400.

    Reads request state only, so a route that needs the instance id but no
    device I/O can call it on the event loop.

    Every route that reaches the router comes through here, so it also
    notes which router the instance names and its organization
    (``device_keys``; the row shares that router's state once its own
    credentials have worked there) and who is asking (``commit_confirm_state.current_actor``, read when a
    commit-confirm is started from the threadpool), and whether its page saves
    are staged (``candidate_state.staging_feature``): a browser session's
    are, an API token's only when it sends ``X-VyManager-Stage: 1``. It also
    starts noting which config the request reads and takes the revision its
    page was built from (``config_revisions``).

    Raises the 409 of ``settings_changed`` for a request that read the row
    before its connection settings were changed, and for one that read it
    after while the service for the old settings is still to be retired: the
    row's router is noted from neither.
    """
    instance = getattr(request.state, "instance", None)
    if not instance:
        raise HTTPException(
            status_code=400,
            detail={
                "error": "No active instance",
                "message": "You must connect to a VyOS instance first.",
                "redirect": appliance_mode.no_instance_redirect(),
            },
        )
    org = getattr(request.state, "org", None)
    org_id = org.get("id") if isinstance(org, dict) else None
    read = instance.get(device_keys.ROW_READ)
    if read is not None and device_keys.changed_since(instance["id"], read):
        raise settings_changed()
    if instance.get("host"):
        built = _session_device_registry.config_of(instance["id"])
        if built is not None and (
            device_keys.device_key(built.hostname, built.port)
            != device_keys.device_key(instance["host"], instance.get("port"))
        ):
            raise settings_changed()
        device_keys.note(instance["id"], instance["host"], instance.get("port"), org_id)
    user = getattr(request.state, "user", None)
    if isinstance(user, dict):
        commit_confirm_state.current_actor.set(commit_confirm_state.Actor(
            user_id=user.get("id"), name=user.get("name") or user.get("email"), org_id=org_id,
        ))
    candidate_state.staging_feature.set(_staged_feature(request))
    config_revisions.begin_request(request)
    return instance


STAGE_HEADER = "X-VyManager-Stage"


def _staged_feature(request: Request) -> Optional[str]:
    """The page this request's saves are staged under, or None when they are committed at once."""
    url = getattr(request, "url", None)
    if url is None:
        return None  # not an HTTP request (a background caller with a request-like object)
    if getattr(request.state, "auth_method", None) == "api_token":
        if request.headers.get(STAGE_HEADER) != "1":
            return None
    parts = [part for part in url.path.split("/") if part]
    if parts[:1] == ["vyos"]:
        parts = parts[1:]
    # The directory of the route: /vyos/firewall/groups/batch is the page firewall/groups.
    return "/".join(parts[:-1] or parts)


def get_live_vyos_service(request: Request) -> VyOSService:
    """The session's service for a request that reads and changes the router itself.

    The same service as ``get_session_vyos_service``, but nothing this request
    saves is staged and its config reads do not show staged changes. For the
    unsaved-changes banner, save, discard, operational pages and actions that
    run on the router now.
    """
    service = get_session_vyos_service(request)
    candidate_state.staging_feature.set(None)
    return service


def get_session_vyos_service(request: Request) -> VyOSService:
    """
    Get VyOS service for the user's active session.

    This function:
    1. Checks if user has an active session (set by SessionMiddleware)
    2. Retrieves instance details from request.state.instance
    3. Creates or returns cached VyOS service for that instance, with no device I/O
    4. Returns the service for use in route handlers

    Raises:
        HTTPException 400: If user has no active session
        HTTPException 500: If instance details are invalid

    Example:
        @router.get("/interfaces")
        async def get_interfaces(request: Request):
            service = get_session_vyos_service(request)
            config = await run_in_threadpool(service.get_full_config)
            # ... use config
    """
    instance = require_session_instance(request)

    # Validate instance has required fields
    required_fields = ["id", "host", "api_key"]  # api_key is the VyOS API key
    for field in required_fields:
        if field not in instance:
            raise HTTPException(
                status_code=500,
                detail=f"Instance missing required field: {field}"
            )

    instance_id = instance["id"]

    try:
        config = _device_config(instance)
    except Exception:
        logger.exception("Failed to create VyOS service for instance %s", instance.get("id", "unknown"))
        raise HTTPException(
            status_code=500,
            detail="Internal server error"
        )

    built = _session_device_registry.config_of(instance_id)
    if built is not None and vars(built) != vars(config):
        # The row was changed and the service for its old settings is about to be retired.
        raise settings_changed()
    service = cached_session_service(instance_id)
    if service is not None:
        return service

    # Register the service. Config is not pre-fetched here: this lookup
    # runs on the event loop, and the first get_full_config call (offloaded
    # by the routers) fills the cache.
    _session_device_registry.register(instance_id, config)
    return _session_device_registry.get(instance_id)


def _device_config(instance: dict) -> VyOSDeviceConfig:
    """The connection settings of an instance row, as a service takes them."""
    verify_raw = instance.get("verify_ssl")
    if isinstance(verify_raw, bool):
        verify = verify_raw
    elif isinstance(verify_raw, str):
        verify = verify_raw.lower() in {"1", "true", "t", "yes", "y"}
    else:
        verify = False
    return VyOSDeviceConfig(
        hostname=instance["host"],
        apikey=instance["api_key"].value,  # unwrap _SecureStr to get the actual key
        version=instance.get("vyos_version") or "1.5",
        protocol=instance.get("protocol") or "https",
        port=instance.get("port", 443),
        verify=verify,
        timeout=instance.get("timeout") or 10,
        commit_confirm_enabled=instance.get("commit_confirm_enabled") or False,
        commit_confirm_minutes=instance.get("commit_confirm_minutes") or 5,
        instance_id=instance["id"],
    )


def cached_session_service(instance_id: str) -> Optional[VyOSService]:
    """The instance's service if one was built already; never builds one."""
    try:
        return _session_device_registry.get(instance_id)
    except KeyError:
        return None


def clear_session_cache(instance_id: str) -> None:
    """
    Retire the instance's cached VyOS service and drop the row's router.

    Called when the row's settings were changed or the row was deleted. It
    waits for a write the service has in flight (``VyOSService.retire``), so
    call it off the event loop. The row leaves its router's shared state
    until its new settings are verified against the router (device_keys).
    """
    service = _session_device_registry.unregister(instance_id)
    if service is not None:
        service.retire()
    device_keys.forget(instance_id)


def clear_all_session_caches() -> None:
    """
    Clear all cached VyOS services.

    Useful for cleanup or testing.
    """
    _session_device_registry.clear()
