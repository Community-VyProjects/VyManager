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
from typing import Any, Dict, List, Literal, Optional, Tuple

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pyvyos.core.rest_client import ApiResponse
from starlette.concurrency import run_in_threadpool

import candidate_state
import commit_confirm_state
import config_commits
import device_keys
from config_candidate import kinds, masking, net
from config_candidate.store import StagedChange
from fastapi_permissions import (
    is_read_only_token,
    reject_read_only_token,
    require_any_write_permission,
    require_read_permission,
    caller_is_administrator,
    require_write_permission,
)
from rbac_permissions import FeatureGroup
from session_vyos_service import get_live_vyos_service, require_session_instance

router = APIRouter(prefix="/vyos/config/pending", tags=["config"])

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


class PendingDiffLine(BaseModel):
    """One line of the router's config as the pending changes would leave it (see ``net.diff_lines``)."""

    depth: int
    # "same" for a line shown for context (or, with ``more``, for that many unchanged entries left out).
    status: Literal["same", "added", "removed", "changed"]
    # The words of the line as printed, secrets masked: a node, a tag node and its value, or a leaf and one value.
    words: List[str]
    # For a changed leaf: the line as the router has it now.
    old_words: Optional[List[str]] = None
    more: int = 0
    # The pending changes that make this line differ (ids from ``changes``).
    changes: List[str] = []


class PendingDiffChange(BaseModel):
    id: str
    author: PendingAuthor


class PendingDiffResponse(BaseModel):
    lines: List[PendingDiffLine]
    changes: List[PendingDiffChange]
    # Changes not in the comparison: they cannot be read here, were staged for another VyOS
    # release, no longer fit the configuration tree, or are the caller's own but were staged with
    # a write permission the caller no longer has (see pending_diff).
    left_out: List[str] = []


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


def _is_mine(change: StagedChange, actor: Optional[commit_confirm_state.Actor]) -> bool:
    return bool(actor and actor.user_id and change.author.user_id == actor.user_id)


def _shown(
    change: StagedChange, actor: Optional[commit_confirm_state.Actor], train: str,
    removes_own: bool = False, removes_others: bool = False,
) -> PendingChange:
    mine = _is_mine(change, actor)
    return PendingChange(
        id=change.id,
        seq=change.seq,
        feature=change.feature,
        created_at=change.created_at.isoformat(),
        author=_author(change, actor),
        operations=None if change.operations is None else [
            PendingOperation(op=operation.op, path=masking.masked(list(operation.path), change.train))
            for operation in change.operations
        ],
        for_this_version=change.train == train,
        can_remove=removes_own if mine else removes_others,
    )


async def _may_remove_others(request: Request) -> bool:
    return await caller_is_administrator(request)


async def _remove(request: Request, instance_id: str, wanted: List[StagedChange]) -> int:
    """Take these changes out, refusing when one is another user's and the caller is no administrator."""
    actor = commit_confirm_state.current_actor.get()
    if any(not _is_mine(change, actor) for change in wanted) and not await _may_remove_others(request):
        raise HTTPException(
            status_code=403,
            detail="Only the user who staged a change, or an administrator, can remove it.",
        )
    return len(await run_in_threadpool(_remove_between_commits, instance_id, wanted, actor))


def _note_removal(
    router: str, instance_id: str, actor: Optional[commit_confirm_state.Actor], others: List[StagedChange],
) -> None:
    """Write into the router's history that other users' staged changes were taken out.

    Their authors are told through it (the entry is announced like a commit),
    and it stays to be looked up. What a user takes out of their own is not
    history.
    """
    if not others:
        return
    config_commits.record(
        device_key=router,
        instance_id=instance_id,
        actor_id=actor.user_id if actor else None,
        actor_name=actor.name if actor else None,
        actor_org_id=actor.org_id if actor else None,
        scope=config_commits.REMOVE,
        status=config_commits.REMOVED,
        changes=[_noted(change) for change in others],
    )


def _noted(change: StagedChange) -> Dict[str, Any]:
    """A staged change as a history entry keeps it: secrets masked, so it needs no key to read."""
    return {
        "id": change.id,
        "feature": change.feature,
        "train": change.train,
        "author_id": change.author.user_id,
        "author_name": change.author.name,
        "author_org_id": change.author.org_id,
        "operations": None if change.operations is None else [
            {"op": operation.op, "path": masking.masked(list(operation.path), change.train)}
            for operation in change.operations
        ],
    }


def _remove_between_commits(
    instance_id: str, wanted: List[StagedChange], actor: Optional[commit_confirm_state.Actor],
) -> List[str]:
    """Remove under the router's write lock: a change a running commit is sending is not "removed" under it.

    The remove waits for the commit; what the commit took is then gone and is not counted.
    The router is looked up once, for the removal and for its history entry (the row can stop
    being verified meanwhile), and the entry is noted before the lock is let go, so it comes
    before the next commit's. It notes the changes as they are under the lock: one cut down
    by a later save since the caller read it keeps its id.
    """
    with device_keys.write_lock(instance_id):
        router = candidate_state.router_of(instance_id)
        if router is None:
            return []
        ids = {change.id for change in wanted}
        held = [change for change in candidate_state.pending_on(router) if change.id in ids]
        removed = candidate_state.remove_on(router, [change.id for change in held])
        _note_removal(
            router, instance_id, actor,
            [change for change in held if change.id in removed and not _is_mine(change, actor)],
        )
        return removed


async def _visible(request: Request) -> Tuple[List[StagedChange], bool]:
    """The pending changes the caller may see, and whether that is all of them.

    All of them with read on the configuration, else the caller's own.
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
    return [change for change in candidate_state.pending(instance["id"]) if sees_all or _is_mine(change, actor)], sees_all


@router.get("", response_model=PendingChangesResponse)
async def list_pending(request: Request):
    """The changes staged for the active instance's router, oldest first.

    Every change for who may read the configuration; for anyone else their
    own, which they staged from a page they may write and must be able to
    see, commit and withdraw.
    """
    changes, _sees_all = await _visible(request)
    instance = require_session_instance(request)
    actor = commit_confirm_state.current_actor.get()
    train = kinds.train_for(instance.get("vyos_version") or "1.5")
    removes_others = False
    if any(not _is_mine(change, actor) for change in changes):
        removes_others = await _may_write_configuration(request) and await _may_remove_others(request)
    removes_own = not is_read_only_token(request)  # what remove_pending asks for one's own
    return PendingChangesResponse(
        changes=[_shown(change, actor, train, removes_own, removes_others) for change in changes],
    )


# A config read the router refused or did not answer, as the review is told: never the
# router's own 401/403 (the browser would take it for its own session), never its text.
_REVIEW_READ_FAILED = "The router's configuration could not be read, so the pending changes cannot be compared with it."


def _review(live: Dict[str, Any], version: str, changes: List[StagedChange]) -> Tuple[List[net.DiffLine], List[str]]:
    """The lines of the comparison, and the changes left out of it."""
    return net.diff_lines(
        live, kinds.kinds_for(version), kinds.train_for(version), [net.ChangeOps.of(change) for change in changes],
    )


async def _writes_something(request: Request) -> bool:
    try:
        await require_any_write_permission(request)
    except HTTPException as refused:
        if refused.status_code != 403:
            raise
        return False
    return True


@router.get("/diff", response_model=PendingDiffResponse)
async def pending_diff(request: Request):
    """The router's configuration with the pending changes highlighted: what a commit would change.

    The router's config is read afresh and the pending changes the caller
    may see (see list_pending) are laid over it in order; only what then
    differs is listed, with the nodes above it for context. Each line that
    differs names the changes behind it. Secrets are masked as in the list.

    The comparison shows the router's values around and under what a change
    touches. A caller without read on the configuration gets it only for
    their own changes that they may still write where they were staged (the
    check a commit of their own makes, see _still_allowed); their other
    changes are left out, so a user who lost those permissions reads nothing
    of the router through the changes they kept.
    """
    changes, sees_all = await _visible(request)
    actor = commit_confirm_state.current_actor.get()
    withheld: List[str] = []
    if not sees_all and changes:
        if await _writes_something(request):
            blocked = {change.id for change, _lacking in await _held_back(request, changes)}
        else:
            blocked = {change.id for change in changes}
        withheld = [change.id for change in changes if change.id in blocked]
        changes = [change for change in changes if change.id not in blocked]
    if not changes:
        return PendingDiffResponse(lines=[], changes=[], left_out=withheld)
    service = get_live_vyos_service(request)
    read = await run_in_threadpool(service.read_for_review)
    if isinstance(read, ApiResponse):
        raise HTTPException(status_code=502 if read.status in (401, 403) else read.status, detail=_REVIEW_READ_FAILED)
    lines, left_out = await run_in_threadpool(_review, read, service.get_version(), changes)
    return PendingDiffResponse(
        lines=[
            PendingDiffLine(
                depth=line.depth, status=line.status, words=line.words, old_words=line.old_words,
                more=line.more, changes=line.changes,
            )
            for line in lines
        ],
        changes=[PendingDiffChange(id=change.id, author=_author(change, actor)) for change in changes],
        left_out=withheld + left_out,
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


async def _held_back(request: Request, changes: List[StagedChange]) -> List[Tuple[StagedChange, str]]:
    """The changes whose kept write groups the caller no longer has, each with what they lack.

    A save passes its page's write check when it is staged; the groups it
    passed are kept with it. A change with no groups kept (staged before they
    were) is never held back here: it rests on the caller still writing
    something on the instance, which the caller of this checks.
    """
    missing: dict = {}  # group -> what the caller lacks, or None when they may write it; asked once each
    blocked: List[Tuple[StagedChange, str]] = []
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
                blocked.append((change, missing[group]))
                break
    return blocked


async def _still_allowed(request: Request, changes: List[StagedChange]) -> None:
    """Refuse (403) unless the caller may still write what each of these changes was let through on.

    Committing one's own changes needs the write groups they were staged
    with again, as they are now (see _held_back): a user who lost write on a
    feature since does not push what they staged there. The refusal names
    every change it holds back; their author can always remove them. A
    change with no groups kept rests on the caller still writing something
    on the instance, which the route has checked.
    """
    blocked = [
        f"Your pending change {change.id} (page {change.feature}) was staged with {lacking}."
        for change, lacking in await _held_back(request, changes)
    ]
    if blocked:
        which = "that change" if len(blocked) == 1 else "those changes"
        raise HTTPException(status_code=403, detail=" ".join(blocked) + f" Remove {which}, then commit.")


def _note_commit(
    instance_id: str, actor: Optional[commit_confirm_state.Actor], scope: str, outcome: Any,
) -> None:
    """Write the commit into the router's history, unless nothing was sent to the router.

    A commit that was refused, stopped by collisions, whose request never
    left (the router could not be read or reached) or that the router turned
    away before running anything (401, 403) is not history. One that
    the router already held in full is: its changes left the candidate as
    committed. The entry lists the changes that went, which can be fewer than
    were chosen (one withdrawn before the commit took the router's lock), as
    the commit read them under that lock (``outcome.changes``).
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
    held = {change.id: change for change in outcome.changes}
    went = [held[change_id] for change_id in ids if change_id in held]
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
        changes=[_noted(change) for change in went],
        confirm_until=outcome.confirm_until,
    )


class CommittedChange(BaseModel):
    id: str
    # The page it was made on; None for a commit that did not go through staging.
    feature: Optional[str] = None
    author: PendingAuthor
    # None: the change could not be read when it was committed (scope "remove": when it was taken out).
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
    # Who committed (for scope "remove": who took the changes out); the name is hidden like an
    # author's in the pending list.
    actor: PendingAuthor
    # What was committed. Staged changes: "all" or "mine". Not through staging: "direct" (operations
    # committed at once: an API token, a page that acts on the router itself), "restore" (a config
    # archive loaded; it lists no changes) or "discard" (the unsaved changes taken off the router).
    # "remove" is no commit: the actor took these staged changes of other users out before any commit.
    scope: str
    # "applied", "reverted" (rejected and taken back), "partial" (rejected, part of it stayed),
    # "failed" (rejected, nothing of it stayed), "unknown" (failed; what it left is not known) or,
    # for a commit not through staging, "rejected" (nothing takes it back: part of it can have stayed).
    # "removed" for scope "remove": nothing was sent to the router.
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


def _author(change: StagedChange, actor: Optional[commit_confirm_state.Actor]) -> PendingAuthor:
    return _person(change.author.user_id, change.author.name, change.author.org_id, actor)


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
    """The latest commits VyManager sent to this instance's router, newest first.

    Among them, as entries of scope ``remove``, the times someone took other
    users' staged changes out. Needs read on the configuration: an entry
    shows every change committed (or taken out), whoever made it. Secrets were masked when the entry was written, and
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
                    feature=change.get("feature"),
                    author=_person(change.get("author_id"), change.get("author_name"), change.get("author_org_id"), actor),
                    operations=None if change.get("operations") is None else [
                        PendingOperation(op=operation["op"], path=masking.masked(list(operation["path"]), change.get("train") or "rolling"))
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
        _note_commit(instance_id, actor, body.scope, outcome)

    # Noted by the commit itself, before it lets go of the router: see commit_staged.
    outcome = await run_in_threadpool(service.commit_staged, list(chosen), body.force, body.acknowledged, note)

    if outcome.conflicts:
        return CommitPendingResponse(
            success=False,
            error="The router's configuration changed under a pending change since it was staged.",
            conflicts=[
                PendingConflict(
                    change_id=found["change"],
                    author=_author(chosen[found["change"]], actor),
                    feature=chosen[found["change"]].feature,
                    path=masking.masked(found["path"], chosen[found["change"]].train),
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
                PendingOperation(op=operation["op"], path=masking.masked(list(operation["path"]), train))
                for operation in outcome.left
            ],
        )
    return CommitPendingResponse(success=True, committed=len(outcome.committed))
