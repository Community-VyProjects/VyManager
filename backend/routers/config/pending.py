"""
Pending changes: what is staged for the active instance's router, and taking changes out again.

The candidate is shared by everyone who manages the router (see
``candidate_state``). Whoever may read the configuration sees every pending
change with its author. A change is taken out by its author, or by a site
administrator; nobody else can throw another user's work away.
"""

import re
from typing import List, Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import candidate_state
import commit_confirm_state
from config_candidate import kinds
from config_candidate.store import StagedChange
from fastapi_permissions import require_read_permission, require_write_permission
from org_scope import request_scoped_conn
from rbac_permissions import FeatureGroup, is_admin
from session_vyos_service import require_session_instance

router = APIRouter(prefix="/vyos/config/pending", tags=["config"])

MASK = "********"
# A staged path ends in the value as it was typed: a password before the
# router hashes it, a key, a shared secret. The list shows that a secret is
# set, not the secret.
_SECRET_NODE = re.compile(r"(password|passphrase|secret|psk|private-key|md5-key|^key$|^api-key$|community$)")


class PendingAuthor(BaseModel):
    # None for a user in another organization, and for a change staged with no user.
    name: Optional[str] = None
    mine: bool = False
    other_organization: bool = False


class PendingOperation(BaseModel):
    op: str
    path: List[str]


class PendingChange(BaseModel):
    id: str
    seq: int
    feature: str
    created_at: str
    author: PendingAuthor
    # None when the change cannot be opened with this host's key.
    operations: Optional[List[PendingOperation]] = None
    # False when it was staged while the router ran another release train.
    for_this_version: bool = True


class PendingChangesResponse(BaseModel):
    changes: List[PendingChange]


class DiscardPendingRequest(BaseModel):
    scope: Literal["mine", "all"] = "mine"


class RemovedPendingResponse(BaseModel):
    success: bool = True
    removed: int


def _masked(path: List[str]) -> List[str]:
    """The path with whatever follows a node that holds a secret hidden.

    By the node's name, wherever it is in the path: the value of a leaf
    (``... plaintext-password <typed>``) and a secret used as an object's
    name (``snmp community <name> ...``). A name that only looks like one
    is hidden too; the list is for reviewing, not for reading values back.
    """
    return [
        MASK if index and _SECRET_NODE.search(path[index - 1]) else part
        for index, part in enumerate(path)
    ]


def _is_mine(change: StagedChange, actor: Optional[commit_confirm_state.Actor]) -> bool:
    return bool(actor and actor.user_id and change.author.user_id == actor.user_id)


def _shown(change: StagedChange, actor: Optional[commit_confirm_state.Actor], train: str) -> PendingChange:
    same_org = bool(actor) and change.author.org_id == actor.org_id
    return PendingChange(
        id=change.id,
        seq=change.seq,
        feature=change.feature,
        created_at=change.created_at.isoformat(),
        author=PendingAuthor(
            name=change.author.name if same_org else None,
            mine=_is_mine(change, actor),
            other_organization=not same_org,
        ),
        operations=None if change.operations is None else [
            PendingOperation(op=operation.op, path=_masked(list(operation.path))) for operation in change.operations
        ],
        for_this_version=change.train == train,
    )


async def _may_remove_others(request: Request) -> bool:
    user = getattr(request.state, "user", None)
    if not isinstance(user, dict) or not user.get("id"):
        return False
    async with request_scoped_conn(request) as conn:
        return await is_admin(conn, user["id"])


async def _remove(request: Request, instance_id: str, wanted: List[StagedChange]) -> int:
    """Take these changes out, refusing when one is another user's and the caller is no administrator."""
    actor = commit_confirm_state.current_actor.get()
    if any(not _is_mine(change, actor) for change in wanted) and not await _may_remove_others(request):
        raise HTTPException(
            status_code=403,
            detail="Only the user who staged a change, or an administrator, can remove it.",
        )
    removed = await run_in_threadpool(candidate_state.remove, instance_id, [change.id for change in wanted])
    return len(removed)


@router.get("", response_model=PendingChangesResponse)
async def list_pending(request: Request):
    """Every change staged for the active instance's router, oldest first."""
    await require_read_permission(request, FeatureGroup.CONFIGURATION)
    instance = require_session_instance(request)
    actor = commit_confirm_state.current_actor.get()
    train = kinds.train_for(instance.get("vyos_version") or "1.5")
    changes = candidate_state.pending(instance["id"])
    return PendingChangesResponse(changes=[_shown(change, actor, train) for change in changes])


@router.delete("/{change_id}", response_model=RemovedPendingResponse)
async def remove_pending(request: Request, change_id: str):
    """Take one change out of the candidate."""
    await require_write_permission(request, FeatureGroup.CONFIGURATION)
    instance = require_session_instance(request)
    wanted = [change for change in candidate_state.pending(instance["id"]) if change.id == change_id]
    if not wanted:
        raise HTTPException(status_code=404, detail="This change is no longer pending.")
    return RemovedPendingResponse(removed=await _remove(request, instance["id"], wanted))


@router.post("/discard", response_model=RemovedPendingResponse)
async def discard_pending(request: Request, body: DiscardPendingRequest):
    """Take the caller's own changes out of the candidate, or (scope ``all``) every change."""
    await require_write_permission(request, FeatureGroup.CONFIGURATION)
    instance = require_session_instance(request)
    actor = commit_confirm_state.current_actor.get()
    changes = candidate_state.pending(instance["id"])
    wanted = [change for change in changes if body.scope == "all" or _is_mine(change, actor)]
    return RemovedPendingResponse(removed=await _remove(request, instance["id"], wanted))
