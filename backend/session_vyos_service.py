"""
Session-Aware VyOS Service

Provides VyOS service instances based on the user's active session.
Replaces the single-device pattern with dynamic multi-instance support.
"""

import threading
import time
from typing import Callable, Dict, Iterable, List, Optional, Set, Tuple

from fastapi import Request, HTTPException
from middleware.session import active_instance, no_instance_hint, uses_api_token
from utils import api_cert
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

# Held while a request's row is checked against the registered service and noted, while a
# service is registered, and while one is looked up to be retired: each of these sees the
# others done or not begun. Never held while waiting for a router.
_lock = threading.RLock()
# The rows whose service a background thread is waiting to retire (see _admit).
_retiring: Set[str] = set()
# Per row: the registered service that a row was first seen to differ from, and when (time.monotonic()).
_differing: Dict[str, Tuple[VyOSService, float]] = {}
# How long rows may differ from the registered service before its retire counts as lost: a
# change is committed and its service retired within far less, unless a write is in flight.
UNRETIRED_SECONDS = 5.0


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

    Raises the 409 of ``settings_changed`` for a request whose row is no
    longer the row's settings, or whose settings cannot be served yet (see
    ``_admit``): the row's router is noted from neither.
    """
    instance = active_instance(request)
    if not instance:
        raise HTTPException(
            status_code=400,
            detail={
                "error": "No active instance",
                "message": (
                    no_instance_hint(request) if uses_api_token(request)
                    else "You must connect to a VyOS instance first."
                ),
                "redirect": appliance_mode.no_instance_redirect(),
            },
        )
    org_id = _org_id(request)
    with _lock:
        _admit_and_note(instance, org_id)
    user = getattr(request.state, "user", None)
    if isinstance(user, dict):
        commit_confirm_state.current_actor.set(commit_confirm_state.Actor(
            user_id=user.get("id"), name=user.get("name") or user.get("email"), org_id=org_id,
        ))
    candidate_state.staging_feature.set(_staged_feature(request))
    config_revisions.begin_request(request)
    return instance


def _org_id(request: Request) -> Optional[str]:
    org = getattr(request.state, "org", None)
    return org.get("id") if isinstance(org, dict) else None


def _admit_and_note(instance: dict, org_id: Optional[str]) -> None:
    """Admit a row (``_admit``) and note the router it names and its organization; call with ``_lock`` held."""
    _admit(instance)
    if instance.get("host"):
        device_keys.note(instance["id"], instance["host"], instance.get("port"), org_id)


STAGE_HEADER = "X-VyManager-Stage"


def _staged_feature(request: Request) -> Optional[str]:
    """The page this request's saves are staged under, or None when they are committed at once."""
    url = getattr(request, "url", None)
    if url is None:
        return None  # not an HTTP request (a background caller with a request-like object)
    if uses_api_token(request):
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
    2. Retrieves the request's instance (``active_instance``)
    3. Creates or returns cached VyOS service for that instance, with no device I/O
    4. Returns the service for use in route handlers

    Raises:
        HTTPException 400: If user has no active session
        HTTPException 409: If the instance's connection settings were changed
            under this request (``settings_changed``; see ``_admit``)
        HTTPException 500: If instance details are invalid or no service can
            be built from them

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

    try:
        return instance_service(instance, _org_id(request))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to create VyOS service for instance %s", instance.get("id", "unknown"))
        raise HTTPException(
            status_code=500,
            detail="Internal server error"
        )


def instance_service(instance: dict, org_id: Optional[str]) -> VyOSService:
    """The VyOS service of an instance row, built on first use, with no device I/O.

    For the request's active instance (``get_session_vyos_service``) and for a
    row an administrator acts on without being connected to it. ``instance``
    is the row as the request's instance (``active_instance``) carries one, with
    ``device_keys.ROW_READ`` taken before it was read; ``org_id`` is its
    organization. The row is admitted and noted with the lookup, so a retire
    on another thread comes before all of it or after all of it.

    Raises the 409 of ``settings_changed`` as ``require_session_instance`` does.
    """
    with _lock:
        _admit_and_note(instance, org_id)
        service = cached_session_service(instance["id"])
        if service is None:
            # Config is not pre-fetched here: this lookup runs on the event
            # loop, and the first get_full_config call (offloaded by the
            # routers) fills the cache.
            service = _session_device_registry.register(instance["id"], _device_config(instance))
        return service


def _admit(instance: dict) -> None:
    """Refuse a request whose row is not what its instance is now; call with ``_lock`` held.

    Raises the 409 of ``settings_changed`` when the row was read before the
    instance was last changed (``device_keys.changed_since``), when the
    registered service is being retired, and when the row differs from what
    the registered service was built from: a change is committed and the
    service's retire is a moment away (routers/session), or waits for a
    write in flight. Only when rows keep differing from the service for
    ``UNRETIRED_SECONDS`` is its retire taken to be lost, and a thread
    retires that service, waiting for a write it has in flight.
    """
    instance_id = instance["id"]
    read = instance.get(device_keys.ROW_READ)
    if read is not None and device_keys.changed_since(instance_id, read):
        raise settings_changed()
    service = _session_device_registry.registered(instance_id)
    if service is None:
        _differing.pop(instance_id, None)
        return
    if service.retired:
        raise settings_changed()  # its unregistering is a moment away
    if not _differs(service.config, instance):
        _differing.pop(instance_id, None)
        return
    seen = _differing.get(instance_id)
    if seen is None or seen[0] is not service:
        seen = _differing[instance_id] = (service, _clock())
    if _clock() - seen[1] >= UNRETIRED_SECONDS and instance_id not in _retiring:
        _retiring.add(instance_id)
        try:
            _in_background(lambda: _retire_unasked(instance_id, service))
        except Exception:
            _retiring.discard(instance_id)
            logger.exception("Could not start retiring the VyOS service of instance %s", instance_id)
    raise settings_changed()


def _clock() -> float:
    return time.monotonic()


def _in_background(work: Callable[[], None]) -> None:
    threading.Thread(target=work, daemon=True).start()


def _retire_unasked(instance_id: str, service: VyOSService) -> None:
    try:
        retire_session_service(instance_id, service)
    except Exception:
        logger.exception("Could not retire the VyOS service of instance %s", instance_id)
    finally:
        with _lock:
            _retiring.discard(instance_id)
            # A retire that failed is tried again only when rows have differed that long again.
            if _differing.get(instance_id, (None, 0.0))[0] is service:
                del _differing[instance_id]


def _differs(built: VyOSDeviceConfig, instance: dict) -> bool:
    """Whether a row's connection settings are other than the ones a service was built from.

    A row that cannot make a service (get_session_vyos_service answers it
    with a 500) is compared by the router it names alone.
    """
    try:
        return vars(built) != vars(_device_config(instance))
    except (KeyError, AttributeError):
        named = device_keys.device_key(instance.get("host") or "", instance.get("port"))
        return device_keys.device_key(built.hostname, built.port) != named


def _device_config(instance: dict) -> VyOSDeviceConfig:
    """The connection settings of an instance row, as a service takes them."""
    verify_raw = instance.get("verify_ssl")
    if isinstance(verify_raw, bool):
        verify = verify_raw
    elif isinstance(verify_raw, str):
        verify = verify_raw.lower() in {"1", "true", "t", "yes", "y"}
    else:
        verify = False
    protocol = instance.get("protocol") or "https"
    port = instance.get("port", 443)
    return VyOSDeviceConfig(
        hostname=instance["host"],
        apikey=instance["api_key"].value,  # unwrap _SecureStr to get the actual key
        version=instance.get("vyos_version") or "1.5",
        protocol=protocol,
        port=port,
        verify=api_cert.verify_for(instance["id"], instance["host"], port, protocol, verify),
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


def mark_changed(instance_ids: Iterable[str], only: Optional[VyOSService] = None) -> List[Tuple[str, VyOSService]]:
    """
    Refuse the requests that read these rows before now, and take the services to retire.

    The first step of a retire, for all the rows at once and without waiting
    for anything, so that it can be taken the moment the change is committed:
    every request that read a row before now is refused
    (``device_keys.row_changed``), and the service registered now, the one
    from before the change, is the one ``retire_marked`` retires. A row with
    no service is dropped here (``device_keys.forget``).
    """
    marked: List[Tuple[str, VyOSService]] = []
    with _lock:
        for instance_id in dict.fromkeys(instance_ids):
            service = _session_device_registry.registered(instance_id)
            if only is not None and service is not only:
                continue
            device_keys.row_changed(instance_id)
            if service is None:
                _drop(instance_id)
            else:
                marked.append((instance_id, service))
    return marked


def retire_marked(marked: List[Tuple[str, VyOSService]]) -> None:
    """
    Retire the services ``mark_changed`` took, each in turn, and drop their rows.

    ``VyOSService.retire`` waits for a write the service has in flight, so
    call this off the event loop. A service stays registered until it is
    retired and its row is dropped (``device_keys.forget``), so no request
    notes another router for the row or builds another service while the old
    one still writes; and a service that took its place while this waited
    (see ``_admit``) is left alone. The row leaves its router's shared state
    until its new settings are verified against the router.
    """
    for instance_id, service in marked:
        try:
            service.retire()
        except Exception:
            # The others are retired all the same. A changed row's service is retired once rows
            # have differed from it for a while (_admit); a deleted row's stays until a restart.
            logger.exception("Could not retire the VyOS service of instance %s", instance_id)
            continue
        with _lock:
            if _session_device_registry.registered(instance_id) is service:
                _drop(instance_id)


def retire_session_service(instance_id: str, only: Optional[VyOSService] = None) -> None:
    """
    Retire the instance's VyOS service and drop the row's router.

    ``mark_changed`` and then ``retire_marked``, which waits for a write in
    flight, so call this off the event loop. For a service whose retire
    after the change was lost (``_admit``): with ``only``, nothing is done
    unless that service is the one registered.
    """
    retire_marked(mark_changed([instance_id], only))


def _drop(instance_id: str) -> None:
    """Call with ``_lock`` held."""
    device_keys.forget(instance_id)
    _session_device_registry.unregister(instance_id)
    _differing.pop(instance_id, None)
