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
"""

import asyncio
import hashlib
import logging
import ssl
import threading
import warnings
from typing import Any, Dict, List, Optional, Tuple, Union, cast

import requests
import urllib3
from requests.adapters import HTTPAdapter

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
# A delete of pin rows: the statement and its arguments.
Delete = Tuple[str, tuple]

CHANGED = (
    "The router's API certificate changed; connection refused. "
    "An administrator can reset the pinned certificate in the instance's connection settings."
)
NOT_LOADED = (
    "The pinned API certificates are being loaded, so the router's certificate "
    "cannot be checked. Try again in a moment."
)
NO_CERTIFICATE = "The router's API presented no certificate; connection refused."
LEFT = "The instance no longer uses this address; connection refused."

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
# False until the table was read, and again while it is read anew: nothing is accepted meanwhile.
_loaded = False
_writes = OrderedWrites("API certificate pins")
# The pool the pins are read from; ``reload`` reads them from it again.
_pool: Optional[Any] = None
# The load being tried again after it failed (see ``start``).
_retry: Optional[asyncio.Task] = None
# Counts the loads started: of two that overlap, only the one started last is taken.
_load = 0
# What was forgotten while nothing was loaded, to be done once the table was read (see ``_forget``).
_unloaded_forgets: List[Tuple[str, Optional[Endpoint], Optional[Delete]]] = []


def fingerprint(der: bytes) -> str:
    """The SHA-256 fingerprint of a certificate as ``openssl x509 -fingerprint -sha256`` prints it."""
    digest = hashlib.sha256(der).hexdigest().upper()
    return ":".join(digest[at:at + 2] for at in range(0, len(digest), 2))


def _check(context: "_PinnedContext", der: Optional[bytes]) -> None:
    """Pin the certificate the context's endpoint presents, or refuse one that is not the pinned one."""
    if not der:
        raise ApiCertificateRefused(NO_CERTIFICATE)
    endpoint = context.endpoint
    presented = fingerprint(der)
    not_queued = None
    with _lock:
        if not _loaded:
            raise ApiCertificateRefused(NOT_LOADED)
        if _contexts.get(endpoint) is not context:
            # The instance left this address, or was deleted, and something built before still
            # connects there: it would pin whatever is at that address now, and send it the key.
            raise ApiCertificateRefused(LEFT)
        pinned = _pins.get(endpoint)
        if pinned is None:
            _pins[endpoint] = presented

            async def write(pool: Any) -> None:
                async with pool.acquire() as conn:
                    # Memory had no pin, so whatever row is there is not one this process stands by.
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

            # Under the lock, so the writes are queued in the order memory was changed.
            not_queued = _writes.schedule(write)
    _writes.warn(not_queued)
    instance_id, host, port = endpoint
    if pinned is None:
        logger.info("Pinned the API certificate of instance %s at %s:%s", instance_id, host, port)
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
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        return context

    def check(self, der: Optional[bytes]) -> None:
        _check(self, der)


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


def _drop(instance_id: str, only: Optional[Endpoint], delete: Optional[Delete], contexts: bool) -> Optional[str]:
    """Holding the lock: drop the pins from memory and queue the delete of their rows; why not, if not queued."""
    for known in [*_pins]:
        if known[0] == instance_id and only in (None, known):
            del _pins[known]
    if contexts:
        for known in [*_contexts]:
            if known[0] == instance_id and only in (None, known):
                del _contexts[known]
    if delete is None:
        return None
    query, args = delete

    async def write(pool: Any) -> None:
        async with pool.acquire() as conn:
            await conn.execute(query, *args)

    return _writes.schedule(write)


def _forget(instance_id: str, only: Optional[Endpoint], delete: Optional[Delete], contexts: bool) -> None:
    """Drop pins of an instance from memory (all, or ``only`` one endpoint's) and queue the delete of their rows.

    In one step under the lock, so the delete is queued behind the insert of
    every pin it drops and ahead of the insert of any pin made after it. While
    the table is being read nothing can be queued, and what is read may still
    hold the pins: they are dropped again, and their rows deleted, once it was.
    """
    with _lock:
        if _loaded:
            not_queued = _drop(instance_id, only, delete, contexts)
        else:
            _unloaded_forgets.append((instance_id, only, delete))
            not_queued = _drop(instance_id, only, None, contexts)
    _writes.warn(not_queued)


async def forget(instance_id: str) -> None:
    """A site admin reset the pins of an instance: the next connection to each endpoint pins what it presents.

    Its contexts stay: the instance's service was built with one, and goes on using it.
    """
    _forget(
        instance_id,
        None,
        ('DELETE FROM api_certificate_pins WHERE "instanceId" = $1', (instance_id,)),
        contexts=False,
    )


async def forget_endpoint(instance_id: str, host: str, port: Any) -> None:
    """The instance was moved to another address: the pin of the one it left goes, as its SSH host key pin does."""
    endpoint = (instance_id, host, int(port))
    _forget(
        instance_id,
        endpoint,
        ('DELETE FROM api_certificate_pins WHERE "instanceId" = $1 AND host = $2 AND port = $3', endpoint),
        contexts=True,
    )


async def forget_instance(instance_id: str) -> None:
    """The instance row was deleted, and its pin rows with it: drop what memory holds for it."""
    _forget(instance_id, None, None, contexts=True)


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
    not_queued = []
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
        for forgotten in _unloaded_forgets:
            # Its contexts went when it was forgotten; one built since is of the instance as it is now.
            not_queued.append(_drop(*forgotten, contexts=False))
        _unloaded_forgets.clear()
    for reason in not_queued:
        _writes.warn(reason)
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
        _unloaded_forgets.clear()
        _loaded = False
        _pool = None
