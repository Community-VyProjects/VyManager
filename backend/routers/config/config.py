"""
Configuration Management Router

Handles the unsaved-changes diff, save, discard, and commit-confirm.
Tracks changes between running config and last saved state.
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel
from typing import Optional, Callable, Dict, Any, List, Tuple, cast
from session_vyos_service import get_live_vyos_service, require_session_instance
from fastapi_permissions import caller_is_administrator, require_instance, require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import candidate_state
import commit_confirm_state
import config_commits
import device_keys
import saved_config
import logging
from events.event_manager import event_manager, EVENT_CONFIG_DIFF
from config_candidate import kinds, masking, restore
from config_candidate.tree import DELETE, Operation, is_bare_tag_node
from config_state import node_at, reconcile_baseline, with_node_as_in
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.https import HTTPSMapper
from vyos_mappers.https.https import BASE as HTTPS_SERVICE
from vyos_mappers.pki import PKIMapper
from vyos_mappers.vrf import VrfMapper
from vyos_mappers.vrf.config_parse import vrf_member_paths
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
    # Some of them are left alone, and unsaved, by a discard.
    discard_keeps: bool = False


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


def _discard_operations(current: Dict[str, Any], target: Dict[str, Any], version: str) -> List[Operation]:
    """The operations that take the router from ``current`` back to ``target``.

    ``target`` can hold a tag node without a value (``interfaces dummy``): what
    reconciling leaves when its saved values were deleted outside VyManager.
    No router holds one, and a set of it would have the whole discard refused.
    """
    known = kinds.kinds_for(version)
    return [
        operation for operation in restore.operations_between(current, target)
        if operation["op"] == DELETE or not is_bare_tag_node(known, operation["path"])
    ]


# VyManager reaches the router through this node (the API, its keys, the
# listen address, port and allowed clients). Discard leaves it as it is: an
# unsaved change there may be what lets VyManager in, and reverting it would
# cut the router off. What the node uses is left with it (_kept_nodes): the
# API would lose its certificate or its VRF, or the router would refuse the
# discard. All of it stays in the banner, to be saved, or changed on its page.
# The discard dialog says so (``ConfigDiffResponse.discard_keeps``).
DISCARD_KEEPS: ConfigPath = tuple(HTTPS_SERVICE)


def _kept_nodes(running: Dict[str, Any], baseline: Dict[str, Any], version: str) -> List[ConfigPath]:
    """The nodes a discard leaves as they are on the router with this config.

    Beside ``service https``: the PKI objects it names, and its VRF. Of that,
    what the API needs to be in it: the VRF itself with its table, and which
    saved interfaces are in it. The rest of the VRF and an interface that is
    itself unsaved are reverted together: the VRF's protocols name its
    interfaces, and the router refuses one without the other.
    """
    https = cast(HTTPSMapper, CommandMapperRegistry.get_mapper("https", version)).parse_config(running)
    pki = cast(PKIMapper, CommandMapperRegistry.get_mapper("pki", version))
    named = https["certificates"]
    kept: List[ConfigPath] = [
        tuple(path(named[leaf]))
        for leaf, path in (
            ("certificate", pki.get_certificate_path), ("ca_certificate", pki.get_ca_path), ("dh_params", pki.get_dh_path),
        )
        if named[leaf]
    ]
    vrf = https["vrf"]
    if vrf:
        mapper = cast(VrfMapper, CommandMapperRegistry.get_mapper("vrf", version))
        kept.append(tuple(mapper.get_vrf_table_delete(vrf)))
        kept.extend(
            leaf for leaf in vrf_member_paths(running.get("interfaces"), vrf) if node_at(baseline, leaf[:-1]) is not None
        )
    return [DISCARD_KEEPS, *kept]


def _keeping(
    baseline: Dict[str, Any], running: Dict[str, Any], version: str,
) -> Tuple[Dict[str, Any], List[ConfigPath]]:
    """What a discard goes back to, and the nodes with unsaved changes that it leaves alone."""
    target, kept = baseline, []
    for node in _kept_nodes(running, baseline, version):
        target, differs = with_node_as_in(target, running, node)
        if differs:
            kept.append(node)
    return target, kept


def shown_changes(current: Dict[str, Any], saved: Dict[str, Any], version: str) -> Dict[str, Any]:
    """What differs between two config trees as clients are shown it, the secrets hidden.

    For the unsaved changes and for the diff against an archived backup.
    Each change is keyed by its path joined with dots. The key cannot be
    split back into the path (a name may hold dots), so the backend builds
    no command from it; Discard compares the two trees itself. The diff dialogs
    still split it for the commands they print (#1754).
    """
    train = kinds.train_for(version)
    added, removed, modified = _diff_by_path(current, saved)

    def shown(changes: Dict[ConfigPath, Any], node: Callable[[List[str], Any], Any]) -> Dict[str, Any]:
        out: Dict[str, Any] = {}
        # Two names that are secrets read the same once they are hidden: the
        # later ones are numbered. The last number given per name is kept, so
        # a tree with many of them (an archived backup is not our own data)
        # is not searched from 2 again for each.
        numbered: Dict[str, int] = {}
        for path, value in changes.items():
            name = key = ".".join(masking.masked(list(path), train))
            number = numbered.get(name, 1)
            while key in out:
                number += 1
                key = f"{name}({number})"
            numbered[name] = number
            out[key] = node(list(path), value)
        return out

    def hidden(path: List[str], value: Any) -> Any:
        return masking.masked_node(path, value, train)

    return {
        "has_changes": bool(added or removed or modified),
        "added": shown(added, hidden),
        "removed": shown(removed, hidden),
        "modified": shown(modified, lambda path, change: {side: hidden(path, value) for side, value in change.items()}),
        "summary": {"added": len(added), "removed": len(removed), "modified": len(modified)},
    }


def unsaved_changes(running: Dict[str, Any], baseline: Dict[str, Any], version: str) -> Dict[str, Any]:
    """The unsaved changes as clients are shown them (``ConfigDiffResponse``), the secrets in them hidden."""
    return {
        **shown_changes(running, baseline, version),
        "discard_keeps": bool(_keeping(baseline, running, version)[1]),
    }


def read_unsaved_changes(service: Any, instance_id: str, during_a_write: str) -> Dict[str, Any]:
    """``unsaved_changes`` as the router is now; ``during_a_write``: see ``saved_config.banner_trees``."""
    running, baseline = saved_config.banner_trees(service, instance_id, during_a_write=during_a_write)
    return unsaved_changes(running, baseline, service.get_version())


def _discard_unsaved(service, instance_id: str):
    """Revert the unsaved changes and reseed the baseline, as one step on the router.

    Changes in ``_kept_nodes`` are not reverted and stay unsaved.

    Returns the commit response, or None when there is nothing to discard.
    """
    with device_keys.writing(instance_id), candidate_state.live_reads():
        mark = device_keys.read_mark(instance_id)
        current_config = service.get_full_config(refresh=True)

        # Reconcile first. Without this, discard diffs against a baseline that
        # has not absorbed external changes yet, so it also reverts edits made
        # by SSH or the CLI since the last poll (#855).
        baseline = reconcile_baseline(instance_id, current_config, read=mark)
        if baseline is None:
            # Nothing has looked at this router since the backend started:
            # what is unsaved is told from its saved config.
            current_config, baseline = saved_config.seed_baseline(service, instance_id)

        target, kept = _keeping(baseline, current_config, service.get_version())
        operations = _discard_operations(current_config, target, service.get_version())
        if not operations:
            if not saved_config.same(current_config, target):
                # Only such a tag node differs: left in the baseline, it would show as unsaved until a save.
                saved_config.reseed_baseline(service, instance_id, current_config, kept)
            return None

        # A commit like any other in the router's history: it takes changes off the router.
        response = service.commit_operations(operations, history=config_commits.DISCARD)
        if response.status == 200:
            # The discard restored the reconciled baseline, but for the kept nodes.
            saved_config.reseed_baseline(service, instance_id, target, kept)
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
        instance_id = require_instance(request)["id"]
        # Changes made outside VyManager are absorbed into the baseline, so the
        # banner only reports VyManager's own pending edits. While a commit
        # runs the answer is what was last known.
        return ConfigDiffResponse(
            **await run_in_threadpool(read_unsaved_changes, service, instance_id, during_a_write="known")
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
        instance_id = require_instance(request)["id"]

        response = await run_in_threadpool(saved_config.save_boot_config, service, instance_id)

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
    for those in ``_kept_nodes``.

    Commits the operations between the running config and the saved one — no
    config file path required. Works on any VyOS setup regardless of config
    file location.
    """
    await require_write_permission(request, FeatureGroup.CONFIGURATION)
    try:
        service = get_live_vyos_service(request)
        instance_id = require_instance(request)["id"]
        response = await run_in_threadpool(_discard_unsaved, service, instance_id)
        if response is None:
            # The baseline can have moved all the same (_discard_unsaved): every open banner reads again.
            event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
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
        instance_id = require_instance(request)["id"]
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


