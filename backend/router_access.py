"""What VyManager sets up on a router so that it can manage it (#2166).

Changes, each offered on its own: GraphQL with key authentication on the
router's API, a login user of VyManager's own (``MANAGED_USER``, key only)
holding the instance's public key under a key name that names the instance,
a certificate of its own for the router's API, so that the pinned one outlives
image upgrades (``own_certificate``), and a firewall rule that limits the API
and SSH ports on the WAN to VyManager (``wan_access``), which is not made
unless the user picks it.
The plan says which of them the router still lacks. Applying them stages the
operations as one change of the calling user and commits exactly that change,
so the commit goes the way every commit of staged changes goes (the
instance's commit-confirm setting, the history entry) and nobody else's
pending change goes with it. Then a new certificate is waited for and the
config saved, and the SSH login is tried with the instance's
key, which pins the router's host key on first use.

The removal takes the instance's key off the router again, and the user with
it when no other key is left under it.

Nobody may be connected to the router, so nobody would see that it runs an
unsaved change (#2234): setup and removal save the config themselves when
VyManager's own nodes are all that is unsaved (``save_own``), and say so when
they are not. The row keeps a removed key until its removal is saved.

What is sent is decided with the router's write lock held, from a read made
under it: several instances can name one router, and each keeps its own key
under the one managed user.

A row whose SSH username is another one is the administrator's own user:
nothing about SSH is offered for it.
"""

import asyncio
import contextlib
import copy
import logging
from dataclasses import dataclass, replace
from typing import (
    Any, AsyncContextManager, Callable, Dict, Iterator, List, Optional, Protocol, Sequence, Set, Tuple, Union, cast,
)

import asyncssh
import requests
from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

import candidate_state
import commit_confirm_state
import config_commits
import config_revisions
import device_keys
import own_certificate
import router_save
import saved_config
import wan_access
from appliance_mode import is_appliance
from config_candidate import kinds, tree
from managed_instance import write_ssh_key
from ssh_key_manager import Keypair, generate_keypair, open_private_key
from utils import api_cert
from utils.ssh import SshHostKeyRejected, connect as connect_ssh
from vyos_builders.base import BatchBuilder
from vyos_builders.https import HTTPSBatchBuilder
from vyos_builders.system import SystemBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.https import HTTPSMapper
from vyos_service import RouterRefusedRead, StagedCommit, VyOSService, certificate_refused

logger = logging.getLogger(__name__)

MANAGED_USER = "vymanager"
KEY_TYPE = "ssh-ed25519"
# Shown in place of the key in the plan of a row that has none yet: one is made when the plan is applied.
KEY_PLACEHOLDER = "<key>"
# The page the staged change is filed under.
FEATURE = "sites/router-access"
SSH_TIMEOUT_SECONDS = 15

GRAPHQL = "graphql"
SSH = "ssh"
WAN = "wan"
# Also the step that sees the certificate through once it is committed.
OWN_CERTIFICATE = "own_certificate"

API_STEP = "api"
COMMIT_STEP = "commit"
CONFIRM_STEP = "confirm"
SAVE_STEP = "save"
SSH_STEP = "ssh"

OK = "ok"
FAILED = "failed"
SKIPPED = "skipped"

UNREACHABLE = "unreachable"
REFUSED = "refused"
CERTIFICATE = "certificate"
REJECTED = "rejected"
OUTCOME_UNKNOWN = "outcome_unknown"
CONFLICT = "conflict"
COMMIT_CONFIRM_PENDING = router_save.COMMIT_CONFIRM_PENDING
NOT_STAGED = "not_staged"
ALREADY_PENDING = "already_pending"
CONFIRM_FAILED = "confirm_failed"
SSH_UNREACHABLE = "ssh_unreachable"
SSH_LOGIN = "ssh_login"
SSH_HOST_KEY = "ssh_host_key"
KEY_STORAGE = "key_storage"
INSTANCE_CHANGED = router_save.INSTANCE_CHANGED
BUSY = "busy"
SAVE_FAILED = router_save.SAVE_FAILED
UNSAVED_CHANGES = "unsaved_changes"
SAVED_UNKNOWN = "saved_unknown"
CERTIFICATE_UNFINISHED = "certificate_unfinished"

Operations = List[Dict[str, Any]]
Config = Dict[str, Any]
# Opens a short database connection that may read and write the instance's row, committed when it is left.
OpenConn = Callable[[], AsyncContextManager[Any]]
# The columns of an instance row a ``Row`` is made from (``Row.of``).
ROW_COLUMNS = 'id AS instance_id, host, "sshPort", "sshUsername", "sshPublicKey", "sshEncryptedPrivKey", "sshKeyNonce", "sshKeyConfigured"'
# What to send to a router, given its config as read with its write lock held, or why nothing can be;
# no operations: nothing is sent.
Decide = Callable[[Config], Union[Operations, "Failure"]]


@dataclass(frozen=True)
class Row:
    """What the flow needs of an instance row, as it was read. The row's writes are made only to a row still like it."""

    instance_id: str
    host: str
    ssh_port: int
    ssh_username: Optional[str]
    public_key: Optional[str]
    encrypted_private_key: Optional[str]
    key_nonce: Optional[str]
    key_configured: bool

    @classmethod
    def of(cls, record: Any) -> "Row":
        """The row of a database record that holds ``ROW_COLUMNS``."""
        return cls(
            instance_id=record["instance_id"],
            host=record["host"],
            ssh_port=record["sshPort"],
            ssh_username=record["sshUsername"] or None,
            public_key=record["sshPublicKey"],
            encrypted_private_key=record["sshEncryptedPrivKey"],
            key_nonce=record["sshKeyNonce"],
            key_configured=bool(record["sshKeyConfigured"]),
        )

    @property
    def custom_user(self) -> bool:
        return bool(self.ssh_username) and self.ssh_username != MANAGED_USER

    @property
    def keypair(self) -> Optional[Keypair]:
        """None unless the row stores the whole keypair."""
        if not (self.public_key and self.encrypted_private_key and self.key_nonce):
            return None
        return Keypair(self.public_key, self.encrypted_private_key, self.key_nonce)

    def holding(self, keypair: Keypair) -> "Row":
        """The row once ``Store.save_keypair`` wrote this keypair to it."""
        return replace(
            self, public_key=keypair.public_key, encrypted_private_key=keypair.encrypted_private_key,
            key_nonce=keypair.nonce, ssh_username=MANAGED_USER, key_configured=False,
        )

    def working(self) -> "Row":
        """The row once ``Store.key_works`` wrote to it."""
        return replace(self, ssh_username=MANAGED_USER, key_configured=True)


@dataclass(frozen=True)
class Change:
    id: str
    # False: the router already holds it.
    needed: bool
    operations: Operations

    @property
    def commands(self) -> List[str]:
        """The commands that would be sent as text; none for a change that is not needed."""
        return command_lines(self.operations) if self.needed else []


def command_lines(operations: Operations) -> List[str]:
    """Operations as the commands that would be typed on the router."""
    return [
        " ".join([operation["op"], *(f"'{part}'" if " " in part else part for part in operation["path"])])
        for operation in operations
    ]


@dataclass(frozen=True)
class Failure:
    reason: str
    # Text of the router or of VyManager's staging that can be shown; never an exception's.
    detail: Optional[str] = None


@dataclass(frozen=True)
class Step:
    id: str
    status: str
    reason: Optional[str] = None
    detail: Optional[str] = None

    @property
    def failure(self) -> Optional[Failure]:
        return None if self.reason is None else Failure(self.reason, self.detail)


def _failed(step: str, failure: Failure) -> Step:
    return Step(step, FAILED, failure.reason, failure.detail)


class Store(Protocol):
    """The instance row, as the flow writes it. No call is made while the router is waited for.

    ``row`` is the row as the flow knows it. Each write is made only to a row
    that still has that host, SSH port, stored public key and SSH username,
    and returns whether it wrote: False for an instance deleted or edited
    meanwhile.
    """

    async def save_keypair(self, row: Row, keypair: Keypair) -> bool:
        """Keep a new keypair for the managed user (``Row.holding``); the key is not known to work yet."""
        ...

    async def key_works(self, row: Row) -> bool:
        """The managed user logged in with the row's key."""
        ...

    async def key_off(self, row: Row) -> bool:
        """The row's key is off the router but not out of its saved config: it works no more, and is kept."""
        ...

    async def clear_key(self, row: Row) -> bool:
        """The row's key is off the router: forget it, and the managed user as the row's SSH user."""
        ...


class RowStore:
    """``Store`` on the instance row: each write is a short unit of work of its own.

    ``unit_of_work`` opens one.
    """

    def __init__(self, unit_of_work: OpenConn) -> None:
        self._unit_of_work = unit_of_work

    async def save_keypair(self, row: Row, keypair: Keypair) -> bool:
        async with self._unit_of_work() as conn:
            return await write_ssh_key(
                conn, row.instance_id, keypair=keypair, configured=False, username=MANAGED_USER, as_read=row,
            )

    async def key_works(self, row: Row) -> bool:
        async with self._unit_of_work() as conn:
            return await write_ssh_key(conn, row.instance_id, configured=True, username=MANAGED_USER, as_read=row)

    async def key_off(self, row: Row) -> bool:
        async with self._unit_of_work() as conn:
            return await write_ssh_key(conn, row.instance_id, configured=False, username=MANAGED_USER, as_read=row)

    async def clear_key(self, row: Row) -> bool:
        async with self._unit_of_work() as conn:
            return await write_ssh_key(conn, row.instance_id, keypair=None, configured=False, username=None, as_read=row)


# ============================================================================
# The plan
# ============================================================================

def key_name(instance_id: str) -> str:
    """The name the instance's key has under the managed user on the router."""
    return f"{MANAGED_USER}-{instance_id}"


def _key_body(keypair: Optional[Keypair]) -> Optional[str]:
    """The base64 body of the stored OpenSSH public key line (``<type> <body>``)."""
    parts = keypair.public_key.split() if keypair is not None else []
    return parts[1] if len(parts) > 1 else None


def _managed_keys(config: Config) -> Optional[Dict[str, Any]]:
    """The managed user's public keys on the router by name; None when the router has no such user.

    Read from the config tree: the System mapper's ``parse_config`` leaves the key bodies out.
    """
    node: Any = config
    for name in ("system", "login", "user"):
        node = node.get(name) if isinstance(node, dict) else None
    if not isinstance(node, dict) or MANAGED_USER not in node:
        return None
    for name in (MANAGED_USER, "authentication", "public-keys"):
        node = node.get(name) if isinstance(node, dict) else None
    return node if isinstance(node, dict) else {}


def graphql_operations(version: str) -> Operations:
    return HTTPSBatchBuilder(version).set_api_graphql().set_api_graphql_auth_type("key").get_operations()


def ssh_operations(version: str, instance_id: str, key_body: Optional[str]) -> Operations:
    """None: the key is made when the plan is applied, so the command to show names a placeholder.

    The builder takes only base64, so the placeholder goes in after it.
    """
    name = key_name(instance_id)
    operations = (
        SystemBatchBuilder(version)
        .set_user_public_key_type(MANAGED_USER, name, KEY_TYPE)
        .set_user_public_key(MANAGED_USER, name, key_body or "AAAA")
        .get_operations()
    )
    if key_body is None:
        *start, last = operations
        return [*start, {**last, "path": [*last["path"][:-1], KEY_PLACEHOLDER]}]
    return operations


def removal_operations(config: Config, version: str, instance_id: str) -> Operations:
    """What takes the instance's key off the router: the whole user when it is the user's only key."""
    keys = _managed_keys(config)
    name = key_name(instance_id)
    if keys is None or name not in keys:
        return []
    builder = SystemBatchBuilder(version)
    if len(keys) == 1:
        builder.delete_login_user(MANAGED_USER)
    else:
        builder.delete_user_public_key(MANAGED_USER, name)
    return builder.get_operations()


def plan(
    config: Config, version: str, row: Row,
    endpoint: Optional[api_cert.Endpoint] = None,
    certificate: own_certificate.Certificate = own_certificate.PLACEHOLDER,
) -> List[Change]:
    """The changes that apply to this row, each with whether the router's config still lacks it.

    GraphQL is lacking when ``service https api graphql`` is absent; one that
    is there is left as it is, whatever its authentication. The SSH change is
    lacking unless the router holds the row's stored key, type and body, under
    this instance's key name, and that key opens (``usable_keypair``): one
    that does not is replaced when the plan is applied, so the plan is that of
    a row with no key. A change that is not lacking has no commands.

    The API's own certificate is offered to a row whose certificate is pinned
    at ``endpoint`` (None: it is not pinned). It is lacking while the API has
    none, and also, with nothing to send, while one VyManager sent is not seen
    through (``own_certificate.finish``). ``certificate`` is the one to send.

    The WAN limit is lacking unless it is in place on some interface
    (``wan_access.limited_on``), and is left out for a router with no interface
    it can be on. Its operations wait for the user's choice (``wan_change``),
    so there are none here. An appliance is never offered it: its traffic
    stays on the box.
    """
    https = cast(HTTPSMapper, CommandMapperRegistry.get_mapper("https", version)).parse_config(config)
    changes = [Change(GRAPHQL, not https["api"]["graphql"]["enabled"], graphql_operations(version))]
    if not row.custom_user:
        body = _key_body(usable_keypair(row))
        held = (_managed_keys(config) or {}).get(key_name(row.instance_id))
        on_router = (
            body is not None and isinstance(held, dict)
            and held.get("type") == KEY_TYPE and held.get("key") == body
        )
        changes.append(
            Change(SSH, not on_router, ssh_operations(version, row.instance_id, body))
        )
    if endpoint is not None:
        sent = own_certificate.operations(config, version, certificate)
        changes.append(Change(OWN_CERTIFICATE, bool(sent) or api_cert.replacing(endpoint), sent))
    if not is_appliance() and wan_access.interfaces(config):
        changes.append(Change(WAN, not wan_access.limited_on(config, version), []))
    return changes


def wan_change(service: VyOSService, config: Config, limit: wan_access.Limit) -> Union[Operations, Failure]:
    """What the WAN limit would send, given the router's config, or why it cannot be made. Waits for the router."""
    decided = wan_access.operations(config, service.get_version(), limit, wan_access.source_of(service, config))
    return Failure(decided.reason, decided.detail) if isinstance(decided, wan_access.Refusal) else decided


# ============================================================================
# The router
# ============================================================================

def read_config(service: VyOSService) -> Union[Config, Failure]:
    """The router's own config, read afresh, or why its API did not give it."""
    try:
        with candidate_state.live_reads():
            return service.get_full_config(refresh=True)
    except RouterRefusedRead:
        return Failure(REFUSED)
    except requests.exceptions.RequestException as exc:
        refused = certificate_refused(exc)
        if refused is not None:
            return Failure(CERTIFICATE, refused)
        logger.warning(
            "Config read for router access of instance %s failed: %s", service.config.instance_id, type(exc).__name__,
        )
        return Failure(UNREACHABLE)
    except ValueError:
        # Another answer than a config: its text can hold anything, so it is not logged.
        logger.warning("Config read for router access of instance %s gave no config", service.config.instance_id)
        return Failure(UNREACHABLE)


def _unanswered(status: int) -> Failure:
    """A request the router's API did not carry out, for a reason that is not the request's."""
    return Failure(REFUSED if status in (401, 403) else UNREACHABLE)


def _batch(version: str, operations: Operations) -> BatchBuilder:
    batch = BatchBuilder(version)
    for operation in operations:
        if operation["op"] == "set":
            batch.add_set(operation["path"])
        else:
            batch.add_delete(operation["path"])
    return batch


def _nodes(known: kinds.Kinds, paths: Sequence[Sequence[str]]) -> Optional[List[List[str]]]:
    """The config node each path is on (the path without a leaf's value); None when one cannot be placed."""
    try:
        return [tree.node_path(known, path) for path in paths]
    except tree.PathError:
        return None


def _touches_pending(router: str, version: str, operations: Operations) -> bool:
    """Whether a pending change on the router, anyone's, has an operation on a node of these, above it or below it.

    Nodes, not paths with their values: another value for the same leaf is on
    the same node. Staging on top of such a change would not stage what it
    already holds, and would fold the caller's own earlier operations on the
    node into the new change, which a withdraw then takes away with it. A
    change that cannot be read, and an operation the reference tree cannot
    place, are taken to touch them: one of these only when something is
    pending, since with nothing pending the staging says why it cannot be
    placed.
    """
    pending = candidate_state.pending_on(router)
    ours = _nodes(kinds.kinds_for(version), [operation["path"] for operation in operations])
    if ours is None:
        return bool(pending)
    for change in pending:
        if change.operations is None:
            return True
        theirs = _nodes(kinds.kinds_of(change.train), [operation.path for operation in change.operations])
        if theirs is None:
            return True
        if any(their[:len(own)] == own[:len(their)] for their in theirs for own in ours):
            return True
    return False


def _stage(service: VyOSService, operations: Operations, feature: str) -> Union[str, Failure]:
    """Stage the operations as one change of the acting user; its id, or why nothing was staged.

    ``feature`` is the page the change is filed under.
    """
    version = service.get_version()
    if _touches_pending(device_keys.candidate_key(service.config.instance_id), version, operations):
        return Failure(ALREADY_PENDING)
    marked = candidate_state.staging_feature.set(feature)
    # Decided from the router as it is now, not from the config a page of this request was built from.
    built_from = config_revisions.base.set(None)
    try:
        response = service.execute_batch(_batch(version, operations))
    finally:
        config_revisions.base.reset(built_from)
        candidate_state.staging_feature.reset(marked)
    if response.status == 400:
        return Failure(NOT_STAGED, str(response.error or "") or None)
    if response.status != 200:
        return _unanswered(response.status)
    # No id: the save would change nothing on top of what is pending.
    return response.result.get("staged") or Failure(ALREADY_PENDING)


def _commit_failure(outcome: StagedCommit) -> Optional[Failure]:
    if outcome.conflicts:
        return Failure(CONFLICT)
    if outcome.refused is not None:
        return Failure(NOT_STAGED, outcome.refused)
    response = outcome.response
    if response is None or response.status == 200:
        return None
    if response.status == 400:
        return Failure(REJECTED, str(response.error or "") or None)
    if outcome.unknown:
        # The request was sent and its answer lost: the router may still carry the change out.
        return Failure(OUTCOME_UNKNOWN)
    return _unanswered(response.status)


def _commit(
    service: VyOSService, actor: commit_confirm_state.Actor, change_id: str, rollback: bool,
) -> Union[StagedCommit, Failure]:
    """Commit that one staged change. One that was not applied is taken out of the candidate again.

    So a retry starts from the router as it is, and nothing of this flow is
    left pending for someone else to commit. Called with the router's write
    lock held, as the pending routes hold it to remove a change.
    """
    instance_id = service.config.instance_id
    # Where the change was staged, by the row's own name for it: a commit the router refuses
    # stops the row being verified there.
    router = device_keys.candidate_key(instance_id)

    def note(outcome: StagedCommit) -> None:
        config_commits.note_staged_commit(instance_id, actor, config_commits.MINE, outcome)

    def withdraw() -> None:
        candidate_state.remove_on(router, [change_id])

    try:
        outcome = service.commit_staged([change_id], note=note, rollback=rollback)
    except HTTPException:
        withdraw()
        if commit_confirm_state.blocking(instance_id) is None:
            raise
        return Failure(COMMIT_CONFIRM_PENDING)
    except Exception:
        withdraw()
        raise
    failure = _commit_failure(outcome)
    if failure is None:
        return outcome
    withdraw()
    return failure


def _confirm(service: VyOSService, outcome: StagedCommit) -> Step:
    """Stop the rollback timer the commit armed, once the router's API answers a config read again."""
    if outcome.confirm_until is None:
        return Step(CONFIRM_STEP, SKIPPED)
    # A router that does not answer after the change is left to its timer: that is what the timer is for.
    if isinstance(read_config(service), Failure):
        return Step(CONFIRM_STEP, FAILED, CONFIRM_FAILED)
    try:
        response = service.confirm_commit(
            service.config.instance_id, may=lambda session: session.expires_at == outcome.confirm_until,
        )
    except HTTPException:
        # The timer of this commit is not the one pending any more: it ran out, so the router is
        # taking the change back, and a timer armed since is someone else's to confirm.
        return Step(CONFIRM_STEP, FAILED, CONFIRM_FAILED)
    if response.status != 200:
        return Step(CONFIRM_STEP, FAILED, CONFIRM_FAILED)
    return Step(CONFIRM_STEP, OK)


def _timer_pending(instance_id: str) -> Optional[Failure]:
    """Why no run goes on while a rollback timer is pending on the router the row names, whoever armed it.

    Until it is confirmed the router can still take back what the run would
    find done: a key the row would be told works, or a removal the row's key
    would be forgotten for. A commit whose answer was lost may have armed
    one. The answer names nobody: the row may only name the router.
    """
    return None if commit_confirm_state.blocking(instance_id) is None else Failure(COMMIT_CONFIRM_PENDING)


def commit_change(
    service: VyOSService, actor: commit_confirm_state.Actor, decide: Decide, feature: str, rollback: bool = False,
) -> Union[StagedCommit, Failure, None]:
    """Commit what ``decide`` asks for as one staged change of ``actor``; None when nothing is to be sent.

    ``rollback`` arms the rollback timer also when the instance has
    commit-confirm off (``VyOSService.commit_staged``). The timer of the
    commit, ``confirm_until``, is the caller's to confirm or to leave to the
    user. ``feature`` is the page the change is filed under.

    A rollback timer pending on the router fails the commit
    before anything is decided, also when nothing would be sent
    (``_timer_pending``). Waits for the router and for the database (staging), so it
    runs on a worker thread. The router's write lock is held from the read
    ``decide`` is given to the commit's end: what is sent is what that read
    asked for, staged on top of nobody's pending change on the same nodes
    (``_touches_pending``), and committed by nobody else.
    """
    acting = commit_confirm_state.current_actor.set(actor)
    try:
        with device_keys.writing(service.config.instance_id):
            config = _timer_pending(service.config.instance_id) or read_config(service)
            if isinstance(config, Failure):
                return config
            operations = decide(config)
            if isinstance(operations, Failure):
                return operations
            if not operations:
                return None
            staged = _stage(service, operations, feature)
            return staged if isinstance(staged, Failure) else _commit(service, actor, staged, rollback)
    finally:
        commit_confirm_state.current_actor.reset(acting)


def apply(
    service: VyOSService, actor: commit_confirm_state.Actor, decide: Decide, rollback: bool = False,
) -> Tuple[Step, Step]:
    """Commit what ``decide`` asks for (``commit_change``) and confirm its rollback timer.

    Returns the commit step and the confirm step; both skipped when nothing
    is to be sent. Runs on a worker thread, as ``commit_change`` does.
    """
    committed = commit_change(service, actor, decide, FEATURE, rollback)
    if committed is None:
        return Step(COMMIT_STEP, SKIPPED), Step(CONFIRM_STEP, SKIPPED)
    if isinstance(committed, Failure):
        return _failed(COMMIT_STEP, committed), Step(CONFIRM_STEP, SKIPPED)
    acting = commit_confirm_state.current_actor.set(actor)
    try:
        return Step(COMMIT_STEP, OK), _confirm(service, committed)
    finally:
        commit_confirm_state.current_actor.reset(acting)


# Where the managed user is in a config.
_USER_PATH = ("system", "login", "user", MANAGED_USER)


def _node(config: Config, path: Sequence[str]) -> Any:
    """The node at a path; None when the config has none."""
    node: Any = config
    for name in path:
        node = node.get(name) if isinstance(node, dict) else None
    return node


def _own_paths(saved: Config, running: Config, version: str, instance_id: str) -> List[Tuple[str, ...]]:
    """The paths at which a difference between the two configs is a setup's or a removal's of this instance.

    A node a setup makes or a removal deletes counts whole when only one of
    the configs holds it. When both do, someone may have changed it since:
    then only the leaves a setup writes to a node that is there count.
    """
    key = key_name(instance_id)
    nodes: Dict[Tuple[str, ...], Tuple[str, ...]] = {
        ("service", "https", "api", "graphql"): (),
        ("firewall", "group", "address-group", wan_access.GROUP): ("address",),
        ("firewall", "group", "ipv6-address-group", wan_access.GROUP): ("address",),
    }
    for config in (saved, running):
        keys = _managed_keys(config)
        if keys is not None and set(keys) <= {key}:
            # As in a removal, the user goes with its last key.
            nodes[_USER_PATH] = ()
        certificate = own_certificate.own_name(config, version)
        if certificate is not None:
            nodes[("service", "https", "certificates", "certificate")] = ()
            nodes[("pki", "certificate", certificate)] = ()
        for family, numbers in wan_access.own_rules(config).items():
            for number in numbers:
                nodes[("firewall", family, wan_access.CHAIN, "filter", "rule", number)] = ()
    # After the user: with that one taken whole there is no key left to look at.
    nodes[(*_USER_PATH, "authentication", "public-keys", key)] = ("type", "key")
    paths: List[Tuple[str, ...]] = []
    for path, leaves in nodes.items():
        held = [_node(config, path) is not None for config in (saved, running)]
        if all(held):
            paths += [(*path, leaf) for leaf in leaves]
        elif any(held):
            paths.append(path)
    return paths


def _taken(config: Config, path: Sequence[str]) -> Any:
    """Take the node at a path out of the config, and every parent that holds nothing then; None when there is none."""
    name, *rest = path
    if name not in config:
        return None
    if not rest:
        return config.pop(name)
    child = config[name]
    found = _taken(child, rest) if isinstance(child, dict) else None
    if child == {}:
        del config[name]
    return found


def _split(config: Config, paths: Sequence[Sequence[str]]) -> Tuple[Config, List[Any]]:
    """The config without the nodes at these paths, and those nodes."""
    rest = copy.deepcopy(config)
    return rest, [_taken(rest, path) for path in paths]


def _certificate_unfinished(service: VyOSService) -> bool:
    """A new certificate is not seen through yet: saved now, one that does not work would outlive a restart."""
    endpoint = api_cert.endpoint_of(service.config.verify)
    return endpoint is not None and api_cert.replacing(endpoint)


def save_config(service: VyOSService) -> Optional[Failure]:
    """Save everything the router is running, whoever changed it; None when that worked. Waits for the router."""
    if _certificate_unfinished(service):
        return Failure(CERTIFICATE_UNFINISHED)
    unsaved = router_save.save(service)
    return None if unsaved is None else Failure(unsaved.reason, unsaved.detail)


def save_own(service: VyOSService, removal: bool = False) -> Union[bool, Failure]:
    """Save the router's config when VyManager's own nodes are all that is not saved; whether it was saved.

    What a setup or a removal of the instance writes (``_own_paths``) is
    compared apart from the rest, so what an earlier run left unsaved, or
    committed with its answer lost, counts as VyManager's too. False: none of
    it is unsaved, whatever else is; for a ``removal`` only the key and its
    user are asked about, as a setup that was never saved leaves no key in the
    saved config to come back. A router can only save everything it
    runs, so with anything else unsaved (``UNSAVED_CHANGES``), a change made on
    its console included, nothing is saved; nor when its saved config cannot
    be told (``SAVED_UNKNOWN``). The router's write lock is held throughout: no
    commit of VyManager's lands between the comparison and the save. Runs on
    a worker thread, and raises nothing: what was committed is still reported.
    """
    instance_id = service.config.instance_id
    try:
        with device_keys.writing(instance_id):
            running = read_config(service)
            if isinstance(running, Failure):
                return running
            saved = saved_config.read_saved_config(service, running)
            if saved is None:
                return Failure(SAVED_UNKNOWN)
            paths = _own_paths(saved.tree, running, service.get_version(), instance_id)
            saved_rest, saved_own = _split(saved.tree, paths)
            running_rest, running_own = _split(running, paths)
            if all(
                tree.same(before, now) for path, before, now in zip(paths, saved_own, running_own)
                if not removal or path[:len(_USER_PATH)] == _USER_PATH
            ):
                return False
            if not tree.same(saved_rest, running_rest):
                return Failure(UNSAVED_CHANGES)
            return save_config(service) or True
    except HTTPException as refusal:
        return Failure(router_save.refused(refusal).reason)
    except Exception as exc:
        logger.warning("Telling what is unsaved on the router of instance %s failed: %s", instance_id, type(exc).__name__)
        return Failure(SAVED_UNKNOWN)


def _private_key(row: Row) -> Optional[asyncssh.SSHKey]:
    """The private key the row stores, ready for a login; None unless it stores a whole keypair that opens.

    What does not open is said by ``ssh_key_manager.open_private_key``.
    """
    keypair = row.keypair
    if keypair is None:
        return None
    return open_private_key(keypair.encrypted_private_key, keypair.nonce, row.instance_id)


def usable_keypair(row: Row) -> Optional[Keypair]:
    """The keypair the row stores, if its private key opens (``_private_key``); no device is asked."""
    return row.keypair if _private_key(row) is not None else None


async def _ssh_login(row: Row, private_key: asyncssh.SSHKey, open_conn: OpenConn) -> Optional[Failure]:
    """Log in as the managed user with the instance's key and hang up; None when that worked."""
    try:
        connection = await asyncio.wait_for(
            connect_ssh(
                open_conn=open_conn,
                instance_id=row.instance_id,
                host=row.host,
                port=row.ssh_port,
                username=MANAGED_USER,
                client_keys=[private_key],
            ),
            SSH_TIMEOUT_SECONDS,
        )
    except SshHostKeyRejected:
        return Failure(SSH_HOST_KEY)
    except asyncssh.PermissionDenied:
        return Failure(SSH_LOGIN)
    except (asyncio.TimeoutError, OSError, asyncssh.Error) as exc:
        logger.warning("SSH test for router access of instance %s failed: %s", row.instance_id, type(exc).__name__)
        return Failure(SSH_UNREACHABLE)
    connection.close()
    await connection.wait_closed()
    return None


# ============================================================================
# The runs
# ============================================================================

# The instances a run is in progress for, and their routers (``device_keys.candidate_key``).
# Asked and changed on the event loop only.
_running: Set[str] = set()


@contextlib.contextmanager
def exclusive(instance_id: str) -> Iterator[bool]:
    """One run per router at a time. Gives False when another is in progress; the caller then starts none.

    Also for another instance row that names the same router: two runs would
    each wait for a certificate of their own.
    """
    taken = {instance_id, device_keys.candidate_key(instance_id)}
    if taken & _running:
        yield False
        return
    _running.update(taken)
    try:
        yield True
    finally:
        _running.difference_update(taken)


def _unsent(accepted: Sequence[str]) -> List[Step]:
    """The steps between the API test and the SSH login of a run that sends nothing."""
    ids = [COMMIT_STEP, CONFIRM_STEP, *([OWN_CERTIFICATE] if OWN_CERTIFICATE in accepted else []), SAVE_STEP]
    return [Step(step, SKIPPED) for step in ids]


def _save_step(service: VyOSService, certificate: Step) -> Step:
    """Save what this run and earlier ones committed. Runs on a worker thread.

    The new certificate's step saves everything, which its change says. One
    that failed leaves all of the setup unsaved, so that a restart takes back
    a certificate that does not work; trying it again saves.
    """
    if certificate.status == OK:
        return Step(SAVE_STEP, OK)
    if certificate.status == FAILED:
        return Step(SAVE_STEP, FAILED, CERTIFICATE_UNFINISHED)
    saved = save_own(service)
    if isinstance(saved, Failure):
        return _failed(SAVE_STEP, saved)
    return Step(SAVE_STEP, OK if saved else SKIPPED)


def busy_steps(accepted: Sequence[str]) -> List[Step]:
    """What a provisioning that was not started for another run answers."""
    return [Step(API_STEP, FAILED, BUSY), *_unsent(accepted), Step(SSH_STEP, SKIPPED)]


async def provision(
    service: VyOSService,
    row: Row,
    actor: commit_confirm_state.Actor,
    accepted: Sequence[str],
    test_ssh: bool,
    store: Store,
    open_conn: OpenConn,
    wan: Optional[wan_access.Limit] = None,
) -> Tuple[List[Step], Row]:
    """Apply the accepted changes the router still lacks, then try the SSH login.

    ``accepted`` names the changes to make if the router lacks them
    (``GRAPHQL``, ``SSH``, ``OWN_CERTIFICATE``); one that is not named is never sent. ``wan`` is
    the WAN limit the user picked, None for none. With one, the whole commit
    gets a rollback timer where the router's version has it, so a list that
    shuts VyManager out is taken back; one that cannot be set
    (``wan_access.refusal``) fails the commit step with nothing sent.
    ``test_ssh`` asks for the login also when the SSH change is not accepted.
    ``open_conn`` gives a short database connection for the host key pin
    (``utils.ssh.connect``). Returns the steps in order, with the
    certificate's before the save when it was accepted, and the row as
    the run left it: its SSH username and whether its key is known to work
    are as the writes that found the row made them, else as they were read.

    A row with no key that opens gets one before anything is staged when the
    SSH change is accepted; when only the login is asked for, a stored key
    that does not open fails the SSH step (``KEY_STORAGE``). A stored key
    that opens is used again, so a commit whose outcome is not known never
    leaves a key on the router that the row does not hold. The login is tried
    when the instance's key is on the router after the run, also when this
    run had nothing to send for it: that is what a retry after a failed login
    does.

    A new certificate is made for each commit that sends one. From before the
    commit until it is seen through, the certificate the router had is
    accepted beside it (``api_cert.replace``), so a commit that is rejected,
    taken back or whose answer is lost does not end in a refused router. The
    step is skipped when the API had a certificate of its own already.

    What this run and earlier ones committed is saved (``save_own``) before
    the login is tried, whatever becomes of the login.
    """
    unsent = _unsent(accepted)
    config = await run_in_threadpool(read_config, service)
    if isinstance(config, Failure):
        return [_failed(API_STEP, config), *unsent, Step(SSH_STEP, SKIPPED)], row
    api = Step(API_STEP, OK)
    # Asked again under the router's write lock (``apply``); here so that no keypair is stored for a run that stops.
    waiting = _timer_pending(row.instance_id)
    if waiting is not None:
        return [api, _failed(COMMIT_STEP, waiting), *unsent[1:], Step(SSH_STEP, SKIPPED)], row
    wants_key = SSH in accepted and not row.custom_user
    private_key = _private_key(row) if wants_key or (test_ssh and not row.custom_user) else None
    unopened = private_key is None and row.keypair is not None and not row.custom_user and (wants_key or test_ssh)
    if unopened:
        logger.warning("The stored SSH key of instance %s does not open", row.instance_id)
    if wants_key and private_key is None:
        try:
            keypair = Keypair(**generate_keypair(row.instance_id))
        except ValueError:
            logger.error(
                "No SSH key can be stored for instance %s: SSH_ENCRYPTION_KEY is missing or malformed", row.instance_id,
            )
            return [api, *unsent, Step(SSH_STEP, FAILED, KEY_STORAGE)], row
        if not await store.save_keypair(row, keypair):
            return [api, *unsent, Step(SSH_STEP, FAILED, INSTANCE_CHANGED)], row
        row = row.holding(keypair)
        private_key = _private_key(row)
    planned: Dict[str, Change] = {}
    endpoint = api_cert.endpoint_of(service.config.verify)
    certificate = own_certificate.generate() if OWN_CERTIFICATE in accepted else own_certificate.PLACEHOLDER

    def lacking(fresh: Config) -> Union[Operations, Failure]:
        planned.update(
            (change.id, change) for change in plan(fresh, service.get_version(), row, endpoint, certificate)
        )
        limiting = wan_change(service, fresh, wan) if wan is not None else []
        if isinstance(limiting, Failure):
            return limiting
        own = planned.get(OWN_CERTIFICATE)
        if endpoint is not None and OWN_CERTIFICATE in accepted and own is not None and own.operations:
            if not api_cert.replace(endpoint, certificate.fingerprint):
                # Reset since the read just before: what the router presents next is pinned, whatever it is.
                return Failure(INSTANCE_CHANGED)
        return [
            *(
                operation
                for change in planned.values() if change.needed and change.id in accepted
                for operation in change.operations
            ),
            *limiting,
        ]

    commit, confirm = await run_in_threadpool(apply, service, actor, lacking, rollback=wan is not None)
    if endpoint is not None and commit.status == FAILED and commit.reason not in (OUTCOME_UNKNOWN, UNREACHABLE, CERTIFICATE):
        # The router does not have it: the change was not sent, or was refused.
        api_cert.cancel_replacing(endpoint, certificate.fingerprint)
    done = [api, commit, confirm]
    step = Step(OWN_CERTIFICATE, SKIPPED)
    if OWN_CERTIFICATE in accepted:
        own = planned.get(OWN_CERTIFICATE)
        if endpoint is not None and own is not None and own.needed and FAILED not in (commit.status, confirm.status):
            unfinished = await run_in_threadpool(own_certificate.finish, service, endpoint)
            step = (
                Step(OWN_CERTIFICATE, OK) if unfinished is None
                else Step(OWN_CERTIFICATE, FAILED, unfinished.reason, unfinished.detail)
            )
        done.append(step)
    key = planned.get(SSH)
    if FAILED in (commit.status, confirm.status):
        done.append(Step(SAVE_STEP, SKIPPED))
    else:
        done.append(await run_in_threadpool(_save_step, service, step))
    applied = commit.status == OK and confirm.status != FAILED
    on_router = key is not None and (not key.needed or (wants_key and applied))
    if private_key is None and unopened and commit.status != FAILED:
        # Only the login was asked for, so the key was not replaced: there is none to try it with.
        return [*done, Step(SSH_STEP, FAILED, KEY_STORAGE)], row
    if private_key is None or not on_router:
        return [*done, Step(SSH_STEP, SKIPPED)], row
    failure = await _ssh_login(row, private_key, open_conn)
    if failure is not None:
        return [*done, _failed(SSH_STEP, failure)], row
    if not await store.key_works(row):
        # Whatever the row is now, it was not told that this key works.
        return [*done, Step(SSH_STEP, FAILED, INSTANCE_CHANGED)], replace(row, key_configured=False)
    return [*done, Step(SSH_STEP, OK)], row.working()


async def login_with_stored_key(row: Row, store: Store, open_conn: OpenConn) -> Optional[Failure]:
    """Try the SSH login with the key the row stores and tell the row when it worked; None, or why it did not.

    For a key that reached the router without a run: the appliance's
    installer commits the key of its own instance (``appliance_access``).
    Nothing is asked of the router's API and nothing is sent to it. As in a
    run, no login is tried while a rollback timer is pending on the router
    (``_timer_pending``), a stored key that does not open is ``KEY_STORAGE``,
    and a row edited before it could be told is ``INSTANCE_CHANGED``.
    ``open_conn`` is as in ``provision``. Only for a row of the managed
    user: the login is that user's, and a row that is told is given it.
    """
    if row.ssh_username != MANAGED_USER:
        raise ValueError("not a row of the managed user")
    waiting = _timer_pending(row.instance_id)
    if waiting is not None:
        return waiting
    private_key = _private_key(row)
    if private_key is None:
        return Failure(KEY_STORAGE)
    failure = await _ssh_login(row, private_key, open_conn)
    if failure is not None:
        return failure
    if not await store.key_works(row):
        return Failure(INSTANCE_CHANGED)
    return None


@dataclass(frozen=True)
class Removal:
    """A removal after which the router no longer runs the instance's key."""

    # False: the router held nothing of this instance, so nothing was sent.
    committed: bool
    # Why the router's saved config still holds the key, which a restart brings back; None when it does not.
    unsaved: Optional[Failure] = None


async def remove(
    service: VyOSService, row: Row, actor: commit_confirm_state.Actor, store: Store,
) -> Union[Removal, Failure]:
    """Take the instance's key off the router, then off the row; or why that was not done.

    The removal is saved as a setup is (``save_own``), also when an earlier
    one took the key off and did not save. Until it is saved the row keeps the
    key and the managed user, as a key that does not work (``Store.key_off``):
    a restart brings it back, and removing it again is what finishes.
    The managed user goes with its last key, as the router holds them when
    the removal is staged (``apply``): another instance's key committed just
    before is another key. The row is left as it is unless the router no
    longer holds the key, and its stored key is only forgotten when the row
    logs in as the managed user: a row with no SSH username may hold a key
    that was installed by hand under another user, which this did not remove.
    """
    def removal(config: Config) -> Operations:
        return removal_operations(config, service.get_version(), row.instance_id)

    commit, confirm = await run_in_threadpool(apply, service, actor, removal)
    for step in (commit, confirm):
        if step.failure is not None:
            return step.failure
    saved = await run_in_threadpool(save_own, service, removal=True)
    unsaved = saved if isinstance(saved, Failure) else None
    if row.ssh_username == MANAGED_USER:
        if unsaved is not None:
            # Said also of a row edited meanwhile: the key is off the router and a restart brings it back.
            await store.key_off(row)
        elif not await store.clear_key(row):
            return Failure(INSTANCE_CHANGED)
    return Removal(commit.status == OK, unsaved)
