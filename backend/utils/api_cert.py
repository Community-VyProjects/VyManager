"""The certificate of a router's API, pinned per instance and endpoint.

VyOS ships a self-signed certificate, so "Verify SSL" is off for most
instances, and nothing would tell the router from someone in the path who
answers in its place and reads the API key. As ``utils.ssh`` does for SSH host
keys, the certificate an endpoint presents on the first connection is accepted
once and its SHA-256 fingerprint is kept; every later connection must present
the same certificate. One that differs is refused in the TLS handshake, before
the request (which carries the API key) is sent, and the pin stays as it is
until a site admin resets it.

``verify_for`` gives what checks an instance's API: ``True`` when "Verify SSL"
is on (the certificate must come from a trusted CA, and is not pinned: such
certificates are renewed), otherwise an ``ssl.SSLContext`` that checks the pin
in its handshake. httpx takes that as ``verify=``; requests takes it through
``request`` and ``post``. Every ``VyOSDeviceConfig`` is built with it, so every request to a
router's API (REST, GraphQL, the site updates check) is checked the same way.

The pins are kept in memory, loaded at startup and written through to the
``api_certificate_pins`` table, every write in the order memory was changed
(``ordered_writes``). The memory is the authority while the process lives.
Until the table has been read, and while it is read again after a restore, a
connection that would need a pin is refused: a certificate accepted then
could be another than the one pinned, and would not be kept.

VyManager can give a router a certificate of its own (``own_certificate``).
Until that is done either certificate can be the one presented: the router
swaps them some seconds after it took the commit, and takes the change back
when a rollback timer runs out. ``replace`` names the new certificate before it
is sent, and from then on each of the two is accepted at the router's address
where the other is pinned, and becomes the pin. ``finish_replacing`` ends that:
only the new one is accepted then. A third certificate is refused all along,
so the pin only ever moves to the certificate VyManager made. Instance rows
with the same address move with it. Another router never does, also not one
that presents the same certificate (a clone of the same installed VM). A
replacement that was never finished is forgotten when the process ends; the
certificate last presented is the one pinned then.

A pin goes only when a site admin resets it, for the address the instance is
at then (``forget``). A move to another address or a delete drops nothing here:
a request that read the instance's row before still connects to the address it
left, and is checked there against the pin as before, where without it whatever
answers would be trusted and sent the API key. The rows of a deleted instance
go with its row; what memory still holds of it is gone at the next start.
"""

import asyncio
import hashlib
import logging
import ssl
import threading
import warnings
from dataclasses import dataclass
from typing import Any, Dict, Optional, Tuple, Union, cast

import asyncpg
import requests
import urllib3
from requests.adapters import HTTPAdapter

import device_keys
from ordered_writes import OrderedWrites

logger = logging.getLogger(__name__)

# urllib3 warns about every HTTPS request made without a CA check. The only ones this process
# makes are to a router whose certificate the pinned context checks itself. Said once, here:
# changing the warning filters around each request is not safe between threads.
warnings.filterwarnings("ignore", category=urllib3.exceptions.InsecureRequestWarning)

# What requests and httpx are given as ``verify`` for a router's API.
TlsVerify = Union[bool, ssl.SSLContext]

# Instance id, host and port: an instance moved to another address is pinned there anew.
Endpoint = Tuple[str, str, int]

CHANGED = (
    "The router's API certificate changed; connection refused. "
    "An administrator can reset the pinned certificate in the instance's connection settings."
)
NOT_LOADED = (
    "The pinned API certificates are being loaded, so the router's certificate "
    "cannot be checked. Try again in a moment."
)
NO_CERTIFICATE = "The router's API presented no certificate; connection refused."

# How long a failed load of the pins waits before it is tried again.
LOAD_RETRY_SECONDS = 5.0


class ApiCertificateRefused(ssl.SSLCertVerificationError):
    """The handshake was stopped here; ``detail`` can be shown.

    An ``ssl.SSLError``, so requests, urllib3 and httpx treat it as the failed
    TLS handshake it is. Callers that report a transport failure in fixed
    words look for it among the causes to say why instead.
    """

    def __init__(self, detail: str) -> None:
        super().__init__(1, detail)
        self.detail = detail


_lock = threading.Lock()
_pins: Dict[Endpoint, str] = {}
_contexts: Dict[Endpoint, "_PinnedContext"] = {}
# The replacements that are not finished, by the router's address (``_router``).
_replacements: Dict[str, "_Replacement"] = {}
# False until the table was read, and again while it is read anew: nothing is accepted meanwhile.
_loaded = False
_writes = OrderedWrites("API certificate pins")
# The pool the pins are read from; ``reload`` reads them from it again.
_pool: Optional[Any] = None
# The load being tried again after it failed (see ``start``).
_retry: Optional[asyncio.Task] = None
# Counts the loads started: of two that overlap, only the one started last is taken.
_load = 0


@dataclass(frozen=True)
class _Replacement:
    """A router's certificate being replaced: the fingerprints of the one it had and of the new one."""

    old: str
    new: str


def fingerprint(der: bytes) -> str:
    """The SHA-256 fingerprint of a certificate as ``openssl x509 -fingerprint -sha256`` prints it."""
    digest = hashlib.sha256(der).hexdigest().upper()
    return ":".join(digest[at:at + 2] for at in range(0, len(digest), 2))


def _pin(endpoint: Endpoint, presented: str) -> Any:
    """Pin a certificate and queue the write of its row; call with ``_lock`` held.

    Under the lock, so the writes are queued in the order memory was changed.
    Returns what ``_writes.warn`` takes once the lock is let go.
    """
    _pins[endpoint] = presented

    async def write(pool: Any) -> None:
        async with pool.acquire() as conn:
            try:
                # Memory is the authority, so whatever row is there is not one this process stands by.
                await conn.execute(
                    """
                    INSERT INTO api_certificate_pins ("instanceId", host, port, fingerprint)
                    VALUES ($1, $2, $3, $4)
                    ON CONFLICT ("instanceId", host, port)
                    DO UPDATE SET fingerprint = EXCLUDED.fingerprint, "createdAt" = CURRENT_TIMESTAMP
                    """,
                    *endpoint,
                    presented,
                )
            except asyncpg.ForeignKeyViolationError:
                # The instance was deleted since the row that led here was read: no row to keep.
                logger.info("No API certificate pin kept for instance %s: it was deleted", endpoint[0])

    return _writes.schedule(write)


def _check(endpoint: Endpoint, der: Optional[bytes]) -> None:
    """Pin the certificate an endpoint presents, or refuse one that is not the pinned one."""
    if not der:
        raise ApiCertificateRefused(NO_CERTIFICATE)
    presented = fingerprint(der)
    not_queued = None
    with _lock:
        if not _loaded:
            raise ApiCertificateRefused(NOT_LOADED)
        pinned = _pins.get(endpoint)
        replacement = _replacement_at(endpoint)
        # The other certificate of a replacement that is not finished.
        swapped = (
            replacement is not None and presented != pinned and presented in (replacement.old, replacement.new)
        )
        if pinned is None or swapped:
            not_queued = _pin(endpoint, presented)
    _writes.warn(not_queued)
    instance_id, host, port = endpoint
    if pinned is None:
        logger.info("Pinned the API certificate of instance %s at %s:%s", instance_id, host, port)
    elif swapped:
        logger.info("Pinned the other certificate of a replacement of instance %s at %s:%s", instance_id, host, port)
    elif pinned != presented:
        logger.warning("API certificate rejected for instance %s at %s:%s", instance_id, host, port)
        raise ApiCertificateRefused(CHANGED)


class _PinnedSocket(ssl.SSLSocket):
    """The handshake of a blocking connection (requests)."""

    def do_handshake(self, block: bool = False) -> None:
        super().do_handshake(block)
        cast(_PinnedContext, self.context).check(self.getpeercert(True))


class _PinnedObject(ssl.SSLObject):
    """The handshake of a connection on an event loop (httpx)."""

    def do_handshake(self) -> None:
        # Raises SSLWantReadError until the handshake is done; the check follows the call that ends it.
        super().do_handshake()
        cast(_PinnedContext, self.context).check(self.getpeercert(True))


class _PinnedContext(ssl.SSLContext):
    """A client context that checks one endpoint's pin when a handshake ends.

    The certificate is not verified against a CA and its name is not matched:
    a self-signed certificate passes neither, and the pin says more than both.
    """

    sslsocket_class = _PinnedSocket
    sslobject_class = _PinnedObject
    endpoint: Endpoint

    def __new__(cls, endpoint: Endpoint) -> "_PinnedContext":
        context = super().__new__(cls, ssl.PROTOCOL_TLS_CLIENT)
        context.endpoint = endpoint
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        return context

    def check(self, der: Optional[bytes]) -> None:
        _check(self.endpoint, der)


def verify_for(instance_id: str, host: str, port: Any, protocol: Optional[str], verify_ssl: Any) -> TlsVerify:
    """What checks the certificate of this instance's API: ``verify`` for ``request``, ``post`` and httpx.

    The same object for the same instance and endpoint every time, so two
    device configs of one instance row compare equal.
    """
    if verify_ssl:
        return True
    if (protocol or "https") != "https":
        return False
    if not instance_id or not host:
        raise ValueError("API certificate pinning requires an instance and host")
    endpoint = (instance_id, host, int(port))
    with _lock:
        context = _contexts.get(endpoint)
        if context is None:
            context = _contexts[endpoint] = _PinnedContext(endpoint)
    return context


class _PinnedAdapter(HTTPAdapter):
    """Makes every connection of a requests session with the pinned context, also through a proxy."""

    def __init__(self, context: ssl.SSLContext) -> None:
        self._context = context
        super().__init__()

    def init_poolmanager(self, *args: Any, **kwargs: Any) -> None:
        kwargs["ssl_context"] = self._context
        super().init_poolmanager(*args, **kwargs)

    def proxy_manager_for(self, proxy: str, **proxy_kwargs: Any) -> Any:
        proxy_kwargs["ssl_context"] = self._context
        return super().proxy_manager_for(proxy, **proxy_kwargs)


def request(method: str, url: str, *, verify: TlsVerify, **kwargs: Any) -> requests.Response:
    """``requests.request`` to a router's API, checked as ``verify_for`` said."""
    if isinstance(verify, bool):
        return requests.request(method, url, verify=verify, **kwargs)
    with requests.Session() as session:
        session.mount("https://", _PinnedAdapter(verify))
        # No CA is asked: the pinned context checks the certificate itself, in the handshake.
        return session.request(method, url, verify=False, **kwargs)


def post(url: str, *, verify: TlsVerify, **kwargs: Any) -> requests.Response:
    """``requests.post`` to a router's API, checked as ``verify_for`` said."""
    return request("POST", url, verify=verify, **kwargs)


def loaded() -> bool:
    """Whether the pins were read from the table: until then none is known and nothing is accepted."""
    with _lock:
        return _loaded


def pinned(instance_id: str, host: str, port: Any) -> Optional[str]:
    """The fingerprint pinned for this instance at this endpoint, or None (also while not ``loaded``)."""
    with _lock:
        return _pins.get((instance_id, host, int(port)))


def endpoint_of(verify: TlsVerify) -> Optional[Endpoint]:
    """The endpoint a device config's ``verify`` checks the pin of, or None when it pins nothing."""
    return verify.endpoint if isinstance(verify, _PinnedContext) else None


def _router(endpoint: Endpoint) -> str:
    """The address the endpoint is at, the same for every instance row that names it."""
    _instance_id, host, port = endpoint
    return device_keys.device_key(host, port)


def _replacement_at(endpoint: Endpoint) -> Optional[_Replacement]:
    """The unfinished replacement one of whose certificates is pinned here; call with ``_lock`` held."""
    replacement = _replacements.get(_router(endpoint))
    if replacement is not None and _pins.get(endpoint) in (replacement.old, replacement.new):
        return replacement
    return None


def replace(endpoint: Endpoint, new: str) -> bool:
    """The certificate with this fingerprint is about to be sent to the router at ``endpoint``.

    Until ``finish_replacing``, it and the one pinned now are both accepted at
    this address. False, and nothing changes, when none is pinned here. A
    replacement begun before at this address is dropped for this one.
    """
    with _lock:
        old = _pins.get(endpoint)
        if old is None:
            return False
        _replacements[_router(endpoint)] = _Replacement(old, new)
        return True


def cancel_replacing(endpoint: Endpoint, new: str) -> None:
    """The certificate ``replace`` named was not taken by the router: only the old one is accepted again."""
    with _lock:
        replacement = _replacements.get(_router(endpoint))
        if replacement is not None and replacement.new == new:
            del _replacements[_router(endpoint)]


def replacing(endpoint: Endpoint) -> bool:
    """Whether the certificate pinned here is one of a replacement that is not finished."""
    with _lock:
        return _replacement_at(endpoint) is not None


def presents_new(endpoint: Endpoint) -> bool:
    """Whether the router presented the new certificate of a replacement last."""
    with _lock:
        replacement = _replacement_at(endpoint)
        return replacement is not None and _pins[endpoint] == replacement.new


def finish_replacing(endpoint: Endpoint) -> bool:
    """End the replacement at this address, once the router presents the new certificate and keeps it.

    From here on only the new one is accepted, also by the other instance rows
    at this address that still have the old one pinned. False, and nothing is
    done, while the router does not present it.
    """
    not_queued = []
    router = _router(endpoint)
    with _lock:
        replacement = _replacement_at(endpoint)
        if replacement is None or _pins[endpoint] != replacement.new:
            return False
        for other in [other for other, pinned in _pins.items() if pinned == replacement.old]:
            if _router(other) == router:
                not_queued.append(_pin(other, replacement.new))
        del _replacements[router]
    for unwritten in not_queued:
        _writes.warn(unwritten)
    return True


async def forget(instance_id: str, host: str, port: Any) -> None:
    """A site admin reset the pin of an instance at the address it is at: the next connection there pins anew.

    The pin goes from memory and the delete of its row is queued in one step
    under the lock, so the delete is queued behind the insert of the pin it
    drops and ahead of the insert of any pin made after it. Not for when the
    pins are not ``loaded``: nothing can be queued then, and the caller says
    so instead. The context stays: the instance's service was built with it,
    and goes on using it.
    """
    endpoint = (instance_id, host, int(port))

    async def delete(pool: Any) -> None:
        async with pool.acquire() as conn:
            await conn.execute(
                'DELETE FROM api_certificate_pins WHERE "instanceId" = $1 AND host = $2 AND port = $3', *endpoint,
            )

    with _lock:
        _pins.pop(endpoint, None)
        not_queued = _writes.schedule(delete)
    _writes.warn(not_queued)


async def load_and_attach(pool: Any) -> int:
    """Read every pin from the table and start writing new ones through; returns how many it read.

    At startup, and again after a restore replaced the table (``reload``).
    Nothing is accepted while this runs: a certificate pinned then would not be
    written, and would be gone once memory is replaced by what the table
    holds. Writes queued before are finished first. Of two loads that overlap
    the one started last decides, whichever read ends first: the other's read
    is not taken, and its failure changes nothing. Raises when the table
    cannot be read: memory is left empty and nothing is accepted until a later
    load succeeds (``start`` keeps trying).
    """
    global _load, _loaded, _pool
    loop = asyncio.get_running_loop()
    with _lock:
        _loaded = False
        _pool = pool
        _load += 1
        load = _load
    await _writes.flush_and_detach()
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch('SELECT "instanceId", host, port, fingerprint FROM api_certificate_pins')
    except BaseException:
        with _lock:
            if load == _load:
                _pins.clear()
        raise
    with _lock:
        if load != _load:
            # Another load was started since (two restores close together): its read is the later one.
            return len(rows)  # read, and not taken
        _pins.clear()
        for row in rows:
            _pins[(row["instanceId"], row["host"], row["port"])] = row["fingerprint"]
        _loaded = True
        # Attached under the lock: no pin can be made in between and miss its write.
        _writes.attach(pool, loop)
    return len(rows)


async def start(pool: Any) -> Optional[int]:
    """Load the pins; returns how many, or None when the table could not be read and the load is being retried.

    Startup does not wait for the table: it comes from a migration the
    frontend container runs, which can finish after the backend started. No
    router is reached without the pins, so a failed load is tried again every
    LOAD_RETRY_SECONDS until it succeeds instead of waiting for a restart.
    """
    global _retry
    if _retry is not None and not _retry.done():
        return None  # the load being retried reads the table as it is by then
    try:
        return await load_and_attach(pool)
    except Exception:
        logger.exception("Could not load the pinned API certificates; trying again until they are")
        _retry = asyncio.create_task(_load_until_loaded(pool))
        return None


async def _load_until_loaded(pool: Any) -> None:
    while True:
        await asyncio.sleep(LOAD_RETRY_SECONDS)
        try:
            await load_and_attach(pool)
            return
        except Exception as exc:
            logger.warning("The pinned API certificates are still not loaded: %s", type(exc).__name__)


async def reload() -> None:
    """Read the pins again after a restore replaced the table (once that is committed)."""
    with _lock:
        pool = _pool
    if pool is not None:
        await start(pool)


async def stop() -> None:
    """Stop a load still being retried and finish the writes already made (before the pool closes)."""
    global _retry
    retry, _retry = _retry, None
    if retry is not None and not retry.done():
        retry.cancel()
        try:
            await retry
        except asyncio.CancelledError:
            pass  # cancelled just above; that is the normal exit
    await _writes.flush_and_detach()


def reset() -> None:
    """Forget everything in memory and stop writing through (tests, between cases)."""
    global _loaded, _pool, _retry
    _writes.detach()
    _retry = None  # its loop ended with the test that started it, and the task with the loop
    with _lock:
        _pins.clear()
        _contexts.clear()
        _replacements.clear()
        _loaded = False
        _pool = None
