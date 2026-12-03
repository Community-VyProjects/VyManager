"""
Configuration Management Router

Handles the unsaved-changes diff, save, discard, and commit-confirm.
Tracks changes between running config and last saved state.
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel
from typing import Optional, Dict, Any, Tuple
from session_vyos_service import get_live_vyos_service, require_session_instance
from fastapi_permissions import caller_is_administrator, require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import candidate_state
import commit_confirm_state
import config_commits
import device_keys
import saved_config
import logging
from events.event_manager import event_manager, EVENT_CONFIG_DIFF
from config_state import (
    clear_saved_config,
    get_managed_config,
    reconcile_baseline,
    set_saved_config,
    set_saved_config_except,
    shown_baseline,
    with_node_as_in,
)
from vyos_mappers.https.https import BASE as HTTPS_SERVICE
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/config", tags=["config"])


# ========================================================================
# Pydantic Models
# ========================================================================

class ConfigDiffResponse(BaseModel):
    """Response containing configuration differences."""
    has_changes: bool
    added: Dict[str, Any] = {}
    removed: Dict[str, Any] = {}
    modified: Dict[str, Any] = {}
    summary: Dict[str, int] = {}


class SaveConfigResponse(BaseModel):
    """Response from save operation."""
    success: bool
    message: str
    error: Optional[str] = None


# ========================================================================
# Helper Functions
# ========================================================================

def _normalize(value: Any) -> Any:
    """Unwrap a single-element list so ["us"] == "us": a parsed config.boot
    (an archive) gives one value of a multi leaf as a list, the live JSON as
    a string, or the other way round."""
    if isinstance(value, list) and len(value) == 1:
        return value[0]
    return value


ConfigPath = Tuple[str, ...]


def _diff_by_path(current: Dict, saved: Dict, path: ConfigPath = ()) -> tuple:
    """Compare two configuration dictionaries, node by node.

    Returns (added, removed, modified), each keyed by the path of the node as
    a tuple of its names. A name is kept whole: a tag such as ``10.0.0.0/8``
    or ``example.com`` is one name.
    """
    added: Dict[ConfigPath, Any] = {}
    removed: Dict[ConfigPath, Any] = {}
    modified: Dict[ConfigPath, Any] = {}

    for key in current:
        here = path + (key,)
        if key not in saved:
            added[here] = current[key]
        elif isinstance(current[key], dict) and isinstance(saved[key], dict):
            sub_added, sub_removed, sub_modified = _diff_by_path(current[key], saved[key], here)
            added.update(sub_added)
            removed.update(sub_removed)
            modified.update(sub_modified)
        elif _normalize(current[key]) != _normalize(saved[key]):
            modified[here] = {"old": saved[key], "new": current[key]}

    for key in saved:
        if key not in current:
            removed[path + (key,)] = saved[key]

    return added, removed, modified


def deep_diff(current: Dict, saved: Dict) -> tuple:
    """
    Recursively compare two configuration dictionaries (the unsaved-changes
    banner and the archive diff share it).

    Each change is keyed by its path joined with dots, for a client to show.
    The key cannot be split back into the path (a name may hold dots), so
    the backend builds no command from it; Discard uses the paths themselves.
    The diff dialogs still split it for the commands they print (#1754).

    Returns:
        tuple: (added, removed, modified)
    """
    return tuple(
        {".".join(path): value for path, value in changes.items()}
        for changes in _diff_by_path(current, saved)
    )


def _expand_set_ops(path_parts: list, value) -> list:
    """Recursively expand a diff value into VyOS set operations."""
    if isinstance(value, dict):
        ops = []
        for k, v in value.items():
            ops.extend(_expand_set_ops(path_parts + [k], v))
        return ops
    elif isinstance(value, list):
        return [{"op": "set", "path": path_parts + [str(item)]} for item in value]
    else:
        return [{"op": "set", "path": path_parts + [str(value)]}]


def _expand_delete_ops(path_parts: list, value) -> list:
    """Recursively expand a diff value into VyOS delete operations."""
    if isinstance(value, dict):
        # Entire subtree is new — delete at the root (VyOS removes the whole tree)
        return [{"op": "delete", "path": path_parts}]
    elif isinstance(value, list):
        return [{"op": "delete", "path": path_parts + [str(item)]} for item in value]
    else:
        return [{"op": "delete", "path": path_parts}]


def _discard_operations(added: dict, removed: dict, modified: dict) -> list:
    """Build the reverse operations needed to undo a config diff from ``_diff_by_path``."""
    operations = []
    for path, value in added.items():
        operations.extend(_expand_delete_ops(list(path), value))
    for path, value in removed.items():
        operations.extend(_expand_set_ops(list(path), value))
    for path, change in modified.items():
        path_parts = list(path)
        old, new = change["old"], change["new"]
        if isinstance(old, list) or isinstance(new, list):
            # Multi-value node: use set-difference to only touch changed items
            old_set = {str(x) for x in (old if isinstance(old, list) else [old])}
            new_set = {str(x) for x in (new if isinstance(new, list) else [new])}
            for item in new_set - old_set:  # in new but not old → delete
                operations.append({"op": "delete", "path": path_parts + [item]})
            for item in old_set - new_set:  # in old but not new → restore
                operations.append({"op": "set", "path": path_parts + [item]})
        else:
            operations.extend(_expand_set_ops(path_parts, old))
    return operations


# VyManager reaches the router through this node (the API, its keys, the
# listen address, port and allowed clients). Discard leaves it as it is: an
# unsaved change there may be what lets VyManager in, and reverting it would
# cut the router off. It stays in the banner, to be saved, or changed on the
# HTTPS page. The discard dialog says so (frontend discard-kept.ts).
DISCARD_KEEPS: Tuple[str, ...] = tuple(HTTPS_SERVICE)


def _reseed_baseline(
    service, instance_id: str, fallback: Optional[Dict[str, Any]], kept_differs: bool = False,
) -> None:
    """Make live config the saved baseline after a save or a discard.

    After a discard that left unsaved changes in the node it keeps
    (``kept_differs``), that node of the baseline stays as it was.

    The save or discard already happened on the router, so a failed re-read
    must not fail the request. Fall back to the config this operation is
    known to have left on the router (``fallback``). Only with no known state
    is the baseline dropped; reseeding it later from live config could
    swallow a VyManager edit committed in between.

    Runs on a worker under the router's write lock (see _save_boot_config and
    _discard_unsaved): the snapshots are shared by every row on the router, so
    another row's commit must not land between the operation and the re-read.
    """
    try:
        current_config = service.get_full_config(refresh=True)
    except Exception:
        logger.exception(
            "Could not re-read config for instance %s after save/discard; using the last known state",
            instance_id,
        )
        if fallback is None:
            clear_saved_config(instance_id)
            return
        current_config = fallback
    if kept_differs:
        set_saved_config_except(instance_id, current_config, DISCARD_KEEPS)
    else:
        set_saved_config(instance_id, current_config)


def _save_boot_config(service, instance_id: str):
    """Save to the boot config and reseed the baseline, as one step on the router."""
    with device_keys.write_lock(instance_id), candidate_state.live_reads():
        # Always the device default path. A client-supplied file is not accepted.
        response = service.config_file_save()
        if response.status == 200:
            # The baseline becomes the config just written to disk. If it cannot
            # be re-read, the last config VyManager produced is the best record.
            _reseed_baseline(service, instance_id, get_managed_config(instance_id))
        return response


def _discard_unsaved(service, instance_id: str):
    """Revert the unsaved changes and reseed the baseline, as one step on the router.

    Changes under ``DISCARD_KEEPS`` are not reverted and stay unsaved.

    Returns the commit response, or None when there is nothing to discard.
    """
    with device_keys.write_lock(instance_id), candidate_state.live_reads():
        current_config = service.get_full_config(refresh=True)

        # Reconcile first. Without this, discard diffs against a baseline that
        # has not absorbed external changes yet, so it also reverts edits made
        # by SSH or the CLI since the last poll (#855).
        baseline = reconcile_baseline(instance_id, current_config)
        if baseline is None:
            # Nothing has looked at this router since the backend started:
            # what is unsaved is told from its saved config.
            current_config, baseline = saved_config.seed_baseline(service, instance_id)

        target, kept_differs = with_node_as_in(baseline, current_config, DISCARD_KEEPS)
        added, removed, modified = _diff_by_path(current_config, target)
        if not added and not removed and not modified:
            return None

        # A commit like any other in the router's history: it takes changes off the router.
        response = service.commit_operations(
            _discard_operations(added, removed, modified), history=config_commits.DISCARD,
        )
        if response.status == 200:
            # The discard restored the reconciled baseline, but for the kept node.
            _reseed_baseline(service, instance_id, target, kept_differs)
        return response


# ========================================================================
# Endpoints
# ========================================================================

@router.get("/diff", response_model=ConfigDiffResponse)
async def get_config_diff(request: Request):
    """
    Compare current running config with last saved snapshot for the active instance.

    Returns structured diff showing what has been added, removed, or modified
    since the last save operation.
    """
    await require_read_permission(request, FeatureGroup.CONFIGURATION)
    try:
        service = get_live_vyos_service(request)
        instance_id = request.state.instance['id']
        current_config = await run_in_threadpool(service.get_full_config, refresh=True)

        # Absorb changes made outside VyManager into the baseline so the banner
        # only reports VyManager's own pending edits. Returns None when this
        # router has no baseline yet.
        baseline = shown_baseline(instance_id, current_config)
        if baseline is None:
            # First look at this router: the baseline is its saved config.
            current_config, baseline = await run_in_threadpool(
                saved_config.seed_shown_baseline, service, instance_id, current_config,
            )

        # Compare configurations
        added, removed, modified = deep_diff(current_config, baseline)

        has_changes = bool(added or removed or modified)

        return ConfigDiffResponse(
            has_changes=has_changes,
            added=added,
            removed=removed,
            modified=modified,
            summary={
                "added": len(added),
                "removed": len(removed),
                "modified": len(modified)
            }
        )
    except HTTPException:
        raise  # Re-raise HTTP exceptions as-is
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/save", response_model=SaveConfigResponse)
async def save_config(request: Request):
    """
    Save the current running configuration to disk for the active instance.

    This calls VyOS's config-file save operation to write the running config
    to /config/config.boot. After successful save, updates the snapshot to
    match the current config.
    """
    await require_write_permission(request, FeatureGroup.CONFIGURATION)
    try:
        service = get_live_vyos_service(request)
        instance_id = request.state.instance['id']

        response = await run_in_threadpool(_save_boot_config, service, instance_id)

        if response.status != 200:
            return SaveConfigResponse(
                success=False,
                message="Failed to save configuration",
                error=response.error or "Unknown error"
            )

        # Notify SSE subscribers that diff has changed (now empty after save)
        event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)

        return SaveConfigResponse(
            success=True,
            message="Configuration saved successfully to disk"
        )
    except HTTPException:
        raise  # Re-raise HTTP exceptions as-is
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/discard", response_model=SaveConfigResponse)
async def discard_config(request: Request):
    """
    Discard the unsaved configuration changes for the active instance, but
    for those under ``DISCARD_KEEPS``.

    Computes the reverse of the current diff (delete added, restore removed,
    revert modified) and executes those operations directly — no config file
    path required. Works on any VyOS setup regardless of config file location.
    """
    await require_write_permission(request, FeatureGroup.CONFIGURATION)
    try:
        service = get_live_vyos_service(request)
        instance_id = request.state.instance['id']
        response = await run_in_threadpool(_discard_unsaved, service, instance_id)
        if response is None:
            return SaveConfigResponse(success=True, message="No changes to discard")

        if response.status != 200:
            return SaveConfigResponse(
                success=False,
                message="Failed to discard configuration changes",
                error=response.error or "Unknown error"
            )

        event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)

        return SaveConfigResponse(
            success=True,
            message="Configuration changes discarded successfully"
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/refresh", response_model=SaveConfigResponse)
async def refresh_config(request: Request):
    """
    Force refresh the configuration cache.

    This is called after any configuration change to ensure the cache is current.
    """
    await require_read_permission(request, FeatureGroup.CONFIGURATION)
    try:
        service = get_live_vyos_service(request)
        await run_in_threadpool(service.get_full_config, refresh=True)
        return SaveConfigResponse(success=True, message="Configuration cache refreshed")
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ========================================================================
# Commit-Confirm Endpoints
# ========================================================================

class CommitConfirmStatusResponse(BaseModel):
    """commit_confirm_state.status: the same shape the SSE banner stream sends."""

    active: bool
    enabled: bool = False
    confirm_time_minutes: Optional[int] = None
    action: Optional[str] = None
    started_at: Optional[str] = None
    seconds_remaining: Optional[int] = None
    expires_at: Optional[str] = None
    started_by_name: Optional[str] = None
    started_by_known: bool = False
    unsaved_before: bool = False
    # With a pending one, from the status route only: whether THIS caller may confirm it (the
    # starter, or an administrator). The banner stream sends one status to everyone and leaves it out.
    can_confirm: Optional[bool] = None


async def _may_confirm(request: Request, session: commit_confirm_state.CommitConfirmSession) -> bool:
    """Whether the caller may confirm this session. The starter is not looked up as an
    administrator: their own confirm must not wait on, or fail with, that lookup."""
    actor = commit_confirm_state.current_actor.get()
    if commit_confirm_state.may_confirm(session, actor, False):
        return True
    return commit_confirm_state.may_confirm(session, actor, await caller_is_administrator(request))


@router.get("/commit-confirm/status", response_model=CommitConfirmStatusResponse)
async def get_commit_confirm_status(request: Request):
    """
    Get the current commit-confirm status for the active instance.

    Returns active=True with countdown info if a commit-confirm is in progress,
    or active=False if no commit-confirm is active (or it has expired).
    """
    await require_read_permission(request, FeatureGroup.CONFIGURATION)
    try:
        # Same no-instance 400 as the sibling handlers, without building a
        # service: whether this row arms one comes from the instance row, and
        # the router's action from its last config read (known_action).
        instance = require_session_instance(request)
        enabled = bool(instance.get("commit_confirm_enabled")) and commit_confirm_state.supports_commit_confirm(
            instance.get("vyos_version"))
        # One read of the session: what the reply says and whether the caller may confirm are about the same timer.
        session = commit_confirm_state.get_active(instance["id"])
        status = commit_confirm_state.describe(session, instance["id"], enabled)
        if session is not None:
            status["can_confirm"] = await _may_confirm(request, session)
        return CommitConfirmStatusResponse(**status)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in /config/commit-confirm/status")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/commit-confirm/confirm", response_model=SaveConfigResponse)
async def confirm_commit(request: Request):
    """
    Confirm the active commit-confirm, stopping the rollback timer.

    This makes the previously applied changes permanent. It does not save
    them to disk; the unsaved-changes banner still offers Save.

    Only the user who started it, or an administrator, may (403 otherwise):
    the others on the router wait for them, or for the timer.
    """
    await require_write_permission(request, FeatureGroup.CONFIGURATION)
    try:
        service = get_live_vyos_service(request)
        instance_id = request.state.instance["id"]
        actor = commit_confirm_state.current_actor.get()
        # Asked before the router's write lock is taken (the lookup is a database read). The
        # answer is about the caller; which timer it applies to is decided under the lock.
        pending = commit_confirm_state.blocking(instance_id)
        administrator = (
            pending is not None
            and not commit_confirm_state.may_confirm(pending, actor, False)
            and await caller_is_administrator(request)
        )

        response = await run_in_threadpool(
            service.confirm_commit, instance_id,
            lambda session: commit_confirm_state.may_confirm(session, actor, administrator),
        )

        if response.status != 200:
            return SaveConfigResponse(
                success=False,
                message="Failed to confirm commit",
                error=response.error or "Unknown error",
            )

        # A confirm changes no config: the commit-confirm commit already
        # recorded its managed snapshot, and confirm_commit notified the
        # banner subscribers.
        return SaveConfigResponse(
            success=True,
            message="Commit confirmed — changes are live. Save configuration when ready.",
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in /config/commit-confirm/confirm")
        raise HTTPException(status_code=500, detail="Internal server error")


