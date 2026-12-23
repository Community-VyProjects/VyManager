"""What VyManager sets up on a router so that it can manage it (#2166).

Two changes, each offered on its own: GraphQL with key authentication on the
router's API, and a login user of VyManager's own (``MANAGED_USER``, key only)
holding the instance's public key under a key name that names the instance.
The plan says which of them the router still lacks. Applying them stages the
operations as one change of the calling user and commits exactly that change,
so the commit goes the way every commit of staged changes goes (the
instance's commit-confirm setting, the history entry) and nobody else's
pending change goes with it. Then the SSH login is tried with the instance's
key, which pins the router's host key on first use.

The removal takes the instance's key off the router again, and the user with
it when no other key is left under it.

A row whose SSH username is another one is the administrator's own user:
nothing about SSH is offered for it.
"""

import asyncio
import contextlib
import logging
from dataclasses import dataclass, replace
from typing import Any, Callable, Dict, Iterator, List, Optional, Protocol, Sequence, Set, Tuple, Union, cast

import asyncssh
import requests
from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

import candidate_state
import commit_confirm_state
import config_commits
import device_keys
from ssh_key_manager import decrypt_private_key, generate_keypair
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

API_STEP = "api"
COMMIT_STEP = "commit"
CONFIRM_STEP = "confirm"
SSH_STEP = "ssh"

OK = "ok"
FAILED = "failed"
SKIPPED = "skipped"

UNREACHABLE = "unreachable"
REFUSED = "refused"
CERTIFICATE = "certificate"
REJECTED = "rejected"
CONFLICT = "conflict"
COMMIT_CONFIRM_PENDING = "commit_confirm_pending"
NOT_STAGED = "not_staged"
CONFIRM_FAILED = "confirm_failed"
SSH_UNREACHABLE = "ssh_unreachable"
SSH_LOGIN = "ssh_login"
SSH_HOST_KEY = "ssh_host_key"
BUSY = "busy"

ALREADY_PENDING = (
    "A pending change on this router already holds these settings. Commit or remove that change, then try again."
)

Operations = List[Dict[str, Any]]
Config = Dict[str, Any]


@dataclass(frozen=True)
class Keypair:
    """An instance's SSH keypair as the row stores it (``ssh_key_manager.generate_keypair``)."""

    public_key: str
    encrypted_private_key: str
    nonce: str


@dataclass(frozen=True)
class Row:
    """What the flow needs of an instance row."""

    instance_id: str
    host: str
    ssh_port: int
    ssh_username: Optional[str]
    # None unless the row stores the whole keypair.
    keypair: Optional[Keypair]
    key_configured: bool

    @property
    def custom_user(self) -> bool:
        return bool(self.ssh_username) and self.ssh_username != MANAGED_USER


@dataclass(frozen=True)
class Change:
    id: str
    # False: the router already holds it.
    needed: bool
    operations: Operations

    @property
    def commands(self) -> List[str]:
        return [" ".join([operation["op"], *operation["path"]]) for operation in self.operations]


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
    """The instance row, as the flow writes it. No call is made while the router is waited for."""

    async def save_keypair(self, keypair: Keypair) -> None:
        """Keep a new keypair for the managed user; the key is not known to work yet."""
        ...

    async def key_works(self) -> None:
        """The managed user logged in with the instance's key."""
        ...

    async def clear_key(self) -> None:
        """The key is off the router: forget it, and the managed user as the row's SSH user."""
        ...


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


def ssh_operations(version: str, instance_id: str, key_body: str) -> Operations:
    name = key_name(instance_id)
    return (
        SystemBatchBuilder(version)
        .set_user_public_key_type(MANAGED_USER, name, KEY_TYPE)
        .set_user_public_key(MANAGED_USER, name, key_body)
        .get_operations()
    )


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


def plan(config: Config, version: str, row: Row) -> List[Change]:
    """The changes that apply to this row, each with whether the router's config still lacks it.

    GraphQL is lacking when ``service https api graphql`` is absent; one that
    is there is left as it is, whatever its authentication. The SSH change is
    lacking unless the router holds the row's stored key, type and body, under
    this instance's key name.
    """
    https = cast(HTTPSMapper, CommandMapperRegistry.get_mapper("https", version)).parse_config(config)
    changes = [Change(GRAPHQL, not https["api"]["graphql"]["enabled"], graphql_operations(version))]
    if not row.custom_user:
        body = _key_body(row.keypair)
        held = (_managed_keys(config) or {}).get(key_name(row.instance_id))
        on_router = (
            body is not None and isinstance(held, dict)
            and held.get("type") == KEY_TYPE and held.get("key") == body
        )
        changes.append(
            Change(SSH, not on_router, ssh_operations(version, row.instance_id, body or KEY_PLACEHOLDER))
        )
    return changes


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


def _stage(service: VyOSService, operations: Operations) -> Union[str, Failure]:
    """Stage the operations as one change of the acting user; its id, or why nothing was staged."""
    marked = candidate_state.staging_feature.set(FEATURE)
    try:
        response = service.execute_batch(_batch(service.get_version(), operations))
    finally:
        candidate_state.staging_feature.reset(marked)
    if response.status == 400:
        return Failure(NOT_STAGED, str(response.error or "") or None)
    if response.status != 200:
        return _unanswered(response.status)
    change_id = response.result.get("staged")
    if not change_id:
        # Someone's pending change sets the same: this save would change nothing on top of it.
        return Failure(NOT_STAGED, ALREADY_PENDING)
    return change_id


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
    return _unanswered(response.status)


def _commit(
    service: VyOSService, actor: commit_confirm_state.Actor, change_id: str,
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
        outcome = service.commit_staged([change_id], note=note)
    except HTTPException:
        withdraw()
        if commit_confirm_state.blocking(instance_id) is None:
            raise
        return Failure(COMMIT_CONFIRM_PENDING)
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
        response = service.confirm_commit(service.config.instance_id)
    except HTTPException:
        # No timer is pending any more: it ran out, so the router is taking the change back.
        return Step(CONFIRM_STEP, FAILED, CONFIRM_FAILED)
    if response.status != 200:
        return Step(CONFIRM_STEP, FAILED, CONFIRM_FAILED)
    return Step(CONFIRM_STEP, OK)


def apply(
    service: VyOSService, actor: commit_confirm_state.Actor, operations: Operations,
) -> Tuple[Step, Step]:
    """Stage the operations as one change of ``actor``, commit that change and confirm its rollback timer.

    Returns the commit step and the confirm step. Waits for the router and for
    the database (staging), so it runs on a worker thread. The router's write
    lock is held from the staging to the commit's end, so the change is
    committed as it was staged and by nobody else.
    """
    acting = commit_confirm_state.current_actor.set(actor)
    try:
        with device_keys.writing(service.config.instance_id):
            staged = _stage(service, operations)
            committed = staged if isinstance(staged, Failure) else _commit(service, actor, staged)
        if isinstance(committed, Failure):
            return _failed(COMMIT_STEP, committed), Step(CONFIRM_STEP, SKIPPED)
        return Step(COMMIT_STEP, OK), _confirm(service, committed)
    finally:
        commit_confirm_state.current_actor.reset(acting)


async def _ssh_login(row: Row, keypair: Keypair, open_conn: Callable[[], Any]) -> Optional[Failure]:
    """Log in as the managed user with the instance's key and hang up; None when that worked."""
    pem = decrypt_private_key(keypair.encrypted_private_key, keypair.nonce, row.instance_id)
    private_key = asyncssh.import_private_key(pem.decode("utf-8"))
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
    return None


# ============================================================================
# The runs
# ============================================================================

# The instances a run is in progress for. Asked and changed on the event loop only.
_running: Set[str] = set()


@contextlib.contextmanager
def exclusive(instance_id: str) -> Iterator[bool]:
    """One run per instance at a time. Gives False when another is in progress; the caller then starts none."""
    if instance_id in _running:
        yield False
        return
    _running.add(instance_id)
    try:
        yield True
    finally:
        _running.discard(instance_id)


def busy_steps() -> List[Step]:
    """What a provisioning that was not started for another run answers."""
    return [
        Step(API_STEP, FAILED, BUSY), Step(COMMIT_STEP, SKIPPED), Step(CONFIRM_STEP, SKIPPED), Step(SSH_STEP, SKIPPED),
    ]


async def provision(
    service: VyOSService,
    row: Row,
    actor: commit_confirm_state.Actor,
    accepted: Sequence[str],
    store: Store,
    open_conn: Callable[[], Any],
) -> Tuple[List[Step], bool]:
    """Apply the accepted changes the router still lacks, then try the SSH login.

    ``accepted`` names the changes the user agreed to (``GRAPHQL``, ``SSH``).
    ``open_conn`` gives a short database connection for the host key pin
    (``utils.ssh.connect``). Returns the four steps in order and whether the
    row's key is now known to work.

    A row with no key gets one before the commit, and a stored key is used
    again, so a commit whose outcome is not known never leaves a key on the
    router that the row does not hold. The login is tried whenever the key is
    known to be on the router, also when this run had nothing to send for it:
    that is what a retry after a failed login does.
    """
    config = await run_in_threadpool(read_config, service)
    if isinstance(config, Failure):
        return [
            _failed(API_STEP, config), Step(COMMIT_STEP, SKIPPED), Step(CONFIRM_STEP, SKIPPED), Step(SSH_STEP, SKIPPED),
        ], row.key_configured
    # The key the login is tried with; None when the SSH change is not asked for.
    keypair = None
    if SSH in accepted and not row.custom_user:
        keypair = row.keypair
        if keypair is None:
            keypair = Keypair(**generate_keypair(row.instance_id))
            await store.save_keypair(keypair)
            row = replace(row, keypair=keypair, key_configured=False)
    changes = plan(config, service.get_version(), row)
    sent = [change for change in changes if change.needed and change.id in accepted]
    if sent:
        operations = [operation for change in sent for operation in change.operations]
        commit, confirm = await run_in_threadpool(apply, service, actor, operations)
    else:
        commit, confirm = Step(COMMIT_STEP, SKIPPED), Step(CONFIRM_STEP, SKIPPED)
    applied = commit.status == OK and confirm.status != FAILED
    key_sent = any(change.id == SSH for change in sent)
    if keypair is None or (key_sent and not applied):
        return [Step(API_STEP, OK), commit, confirm, Step(SSH_STEP, SKIPPED)], row.key_configured
    failure = await _ssh_login(row, keypair, open_conn)
    if failure is not None:
        return [Step(API_STEP, OK), commit, confirm, _failed(SSH_STEP, failure)], row.key_configured
    await store.key_works()
    return [Step(API_STEP, OK), commit, confirm, Step(SSH_STEP, OK)], True


async def remove(
    service: VyOSService, row: Row, actor: commit_confirm_state.Actor, store: Store,
) -> Optional[Failure]:
    """Take the instance's key off the router, then off the row; None when both are done.

    The managed user goes with its last key. With nothing of this instance on
    the router nothing is sent. The row is left as it is unless the router no
    longer holds the key, and its stored key is only forgotten when the row
    logs in as the managed user: a row with no SSH username may hold a key
    that was installed by hand under another user, which this did not remove.
    """
    config = await run_in_threadpool(read_config, service)
    if isinstance(config, Failure):
        return config
    operations = removal_operations(config, service.get_version(), row.instance_id)
    if operations:
        for step in await run_in_threadpool(apply, service, actor, operations):
            if step.failure is not None:
                return step.failure
    if row.ssh_username == MANAGED_USER:
        await store.clear_key()
    return None
