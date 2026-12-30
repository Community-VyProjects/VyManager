"""
VyOS Service Layer - Modular Version

Uses the new modular mapper and builder structure.
Much cleaner and easier to maintain!
"""

from typing import Optional, Dict, Any, List, Protocol, Callable, Sequence, Set, Tuple, Union
import contextlib
from dataclasses import dataclass, field
import copy
from datetime import datetime
import hashlib
import hmac
import json
import logging
import threading
import uuid
import time as _time
import ssl as _ssl
import requests as _requests
import urllib3 as _urllib3

from pyvyos import VyDevice
from pyvyos.core.rest_client import ApiResponse
from utils import api_cert
import candidate_state
import commit_confirm_state
import config_commits
import config_revisions
import saved_config
import device_keys
from config_candidate import conflicts, kinds, landed, masking, net, restore, tree
from config_candidate.store import StagedChange, StagedOperation
from config_state import clear_managed_config, reconcile_baseline, record_failed_commit, set_managed_config
from events.event_manager import event_manager, EVENT_CONFIG_DIFF, EVENT_COMMIT_CONFIRM, EVENT_PENDING_CHANGES

logger = logging.getLogger(__name__)

# Put in front of the error when a failed commit may still have changed the router.
PARTIAL_COMMIT_NOTICE = (
    "Part of this change reached the router before the commit failed. "
    "It is listed under unsaved changes."
)
# In place of PARTIAL_COMMIT_NOTICE when a commit of staged changes took its part back.
REVERTED_COMMIT_NOTICE = (
    "Part of this change reached the router before the commit failed. "
    "It was taken back: the router's configuration is as it was before."
)
NOT_REVERTED_COMMIT_NOTICE = (
    "Part of this change reached the router before the commit failed and could not be "
    "taken back. It is listed under unsaved changes."
)
TAKE_BACK_UNANSWERED_NOTICE = (
    "Part of this change reached the router before the commit failed. The router did not answer "
    "when it was taken back, so it may still be live. Check unsaved changes."
)
UNREAD_COMMIT_NOTICE = (
    "The router could not be read after the commit failed, so part of this "
    "change may be live. Check unsaved changes."
)
UNANSWERED_COMMIT_NOTICE = (
    "The router did not answer, so this change may still be applied. "
    "If it is, it will show under unsaved changes."
)
UNANSWERED_COMMIT_CONFIRM_NOTICE = (
    "The router did not answer, so this change and its commit-confirm timer "
    "may be active. If the change is live, confirm it before the timer runs out."
)

# In place of the router's error when its config, whose secrets the error may quote, cannot be read.
ERROR_WITHHELD = (
    "The router answered this change with an error. The message may quote a secret and is not shown, "
    "because the router's configuration could not be read."
)
# The longest error of the router that is passed on. Only one that quotes a huge value is longer; hiding the
# secrets in it would take long, and nobody reads it.
LONGEST_ERROR = 5_000
ERROR_TOO_LONG = "The router answered this change with an error. The message is too long to show."

# The least a commit that asks for a rollback timer waits for the router's answer,
# whatever the instance's timeout. A first firewall commit takes longer than the default 10 s on
# both labs; giving up on its answer would leave the timer to take back a change that is fine.
PATIENT_COMMIT_SECONDS = 60
# What such a wait has at least for each operation. The router takes them one by one: a whole
# router setup (240 operations) takes the labs 19 s to check and 48 s to commit, and a small
# router has a fraction of their processors.
PATIENT_SECONDS_PER_OPERATION = 1
# A save of more operations than this is checked and committed with that patience too: the router checks about
# ten in a second, so the default timeout of 10 s would give up on a large one.
LARGE_SAVE = 30

# What the router answers a configure request that changes its own HTTPS service: it has
# only taken the request, and commits it after the reply (see _finish_background_commit).
BACKGROUND_COMMIT_REPLY = "commit will be called in the background"
# How long such a commit is waited for, and how often the router is read meanwhile.
BACKGROUND_COMMIT_SECONDS = 180.0
BACKGROUND_COMMIT_POLL_SECONDS = 1.0
# Reads in a row that must agree before the router counts as settled: after the API came
# back, and (more, since its reads flip for some seconds while a failed commit is dropped)
# when it never went away.
BACKGROUND_COMMIT_STEADY_READS = 3
BACKGROUND_COMMIT_HELD_READS = 6
# The error of the unknown outcome (504); _note_failed_commit puts its notice in front.
BACKGROUND_COMMIT_UNFINISHED = (
    "The change includes the router's own HTTPS service, which the router applies after "
    "answering, and it could not be seen to finish."
)
BACKGROUND_COMMIT_FAILED = (
    "The router did not apply all of this change. It includes the router's own HTTPS service, so "
    "the router committed it after answering and its error message is not available."
)

# Transport errors raised before the request was sent: the URL was invalid,
# the connect timed out or was refused, the name did not resolve, or the
# certificate was rejected.
_NOT_SENT_ERRORS = (
    _requests.exceptions.ConnectTimeout,
    _requests.exceptions.InvalidURL,
    _urllib3.exceptions.NewConnectionError,  # includes NameResolutionError
    _urllib3.exceptions.ConnectTimeoutError,
    _ssl.SSLCertVerificationError,  # ssl.CertificateError is the same class
)

# urllib3 raises the same types (SSLError, ReadTimeout, ProtocolError) for a
# failure in the TLS handshake and for one while reading the reply. Only the
# traceback tells them apart: urllib3 runs the handshake in _validate_conn,
# before it sends the request, so any error raised there means nothing was sent.
_HANDSHAKE_FRAMES = {"_validate_conn", "do_handshake", "wrap_socket", "_ssl_wrap_socket_and_match_hostname"}


def _raised_in_handshake(exc: BaseException) -> bool:
    tb = exc.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_name in _HANDSHAKE_FRAMES:
            return True
        tb = tb.tb_next
    return False


def _causes(exc: BaseException):
    """exc and what it wraps: pyvyos re-raises inside ``except``, so the
    original is ``__context__``; requests and urllib3 wrap the reason in
    ``args`` and ``MaxRetryError.reason``."""
    seen: set = set()
    todo: List[Any] = [exc]
    while todo:
        item = todo.pop()
        if not isinstance(item, BaseException) or id(item) in seen:
            continue
        seen.add(id(item))
        yield item
        todo.extend([item.__cause__, item.__context__, getattr(item, "reason", None), *item.args])


# pyvyos _validate_response's errors for a body that is not the VyOS API's:
# "Invalid response format" (not JSON) and "Validation Error" (JSON without
# VyOS's keys) keep status 200; "Unexpected error" (JSON that is not an
# object) comes back as status 500. VyOS's own errors read "API Error ..."
# (200) or "HTTP Error <status>: ..." (its 4xx/5xx).
_NOT_A_VYOS_REPLY = ("Invalid response format", "Validation Error", "Unexpected error")


def _vyos_replied(response: ApiResponse) -> bool:
    """pyvyos parsed a VyOS reply: HTTP 200 with the API's JSON body (success
    or a VyOS error). Anything else may come from a proxy in front of it."""
    if response.status != 200:
        return False
    return not response.error or not str(response.error).startswith(_NOT_A_VYOS_REPLY)


def _classify_200_error(response: ApiResponse) -> None:
    """A pyvyos 200 with an error is VyOS's rejection (400), unless pyvyos
    says the body was not VyOS's reply (a proxy page or a proxy's JSON, at
    status 200 or, for "Unexpected error", 500): then the outcome is unknown
    (502), as on the _post_api path."""
    if response.error and str(response.error).startswith(_NOT_A_VYOS_REPLY):
        response.status = 502
    elif response.status == 200 and response.error:
        response.status = 400


class RouterRefusedRead(ValueError):
    """A config read the router refused (401/403); keeps its reply."""

    def __init__(self, response: ApiResponse, message: str) -> None:
        super().__init__(message)
        self.response = response


def certificate_refused(exc: BaseException) -> Optional[str]:
    """Why the router's certificate was refused, when that is what a transport failure was; else None.

    The text can be shown (``utils.api_cert``): it names no address and nothing of the request.
    """
    for cause in _causes(exc):
        if isinstance(cause, api_cert.ApiCertificateRefused):
            return cause.detail
    return None


def _transport_failure(exc: Exception, endpoint: str) -> ApiResponse:
    """Map a requests failure to a status without the device URL in the text.

    504: the reply timed out; 503: the request was never sent (with the
    reason, when the router's certificate was refused); 502: the connection
    broke after the request may have been sent.
    """
    logger.warning("VyOS API /%s request failed: %s", endpoint, type(exc).__name__, exc_info=True)
    refused = certificate_refused(exc)
    if refused is not None:
        return ApiResponse(status=503, request={}, result={}, error=refused)
    if any(isinstance(cause, _NOT_SENT_ERRORS) or _raised_in_handshake(cause) for cause in _causes(exc)):
        return ApiResponse(status=503, request={}, result={}, error="Could not reach the VyOS API")
    if isinstance(exc, _requests.exceptions.Timeout):
        return ApiResponse(status=504, request={}, result={}, error="Request timed out")
    return ApiResponse(status=502, request={}, result={}, error="The connection to the VyOS API was lost")


_NO_LOCK = contextlib.nullcontext()

# What a request is told when the instance's connection settings were changed under it.
SETTINGS_CHANGED = "This instance's connection settings were changed. Try again."


def settings_changed() -> Exception:
    """The 409 for a request that came with the instance as it was before its settings changed."""
    from fastapi import HTTPException

    return HTTPException(status_code=409, detail=SETTINGS_CHANGED)

# Added to a staged save's operations to have the router check them without
# committing: every set and delete before it is checked (path, value, range),
# then this one fails and the router drops the lot. It always answers with
# SENTINEL_ERROR; anything else is what is wrong with the save.
VALIDATION_SENTINEL = "vymanager-validate-sentinel"
SENTINEL_ERROR = f"Configuration path: [{VALIDATION_SENTINEL}] is not valid"

# A configure request that reaches the router right after one it rejected at
# set time fails with HTTP 400 and the bare text "Set failed", whatever it
# holds (measured: within 0.5 s on VyOS 1.4.3, with no gap on a 2026 rolling
# build; never from 1 s on). So the next configure call to that router is kept
# this far behind a rejected one, and a batch answered with the bare text is
# sent once more: another client's rejected request can open the same window.
SETTLE_AFTER_REJECTED_SECONDS = 1.5
_BARE_SET_FAILED = "Set failed"
# Router (device_keys.device_key) -> when it last rejected a configure request.
_rejected_at: Dict[str, float] = {}
_rejected_lock = threading.Lock()


def _error_text(response: ApiResponse) -> str:
    """The router's own words: the error without the status pyvyos puts in front."""
    text = str(response.error or "")
    for prefix in ("HTTP Error 400:", "API Error 200:"):
        if text.startswith(prefix):
            return text[len(prefix):].strip()
    return text.strip()


def _rejected(response: ApiResponse) -> bool:
    """The answer may be the router saying no to a configure request.

    A 400, or the older 200 with an error, unless pyvyos says the body was not
    VyOS's. A 400 cannot always be told from a proxy's (pyvyos's HTTPError
    path), and _post_api reports any VyOS body without success as 400, its
    internal errors too: those open the window as well, which costs the next
    request a short wait and nothing else. Only the exact bare text is ever
    sent again (see _configure).
    """
    if not response.error or str(response.error).startswith(_NOT_A_VYOS_REPLY):
        return False
    return response.status in (200, 400)

# The config the router boots; a save to it is what a reboot revert loads.
BOOT_CONFIG = "/config/config.boot"


class BatchOperations(Protocol):
    """What execute_batch needs from a batch builder: every builder has these."""

    def is_empty(self) -> bool: ...

    def get_operations(self) -> List[Dict[str, Any]]: ...


class _Operations:
    """A list of operations in the shape execute_batch takes from a builder."""

    def __init__(self, operations: List[Dict[str, Any]]) -> None:
        self._operations = operations

    def is_empty(self) -> bool:
        return not self._operations

    def get_operations(self) -> List[Dict[str, Any]]:
        return list(self._operations)


@dataclass
class StagedCommit:
    """What became of a commit of staged changes.

    ``response`` is the router's answer to the commit, or None when nothing
    was sent: then ``refused`` says why (``change``: about which change), or ``conflicts`` lists what collides
    (each ``{"change", "operation", "path", "reason"}``; the path is the node
    or object, without the value), or ``committed`` holds changes that
    already were what the router has. ``committed`` is the ids taken out of
    the candidate.
    """

    response: Optional[ApiResponse] = None
    committed: Tuple[str, ...] = ()
    # After a commit the router rejected: True when what it had applied was taken back.
    reverted: bool = False
    # ... and when not all of it could be: the operations that would take the rest back.
    left: List[Dict[str, Any]] = field(default_factory=list)
    conflicts: List[Dict[str, Any]] = field(default_factory=list)
    # With conflicts: names the router's config and the changes this report was made for (see commit_staged).
    report: Optional[str] = None
    refused: Optional[str] = None
    # The change a refusal is about, when it is about one.
    change: Optional[str] = None
    # The router the commit was for, as looked up once under its write lock (a 401 during the
    # commit un-verifies the row), and the changes whose commit was sent to it: none when the
    # request never left (the router could not be read or reached), when the router refused it
    # before running anything (401, 403, also from the read before a commit-confirm is armed),
    # or when nothing needed sending.
    router: Optional[str] = None
    sent: Tuple[str, ...] = ()
    # With ``router``: the chosen changes as the commit read them under that lock (a change cut
    # down by a later save keeps its id, so the ids alone do not say what was committed).
    changes: Tuple[StagedChange, ...] = ()
    # After a commit that failed: True when it is not known what it left on the router (its
    # answer was lost, so it may still be landing, or the router could not be read afterwards).
    unknown: bool = False
    # When the commit armed the router's rollback timer (commit-confirm): the time it runs out,
    # which can be past already. Also after a lost answer, which may have armed one.
    confirm_until: Optional[datetime] = None


class VyOSDeviceConfig:
    """Configuration for a VyOS device."""

    def __init__(
        self,
        hostname: str,
        apikey: str,
        version: str,
        protocol: str = "https",
        port: int = 443,
        verify: api_cert.TlsVerify = False,
        timeout: int = 10,
        commit_confirm_enabled: bool = False,
        commit_confirm_minutes: int = 5,
        instance_id: str = "",
    ):
        self.hostname = hostname
        self.apikey = apikey
        self.version = version
        self.protocol = protocol
        self.port = port
        self.verify = verify
        self.timeout = timeout
        self.commit_confirm_enabled = commit_confirm_enabled
        self.commit_confirm_minutes = commit_confirm_minutes
        self.instance_id = instance_id


class VyOSService:
    """
    Service for managing VyOS devices with version-aware commands and batching.
    """

    def __init__(self, device_config: VyOSDeviceConfig):
        """Initialize VyOS service."""
        self.config = device_config
        self.device = VyDevice(
            hostname=device_config.hostname,
            apikey=device_config.apikey,
            protocol=device_config.protocol,
            port=device_config.port,
            verify=device_config.verify,
            timeout=device_config.timeout,
        )
        # Cache for full configuration (for read operations)
        self._cached_config: Optional[Dict[str, Any]] = None
        # (live config object, its revision)
        self._revision: Optional[tuple] = None
        # (live config object, the staged change objects, live with them applied)
        self._candidate_view: Optional[tuple] = None
        # Held while an answer of the router is recorded under the row, and by retire().
        self._recording = threading.RLock()
        if device_config.instance_id:
            device_keys.note(device_config.instance_id, device_config.hostname, device_config.port)

    def retire(self) -> None:
        """The row was given other connection settings or deleted: this service is done.

        Waits for a write in flight on this service's router, which ends
        with everything it records. From then on the service starts no write
        and no config read, and records nothing an answer still on its way
        says: the row's credentials are neither verified nor refused by it,
        and no config it read is kept. The caller keeps the row naming this
        router until this returns, and drops the row then
        (``session_vyos_service.retire_marked``).
        """
        waited = device_keys.router_write_lock(self._router()) if self.config.instance_id else _NO_LOCK
        with waited:
            with self._recording:
                self._retired = True

    @property
    def retired(self) -> bool:
        return self._retired

    @contextlib.contextmanager
    def _unretired(self) -> Any:
        """Held while what the router answered is recorded under the row; refused once retired."""
        with self._recording:
            if self._retired:
                raise settings_changed()
            yield

    @contextlib.contextmanager
    def _write_lock(self) -> Any:
        """The router's write lock, held for a write (see device_keys.writing); a no-op lock without an instance.

        A retired service is refused here, under the lock, so it writes nothing.
        """
        if not self.config.instance_id:
            yield
            return
        with device_keys.writing(self.config.instance_id):
            if self._retired:
                raise settings_changed()
            yield

    def _router_answered(self, status: int, vyos_replied: bool) -> None:
        """What the router's answer says about this row's credentials.

        Refused (401/403, a key revoked or changed on the router): the row
        stops sharing the router's state, and its cached config, read while
        the key still worked, is dropped. Accepted only when VyOS itself
        answered (``vyos_replied``: its JSON reply, or a parsed config read):
        a proxy's 5xx or HTML page, or a failed read, proves nothing about the
        key, so it neither verifies nor un-verifies the row.

        An answer that reaches a retired service says nothing about the row,
        which has other settings by now or is gone.
        """
        if not self.config.instance_id:
            return
        with self._recording:
            if status in (401, 403):
                self._cached_config = None
            if self._retired:
                return
            joined_or_left = False
            if status in (401, 403):
                joined_or_left = device_keys.rejected(self.config.instance_id)
            elif vyos_replied:
                self._vyos_answers += 1
                joined_or_left = device_keys.verified(self.config.instance_id)
            if joined_or_left:
                # Only a row that shares the router's state is shown its pending changes: its pages ask again.
                event_manager.emit_to_instance(self.config.instance_id, EVENT_PENDING_CHANGES, None)

    def _refuse_during_commit_confirm(self) -> None:
        """409 when a commit-confirm is pending on this router.

        Any commit during the window would be archived by VyOS and make the
        pending change permanent, so every commit path checks this under the
        router's write lock.
        """
        from fastapi import HTTPException

        instance_id = self.config.instance_id
        session = commit_confirm_state.blocking(instance_id) if instance_id else None
        if session is None:
            return
        # A row that has not shown it can reach this router learns nothing more.
        shares = device_keys.key_for(instance_id) == session.device_key
        starter = session.starter_label() if shares else None
        who = f" started by {starter}" if starter else ""
        raise HTTPException(
            status_code=409,
            detail=(
                f"A commit-confirm{who} is pending on this router. "
                f"Confirm it or wait {session.seconds_remaining()} seconds for it to run out."
            ),
        )

    def get_version(self) -> str:
        """Get the VyOS version for this device."""
        return self.config.version

    def _record_managed_config(self, instance_id: str) -> None:
        """Record post-mutation live config as VyManager-produced state.

        The mutation already succeeded, so this cannot fail the request. But a
        stale managed snapshot is not a safe fallback: the next reconcile would
        see live config differing from it, classify this VyManager edit as
        external, and fold it into the saved baseline, so the unsaved-changes
        banner would never show the edit (#855). Drop the snapshot instead,
        which leaves the baseline untouched and keeps the edit visible.
        """
        try:
            with candidate_state.live_reads():
                set_managed_config(instance_id, self.get_full_config(refresh=True))
        except Exception:
            clear_managed_config(instance_id)
            logger.exception(
                "Unable to record managed config after mutation for instance %s; "
                "dropped the managed snapshot so the change stays in the unsaved banner",
                instance_id,
            )

    def _note_failed_commit(
        self,
        instance_id: str,
        operations: List[Dict[str, Any]],
        response: ApiResponse,
        commit_confirm: bool = False,
        action: str = commit_confirm_state.DEFAULT_ACTION,
        unsaved_before: bool = True,
        armed_seconds_ago: float = 0.0,
    ) -> None:
        """After a failed commit, keep whatever still reached the router visible.

        VyOS commits feature by feature, so a rejected batch can be partly
        live, and a batch whose reply was lost can be fully live. The nodes
        this batch touched are recorded as VyManager's change, so the
        unsaved-changes banner shows them, and the error says so.
        """
        if response.status in (401, 403, 503):
            return  # Never sent, or refused before VyOS ran anything.

        if response.status in (502, 504):
            # The router may still be applying the commit, so a re-read now
            # proves nothing. Drop the managed snapshot: reconciliation then
            # leaves the baseline alone, and whatever lands shows as unsaved.
            clear_managed_config(instance_id)
            notice = UNANSWERED_COMMIT_NOTICE
            if commit_confirm:
                # The timer may be armed on the router. Show the countdown so
                # it can be confirmed; confirming with nothing pending is a no-op.
                commit_confirm_state.set_active(
                    instance_id, self.config.commit_confirm_minutes, action, unsaved_before,
                    armed_seconds_ago=armed_seconds_ago)
                notice = UNANSWERED_COMMIT_CONFIRM_NOTICE
                # Stored under the router the post went to; emit's refetch
                # signal reaches its rows even if this one is not verified.
                event_manager.emit(instance_id, EVENT_COMMIT_CONFIRM, None)
            self._prefix_error(response, notice)
            event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
            return

        # VyOS answered with an error. The node an op touches is its parent,
        # which covers a leaf's value, a multi value, and a created or deleted
        # tag value; a one-element path is the node itself.
        node_paths = []
        for op in operations:
            path = [str(part) for part in op.get("path", [])]
            node_paths.append(path[:-1] if len(path) > 1 else path)
        try:
            with candidate_state.live_reads():
                current = self.get_full_config(refresh=True)
        except Exception:
            logger.exception("Could not re-read config for instance %s after a failed commit", instance_id)
            clear_managed_config(instance_id)
            self._prefix_error(response, UNREAD_COMMIT_NOTICE)
            event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
            return

        if record_failed_commit(instance_id, current, node_paths):
            self._prefix_error(response, PARTIAL_COMMIT_NOTICE)
            event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)

    @staticmethod
    def _prefix_error(response: ApiResponse, notice: str) -> None:
        response.error = f"{notice}\n{response.error}" if response.error else notice

    def _configure(self, send: Callable[[], ApiResponse]) -> ApiResponse:
        """Send one configure request clear of a rejected one before it (see SETTLE_AFTER_REJECTED_SECONDS).

        Called under the router's write lock, so the wait also holds back the
        other rows on this router. A bare "Set failed" stopped at the first
        set: nothing was committed and no commit-confirm timer was armed, so
        sending the batch again is safe.
        """
        router = self._router()

        def paced() -> ApiResponse:
            with _rejected_lock:
                since = _rejected_at.get(router)
            if since is not None:
                wait = since + SETTLE_AFTER_REJECTED_SECONDS - _time.monotonic()
                if wait > 0:
                    _time.sleep(wait)
            response = send()
            if _rejected(response):
                with _rejected_lock:
                    _rejected_at[router] = _time.monotonic()
            return response

        response = paced()
        if _rejected(response) and _error_text(response) == _BARE_SET_FAILED:
            logger.info("The router answered a configure request with a bare 'Set failed'; sending it once more")
            response = paced()
        return response

    def _hide_secrets(self, response: ApiResponse, operations: List[Dict[str, Any]]) -> None:
        """Hide the secrets the router's error for these operations quotes (``masking.without_secrets``).

        Everyone who may commit is shown that error, and the secret can be one
        they are not shown anywhere: another user's staged change, a value
        from the saved config that a discard puts back, a value beside the one
        they changed. Called on the router's answer before anything is put
        in front of it, and after what is told from the router's own words.
        """
        if not response.error:
            return
        if len(str(response.error)) > LONGEST_ERROR:
            response.error = ERROR_TOO_LONG
            return
        configs: List[Dict[str, Any]] = []
        if response.status == 400:  # only a rejection quotes the config
            # As last read, which has what a partly landed commit may have removed since, and
            # as it is now, which has what was set on the router since that read.
            known = self._cached_config
            if known is not None:
                configs.append(known)
            try:
                configs.append(self._read_router_config(refresh=True))
            except Exception:
                logger.exception("Could not read config for instance %s to check an error text", self.config.instance_id)
                if known is None:
                    response.error = ERROR_WITHHELD
                    return
        response.error = masking.without_secrets(
            str(response.error), operations, configs, kinds.train_for(self.config.version))

    def commit_operations(
        self, operations: List[Dict[str, Any]], history: Optional[str] = None, patient: bool = False,
    ) -> ApiResponse:
        """Commit operations on the router: the only call to device.configure_multiple_op that can change it.

        (The other call, _validate_on_router, sends a batch the router drops.)

        VyOS rejects a commit with HTTP 400 (pyvyos: "HTTP Error 400: ...");
        an older reply shape keeps HTTP 200 with the error ("API Error ..."),
        which becomes 400 here, as commit-confirm does, so every caller can
        treat status 200 as applied. A body pyvyos says is not VyOS's (see
        _NOT_A_VYOS_REPLY) becomes 502, an unknown outcome. A 400 through pyvyos's HTTPError path
        cannot be told from a proxy's, so it does not verify the row. pyvyos raises on transport failures;
        those become a status as well (see _transport_failure).

        ``history``: note the commit in the router's history as a commit of this
        kind (a ``config_commits`` scope). For a caller whose commit is a whole
        action of its own; execute_batch notes its own, and a commit of staged
        changes is noted by commit_staged's caller.

        ``patient`` waits PATIENT_COMMIT_SECONDS for the answer, as a batch of
        more than LARGE_SAVE operations always does. pyvyos has one
        timeout for all its calls, so the request does not go through it then.

        Raises HTTPException 409 while a commit-confirm is pending on the router.
        """
        with self._write_lock():
            self._refuse_during_commit_confirm()
            router = self.router_named()
            reached = self._reached(router)
            response = self._commit_operations(operations, patient)
            if history is not None:
                self.note_commit(router, history, operations, response, reached=reached(), ask=True)
        return response

    def _commit_operations(self, operations: List[Dict[str, Any]], patient: bool) -> ApiResponse:
        before = self._before_background_commit(operations)
        if patient or len(operations) > LARGE_SAVE:
            response = self._configure(lambda: self._post_api("configure", operations, patient=True))
            self._hide_secrets(response, operations)
            self._finish_background_commit(operations, before, response)
            return response
        try:
            response = self._configure(lambda: self.device.configure_multiple_op(op_path=operations))
        except _requests.exceptions.RequestException as exc:
            return _transport_failure(exc, "configure")
        self._router_answered(response.status, _vyos_replied(response))
        _classify_200_error(response)
        self._hide_secrets(response, operations)
        self._finish_background_commit(operations, before, response)
        return response

    @staticmethod
    def _in_https(path: Sequence[Any]) -> bool:
        """Whether a config path is in ``service https``, or is ``service`` as a whole."""
        names = [str(part) for part in path[:2]]
        return names == ["service", "https"] or names == ["service"]

    def _before_background_commit(self, operations: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        """The router's config before a commit it may answer before running it, to judge the outcome by; else None.

        The router commits a request after its reply when it changes ``service https``.
        """
        if not any(self._in_https(operation.get("path", [])) for operation in operations):
            return None
        try:
            return copy.deepcopy(self._read_router_config(refresh=True))
        except (ValueError, _requests.exceptions.RequestException):
            return None  # the commit is sent all the same; its outcome cannot be judged then

    def _probe_router(self) -> Tuple[str, Optional[Dict[str, Any]]]:
        """One read while a background commit is waited for: ("ok", config), ("down", None), ("refused", None) or ("unread", None).

        "down" is the API itself not being there: 502/503 from the web server
        in front of it, or a refused connection. That is what its restart
        looks like. A read that times out, is cut off or fails otherwise says
        nothing: a busy router does that too.
        """
        try:
            response = self.device.show(path=["configuration", "json", "pretty"])
        except _requests.exceptions.RequestException as exc:
            refused = any(isinstance(cause, ConnectionRefusedError) for cause in _causes(exc))
            return ("down" if refused else "unread"), None
        if response.status in (401, 403):
            self._router_answered(response.status, False)
            return "refused", None
        if response.status in (502, 503):
            return "down", None
        if response.status != 200 or response.error:
            return "unread", None
        try:
            parsed = json.loads(response.result)
        except (json.JSONDecodeError, TypeError):
            return "unread", None
        return ("ok", parsed) if isinstance(parsed, dict) else ("unread", None)

    def _settled_after_background_commit(
        self, https_part_missing: Callable[[Dict[str, Any]], bool],
    ) -> Tuple[Optional[Dict[str, Any]], float]:
        """Wait for a commit the router runs after its reply.

        Returns (the config it ends with; the time.monotonic() the commit
        cannot have ended before). The config is None when the end was not
        seen: not in time, the router stopped taking this key, or a fault.
        The commit ends after its HTTPS part took the API away, so the time
        is the last moment the API answered with a config before it was
        gone; when it never went away, now, or that same last answer if the
        key was refused since (the commit may have removed the key). A
        commit-confirm timer is armed when the commit ends.

        Measured on 1.4.3 and rolling (findings E26): the reply comes at
        once. While the commit runs, reads show the config with the request's
        changes in it, committed or not (and a leaf the router rewrites on
        the way may already show rewritten). A commit that got as far as the
        HTTPS service restarts the API, which is gone for some seconds; the
        first config read the same several times in a row after that is the
        outcome. A commit whose HTTPS part failed restarts nothing: the
        router drops what it did not commit, its reads flipping for some
        seconds. So without a restart the outcome is a config that holds for
        longer and in which part of the HTTPS change is missing
        (``https_part_missing``); while all of it shows, the commit is still
        running or the restart is still to come.
        """
        answered = _time.monotonic()  # the reply
        end = answered + BACKGROUND_COMMIT_SECONDS
        gone_after: Optional[float] = None  # when the API last answered before it went away
        last: Optional[Dict[str, Any]] = None
        same = 0

        def not_before() -> float:
            return gone_after if gone_after is not None else _time.monotonic()

        try:
            while _time.monotonic() < end:
                _time.sleep(BACKGROUND_COMMIT_POLL_SECONDS)
                state, config = self._probe_router()
                if state == "refused":
                    # This key no longer works on the router: the commit may have removed it, so it
                    # may have ended any time since the API last answered with it (which is also
                    # when it went away, if it did).
                    return None, answered
                if state == "down":
                    if gone_after is None:
                        gone_after = answered
                    last, same = None, 0
                    continue
                if config is None:
                    last, same = None, 0
                    continue
                if gone_after is None:
                    answered = _time.monotonic()
                same = same + 1 if config == last else 1
                last = config
                if gone_after is not None and same >= BACKGROUND_COMMIT_STEADY_READS:
                    return config, gone_after
                if gone_after is None and same >= BACKGROUND_COMMIT_HELD_READS and https_part_missing(config):
                    return config, not_before()
        except Exception:
            # Not seen to end; what was seen of the API going away still stands.
            logger.exception("Could not follow a background commit on %s", self.config.hostname)
        return None, not_before()

    def _finish_background_commit(
        self, operations: Optional[List[Dict[str, Any]]], before: Optional[Dict[str, Any]], response: ApiResponse,
    ) -> float:
        """Turn the reply to a commit the router runs in the background into that commit's outcome.

        Returns the time.monotonic() the commit cannot have ended before (see
        _settled_after_background_commit): now, for a commit the router ran
        before it answered. Nothing else to do for any other reply. Otherwise the commit is waited
        for under the write lock (see _settled_after_background_commit) and
        judged by what the router holds then (config_candidate.landed): 200
        stays when every change the operations make shows; 400 when one does
        not, so the caller handles it as any rejected commit (noted, or taken
        back); 504, an unknown outcome, when the end was not seen or cannot
        be judged. With no operations (a config file load) there is nothing
        to judge it by: seen to restart the API and settle is all a 200 says then.
        """
        if response.status != 200 or BACKGROUND_COMMIT_REPLY not in str(response.result or ""):
            return _time.monotonic()

        def not_applied(config: Dict[str, Any]) -> Optional[List[Dict[str, Any]]]:
            """What of the operations does not show in this config; None when that cannot be told."""
            if before is None or operations is None:
                return None
            try:
                return landed.not_applied(before, config, kinds.kinds_for(self.config.version), operations)
            except tree.PathError:
                return None  # an operation the reference tree does not know

        def https_part_missing(config: Dict[str, Any]) -> bool:
            return any(self._in_https(change["path"]) for change in not_applied(config) or [])

        after, not_before = self._settled_after_background_commit(https_part_missing)
        if after is not None:
            self._cached_config = after
        if after is None:
            missing = None
        elif operations is None:
            missing = []
        else:
            try:
                missing = not_applied(after)
            except Exception:
                logger.exception("Could not judge a background commit on %s", self.config.hostname)
                missing = None
        if missing is None:
            response.status, response.error = 504, BACKGROUND_COMMIT_UNFINISHED
        elif missing:
            response.status, response.error = 400, BACKGROUND_COMMIT_FAILED
        return not_before

    def execute_batch(
        self,
        batch: BatchOperations,
    ) -> ApiResponse:
        """Carry out a page's save.

        For a request whose saves are staged (``candidate_state.staging_feature``,
        a browser's) the batch is checked by the router and added to the
        router's candidate, whatever the instance's commit-confirm setting:
        see _stage_batch. Otherwise it is committed now:

        If commit-confirm is enabled for this instance and the VyOS version
        supports it, the batch is executed with a rollback timer automatically.
        On a version without commit-confirm the flag is ignored and the batch
        commits normally. No router changes are needed.

        The router's write lock is held from the commit-confirm check to the
        recorded result, so another write cannot land in between.
        """
        feature = candidate_state.staging_feature.get()
        if feature is not None and self.config.instance_id:
            # A browser save: staged for the router's candidate, committed later.
            return self._stage_batch(batch, self.config.instance_id, feature)

        with self._write_lock():
            router = self.router_named()
            reached = self._reached(router)
            operations = [] if batch.is_empty() else batch.get_operations()
            with commit_confirm_state.armed_here() as armed:
                response = self._commit_batch(batch)
            # Under the lock, like a staged commit's entry: before a confirmation of its timer.
            self.note_commit(
                router, config_commits.DIRECT, operations, response,
                confirm_until=armed[-1].expires_at if armed else None, reached=reached(),
                ask=False,  # a failed batch has read the router's config already (_note_failed_commit)
            )
        return response

    def _arms_timer(self, rollback: bool) -> bool:
        """Whether a commit gets a rollback timer: when it or the instance asks for one the router's version has."""
        return (self.config.commit_confirm_enabled or rollback) and (
            commit_confirm_state.supports_commit_confirm(self.config.version)
        )

    def _commit_batch(self, batch: BatchOperations, rollback: bool = False) -> ApiResponse:
        """Commit a batch now, with a rollback timer when the instance has commit-confirm on or ``rollback`` asks for one.

        On a version without commit-confirm neither arms one. ``rollback``
        also waits PATIENT_COMMIT_SECONDS for the answer.
        """
        if self.config.instance_id and self._arms_timer(rollback):
            return self.execute_batch_with_confirm(batch, self.config.instance_id)

        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")

        operations = batch.get_operations()
        with self._write_lock():
            response = self.commit_operations(operations, patient=rollback)
            if self.config.instance_id:
                if response.status == 200:
                    self._record_managed_config(self.config.instance_id)
                    event_manager.emit(self.config.instance_id, EVENT_CONFIG_DIFF, None)
                else:
                    self._note_failed_commit(self.config.instance_id, operations, response)
        return response

    def router_named(self) -> Optional[str]:
        """The router this service talks to (``host:port``): where a commit's history entry goes.

        None for a service with no instance or no host, which has no history.
        """
        if not self.config.instance_id or not self.config.hostname:
            return None
        return self._router()

    def _router(self) -> str:
        """The key of the router this service's requests go to."""
        return device_keys.device_key(self.config.hostname, self.config.port)

    # How often VyOS itself has answered this service (see _router_answered and _reached).
    _vyos_answers = 0
    # Set by retire().
    _retired = False

    def _reached(self, router: Optional[str]) -> Callable[[], bool]:
        """Asked before a commit, with router_named(); the function it gives says, after the commit,
        whether an answer that is not VyOS's own (a lost one, a proxy's) can be laid to that router.

        It can when the row was verified on that router before the commit (whatever
        the router refused since), or when VyOS itself answered this service while
        the commit ran. Otherwise nothing shows the request ever got there.
        """
        instance_id = self.config.instance_id
        before = bool(instance_id) and router is not None and device_keys.key_for(instance_id) == router
        answers = self._vyos_answers
        return lambda: before or self._vyos_answers > answers

    def _answers_a_read(self) -> bool:
        """Whether the router answers this row a config read now (which verifies the row). Never raises."""
        try:
            self._read_router_config(refresh=True)
        except Exception:  # noqa: BLE001 - writing history must not fail the commit's own reply
            return False
        return True

    def note_commit(
        self,
        router: Optional[str],
        scope: str,
        operations: Optional[List[Dict[str, Any]]],
        response: ApiResponse,
        confirm_until: Optional[datetime] = None,
        *,
        reached: bool,
        ask: bool,
    ) -> None:
        """Write a commit that did not go through staging into the router's history.

        ``router`` is router_named() as asked before the commit. Called under
        the router's write lock, right after the commit. Not for a commit
        that was never sent or that the router refused before running
        anything (401, 403, 503). A lost answer is noted as unknown, with the
        rollback timer it may have armed; a rejection as rejected: nothing
        takes such a commit back. Neither is noted when nothing shows the
        request reached that router (``reached`` False, from _reached(): the
        row was not verified on it and VyOS did not answer meanwhile): the
        entry is told to everyone on the router, in every organization. A
        rejection may still be VyOS's own then (its error replies do not
        verify a row), so with ``ask`` the router's config is read once: if
        it answers, the row is verified as by any config read and the
        rejection is noted. ``ask`` is False for a caller whose handling of
        the failure has read the config already. A lost answer is noted all
        the same when it comes with a rollback timer (``confirm_until``),
        which everyone on the router is shown already. The operations are kept with secrets masked; ``operations``
        None is a commit that has none to show (a loaded file).
        """
        if router is None or response.status in (401, 403, 503):
            return
        if response.status == 200:
            status = config_commits.APPLIED
        elif response.status in (502, 504):
            if not reached and confirm_until is None:
                return
            status = config_commits.UNKNOWN
        elif not reached and not (ask and self._answers_a_read()):
            return
        else:
            status = config_commits.REJECTED
        actor = commit_confirm_state.current_actor.get()
        who = {
            "id": actor.user_id if actor else None,
            "name": actor.name if actor else None,
            "org_id": actor.org_id if actor else None,
        }
        train = kinds.train_for(self.config.version)
        changes = [] if operations is None else [{
            "id": uuid.uuid4().hex,
            "feature": None,
            "train": train,
            "author_id": who["id"],
            "author_name": who["name"],
            "author_org_id": who["org_id"],
            "operations": [
                {
                    "op": str(operation.get("op")),
                    "path": masking.masked([str(part) for part in operation.get("path", [])], train),
                }
                for operation in operations
            ],
        }]
        config_commits.record(
            device_key=router,
            instance_id=self.config.instance_id,
            actor_id=who["id"],
            actor_name=who["name"],
            actor_org_id=who["org_id"],
            scope=scope,
            status=status,
            changes=changes,
            confirm_until=confirm_until,
        )

    def _stage_batch(self, batch: BatchOperations, instance_id: str, feature: str) -> ApiResponse:
        """Stage a page save instead of committing it.

        The router checks the operations without committing them (see
        VALIDATION_SENTINEL), each is recorded with what it depends on in the
        config the page was built from (``config_candidate.conflicts.observe``,
        compared again at commit; the page names that config with
        ``config_revisions.BASE_HEADER``, and a request that names none is
        recorded against the router as it is now), and the save joins the
        router's candidate.

        Only what changes something is staged: the operations that leave
        their node as the page's config with the candidate on it already
        has it are dropped (``net.without_no_ops``), and an operation of an
        earlier pending change of the same user that this save replaces is
        taken out of that change (``net.folds``, never so that a commit
        gives another config; the change goes when nothing is left of it). A save that changes nothing and replaces
        nothing is not staged (``{"staged": None}``); the page is still told
        its save is pending when the candidate, not the router, holds what it
        names. Nothing is judged while the stored candidates are not loaded
        (``candidate_state.refusal``): the save is refused as staging is.

        Status
        200 means staged; a save the router or VyManager cannot take comes
        back as a rejected commit does, status 400 with the reason, so the
        page shows it the same way. Nothing on the router changes, and
        staging goes on while a commit-confirm is pending.

        The router's write lock is held throughout: saves on one router are
        staged one at a time, in the order they are answered.
        """
        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")
        operations = [
            {"op": operation["op"], "path": [str(part) for part in operation["path"]]}
            for operation in batch.get_operations()
        ]
        base = config_revisions.base.get()
        with self._write_lock():
            built_from = None
            if base is not None:
                # The page said which config it was built from. One this
                # process no longer has cannot stand in for it.
                built_from = config_revisions.snapshot(device_keys.key_for(instance_id), base)
                if built_from is None:
                    return self._not_staged(config_revisions.STALE_PAGE)
            refused = self._validate_on_router(operations)
            if refused is not None:
                return refused
            try:
                if built_from is not None:
                    live = built_from
                else:
                    # No page to go by (an API client): the router as it is now.
                    with candidate_state.live_reads():
                        live = self.get_full_config(refresh=True)
                # Asked before the save is judged against the candidate (a candidate that was not
                # loaded cannot say what the save changes), and after the read, which verifies the row.
                cannot = candidate_state.refusal(instance_id)
                if cannot is not None:
                    return self._not_staged(cannot)
                known = kinds.kinds_for(self.config.version)
                train = kinds.train_for(self.config.version)
                pending = candidate_state.pending(instance_id)
                trims = self._superseded_by(pending, known, train, operations, live)
                # What changes something against the page's config with the candidate on it,
                # once what this save replaces is out of the candidate.
                before, _applied, _left_out = net.candidate_view(live, known, train, [
                    net.ChangeOps.of(change, trims.get(change.id)) for change in pending
                ])
                kept = net.without_no_ops(before, known, operations)
                # The candidate holds what the save sends: it is pending even when it stages nothing itself.
                held = net.held_by_candidate(live, before, known, operations, kept)
                staged = [
                    StagedOperation(
                        op=operations[index]["op"], path=tuple(operations[index]["path"]),
                        observed=conflicts.observe(live, known, operations[index]),
                    )
                    for index in kept
                ]
            except tree.PathError:
                # The router took the path, VyManager's own list for this release does not have it.
                return self._not_staged(
                    "This change cannot be staged: VyManager does not know one of its "
                    "configuration paths on this VyOS version."
                )
            except RouterRefusedRead as exc:
                return exc.response
            except _requests.exceptions.RequestException as exc:
                return _transport_failure(exc, "show")
            except ValueError:
                logger.exception("Could not read config for instance %s to stage a save", instance_id)
                return self._not_staged("The router's configuration could not be read, so the change was not staged.")
            cut = [(change, trims[change.id]) for change in pending if change.id in trims]
            change = None
            if staged or cut:
                try:
                    change = candidate_state.stage(instance_id, staged, train, feature, cut)
                except candidate_state.CannotStage as exc:
                    return self._not_staged(str(exc))
            # Else the save changes nothing: the router and the candidate already hold all of it.
            if change is not None or held:
                config_revisions.note_staged()
        return ApiResponse(status=200, request={}, result={"staged": change.id if change else None}, error=False)

    @staticmethod
    def _superseded_by(
        pending: Sequence[StagedChange], known: Any, train: str, operations: List[Dict[str, Any]],
        live: Dict[str, Any],
    ) -> Dict[str, Tuple[StagedOperation, ...]]:
        """What is left of the request's author's pending changes once this save replaces part of them.

        By change id, only for changes that lose an operation (see
        ``net.folds``: never so that the commit gives another config, judged
        on ``live``, the config the save is judged against). Only the
        author's own: another user's change on the same node stays, and the
        commit reports the collision. Not for a save with no user behind it,
        nor for a change that does not open, is for another release or no
        longer fits the tree.
        """
        actor = commit_confirm_state.current_actor.get()
        if actor is None or not actor.user_id:
            return {}
        mine = {change.id for change in pending if change.author.user_id == actor.user_id}
        gone = net.folds(live, known, train, [net.ChangeOps.of(change) for change in pending], mine, operations)
        left: Dict[str, Tuple[StagedOperation, ...]] = {}
        for change in pending:
            if change.id in gone:
                cut = set(gone[change.id])
                left[change.id] = tuple(
                    operation for index, operation in enumerate(change.operations or ()) if index not in cut
                )
        return left

    def commit_staged(
        self, change_ids: Sequence[str], force: bool = False, seen: Optional[str] = None,
        note: Optional[Callable[["StagedCommit"], None]] = None, rollback: bool = False,
    ) -> StagedCommit:
        """Commit these staged changes of this row's router, oldest first, as one commit.

        Under the router's write lock, so nothing is staged, removed or
        committed in between: the router is read afresh, every operation is
        compared with what its author saw (``conflicts.find_conflict``), and
        unless something collides (or ``force``) the operations are committed
        the way a save was before staging: with a rollback timer when the
        instance has commit-confirm on. An operation that changes nothing on
        the router (after the ones before it) is not sent. Changes the router
        took are removed from the candidate; after a failed commit they all
        stay, and what a commit the router rejected had already applied is
        taken back (see _take_back), so the commit is all or nothing.

        A collision is whatever ``find_conflict`` says, with no exception for
        what an earlier attempt of the same changes left behind: after a
        commit that landed in part, or whose answer was lost, a leaf that
        already holds its staged value does not collide, but an object the
        attempt created does, and is committed with ``force``. Telling the
        attempt's own leftovers from someone else's work by their content
        cannot be done reliably; the revert of a failed commit removes them.

        ``force`` with ``seen`` (the ``report`` of the collisions the caller
        was shown) only overrides those collisions: when the router's config
        or the chosen changes are no longer what that report was made for,
        nothing is committed and the collisions are reported afresh. So
        "commit anyway" never goes over a collision nobody saw. ``force``
        alone overrides whatever collides.

        ``note`` is called with the outcome before the router's write lock is
        released (the commit history's entry).

        ``rollback`` arms the rollback timer also when the instance has
        commit-confirm off, where the router's version has one: for a change
        that can cut VyManager off. Whoever asks for it confirms the commit.
        Its answer is waited for PATIENT_COMMIT_SECONDS.

        Raises HTTPException 409 while a commit-confirm is pending on the router.
        """
        instance_id = self.config.instance_id
        if not instance_id:
            return StagedCommit(refused="This instance has no router to commit to.")
        with self._write_lock(), candidate_state.live_reads():
            self._refuse_during_commit_confirm()
            outcome = self._commit_staged(instance_id, set(change_ids), force, seen, rollback)
            if note is not None:
                # Still under the lock: nothing else on this router (a confirmation of the
                # timer this commit armed) is noted before the commit itself.
                note(outcome)
            return outcome

    def _commit_staged(
        self, instance_id: str, wanted: Set[str], force: bool, seen: Optional[str], rollback: bool = False,
    ) -> StagedCommit:
        """commit_staged, under the router's write lock."""
        # Looked up once: a 401 on a read after the commit stops the row sharing the router.
        router = candidate_state.router_of(instance_id)
        changes = [change for change in candidate_state.pending_on(router) if change.id in wanted] if router else []
        if not changes:
            return StagedCommit(refused="There is nothing to commit.")
        train = kinds.train_for(self.config.version)
        for change in changes:
            if change.operations is None:
                return StagedCommit(change=change.id, refused=(
                    "A pending change cannot be read: it was stored under another encryption key. "
                    "Remove it, then commit."
                ))
            if change.train != train:
                return StagedCommit(change=change.id, refused=(
                    "A pending change was staged while the router ran another VyOS release. "
                    "Remove it and make the change again, then commit."
                ))
        try:
            live = self.get_full_config(refresh=True)
        except RouterRefusedRead as exc:
            return StagedCommit(response=exc.response)
        except _requests.exceptions.RequestException as exc:
            return StagedCommit(response=_transport_failure(exc, "show"))
        except ValueError:
            logger.exception("Could not read config for instance %s to commit staged changes", instance_id)
            return StagedCommit(refused="The router's configuration could not be read, so nothing was committed.")

        known = kinds.kinds_for(self.config.version)
        operations: List[Dict[str, Any]] = []
        colliding: List[Dict[str, Any]] = []
        result = copy.deepcopy(live)  # what the router holds once the operations so far are in
        staged_operations = [
            (change, index, staged) for change in changes for index, staged in enumerate(change.operations or ())
        ]
        try:
            for change, index, staged in staged_operations:
                operation = staged.as_operation()
                found = conflicts.find_conflict(live, known, operation, staged.observed)
                if found is not None:
                    colliding.append({
                        "change": change.id, "operation": index,
                        "path": list(found["path"]), "reason": found["reason"],
                    })
                # Only the operation's own node is compared: the whole config would be too slow.
                node = tree.node_path(known, operation["path"])
                before = copy.deepcopy(conflicts.lookup(result, node))
                tree.apply_operation(result, known, operation)
                if conflicts.lookup(result, node) != before:
                    operations.append(operation)  # else already there
        except (tree.PathError, conflicts.ObservationMismatch):
            # Staged under this release's tree, so this is a damaged row, not a user's
            # mistake. The exception's text holds the path with its values: not logged.
            logger.error(
                "Operation %d of staged change %s of instance %s does not fit the reference tree",
                index, change.id, instance_id,
            )
            return StagedCommit(change=change.id, refused=(
                "A pending change is damaged and cannot be committed. Remove it, then commit."
            ))
        if colliding:
            # The same router config and the same changes give the same collisions.
            report = hashlib.sha256(
                "\n".join([config_revisions.name_of(live), *(change.id for change in changes)]).encode()
            ).hexdigest()[:32]
            if not force or (seen is not None and not hmac.compare_digest(seen.encode(), report.encode())):
                return StagedCommit(conflicts=colliding, report=report)

        ids = [change.id for change in changes]
        if result == live:
            # The router already holds every value: nothing to send, nothing left pending.
            return StagedCommit(
                committed=tuple(candidate_state.remove_on(router, ids)), router=router, changes=tuple(changes),
            )
        with commit_confirm_state.armed_here() as armed:
            response = self._commit_batch(_Operations(operations), rollback)
        # The rollback timer this commit armed, or after a lost answer may have, even if it
        # has run out by now (the router finished the commit long after its reply).
        confirm_until = armed[-1].expires_at if armed else None
        # Not sent: 503 is a request that never left (see _transport_failure) or that the router's
        # API never took; 401 and 403 are refused before VyOS runs anything, by the commit or by
        # the read a commit-confirm makes before it arms its timer.
        sent = () if response.status in (401, 403, 503) else tuple(ids)
        if response.status != 200:
            reverted, left, settled = self._take_back(
                instance_id, live, known, operations, response, patient=rollback or self._arms_timer(rollback),
            )
            return StagedCommit(
                response=response, reverted=reverted, left=left, router=router, sent=sent,
                unknown=bool(sent) and not settled, confirm_until=confirm_until, changes=tuple(changes),
            )
        return StagedCommit(
            response=response, committed=tuple(candidate_state.remove_on(router, ids)), router=router, sent=sent,
            confirm_until=confirm_until, changes=tuple(changes),
        )

    def _take_back(
        self,
        instance_id: str,
        before: Dict[str, Any],
        known: Any,
        operations: List[Dict[str, Any]],
        response: ApiResponse,
        patient: bool,
    ) -> Tuple[bool, List[Dict[str, Any]], bool]:
        """Undo what a rejected commit of staged changes left on the router.

        VyOS commits feature by feature, so a rejected commit can be partly
        live. Under the write lock the commit ran under, the router is read
        again and what the commit's operations name is put back as ``before``
        (the read the commit was built on) has it, with one plain commit: a
        rejected commit armed no rollback timer. With a leaf of an object (a
        user, a rule) the leaves beside it are put back too, since the router
        can turn one leaf into another next to it when it commits (a user's
        ``plaintext-password`` becomes its ``encrypted-password``). Nothing
        else is touched, so a change made elsewhere on the router meanwhile
        stays. ``patient`` as for commit_operations: undoing takes as long.

        Not after a lost answer (502/504: the commit may still be landing),
        nor when the router was not reached or refused the key.

        Returns (whether something was taken back in full, the operations
        that would take back what is still there, whether what the commit
        left on the router is known: not after a lost answer or a failed
        read). The response's error says what happened, in place of what
        _note_failed_commit put in front of it.
        """
        if response.status in (401, 403, 502, 503, 504):
            return False, [], False
        try:
            nodes, beside = [], []
            for operation in operations:
                steps, _value = tree.split_path(known, operation["path"])
                names = [step.name for step in steps]
                nodes.append(names)
                if steps[-1].role == tree.LEAF and any(step.role == tree.TAG_VALUE for step in steps[:-1]):
                    beside.append(names[:-1])

            def left_by_the_commit() -> List[Dict[str, Any]]:
                between = restore.operations_between(self.get_full_config(refresh=True), before)
                named = restore.touching(between, nodes)
                return [
                    operation for operation in between
                    if operation in named or self._is_a_leaf_of(known, operation["path"], beside)
                ]

            with candidate_state.live_reads():
                undo = left_by_the_commit()
                if not undo:
                    # Nothing of it is there, whatever the failed commit was noted as.
                    self._replace_notice(response, None)
                    return False, [], True
                undone = self.commit_operations(undo, patient=patient)
                if undone.status in (502, 504):
                    # It may still be landing, so a read now proves nothing (as after any lost answer).
                    clear_managed_config(instance_id)
                    self._replace_notice(response, TAKE_BACK_UNANSWERED_NOTICE)
                    event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
                    return False, [], False
                # Whatever else the router answered: what is there now decides.
                undo = left_by_the_commit()
        except Exception:
            # What is on the router is not known. The banner's record may miss what the
            # commit left (a leaf the router rewrote), so it is dropped: all of it shows.
            logger.error("Could not take back a rejected commit of staged changes for instance %s", instance_id)
            clear_managed_config(instance_id)
            self._replace_notice(response, UNREAD_COMMIT_NOTICE)
            event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
            return False, [], False
        self._replace_notice(response, NOT_REVERTED_COMMIT_NOTICE if undo else REVERTED_COMMIT_NOTICE)
        # What is live now is VyManager's doing: the banner shows what is left of it, if anything.
        self._record_managed_config(instance_id)
        event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
        return not undo, undo, True

    @staticmethod
    def _is_a_leaf_of(known: Any, path: List[str], parents: List[List[str]]) -> bool:
        """Whether this operation sets or deletes a leaf directly in one of these nodes."""
        try:
            steps, _value = tree.split_path(known, path)
        except tree.PathError:
            return False  # the router holds something the reference tree does not know
        names = [step.name for step in steps]
        return steps[-1].role == tree.LEAF and names[:-1] in parents

    @staticmethod
    def _replace_notice(response: ApiResponse, notice: Optional[str]) -> None:
        """Put ``notice`` (or nothing) where _note_failed_commit put its notice in a rejected commit's error."""
        rest = str(response.error or "")
        for noted in (PARTIAL_COMMIT_NOTICE, UNREAD_COMMIT_NOTICE):
            if rest == noted or rest.startswith(noted + "\n"):
                rest = rest[len(noted) + 1:]
        response.error = "\n".join(part for part in (notice, rest) if part)

    @staticmethod
    def _not_staged(reason: str) -> ApiResponse:
        return ApiResponse(status=400, request={}, result={}, error=reason)

    def _validate_on_router(self, operations: List[Dict[str, Any]]) -> Optional[ApiResponse]:
        """Have the router check a save without committing it; None when it would take it.

        Otherwise the answer to give the page: the router's own error for the
        first operation it does not take, or what went wrong reaching it.
        """
        probe = operations + [{"op": "set", "path": [VALIDATION_SENTINEL]}]
        if len(operations) > LARGE_SAVE:
            # pyvyos has one timeout for all its calls, so a long check does not go through it.
            response = self._configure(lambda: self._post_api("configure", probe, patient=True))
        else:
            try:
                response = self._configure(lambda: self.device.configure_multiple_op(op_path=probe))
            except _requests.exceptions.RequestException as exc:
                return _transport_failure(exc, "configure")
            self._router_answered(response.status, _vyos_replied(response))
            _classify_200_error(response)
        if response.status == 400 and _error_text(response).split("\n", 1)[0].strip() == SENTINEL_ERROR:
            return None
        if response.status == 200:
            # The router has a node of the sentinel's name and committed the
            # batch. It cannot be taken back as if nothing happened: say so.
            logger.error("The validation batch for instance %s was committed by the router", self.config.instance_id)
            if self.config.instance_id:
                self._record_managed_config(self.config.instance_id)
                event_manager.emit(self.config.instance_id, EVENT_CONFIG_DIFF, None)
            return self._not_staged("The router committed this change at once instead of checking it. It is live, not staged.")
        self._hide_secrets(response, operations)
        return response

    def _post_api(
        self, endpoint: str, data: Union[Dict[str, Any], List[Dict[str, Any]]], patient: bool = False,
    ) -> ApiResponse:
        """POST one form-encoded request to the VyOS HTTP API.

        VyOS answers a rejected request with HTTP 400 and a JSON body that
        carries the error, so the body is read before the status: status 200
        means ``success`` was true, status 400 carries the VyOS error text,
        and 401/403 (bad API key) keep their status (with VyOS's text, or a
        fixed text when the refusal came from something in front of it: never
        sent either way). Any other reply without VyOS's body (HTML, a proxy's
        JSON) is an unknown outcome: 504 for a gateway timeout, else 502.
        Transport failures are logged and get a fixed message, so the device
        URL and the requests text never reach the client. ``patient`` waits at
        least PATIENT_COMMIT_SECONDS for the answer once connected, and longer
        for many operations (PATIENT_SECONDS_PER_OPERATION).
        """
        connect = self.config.timeout
        commands = data.get("commands", []) if isinstance(data, dict) else data
        patience = max(connect, PATIENT_COMMIT_SECONDS, PATIENT_SECONDS_PER_OPERATION * len(commands))
        # self.device.hostname is the host pyvyos formats, IPv6 in brackets.
        url = f"{self.config.protocol}://{self.device.hostname}:{self.config.port}/{endpoint}"
        payload = {"data": json.dumps(data), "key": self.config.apikey}
        try:
            resp = api_cert.post(
                url,
                data=payload,
                verify=self.config.verify,
                timeout=(connect, patience) if patient else connect,
            )
        except _requests.exceptions.RequestException as exc:
            return _transport_failure(exc, endpoint)

        try:
            body = resp.json()
        except ValueError:
            body = None
        # VyOS answers every request with {"success", "data", "error"}; any
        # other body (HTML, or a proxy's own JSON) is not VyOS's answer, and
        # the commit may or may not have run: an unknown outcome.
        vyos_replied = isinstance(body, dict) and "success" in body
        self._router_answered(resp.status_code, vyos_replied)
        if resp.status_code in (401, 403) and not vyos_replied:
            # Refused before anything ran, whoever refused it (VyOS or a proxy):
            # never sent, as on the pyvyos path, never an unknown outcome.
            return ApiResponse(
                status=resp.status_code, request={}, result={},
                error=f"HTTP Error {resp.status_code}: the request was refused",
            )
        if not vyos_replied or not isinstance(body, dict):
            logger.warning("VyOS API /%s returned HTTP %s without the VyOS reply body", endpoint, resp.status_code)
            status = 504 if resp.status_code == 504 else 502
            return ApiResponse(status=status, request={}, result={}, error="Unexpected response from the VyOS API")
        if not body.get("success"):
            # 401/403 (bad API key) is kept, as pyvyos does on the plain path.
            status = resp.status_code if resp.status_code in (401, 403) else 400
            return ApiResponse(
                status=status, request={}, result={}, error=body.get("error") or "Unknown error from VyOS API",
            )
        return ApiResponse(status=200, request={}, result=body.get("data") or {}, error=False)

    def execute_batch_with_confirm(self, batch: BatchOperations, instance_id: str) -> ApiResponse:
        """
        Execute a batch using VyOS commit-confirm.

        Applies operations to the running config with an automatic rollback
        timer. The caller must confirm via confirm_commit() before the timer
        expires, otherwise VyOS will revert the changes. execute_batch is the
        only caller and the only place that checks the instance flag and the
        version; this method never calls back into execute_batch. The
        answer is waited for PATIENT_COMMIT_SECONDS.

        Raises:
            HTTPException 409: If a commit-confirm is already pending on this router.
            ValueError: If the batch is empty.
        """
        if batch.is_empty():
            raise ValueError("Cannot execute empty batch")

        confirm_time_minutes = self.config.commit_confirm_minutes

        # VyOS ConfigureListModel format: {"commands": [...], "confirm_time": N}
        # pyvyos's configure_multiple_op sends a raw JSON array, which VyOS wraps
        # internally as {"commands": [...], "confirm_time": 0} — discarding any
        # confirm_time we'd try to include. We must build this payload manually so
        # the timer is armed atomically with the same commit that applies the ops.
        operations = batch.get_operations()
        with self._write_lock():
            self._refuse_during_commit_confirm()
            action, unsaved_before, refused = self._before_arming(instance_id)
            if refused is not None:
                # The router just refused this key: a commit with it would be
                # refused too, and a lost reply would block the router for
                # nothing. Nothing was sent; the router's status and text stand.
                return refused
            before = self._before_background_commit(operations)
            response = self._configure(lambda: self._post_api(
                "configure",
                {"commands": operations, "confirm_time": confirm_time_minutes},
                patient=True,
            ))
            self._hide_secrets(response, operations)
            # The router arms its timer when the commit ends. For a commit it runs after its
            # reply that is some time ago by now, and the countdown runs from the earliest it
            # can have been: it never shows more time than the router has left.
            ended_after = self._finish_background_commit(operations, before, response)
            if response.status != 200:
                # A rejected commit arms no timer, so whatever landed stays live
                # with no rollback. A lost reply may have armed one.
                self._note_failed_commit(
                    instance_id, operations, response,
                    commit_confirm=True, action=action, unsaved_before=unsaved_before,
                    armed_seconds_ago=_time.monotonic() - ended_after,
                )
                return response

            commit_confirm_state.set_active(
                instance_id, confirm_time_minutes, action, unsaved_before,
                armed_seconds_ago=_time.monotonic() - ended_after,
            )
            self._record_managed_config(instance_id)
        event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
        event_manager.emit(instance_id, EVENT_COMMIT_CONFIRM, None)
        return response

    def _before_arming(self, instance_id: str) -> tuple:
        """Read the router just before arming: its commit-confirm action, and
        whether unsaved changes are already live (a reboot revert loses them).

        Read fresh, under the write lock: the action can change on the router
        (CLI, another row) after any cached read. An unreadable router counts
        as the VyOS default action with unsaved changes, so the banner warns.
        Unsaved is judged against the router's saved config, so a change
        committed outside VyManager and not saved counts too. Only when the
        saved config cannot be read is it judged against the banner's
        baseline, which has absorbed such changes; no baseline yet then
        counts as unsaved, so the banner warns.
        The third value is the router's reply when it refused this read's key
        (401/403), else None: this read's own outcome, not a shared flag.
        """
        mark = device_keys.read_mark(instance_id)
        try:
            with candidate_state.live_reads():
                before = self.get_full_config(refresh=True)
        except RouterRefusedRead as exc:
            return commit_confirm_state.DEFAULT_ACTION, True, exc.response
        except Exception:
            logger.warning("Could not read the router before arming a commit-confirm for instance %s", instance_id)
            return commit_confirm_state.DEFAULT_ACTION, True, None
        baseline = reconcile_baseline(instance_id, before, read=mark, version=self.get_version())
        saved = saved_config.read_saved_config(self, before)
        on_disk = saved.tree if saved is not None else baseline
        return commit_confirm_state.router_action(before), on_disk is None or not tree.same(on_disk, before), None

    def confirm_commit(
        self, instance_id: str,
        may: Optional[Callable[[commit_confirm_state.CommitConfirmSession], bool]] = None,
    ) -> ApiResponse:
        """
        Confirm an active commit-confirm session, stopping the rollback timer.

        ``may`` is asked about the session found under the write lock, so the
        answer is about the timer that is stopped, not one seen earlier.

        Raises:
            HTTPException 409: If no active commit-confirm session exists.
            HTTPException 403: If ``may`` refuses this session.
        """
        from fastapi import HTTPException

        with self._write_lock():
            # The router the row names, verified or not: a lost reply can arm
            # one before any read verified the row. The router checks the key;
            # its 200 verifies the row, so clear() below finds the session.
            session = commit_confirm_state.blocking(instance_id)
            if session is None:
                raise HTTPException(
                    status_code=409,
                    detail="No commit-confirm is pending on this router.",
                )
            if may is not None and not may(session):
                # As in _refuse_during_commit_confirm: a row that has not shown it can
                # reach this router learns nothing more than that a timer is pending.
                shares = device_keys.key_for(instance_id) == session.device_key
                raise HTTPException(status_code=403, detail=commit_confirm_state.not_yours(session, shares))

            # Tested format: confirm goes to /config-file with op: confirm
            response = self._post_api("config-file", {"op": "confirm"})
            if response.status == 200:
                commit_confirm_state.clear(instance_id)
                # The commit that armed this timer stays: its history entry says who confirmed it.
                actor = commit_confirm_state.current_actor.get()
                config_commits.confirmed(
                    session.device_key, session.expires_at,
                    actor_id=actor.user_id if actor else None,
                    actor_name=actor.name if actor else None,
                    actor_org_id=actor.org_id if actor else None,
                )
        if response.status == 200:
            event_manager.emit(instance_id, EVENT_COMMIT_CONFIRM, None)
            event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
        return response

    def load_config_file(self, file: str) -> ApiResponse:
        """Load and commit a config file (archive restore).

        A load is a commit, so it holds the router's write lock and is
        refused while a commit-confirm is pending, like every other commit.
        """
        instance_id = self.config.instance_id
        with self._write_lock():
            self._refuse_during_commit_confirm()
            router = self.router_named()
            reached = self._reached(router)
            response = self._config_file_call("load", lambda: self.device.config_file_load(file=file))
            # A file that changes the router's HTTPS service is committed after the reply, too.
            self._finish_background_commit(None, None, response)
            self.note_commit(router, config_commits.RESTORE, None, response, reached=reached(), ask=True)
            if instance_id:
                if response.status == 200:
                    self._record_managed_config(instance_id)
                elif response.status not in (401, 403, 503):
                    # A failed or unanswered load may have changed anything;
                    # with no managed snapshot the banner keeps showing it.
                    clear_managed_config(instance_id)
        if instance_id and response.status not in (401, 403, 503):
            event_manager.emit(instance_id, EVENT_CONFIG_DIFF, None)
        return response

    def _config_file_call(self, op: str, call) -> ApiResponse:
        """One /config-file call through pyvyos, with the same status rules as commit_operations."""
        try:
            response = call()
        except _requests.exceptions.RequestException as exc:
            return _transport_failure(exc, f"config-file {op}")
        self._router_answered(response.status, _vyos_replied(response))
        _classify_200_error(response)
        return response

    def read_for_review(self) -> Union[Dict[str, Any], ApiResponse]:
        """The router's own config, read afresh, or the answer that says why it could not be read.

        For the review of the pending changes, which compares the router with
        its candidate. A refused or failed read comes back as the answer a
        request to the router would have given (401/403, or 502-504).
        """
        try:
            with candidate_state.live_reads():
                return self.get_full_config(refresh=True)
        except RouterRefusedRead as exc:
            return exc.response
        except _requests.exceptions.RequestException as exc:
            return _transport_failure(exc, "show")
        except ValueError:
            # Another answer than 401/403, or one that is not a config: its text is not passed on.
            logger.exception("Could not read config for instance %s to review its pending changes", self.config.instance_id)
            return ApiResponse(status=502, request={}, result={}, error="The router's configuration could not be read.")

    def get_full_config(self, refresh: bool = False) -> Dict[str, Any]:
        """The router's configuration as this request should see it.

        For a request whose saves are staged (``candidate_state.staging_feature``)
        that is the router's config with its candidate laid over it, so every
        page shows the pending changes; for any other caller, and inside
        ``candidate_state.live_reads()``, the router's own config.
        """
        live = self._read_router_config(refresh)
        staging = candidate_state.staging_feature.get() is not None
        in_request = config_revisions.in_request()
        if not (staging or in_request) or not self.config.instance_id:
            return live  # no request behind this read (the poller, a background task)
        if in_request:
            with self._unretired():
                self._note_revision(live, self.config.instance_id)
        if not staging:
            return live
        return self._with_candidate(live, self.config.instance_id)

    def _note_revision(self, live: Dict[str, Any], instance_id: str) -> None:
        """Name the config a request just read, so its page can say what it was built from.

        Only for a row verified on its router (the configs are kept per
        router). The name of a config object is worked out once.
        """
        router = device_keys.key_for(instance_id)
        if router == instance_id:
            return
        named = self._revision
        if named is None or named[0] is not live:
            named = self._revision = (live, config_revisions.name_of(live))
        config_revisions.note_read(router, named[1], live)

    def _with_candidate(self, live: Dict[str, Any], instance_id: str) -> Dict[str, Any]:
        """``live`` with the staged changes of this row's router applied in order.

        A change is left out when it does not open under this host's key, was
        staged for another release train, or no longer applies to the tree
        (the commit step reports those). Kept until the router's config or
        the candidate changes.
        """
        changes = candidate_state.pending(instance_id)
        if not changes:
            return live
        cached = self._candidate_view
        # By the change objects, not their ids: a change cut down by a later save keeps its id.
        if (
            cached is not None and cached[0] is live and len(cached[1]) == len(changes)
            and all(seen is change for seen, change in zip(cached[1], changes))
        ):
            return cached[2]
        view, _applied, _left_out = net.candidate_view(
            live, kinds.kinds_for(self.config.version), kinds.train_for(self.config.version),
            [net.ChangeOps.of(change) for change in changes],
        )
        self._candidate_view = (live, changes, view)
        return view

    def _read_router_config(self, refresh: bool = False) -> Dict[str, Any]:
        """
        Get the full VyOS configuration (cached for performance).

        This method retrieves the entire configuration once and caches it.
        Subsequent calls return the cached version unless refresh=True.

        Args:
            refresh: If True, force refresh from VyOS device

        Returns:
            Full configuration dictionary

        Example:
            >>> config = service.get_full_config()
            >>> ethernet_config = config.get("interfaces", {}).get("ethernet", {})
        """
        if self._retired:
            raise settings_changed()
        # Return cached config if available and not forcing refresh. Read the
        # attribute once: the poller and a refused key drop it from other
        # threads, so a second read could see None.
        cached = self._cached_config
        if cached is not None and not refresh:
            return cached

        # Fetch full config using pyvyos show() with JSON output
        response = self.device.show(path=["configuration", "json", "pretty"])

        if response.status != 200 or response.error:
            self._router_answered(response.status, False)
            error_msg = response.error if response.error else "Unknown error"
            if response.status in (401, 403):
                raise RouterRefusedRead(response, f"Failed to retrieve full config: {error_msg}")
            raise ValueError(f"Failed to retrieve full config: {error_msg}")

        # Parse JSON from result
        # response.result is already the JSON string
        config_json = response.result

        try:
            parsed = json.loads(config_json)
        except (json.JSONDecodeError, TypeError) as e:
            raise ValueError(f"Failed to parse configuration JSON: {e}")
        if not isinstance(parsed, dict):
            raise ValueError("Failed to parse configuration JSON: not an object")
        # Not for a service retired while the router answered: the row is another router's now.
        with self._unretired():
            self._cached_config = parsed
            # Only a parsed config read proves the key works on this router.
            self._router_answered(response.status, True)
            if self.config.instance_id:
                commit_confirm_state.note_router_config(self.config.instance_id, parsed)

        # This read's own result, whatever another thread did to the cache since.
        return parsed

    def config_file_save(self, file: Optional[str] = None) -> ApiResponse:
        """
        Save the running configuration to a file.

        This calls VyOS's config-file save operation to write the running
        configuration to persistent storage (typically /config/config.boot).

        Args:
            file: Optional path to save config to. If None, saves to default location.

        Returns:
            ApiResponse: Response from the VyOS API

        Example:
            >>> service.config_file_save()
            >>> service.config_file_save(file="/config/backup.boot")

        Saving the boot config while a commit-confirm is pending would make
        the pending change survive the router's revert (a reboot boots the
        saved config), so that save is refused with a 409 until it is
        confirmed or runs out.
        """
        if file and file != BOOT_CONFIG:  # pyvyos saves the boot config for a falsy file
            if self._retired:
                raise settings_changed()
            return self._config_file_call("save", lambda: self.device.config_file_save(file=file))
        with self._write_lock():
            self._refuse_during_commit_confirm()
            return self._config_file_call("save", lambda: self.device.config_file_save(file=file))

    def generate(self, path: List[str]) -> ApiResponse:
        """
        Run an operational-mode ``generate`` command on the device.

        Used for op-mode generators such as ``generate openvpn client-config``
        which produce a payload (e.g. an .ovpn file) rather than mutating config.

        Args:
            path: Op-mode path elements after ``generate``
                  (e.g. ["openvpn", "client-config", "interface", "vtun0", ...])

        Returns:
            ApiResponse: ``result`` holds the generated text on success.
        """
        return self.device.generate(path=path)


class VyOSDeviceRegistry:
    """Registry for managing multiple VyOS devices."""

    def __init__(self):
        self._devices = {}

    def register(self, name: str, config: VyOSDeviceConfig) -> VyOSService:
        """Register a VyOS device; returns its service."""
        service = self._devices[name] = VyOSService(config)
        return service

    def get(self, name: str) -> VyOSService:
        """Get a registered VyOS service by name."""
        if name not in self._devices:
            raise KeyError(f"Device '{name}' not found in registry")
        return self._devices[name]

    def registered(self, name: str) -> Optional[VyOSService]:
        """The service registered under this name, if there is one."""
        return self._devices.get(name)

    def unregister(self, name: str) -> None:
        """Unregister a device."""
        self._devices.pop(name, None)

    def clear(self) -> None:
        """Clear all registered devices."""
        self._devices.clear()
