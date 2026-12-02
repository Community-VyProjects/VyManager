"""
Pending changes: what is staged for the active instance's router, committing it, and taking changes out again.

The candidate is shared by everyone who manages the router (see
``candidate_state``). Whoever may read the configuration sees every pending
change with its author. A change is taken out by its author (always: it is
theirs to withdraw), or by a site administrator with write on the
configuration; nobody else can throw another user's work away. A user
commits their own changes while they may still write what each was staged
under; committing everyone's needs write on the configuration.
"""

from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import candidate_state
import commit_confirm_state
import config_commits
import device_keys
from config_candidate import kinds, tree
from config_candidate.store import StagedChange
from fastapi_permissions import (
    is_read_only_token,
    reject_read_only_token,
    require_any_write_permission,
    require_read_permission,
    require_write_permission,
)
from org_scope import request_scoped_conn
from rbac_permissions import FeatureGroup, is_admin
from session_vyos_service import get_live_vyos_service, require_session_instance

router = APIRouter(prefix="/vyos/config/pending", tags=["config"])

MASK = "********"
# A staged path holds values as they were typed: a password before the router
# hashes it, a key, a shared secret. The list shows that one is set, not what
# it is. These are the config nodes, by name, under which everything is
# hidden. Each name is in a VyOS reference tree; tests/test_pending_changes.py
# walks both trees and fails on a node that looks like a secret's and is
# neither here nor in its list of names known to be harmless.
SECRET_NODES = frozenset({
    "area-password", "auth-key", "cak", "cisco-authentication", "client-secret", "community", "crypt-key",
    "domain-password", "encrypted-password", "ipv6-peer-interface-id-secret", "key", "local-key", "master-key", "maxmind-license-key", "md5-key",
    "otp", "passphrase", "password", "plaintext-password", "pre-shared-secret", "preshared-key", "private",
    "private-key", "psk", "remote-key", "secret", "shared-secret", "shared-secret-key", "token", "totp", "tsig-key",
})
# Hidden only as a leaf: NHRP's ``authentication <secret>``. Other leaves of
# that name hold a mode (OSPF area, stunnel) and are hidden with it. As a node
# it is a feature's whole authentication block, most of it not secret.
SECRET_LEAVES = frozenset({"authentication"})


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
    # Whether the caller may take it out: their own, or any for an administrator who may write the configuration.
    can_remove: bool = False
    # False when it was staged while the router ran another release train.
    for_this_version: bool = True


class PendingChangesResponse(BaseModel):
    changes: List[PendingChange]


class DiscardPendingRequest(BaseModel):
    scope: Literal["mine", "all"] = "mine"


class RemovedPendingResponse(BaseModel):
    success: bool = True
    removed: int


class CommitPendingRequest(BaseModel):
    scope: Literal["mine", "all"] = "all"
    # Commit although the router changed under a change since it was staged.
    force: bool = False
    # With force: the conflicts_token of the collisions the caller was shown. The commit then goes
    # over those collisions only; if the router or the chosen changes differ by now, they are reported afresh.
    acknowledged: Optional[str] = Field(default=None, max_length=64)


class PendingConflict(BaseModel):
    change_id: str
    author: PendingAuthor
    feature: str
    # The node or object that collides, and how: changed, removed or created.
    path: List[str]
    reason: str


class CommitPendingResponse(BaseModel):
    success: bool
    # How many changes left the candidate.
    committed: int = 0
    error: Optional[str] = None
    # The pending change the error is about, when it is about one (to remove it).
    change_id: Optional[str] = None
    # The router rejected the commit after applying part of it: whether that part was taken back,
    # and when it could not be in full, the operations that would take back what is still there.
    reverted: bool = False
    left_on_router: List[PendingOperation] = []
    conflicts: List[PendingConflict] = []
    # With conflicts: what to send back as ``acknowledged`` to commit over exactly these.
    conflicts_token: Optional[str] = None


def _masked(path: List[str], train: str) -> List[str]:
    """The path with everything after a node that holds a secret hidden.

    Everything, not only the next part: the secret can be an object's name
    (``snmp community <name> ...``) or sit a level further down
    (``isis area-password md5 <secret>``). An object's own name is never
    taken for a node (a user called ``password``). A path the release
    train's tree does not know is hidden after anything that could be one.
    """
    try:
        steps, value = tree.split_path(kinds.kinds_of(train), path)
    except (tree.PathError, ValueError):
        shown, hidden = [], False
        for part in path:
            shown.append(MASK if hidden else part)
            hidden = hidden or part in SECRET_NODES or part in SECRET_LEAVES
        return shown
    shown, hidden = [], False
    for step in steps:
        shown.append(MASK if hidden else step.name)
        if step.role != tree.TAG_VALUE and (
            step.name in SECRET_NODES or (step.role == tree.LEAF and step.name in SECRET_LEAVES)
        ):
            hidden = True
    if value is not None:
        shown.append(MASK if hidden else value)
    return shown


def _is_mine(change: StagedChange, actor: Optional[commit_confirm_state.Actor]) -> bool:
    return bool(actor and actor.user_id and change.author.user_id == actor.user_id)


def _shown(
    change: StagedChange, actor: Optional[commit_confirm_state.Actor], train: str,
    removes_own: bool = False, removes_others: bool = False,
) -> PendingChange:
    mine = _is_mine(change, actor)
    # Neither side's organization unknown counts as the same one.
    same_org = mine or bool(actor and actor.org_id and change.author.org_id == actor.org_id)
    return PendingChange(
        id=change.id,
        seq=change.seq,
        feature=change.feature,
        created_at=change.created_at.isoformat(),
        author=PendingAuthor(
            name=change.author.name if same_org else None,
            mine=mine,
            other_organization=not same_org,
        ),
        operations=None if change.operations is None else [
            PendingOperation(op=operation.op, path=_masked(list(operation.path), change.train))
            for operation in change.operations
        ],
        for_this_version=change.train == train,
        can_remove=removes_own if mine else removes_others,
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
    return len(await run_in_threadpool(_remove_between_commits, instance_id, [change.id for change in wanted]))


def _remove_between_commits(instance_id: str, change_ids: List[str]) -> List[str]:
    """Remove under the router's write lock: a change a running commit is sending is not "removed" under it.

    The remove waits for the commit; what the commit took is then gone and is not counted.
    """
    with device_keys.write_lock(instance_id):
        return candidate_state.remove(instance_id, change_ids)


@router.get("", response_model=PendingChangesResponse)
async def list_pending(request: Request):
    """The changes staged for the active instance's router, oldest first.

    Every change for who may read the configuration; for anyone else their
    own, which they staged from a page they may write and must be able to
    see, commit and withdraw.
    """
    try:
        await require_read_permission(request, FeatureGroup.CONFIGURATION)
        sees_all = True
    except HTTPException as refused:
        if refused.status_code != 403:
            raise
        sees_all = False
    instance = require_session_instance(request)
    actor = commit_confirm_state.current_actor.get()
    train = kinds.train_for(instance.get("vyos_version") or "1.5")
    changes = [
        change for change in candidate_state.pending(instance["id"]) if sees_all or _is_mine(change, actor)
    ]
    removes_others = False
    if any(not _is_mine(change, actor) for change in changes):
        removes_others = await _may_write_configuration(request) and await _may_remove_others(request)
    removes_own = not is_read_only_token(request)  # what remove_pending asks for one's own
    return PendingChangesResponse(
        changes=[_shown(change, actor, train, removes_own, removes_others) for change in changes],
    )


async def _may_write_configuration(request: Request) -> bool:
    try:
        await require_write_permission(request, FeatureGroup.CONFIGURATION)
    except HTTPException as refused:
        if refused.status_code != 403:
            raise
        return False
    return True


@router.delete("/{change_id}", response_model=RemovedPendingResponse)
async def remove_pending(request: Request, change_id: str):
    """Take one change out of the candidate.

    One's own for any caller but a read-only API token: what a user staged
    is theirs to withdraw, also after they lost every permission it was
    staged with. Anything else needs write on
    the configuration (and, for another user's change, an administrator).
    """
    instance = require_session_instance(request)
    actor = commit_confirm_state.current_actor.get()
    wanted = [change for change in candidate_state.pending(instance["id"]) if change.id == change_id]
    if wanted and all(_is_mine(change, actor) for change in wanted):
        reject_read_only_token(request)
    else:
        # Also for an id that is not pending: who may not remove others' changes learns nothing from it.
        await require_write_permission(request, FeatureGroup.CONFIGURATION)
    removed = await _remove(request, instance["id"], wanted)
    if not removed:
        # Not on this router, or taken out by someone else while the caller was being checked.
        raise HTTPException(status_code=404, detail="This change is no longer pending.")
    return RemovedPendingResponse(removed=removed)


@router.post("/discard", response_model=RemovedPendingResponse)
async def discard_pending(request: Request, body: Optional[DiscardPendingRequest] = None):
    """Take the caller's own changes out of the candidate, or (scope ``all``) every change.

    With no body, the caller's own. One's own for any caller but a read-only
    API token (see remove_pending); every change needs write on the
    configuration, and an administrator when one is another user's.
    """
    scope = body.scope if body else "mine"
    instance = require_session_instance(request)
    if scope == "all":
        await require_write_permission(request, FeatureGroup.CONFIGURATION)
    else:
        reject_read_only_token(request)
    actor = commit_confirm_state.current_actor.get()
    changes = candidate_state.pending(instance["id"])
    wanted = [change for change in changes if scope == "all" or _is_mine(change, actor)]
    return RemovedPendingResponse(removed=await _remove(request, instance["id"], wanted))


async def _still_allowed(request: Request, changes: List[StagedChange]) -> None:
    """Refuse (403) unless the caller may still write what each of these changes was let through on.

    A save passes its page's write check when it is staged; the groups it
    passed are kept with it. Committing one's own changes needs them again,
    as they are now: a user who lost write on a feature since does not push
    what they staged there. The refusal names every change it holds back;
    their author can always remove them. A change with no groups kept (staged before they
    were) rests on the caller still writing something on the instance, which
    the route has checked.
    """
    missing: dict = {}  # group -> what the caller lacks, or None when they may write it; asked once each
    blocked: List[str] = []
    for change in changes:
        for group in change.groups:
            if group not in missing:
                try:
                    feature = FeatureGroup(group)
                except ValueError:
                    feature = None
                    missing[group] = "a permission that no longer exists"
                if feature is not None:
                    try:
                        await require_write_permission(request, feature)
                    except HTTPException as refused:
                        if refused.status_code != 403:
                            raise
                        missing[group] = f"write access to {group.replace('_', ' ').title()}, which you no longer have"
                    else:
                        missing[group] = None
            if missing[group] is not None:
                blocked.append(f"Your pending change {change.id} (page {change.feature}) was staged with {missing[group]}.")
                break
    if blocked:
        which = "that change" if len(blocked) == 1 else "those changes"
        raise HTTPException(status_code=403, detail=" ".join(blocked) + f" Remove {which}, then commit.")


def _note_commit(
    instance_id: str, actor: Optional[commit_confirm_state.Actor], scope: str,
    chosen: Dict[str, StagedChange], outcome: Any,
) -> None:
    """Write the commit into the router's history, unless nothing was sent to the router.

    A commit that was refused, stopped by collisions, whose request never
    left (the router could not be read or reached) or that the router turned
    away before running anything (401, 403) is not history. One that
    the router already held in full is: its changes left the candidate as
    committed. The entry lists the changes that went, which can be fewer than
    were chosen (one withdrawn before the commit took the router's lock).
    """
    if outcome.response is None or outcome.response.status == 200:
        status, ids = config_commits.APPLIED, outcome.committed
    elif outcome.reverted:
        status, ids = config_commits.REVERTED, outcome.sent
    elif outcome.left:
        status, ids = config_commits.PARTIAL, outcome.sent
    elif outcome.unknown:
        status, ids = config_commits.UNKNOWN, outcome.sent
    else:
        status, ids = config_commits.FAILED, outcome.sent
    went = [chosen[change_id] for change_id in ids if change_id in chosen]
    if not went or outcome.router is None:
        return
    config_commits.record(
        device_key=outcome.router,
        instance_id=instance_id,
        actor_id=actor.user_id if actor else None,
        actor_name=actor.name if actor else None,
        actor_org_id=actor.org_id if actor else None,
        scope=scope,
        status=status,
        changes=[
            {
                "id": change.id,
                "feature": change.feature,
                "train": change.train,
                "author_id": change.author.user_id,
                "author_name": change.author.name,
                "author_org_id": change.author.org_id,
                "operations": None if change.operations is None else [
                    {"op": operation.op, "path": _masked(list(operation.path), change.train)}
                    for operation in change.operations
                ],
            }
            for change in went
        ],
        confirm_until=outcome.confirm_until,
    )


class CommittedChange(BaseModel):
    id: str
    feature: str
    author: PendingAuthor
    # None: the change could not be read when it was committed.
    operations: Optional[List[PendingOperation]] = None


class HistoryConfirmation(BaseModel):
    """The rollback timer a commit armed on the router (commit-confirm)."""

    # "pending": the timer is running. "confirmed": someone confirmed it through VyManager in time
    # (``at``, ``by``). "unconfirmed": it ran out without that, and the router went back to what it
    # had before the commit, unless the commit was confirmed on the router itself.
    state: Literal["pending", "confirmed", "unconfirmed"]
    until: str
    at: Optional[str] = None
    by: Optional[PendingAuthor] = None


class HistoryEntry(BaseModel):
    id: str
    created_at: str
    # Who committed; the name is hidden like an author's in the pending list.
    actor: PendingAuthor
    scope: str
    # "applied", "reverted" (rejected and taken back), "partial" (rejected, part of it stayed),
    # "failed" (rejected, nothing of it stayed) or "unknown" (failed; what it left is not known).
    status: str
    # None: the commit armed no rollback timer.
    confirmation: Optional[HistoryConfirmation] = None
    changes: List[CommittedChange]


class HistoryResponse(BaseModel):
    commits: List[HistoryEntry]


def _confirmation(
    entry: config_commits.Entry, actor: Optional[commit_confirm_state.Actor], now: datetime,
) -> Optional[HistoryConfirmation]:
    if entry.confirm_until is None:
        return None
    until = entry.confirm_until.isoformat()
    if entry.confirmed_at is not None:
        return HistoryConfirmation(
            state="confirmed", until=until, at=entry.confirmed_at.isoformat(),
            by=_person(entry.confirmer_id, entry.confirmer_name, entry.confirmer_org_id, actor),
        )
    return HistoryConfirmation(state="pending" if now < entry.confirm_until else "unconfirmed", until=until)


def _person(
    user_id: Optional[str], name: Optional[str], org_id: Optional[str],
    actor: Optional[commit_confirm_state.Actor],
) -> PendingAuthor:
    mine = bool(actor and actor.user_id and user_id == actor.user_id)
    # Neither side's organization unknown counts as the same one.
    same_org = mine or bool(actor and actor.org_id and org_id == actor.org_id)
    return PendingAuthor(name=name if same_org else None, mine=mine, other_organization=not same_org)


@router.get("/history", response_model=HistoryResponse)
async def commit_history(request: Request, limit: int = 50):
    """The latest commits of staged changes on this instance's router, newest first.

    Needs read on the configuration: an entry shows every committed change,
    whoever made it. Secrets were masked when the entry was written, and
    are masked again here by the names known now. A row that has not
    reached its router yet has no history to show.
    """
    await require_read_permission(request, FeatureGroup.CONFIGURATION)
    instance_id = require_session_instance(request)["id"]
    actor = commit_confirm_state.current_actor.get()
    router = candidate_state.router_of(instance_id)
    entries = await config_commits.recent(router, limit) if router else []
    now = datetime.now(timezone.utc)
    return HistoryResponse(commits=[
        HistoryEntry(
            id=entry.id,
            created_at=entry.created_at.isoformat(),
            actor=_person(entry.actor_id, entry.actor_name, entry.actor_org_id, actor),
            scope=entry.scope,
            status=entry.status,
            confirmation=_confirmation(entry, actor, now),
            changes=[
                CommittedChange(
                    id=change["id"],
                    feature=change["feature"],
                    author=_person(change.get("author_id"), change.get("author_name"), change.get("author_org_id"), actor),
                    operations=None if change.get("operations") is None else [
                        PendingOperation(op=operation["op"], path=_masked(list(operation["path"]), change.get("train") or "rolling"))
                        for operation in change["operations"]
                    ],
                )
                for change in entry.changes
            ],
        )
        for entry in entries
    ])


@router.post("/commit", response_model=CommitPendingResponse)
async def commit_pending(request: Request, body: Optional[CommitPendingRequest] = None):
    """Commit the staged changes to the router as one commit: everyone's (the default), or the caller's own.

    Nothing is committed when the router changed under a staged change since
    it was staged: the answer lists the collisions, and the caller removes
    those changes or commits again with ``force``. A commit the router
    rejects leaves every change staged and comes back with the router's error.
    """
    body = body or CommitPendingRequest()
    if body.scope == "all":
        await require_write_permission(request, FeatureGroup.CONFIGURATION)
    else:
        await require_any_write_permission(request)
    service = get_live_vyos_service(request)
    instance_id = request.state.instance["id"]
    actor = commit_confirm_state.current_actor.get()
    changes = candidate_state.pending(instance_id)
    chosen = {change.id: change for change in changes if body.scope == "all" or _is_mine(change, actor)}
    if body.scope == "mine":
        await _still_allowed(request, list(chosen.values()))

    def note(outcome: Any) -> None:
        _note_commit(instance_id, actor, body.scope, chosen, outcome)

    # Noted by the commit itself, before it lets go of the router: see commit_staged.
    outcome = await run_in_threadpool(service.commit_staged, list(chosen), body.force, body.acknowledged, note)

    if outcome.conflicts:
        train = kinds.train_for(service.get_version())
        return CommitPendingResponse(
            success=False,
            error="The router's configuration changed under a pending change since it was staged.",
            conflicts=[
                PendingConflict(
                    change_id=found["change"],
                    author=_shown(chosen[found["change"]], actor, train).author,
                    feature=chosen[found["change"]].feature,
                    path=_masked(found["path"], chosen[found["change"]].train),
                    reason=found["reason"],
                )
                for found in outcome.conflicts
            ],
            conflicts_token=outcome.report,
        )
    if outcome.refused is not None:
        return CommitPendingResponse(success=False, error=outcome.refused, change_id=outcome.change)
    if outcome.response is not None and outcome.response.status != 200:
        train = kinds.train_for(service.get_version())
        return CommitPendingResponse(
            success=False,
            error=str(outcome.response.error or "The commit failed."),
            reverted=outcome.reverted,
            left_on_router=[
                PendingOperation(op=operation["op"], path=_masked(list(operation["path"]), train))
                for operation in outcome.left
            ],
        )
    return CommitPendingResponse(success=True, committed=len(outcome.committed))
