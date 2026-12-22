"""The router API's certificate is pinned on first use and a changed one is refused (#2168).

"Verify SSL" is off for most instances (VyOS ships a self-signed certificate),
so nothing told the router from someone in the path who answers in its place
and reads the API key. These tests talk to a local TLS server through the same
calls the backend makes: pyvyos and ``VyOSService`` (requests) and httpx.
"""

import ast
import asyncio
import datetime
import http.server
import json
import ssl
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any, List, Tuple, cast

import httpx
import pytest
import requests
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from fastapi import HTTPException, Request

import session_vyos_service
import vyos_service
from pyvyos.core.device import VyDevice
from routers.session import session as session_router
from utils import api_cert

# pytest starts every test with its own warning filters, so the one utils.api_cert sets is gone here.
pytestmark = pytest.mark.filterwarnings("ignore::urllib3.exceptions.InsecureRequestWarning")

# conftest replaces ``show`` so no test reaches a router by accident; these reach a local one.
REAL_SHOW = VyDevice.show
BACKEND = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"
CONFIG = {"system": {"host-name": "edge"}}


def _certificate(directory: Path, name: str) -> Tuple[str, str]:
    """A new self-signed certificate; returns (PEM file with key and certificate, its fingerprint)."""
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "vyos")])
    now = datetime.datetime.now(datetime.timezone.utc)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=1))
        .sign(key, hashes.SHA256())
    )
    pem = directory / f"{name}.pem"
    pem.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.TraditionalOpenSSL,
            serialization.NoEncryption(),
        )
        + certificate.public_bytes(serialization.Encoding.PEM)
    )
    return str(pem), api_cert.fingerprint(certificate.public_bytes(serialization.Encoding.DER))


class _QuietServer(http.server.ThreadingHTTPServer):
    def handle_error(self, request: Any, client_address: Any) -> None:
        pass  # a client that refuses the certificate drops the connection: that is the test


class _Router:
    """A TLS server that answers like the VyOS API and counts the requests that reached it."""

    def __init__(self, directory: Path) -> None:
        self._directory = directory
        self.requests: List[str] = []
        router = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                self.rfile.read(int(self.headers.get("Content-Length") or 0))
                router.requests.append(self.path)
                body = json.dumps({"success": True, "data": json.dumps(CONFIG), "error": None}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format: str, *args: Any) -> None:
                pass

        self._context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        pem, self.fingerprint = _certificate(directory, "first")
        self._context.load_cert_chain(pem)
        self._server = _QuietServer((HOST, 0), Handler)
        self._server.socket = self._context.wrap_socket(self._server.socket, server_side=True)
        self.port = self._server.server_address[1]
        self.url = f"https://{HOST}:{self.port}"
        threading.Thread(target=self._server.serve_forever, daemon=True).start()

    def change_certificate(self) -> str:
        """Present another certificate from the next connection on; returns its fingerprint."""
        pem, self.fingerprint = _certificate(self._directory, "second")
        self._context.load_cert_chain(pem)
        return self.fingerprint

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()


class _Pool:
    """Stands in for the asyncpg pool: hands out one connection that records, in order, what it is asked."""

    def __init__(self, rows: Any = (), fail: bool = False) -> None:
        self.rows = list(rows)
        self.fail = fail
        self.executed: List[Tuple[str, tuple]] = []
        # Every statement in the order it ran: "SELECT", or the first two words of a write.
        self.order: List[str] = []

    def acquire(self) -> "_Pool":
        return self

    async def __aenter__(self) -> "_Pool":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        return None

    async def fetch(self, query: str, *args: Any) -> list:
        self.order.append("SELECT")
        if self.fail:
            raise RuntimeError("relation does not exist")
        return self.rows

    async def execute(self, query: str, *args: Any) -> None:
        await asyncio.sleep(0)  # a real write gives the loop away at least once
        query = " ".join(query.split())
        self.executed.append((query, args))
        self.order.append(" ".join(query.split()[:2]))


@pytest.fixture
def router(tmp_path):
    server = _Router(tmp_path)
    yield server
    server.close()


@pytest.fixture
def loaded():
    """The pins were read (none stored), as after startup. Its loop is closed, so nothing is written through."""
    pool = _Pool()
    asyncio.run(api_cert.load_and_attach(pool))
    return pool


def _verify(router: _Router, instance_id: str = "inst-1") -> api_cert.TlsVerify:
    return api_cert.verify_for(instance_id, HOST, router.port, "https", False)


def _post(router: _Router, instance_id: str = "inst-1") -> requests.Response:
    return api_cert.post(f"{router.url}/retrieve", verify=_verify(router, instance_id), data={"key": "secret"}, timeout=5)


async def _graphql(router: _Router, instance_id: str = "inst-1") -> httpx.Response:
    async with httpx.AsyncClient(verify=_verify(router, instance_id), timeout=5) as client:
        return await client.post(f"{router.url}/graphql", json={"query": "{}"})


def _refusal(exc: BaseException) -> Any:
    """The ApiCertificateRefused behind what requests or httpx raised, or None."""
    for cause in vyos_service._causes(exc):
        if isinstance(cause, api_cert.ApiCertificateRefused):
            return cause
    return None


# ---------------------------------------------------------------------------
# What checks an instance's API
# ---------------------------------------------------------------------------


def test_verify_ssl_keeps_the_ca_check_and_plain_http_has_none():
    assert api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", True) is True
    assert api_cert.verify_for("inst-1", "192.0.2.1", 80, "http", False) is False
    assert api_cert.verify_for("inst-1", "192.0.2.1", 80, "http", True) is True


def test_an_unverified_https_instance_gets_one_pinned_context_per_endpoint():
    first = api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", False)
    assert isinstance(first, ssl.SSLContext)
    assert first.verify_mode == ssl.CERT_NONE and first.check_hostname is False
    assert api_cert.verify_for("inst-1", "192.0.2.1", "443", None, None) is first
    assert api_cert.verify_for("inst-2", "192.0.2.1", 443, "https", False) is not first
    assert api_cert.verify_for("inst-1", "192.0.2.2", 443, "https", False) is not first
    assert api_cert.verify_for("inst-1", "192.0.2.1", 8443, "https", False) is not first


@pytest.mark.parametrize("instance_id, host", [("", "192.0.2.1"), ("inst-1", "")])
def test_no_context_without_an_instance_and_host(instance_id, host):
    with pytest.raises(ValueError):
        api_cert.verify_for(instance_id, host, 443, "https", False)


def test_the_fingerprint_reads_as_openssl_prints_it():
    assert api_cert.fingerprint(b"") == (
        "E3:B0:C4:42:98:FC:1C:14:9A:FB:F4:C8:99:6F:B9:24:27:AE:41:E4:64:9B:93:4C:A4:95:99:1B:78:52:B8:55"
    )


# ---------------------------------------------------------------------------
# First use pins; a changed certificate is refused before the request is sent
# ---------------------------------------------------------------------------


def test_the_first_connection_pins_the_certificate(router, loaded):
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    assert _post(router).status_code == 200
    assert api_cert.pinned("inst-1", HOST, router.port) == router.fingerprint
    assert _post(router).status_code == 200
    assert router.requests == ["/retrieve", "/retrieve"]


def test_requests_refuses_a_changed_certificate_before_sending(router, loaded):
    _post(router)
    pinned = router.fingerprint
    router.change_certificate()
    with pytest.raises(requests.exceptions.SSLError) as refused:
        _post(router)
    assert _refusal(refused.value).detail == api_cert.CHANGED
    # The request, which carries the API key, never reached the server, and the pin is as it was.
    assert router.requests == ["/retrieve"]
    assert api_cert.pinned("inst-1", HOST, router.port) == pinned


def test_httpx_checks_the_same_pin(router, loaded):
    assert asyncio.run(_graphql(router)).status_code == 200
    assert api_cert.pinned("inst-1", HOST, router.port) == router.fingerprint
    _post(router)
    router.change_certificate()
    with pytest.raises(httpx.ConnectError) as refused:
        asyncio.run(_graphql(router))
    assert _refusal(refused.value).detail == api_cert.CHANGED
    assert router.requests == ["/graphql", "/retrieve"]


def test_each_instance_row_has_its_own_pin(router, loaded):
    _post(router, "inst-1")
    router.change_certificate()
    # Another row on the same address was never connected: it pins what it sees now.
    assert _post(router, "inst-2").status_code == 200
    assert api_cert.pinned("inst-2", HOST, router.port) == router.fingerprint
    with pytest.raises(requests.exceptions.SSLError):
        _post(router, "inst-1")


def test_nothing_is_accepted_before_the_pins_were_read(router):
    with pytest.raises(requests.exceptions.SSLError) as refused:
        _post(router)
    assert _refusal(refused.value).detail == api_cert.NOT_LOADED
    with pytest.raises(httpx.ConnectError):
        asyncio.run(_graphql(router))
    assert router.requests == []
    assert api_cert.pinned("inst-1", HOST, router.port) is None


def test_a_proxied_connection_is_made_with_the_pinned_context():
    context = cast(ssl.SSLContext, api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", False))
    adapter = api_cert._PinnedAdapter(context)
    assert adapter.poolmanager.connection_pool_kw["ssl_context"] is context
    assert adapter.proxy_manager_for("http://proxy.example:3128").connection_pool_kw["ssl_context"] is context


def test_a_ca_verified_or_plain_request_is_sent_as_before(monkeypatch):
    sent = []
    monkeypatch.setattr(requests, "request", lambda method, url, **kwargs: sent.append((method, url, kwargs)))
    api_cert.post("https://192.0.2.1/retrieve", verify=True, timeout=3)
    api_cert.request("GET", "http://192.0.2.1/info", verify=False)
    assert sent == [
        ("POST", "https://192.0.2.1/retrieve", {"verify": True, "timeout": 3}),
        ("GET", "http://192.0.2.1/info", {"verify": False}),
    ]


# ---------------------------------------------------------------------------
# The table: written through, read at startup, emptied by a reset
# ---------------------------------------------------------------------------


DELETE_INSTANCE = 'DELETE FROM api_certificate_pins WHERE "instanceId" = $1'
DELETE_ENDPOINT = 'DELETE FROM api_certificate_pins WHERE "instanceId" = $1 AND host = $2 AND port = $3'


def _der(text: str) -> bytes:
    return text.encode()


def _present(endpoint: Tuple[str, str, int], der: bytes) -> None:
    """A handshake with this endpoint ended, and this certificate was presented."""
    cast(Any, api_cert.verify_for(*endpoint, "https", False)).check(der)


def test_a_new_pin_is_written_to_the_table(router):
    pool = _Pool()

    async def scenario() -> None:
        await api_cert.load_and_attach(pool)
        await asyncio.to_thread(_post, router)
        await asyncio.to_thread(_post, router)
        await api_cert.stop()

    asyncio.run(scenario())
    assert len(pool.executed) == 1
    query, args = pool.executed[0]
    assert query.startswith("INSERT INTO api_certificate_pins")
    # Memory is the authority: a row left behind for the endpoint takes the fingerprint memory pinned.
    assert 'ON CONFLICT ("instanceId", host, port) DO UPDATE SET fingerprint = EXCLUDED.fingerprint' in query
    assert args == ("inst-1", HOST, router.port, router.fingerprint)


def test_stored_pins_are_checked_after_a_restart(router):
    stored = [{"instanceId": "inst-1", "host": HOST, "port": router.port, "fingerprint": "AA:BB"}]
    assert asyncio.run(api_cert.load_and_attach(_Pool(stored))) == 1
    assert api_cert.loaded() is True
    assert api_cert.pinned("inst-1", HOST, router.port) == "AA:BB"
    with pytest.raises(requests.exceptions.SSLError) as refused:
        _post(router)
    assert _refusal(refused.value).detail == api_cert.CHANGED
    assert router.requests == []


def test_a_reset_lets_the_next_connection_pin_anew(router, loaded):
    _post(router)
    _post(router, "inst-2")
    router.change_certificate()
    with pytest.raises(requests.exceptions.SSLError):
        _post(router)
    asyncio.run(api_cert.forget("inst-1"))
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    assert api_cert.pinned("inst-2", HOST, router.port) is not None
    assert _post(router).status_code == 200
    assert api_cert.pinned("inst-1", HOST, router.port) == router.fingerprint
    # The other row was not reset.
    with pytest.raises(requests.exceptions.SSLError):
        _post(router, "inst-2")


def test_a_reset_keeps_the_context_the_instance_service_was_built_with(loaded):
    context = api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", False)
    asyncio.run(api_cert.forget("inst-1"))
    assert api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", False) is context


def test_the_writes_reach_the_table_in_the_order_memory_changed():
    """A pin, its reset and the next pin: the delete does not overtake the first insert, nor the second it."""
    pool = _Pool()
    endpoint = ("inst-1", "192.0.2.1", 443)

    async def scenario() -> None:
        await api_cert.load_and_attach(pool)
        # All three before the loop runs a single write.
        _present(endpoint, _der("first certificate"))
        await api_cert.forget("inst-1")
        _present(endpoint, _der("second certificate"))
        await api_cert.stop()

    asyncio.run(scenario())
    assert pool.order == ["SELECT", "INSERT INTO", "DELETE FROM", "INSERT INTO"]
    assert pool.executed[0][1] == (*endpoint, api_cert.fingerprint(_der("first certificate")))
    assert pool.executed[1] == (DELETE_INSTANCE, ("inst-1",))
    assert pool.executed[2][1] == (*endpoint, api_cert.fingerprint(_der("second certificate")))
    assert api_cert.pinned(*endpoint) == api_cert.fingerprint(_der("second certificate"))


def test_a_stop_finishes_the_writes_already_made():
    pool = _Pool()

    async def scenario() -> None:
        await api_cert.load_and_attach(pool)
        _present(("inst-1", "192.0.2.1", 443), _der("certificate"))
        await api_cert.stop()  # the write was only handed to the loop: it has not started

    asyncio.run(scenario())
    assert pool.order == ["SELECT", "INSERT INTO"]


def test_a_reload_finishes_the_writes_made_before_it_reads_the_table():
    pool = _Pool()

    async def scenario() -> None:
        await api_cert.load_and_attach(pool)
        _present(("inst-1", "192.0.2.1", 443), _der("certificate"))
        await api_cert.reload()

    asyncio.run(scenario())
    assert pool.order == ["SELECT", "INSERT INTO", "SELECT"]


def test_an_instance_moved_to_another_address_loses_the_pin_of_the_one_it_left():
    pool = _Pool()
    old, new = ("inst-1", "192.0.2.1", 443), ("inst-1", "192.0.2.2", 443)

    async def scenario() -> Tuple[Any, Any]:
        await api_cert.load_and_attach(pool)
        before = api_cert.verify_for(*old, "https", False)
        _present(old, _der("old address"))
        _present(new, _der("new address"))
        await api_cert.moved("inst-1", "192.0.2.1", "443", "192.0.2.2", "443", api_cert.order())
        await api_cert.stop()
        return before, api_cert.verify_for(*old, "https", False)

    before, after = asyncio.run(scenario())
    assert api_cert.pinned(*old) is None
    assert api_cert.pinned(*new) == api_cert.fingerprint(_der("new address"))
    assert pool.executed[-1] == (DELETE_ENDPOINT, old)
    assert after is not before  # its context went with it


def test_a_deleted_instance_leaves_nothing_in_memory_and_queues_no_write():
    pool = _Pool()
    endpoint = ("inst-1", "192.0.2.1", 443)

    async def scenario() -> Tuple[Any, Any]:
        await api_cert.load_and_attach(pool)
        before = api_cert.verify_for(*endpoint, "https", False)
        _present(endpoint, _der("certificate"))
        _present(("inst-2", "192.0.2.1", 443), _der("certificate"))
        await api_cert.forget_instance("inst-1", api_cert.order())
        await api_cert.stop()
        return before, api_cert.verify_for(*endpoint, "https", False)

    before, after = asyncio.run(scenario())
    assert api_cert.pinned(*endpoint) is None
    assert api_cert.pinned("inst-2", "192.0.2.1", 443) is not None
    assert after is not before
    # The rows went with the instance row (ON DELETE CASCADE): only the two inserts were written.
    assert pool.order == ["SELECT", "INSERT INTO", "INSERT INTO"]


def test_nothing_is_accepted_while_the_table_is_read_again(router):
    """A certificate pinned during a reload would not be written, and would be gone after it."""
    reading = threading.Event()
    refused: List[BaseException] = []

    class _SlowPool(_Pool):
        async def fetch(self, query: str, *args: Any) -> list:
            if reading.is_set():
                # The reload is reading: a connection made now must be refused.
                try:
                    await asyncio.to_thread(_post, router)
                except requests.exceptions.SSLError as exc:
                    refused.append(exc)
            return await super().fetch(query, *args)

    pool = _SlowPool()

    async def scenario() -> None:
        await api_cert.load_and_attach(pool)
        reading.set()
        await api_cert.reload()

    asyncio.run(scenario())
    assert len(refused) == 1 and _refusal(refused[0]).detail == api_cert.NOT_LOADED
    assert router.requests == []
    assert api_cert.loaded() is True
    assert api_cert.pinned("inst-1", HOST, router.port) is None


def test_a_failed_read_refuses_everything_until_a_load_succeeds(router, loaded):
    """What memory held may no longer be what the table holds (a restore): nothing is accepted on it."""
    _post(router)
    with pytest.raises(RuntimeError):
        asyncio.run(api_cert.load_and_attach(_Pool(fail=True)))
    assert api_cert.loaded() is False
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    with pytest.raises(requests.exceptions.SSLError) as refused:
        _post(router)
    assert _refusal(refused.value).detail == api_cert.NOT_LOADED
    asyncio.run(api_cert.load_and_attach(_Pool()))
    assert _post(router).status_code == 200


def test_a_reload_reads_the_table_the_pins_came_from(router):
    pool = _Pool()
    asyncio.run(api_cert.reload())  # nothing was loaded yet: nothing to read again
    assert api_cert.loaded() is False
    asyncio.run(api_cert.load_and_attach(pool))
    _post(router)
    pool.rows = [{"instanceId": "inst-9", "host": HOST, "port": 443, "fingerprint": "CC:DD"}]
    asyncio.run(api_cert.reload())
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    assert api_cert.pinned("inst-9", HOST, 443) == "CC:DD"


def test_a_failed_reload_is_retried_until_the_table_is_read(monkeypatch):
    """After a restore the table holds other pins than memory: a reload that failed is not left at that."""
    monkeypatch.setattr(api_cert, "LOAD_RETRY_SECONDS", 0.01)
    pool = _Pool([{"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "AA:BB"}])

    async def scenario() -> Tuple[bool, Any]:
        await api_cert.load_and_attach(pool)
        pool.fail = True
        await api_cert.reload()
        failed = (api_cert.loaded(), api_cert.pinned("inst-1", HOST, 443))
        pool.fail = False
        pool.rows = [{"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "CC:DD"}]
        for _ in range(200):
            if api_cert.loaded():
                break
            await asyncio.sleep(0.01)
        await api_cert.stop()
        return failed

    assert asyncio.run(scenario()) == (False, None)
    assert api_cert.loaded() is True
    assert api_cert.pinned("inst-1", HOST, 443) == "CC:DD"


def test_startup_does_not_wait_for_the_table_and_loads_it_once_it_is_there(monkeypatch):
    monkeypatch.setattr(api_cert, "LOAD_RETRY_SECONDS", 0.01)
    pool = _Pool(fail=True)

    async def scenario() -> Tuple[Any, bool, Any, bool]:
        started = await api_cert.start(pool)
        before = api_cert.loaded()
        again = await api_cert.start(pool)  # the retry is under way: not a second one beside it
        retries = api_cert._retry
        pool.fail = False
        pool.rows = [{"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "AA:BB"}]
        for _ in range(200):
            if api_cert.loaded():
                break
            await asyncio.sleep(0.01)
        after = api_cert.loaded()
        same_retry = api_cert._retry is retries
        await api_cert.stop()
        return started, before, again, after and same_retry

    assert asyncio.run(scenario()) == (None, False, None, True)
    assert api_cert.pinned("inst-1", HOST, 443) == "AA:BB"


def test_a_stop_ends_a_load_still_being_retried(monkeypatch):
    monkeypatch.setattr(api_cert, "LOAD_RETRY_SECONDS", 60)

    async def scenario() -> bool:
        await api_cert.start(_Pool(fail=True))
        retry = api_cert._retry
        await api_cert.stop()
        return retry is not None and retry.cancelled()

    assert asyncio.run(scenario()) is True


def test_the_state_between_tests_forgets_a_retry_left_behind(monkeypatch):
    monkeypatch.setattr(api_cert, "LOAD_RETRY_SECONDS", 60)
    asyncio.run(api_cert.start(_Pool(fail=True)))  # the loop cancels the retry as it ends
    assert api_cert._retry is not None and api_cert._retry.done()
    api_cert.reset()
    assert api_cert._retry is None


def test_what_is_forgotten_while_the_table_is_read_is_deleted_once_it_was():
    """Nothing can be queued then, and the read may still return the row."""
    old = ("inst-1", "192.0.2.1", 443)
    rows = [
        {"instanceId": "inst-1", "host": "192.0.2.1", "port": 443, "fingerprint": "AA:BB"},
        {"instanceId": "inst-1", "host": "192.0.2.2", "port": 443, "fingerprint": "CC:DD"},
    ]

    class _ForgetsWhileRead(_Pool):
        async def fetch(self, query: str, *args: Any) -> list:
            read = await super().fetch(query, *args)
            await api_cert.moved(*old, "192.0.2.2", 443, api_cert.order())
            return read

    pool = _ForgetsWhileRead(rows)

    async def scenario() -> int:
        count = await api_cert.load_and_attach(pool)
        await api_cert.stop()
        return count

    assert asyncio.run(scenario()) == 2  # read; one of them was forgotten meanwhile
    assert api_cert.pinned(*old) is None
    assert api_cert.pinned("inst-1", "192.0.2.2", 443) == "CC:DD"
    assert pool.executed == [(DELETE_ENDPOINT, old)]
    assert api_cert._unloaded_forgets == []


def test_an_instance_moved_back_while_the_table_could_not_be_read_keeps_its_new_context():
    """The forget is done once the table was read; the context built since is not the one it dropped."""
    old = ("inst-1", "192.0.2.1", 443)
    pool = _Pool([{"instanceId": "inst-1", "host": "192.0.2.1", "port": 443, "fingerprint": "AA:BB"}], fail=True)

    async def scenario() -> Any:
        with pytest.raises(RuntimeError):
            await api_cert.load_and_attach(pool)
        await api_cert.moved(*old, "192.0.2.2", 443, api_cert.order())
        await api_cert.moved("inst-1", "192.0.2.2", 443, *old[1:], api_cert.order())
        back = api_cert.verify_for(*old, "https", False)
        pool.fail = False
        await api_cert.load_and_attach(pool)
        cast(Any, back).check(_der("certificate"))
        await api_cert.stop()
        return back

    assert asyncio.run(scenario()) is api_cert.verify_for(*old, "https", False)
    assert api_cert.pinned(*old) == api_cert.fingerprint(_der("certificate"))
    assert [query.split()[0] for query, _ in pool.executed] == ["DELETE", "DELETE", "INSERT"]


def _refused_as_left(router: _Router, verify: api_cert.TlsVerify) -> None:
    sent = len(router.requests)
    with pytest.raises(requests.exceptions.SSLError) as refused:
        api_cert.post(f"{router.url}/retrieve", verify=verify, data={"key": "secret"}, timeout=5)
    assert _refusal(refused.value).detail == api_cert.LEFT
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    assert len(router.requests) == sent  # nothing was sent, the API key least of all


def test_nothing_reaches_the_address_an_instance_was_moved_from(router, loaded):
    """Not a service retired after the move or a poller that still holds it, nor a row read before the move."""
    held = _verify(router)
    assert _post(router).status_code == 200
    asyncio.run(api_cert.moved("inst-1", HOST, router.port, "192.0.2.2", 443, api_cert.order()))
    _refused_as_left(router, held)
    from_a_row_read_before = _verify(router)
    assert from_a_row_read_before is not held
    _refused_as_left(router, from_a_row_read_before)
    assert _verify(router) is not from_a_row_read_before  # nothing is kept for it
    assert _post(router, "inst-2").status_code == 200  # another instance at that address is not concerned
    # Moved back there, it pins anew: with what is built for it now, and with what was built before.
    asyncio.run(api_cert.moved("inst-1", "192.0.2.2", 443, HOST, router.port, api_cert.order()))
    assert _post(router).status_code == 200
    assert api_cert.pinned("inst-1", HOST, router.port) == router.fingerprint
    assert api_cert.post(f"{router.url}/retrieve", verify=held, data={"key": "secret"}, timeout=5).status_code == 200


def test_nothing_reaches_a_deleted_instance(router, loaded):
    held = _verify(router)
    assert _post(router).status_code == 200
    asyncio.run(api_cert.forget_instance("inst-1", api_cert.order()))
    _refused_as_left(router, held)
    _refused_as_left(router, _verify(router))
    assert _post(router, "inst-2").status_code == 200


def test_two_moves_are_taken_as_they_were_committed_not_as_they_were_reported(loaded):
    """The first waits for a write on the service it retires; the second, back again, is reported before it."""
    here, there = ("inst-1", "192.0.2.1", 443), ("inst-1", "192.0.2.2", 443)
    _present(here, _der("here"))
    away, back = api_cert.order(), api_cert.order()
    asyncio.run(api_cert.moved(*there, *here[1:], back))
    asyncio.run(api_cert.moved(*here, *there[1:], away))
    _present(here, _der("here"))  # where it is; its pin was not dropped by the move reported late
    assert api_cert.pinned(*here) == api_cert.fingerprint(_der("here"))
    with pytest.raises(api_cert.ApiCertificateRefused) as refused:
        _present(there, _der("there"))
    assert refused.value.detail == api_cert.LEFT


def test_a_move_reported_after_the_delete_does_not_bring_the_instance_back(loaded):
    here, there = ("inst-1", "192.0.2.1", 443), ("inst-1", "192.0.2.2", 443)
    move, delete = api_cert.order(), api_cert.order()
    asyncio.run(api_cert.forget_instance("inst-1", delete))
    asyncio.run(api_cert.moved(*here, *there[1:], move))
    for endpoint in (here, there):
        with pytest.raises(api_cert.ApiCertificateRefused) as refused:
            _present(endpoint, _der("certificate"))
        assert refused.value.detail == api_cert.LEFT


def test_a_restore_says_anew_where_the_instances_are():
    """It replaced the instance rows: a move or a delete from before it, also one reported after, no longer counts."""
    here, there = ("inst-1", "192.0.2.1", 443), ("inst-1", "192.0.2.2", 443)
    pool = _Pool([{"instanceId": "inst-1", "host": "192.0.2.1", "port": 443, "fingerprint": "AA:BB"}])

    async def scenario() -> None:
        await api_cert.load_and_attach(pool)
        await api_cert.moved(*there, "192.0.2.3", 443, api_cert.order())
        await api_cert.forget_instance("inst-2", api_cert.order())
        late_move, late_delete = api_cert.order(), api_cert.order()
        await api_cert.reload()
        await api_cert.moved(*here, *there[1:], late_move)
        await api_cert.forget_instance("inst-1", late_delete)
        await api_cert.stop()

    asyncio.run(scenario())
    assert api_cert.pinned(*here) == "AA:BB"  # as the restored table has it
    _present(there, _der("there"))
    _present(("inst-2", "192.0.2.1", 443), _der("back"))
    with pytest.raises(api_cert.ApiCertificateRefused) as refused:
        _present(here, _der("another"))
    assert refused.value.detail == api_cert.CHANGED
    # A change made after the restore counts again.
    asyncio.run(api_cert.moved(*here, *there[1:], api_cert.order()))
    with pytest.raises(api_cert.ApiCertificateRefused) as refused:
        _present(here, _der("another"))
    assert refused.value.detail == api_cert.LEFT


def test_a_reset_does_not_cut_off_the_service_the_instance_has(router, loaded):
    held = api_cert.verify_for("inst-1", HOST, router.port, "https", False)
    _post(router)
    asyncio.run(api_cert.forget("inst-1"))
    assert api_cert.post(f"{router.url}/retrieve", verify=held, data={"key": "secret"}, timeout=5).status_code == 200


def test_what_is_forgotten_after_a_failed_read_waits_for_the_one_that_succeeds():
    old = ("inst-1", "192.0.2.1", 443)
    pool = _Pool([{"instanceId": "inst-1", "host": "192.0.2.1", "port": 443, "fingerprint": "AA:BB"}], fail=True)

    async def scenario() -> None:
        with pytest.raises(RuntimeError):
            await api_cert.load_and_attach(pool)
        await api_cert.moved(*old, "192.0.2.2", 443, api_cert.order())
        assert pool.executed == []
        pool.fail = False
        await api_cert.load_and_attach(pool)
        await api_cert.stop()

    asyncio.run(scenario())
    assert api_cert.pinned(*old) is None
    assert pool.executed == [(DELETE_ENDPOINT, old)]


def test_of_two_loads_that_overlap_the_one_started_last_decides():
    """Two restores close together: the first read must not replace what the second, later one found."""
    earlier = [{"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "AA:BB"}]
    later = [{"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "CC:DD"}]

    async def scenario() -> None:
        release = asyncio.Event()

        class _Held(_Pool):
            async def fetch(self, query: str, *args: Any) -> list:
                read = await super().fetch(query, *args)
                await release.wait()
                return read

        held = _Held(earlier)
        first = asyncio.create_task(api_cert.load_and_attach(held))
        while held.order != ["SELECT"]:
            await asyncio.sleep(0)
        await api_cert.load_and_attach(_Pool(later))
        release.set()
        await first
        await api_cert.stop()

    asyncio.run(scenario())
    assert api_cert.loaded() is True
    assert api_cert.pinned("inst-1", HOST, 443) == "CC:DD"


def test_an_earlier_load_that_fails_after_a_later_one_loaded_changes_nothing():
    later = [{"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "CC:DD"}]

    async def scenario() -> None:
        release = asyncio.Event()

        class _FailsLate(_Pool):
            async def fetch(self, query: str, *args: Any) -> list:
                self.order.append("SELECT")
                await release.wait()
                raise RuntimeError("connection lost")

        failing = _FailsLate()
        first = asyncio.create_task(api_cert.load_and_attach(failing))
        while failing.order != ["SELECT"]:
            await asyncio.sleep(0)
        await api_cert.load_and_attach(_Pool(later))
        release.set()
        with pytest.raises(RuntimeError):
            await first
        await api_cert.stop()

    asyncio.run(scenario())
    assert api_cert.loaded() is True
    assert api_cert.pinned("inst-1", HOST, 443) == "CC:DD"


# ---------------------------------------------------------------------------
# The service says why, in words that can be shown
# ---------------------------------------------------------------------------


@pytest.fixture
def real_show(monkeypatch):
    monkeypatch.setattr(VyDevice, "show", REAL_SHOW)


def _service(router: _Router) -> vyos_service.VyOSService:
    return vyos_service.VyOSService(vyos_service.VyOSDeviceConfig(
        hostname=HOST, apikey="secret", version="1.5", port=router.port, verify=_verify(router), timeout=5,
    ))


def test_the_service_reads_the_config_through_the_pin(router, loaded, real_show):
    service = _service(router)
    assert service.get_full_config() == CONFIG
    assert api_cert.pinned("inst-1", HOST, router.port) == router.fingerprint
    router.change_certificate()
    # A transport failure like any other to the callers that catch it; the reason is among its causes.
    with pytest.raises(requests.exceptions.RequestException) as refused:
        service.get_full_config(refresh=True)
    assert vyos_service.certificate_refused(refused.value) == api_cert.CHANGED
    assert router.requests == ["/show"]


def test_another_transport_failure_is_not_a_refused_certificate():
    assert vyos_service.certificate_refused(requests.exceptions.ConnectionError("Network error")) is None
    assert vyos_service.certificate_refused(ssl.SSLCertVerificationError(1, "self-signed certificate")) is None


def test_a_refused_certificate_is_a_503_with_the_reason(router, loaded, real_show):
    _post(router)
    router.change_certificate()
    with pytest.raises(requests.exceptions.RequestException) as refused:
        _post(router)
    response = vyos_service._transport_failure(refused.value, "configure")
    assert (response.status, response.error) == (503, api_cert.CHANGED)
    # Through pyvyos, which wraps what requests raised.
    with pytest.raises(requests.exceptions.RequestException) as wrapped:
        _service(router).device.show(path=["configuration", "json", "pretty"])
    response = vyos_service._transport_failure(wrapped.value, "show")
    assert (response.status, response.error) == (503, api_cert.CHANGED)
    unrelated = vyos_service._transport_failure(requests.exceptions.ConnectTimeout("no route"), "configure")
    assert (unrelated.status, unrelated.error) == (503, "Could not reach the VyOS API")


def test_the_service_posts_through_the_pin(router, loaded):
    service = _service(router)
    assert service._post_api("configure", {}).status == 200
    router.change_certificate()
    response = service._post_api("configure", {})
    assert (response.status, response.error) == (503, api_cert.CHANGED)
    assert router.requests == ["/configure"]


# ---------------------------------------------------------------------------
# Every path to a router's API is built with the pin
# ---------------------------------------------------------------------------


def _instance_row(**fields) -> dict:
    return {
        "id": "inst-1", "host": "192.0.2.1", "port": 443, "protocol": "https", "verify_ssl": False,
        "api_key": SimpleNamespace(value="secret"), "vyos_version": "1.5", **fields,
    }


def test_a_session_service_is_built_with_the_instance_pin():
    built = session_vyos_service._device_config(_instance_row())
    assert built.verify is api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", False)
    # The same row again is the same settings: its service is not retired for it.
    assert session_vyos_service._differs(built, _instance_row()) is False
    assert session_vyos_service._device_config(_instance_row(verify_ssl="true")).verify is True
    assert session_vyos_service._device_config(_instance_row(protocol="http")).verify is False
    assert session_vyos_service._differs(built, _instance_row(verify_ssl=True)) is True


def _backend_sources() -> List[Path]:
    return [
        path for path in BACKEND.rglob("*.py")
        if not {"tests", "venv", ".venv", "__pycache__"} & set(path.relative_to(BACKEND).parts)
    ]


def _dotted(node: ast.AST) -> str:
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if isinstance(node, ast.Name):
        parts.append(node.id)
    return ".".join(reversed(parts))


# The loader of the old single-instance .env setup. Nothing imports it (the test below says so),
# so the unpinned device config it would build reaches no router.
UNUSED_LOADER = "config_loader.py"


def test_every_device_config_takes_its_verify_from_the_pin():
    """A device config built with the row's bare "Verify SSL" flag would reach the router unchecked."""
    builders = []
    for path in _backend_sources():
        if path.relative_to(BACKEND).as_posix() == UNUSED_LOADER:
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not (isinstance(node, ast.Call) and _dotted(node.func).split(".")[-1] == "VyOSDeviceConfig"):
                continue
            verify = next((keyword.value for keyword in node.keywords if keyword.arg == "verify"), None)
            builders.append(path.relative_to(BACKEND).as_posix())
            assert isinstance(verify, ast.Call) and _dotted(verify.func) == "api_cert.verify_for", (
                f"{path}:{node.lineno} builds a VyOSDeviceConfig without api_cert.verify_for"
            )
    assert sorted(builders) == [
        "routers/session/session.py",
        "routers/site_updates/site_updates.py",
        "session_vyos_service.py",
    ]


def test_the_unused_loader_is_imported_nowhere():
    for path in _backend_sources():
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            else:
                continue
            assert "config_loader" not in names, f"{path}:{node.lineno} imports the unpinned .env loader"


def test_every_httpx_client_for_a_router_takes_its_verify_from_the_service_config():
    """httpx reaches a router's API (GraphQL) with ``service.config.verify``: the pinned context.

    A client opened in a function that reads the service's config is one for
    its router; the other httpx clients of the backend go elsewhere.
    """
    checked = 0
    for path in _backend_sources():
        source = path.read_text(encoding="utf-8")
        if "httpx" not in source:
            continue
        for function in ast.walk(ast.parse(source)):
            if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            if "service.config" not in (ast.get_source_segment(source, function) or ""):
                continue
            from_config = {
                target.id
                for node in ast.walk(function) if isinstance(node, ast.Assign)
                and _dotted(node.value) == "service.config.verify"
                for target in node.targets if isinstance(target, ast.Name)
            }
            for node in ast.walk(function):
                # By its last name: `httpx.AsyncClient(...)` as well as an imported `AsyncClient(...)`.
                if not (isinstance(node, ast.Call) and _dotted(node.func).split(".")[-1] in ("AsyncClient", "Client")):
                    continue
                verify = next((keyword.value for keyword in node.keywords if keyword.arg == "verify"), None)
                assert verify is not None and (
                    _dotted(verify) == "service.config.verify"
                    or (isinstance(verify, ast.Name) and verify.id in from_config)
                ), f"{path}:{node.lineno} reaches a router's API without service.config.verify"
                checked += 1
    # The dashboard, hardware, firewall, PPPoE, dynamic DNS, DHCP, IPsec and container reads.
    assert checked == 14


# ---------------------------------------------------------------------------
# Routes: connect says why; a site admin reads and resets the pin
# ---------------------------------------------------------------------------


class _Conn:
    """Answers the handlers' lookups and records what they execute."""

    def __init__(self, role: str = "ADMIN", instance: Any = "found") -> None:
        self.role = role
        self.instance = {"host": HOST, "port": 8443, "org_id": "org-1"} if instance == "found" else instance
        self.executed: List[Tuple[str, tuple]] = []

    async def fetchval(self, query, *args):
        return "org-1" if '"orgId"' in query else self.role

    async def fetchrow(self, query, *args):
        return self.instance

    async def fetch(self, query, *args):
        return [{"id": "inst-1"}, {"id": "inst-2"}]

    async def execute(self, query, *args) -> str:
        self.executed.append((query, args))
        return "DELETE 1"

    def transaction(self) -> "_Conn":
        return self

    async def __aenter__(self) -> "_Conn":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        return None


def _request() -> Request:
    return cast(Request, SimpleNamespace(state=SimpleNamespace(user={"id": "user-1"}), headers={}, cookies={}))


@pytest.fixture
def _same_org(monkeypatch):
    async def same_org(request, conn, org_id):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", same_org)


PINS = [
    {"instanceId": "inst-1", "host": HOST, "port": 8443, "fingerprint": "AA:BB"},
    {"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "old address"},
    {"instanceId": "inst-2", "host": HOST, "port": 8443, "fingerprint": "EE:FF"},
]


def _pin() -> _Pool:
    pool = _Pool(PINS)
    asyncio.run(api_cert.load_and_attach(pool))
    return pool


def _after_commit(request: Request) -> None:
    for done in getattr(request.state, "after_commit", None) or []:
        asyncio.run(done())


def test_an_admin_reads_the_pin_of_the_current_address(_same_org):
    _pin()
    response = asyncio.run(session_router.get_api_certificate(_request(), "inst-1", cast(Any, _Conn())))
    assert response.fingerprint == "AA:BB"
    response = asyncio.run(session_router.get_api_certificate(_request(), "inst-3", cast(Any, _Conn())))
    assert response.fingerprint is None


def test_a_reset_forgets_the_pins_and_deletes_their_rows(_same_org):
    pool = _Pool(PINS)
    request, conn = _request(), _Conn()

    async def scenario() -> Any:
        await api_cert.load_and_attach(pool)
        response = await session_router.reset_api_certificate(request, "inst-1", cast(Any, conn))
        await api_cert.stop()
        return response

    assert asyncio.run(scenario()).success is True
    assert api_cert.pinned("inst-1", HOST, 8443) is None
    assert api_cert.pinned("inst-1", HOST, 443) is None
    assert api_cert.pinned("inst-2", HOST, 8443) == "EE:FF"
    # Through the same ordered queue as the pins' inserts, not on the request's connection.
    assert conn.executed == []
    assert pool.executed == [(DELETE_INSTANCE, ("inst-1",))]


@pytest.mark.parametrize("handler", ["get_api_certificate", "reset_api_certificate"])
def test_no_pin_is_told_or_reset_before_the_pins_were_read(_same_org, handler):
    """Not "none pinned": the table may hold one, and a reset would not reach it."""
    with pytest.raises(HTTPException) as refused:
        asyncio.run(getattr(session_router, handler)(_request(), "inst-1", cast(Any, _Conn())))
    assert (refused.value.status_code, refused.value.detail) == (503, api_cert.NOT_LOADED)


@pytest.mark.parametrize("handler", ["get_api_certificate", "reset_api_certificate"])
@pytest.mark.parametrize(
    "conn, status",
    [(_Conn(role="USER"), 403), (_Conn(instance=None), 404), (_Conn(instance={"host": HOST, "port": 443, "org_id": None}), 404)],
)
def test_only_an_admin_of_the_instance_reaches_the_pin(_same_org, handler, conn, status):
    _pin()
    with pytest.raises(HTTPException) as refused:
        asyncio.run(getattr(session_router, handler)(_request(), "inst-1", cast(Any, conn)))
    assert refused.value.status_code == status
    assert api_cert.pinned("inst-1", HOST, 8443) == "AA:BB"


@pytest.mark.parametrize("handler", ["get_api_certificate", "reset_api_certificate"])
def test_another_organizations_instance_is_refused(monkeypatch, handler):
    async def other_org(request, conn, org_id):
        raise HTTPException(status_code=404, detail="Instance not found")

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", other_org)
    _pin()
    with pytest.raises(HTTPException) as refused:
        asyncio.run(getattr(session_router, handler)(_request(), "inst-1", cast(Any, _Conn())))
    assert refused.value.status_code == 404
    assert api_cert.pinned("inst-1", HOST, 8443) == "AA:BB"


def test_an_unauthenticated_request_reaches_no_pin():
    _pin()
    request = cast(Request, SimpleNamespace(state=SimpleNamespace(user=None), headers={}, cookies={}))
    for handler in (session_router.get_api_certificate, session_router.reset_api_certificate):
        with pytest.raises(HTTPException) as refused:
            asyncio.run(handler(request, "inst-1", cast(Any, _Conn())))
        assert refused.value.status_code == 401
    assert api_cert.pinned("inst-1", HOST, 8443) == "AA:BB"


def test_deleting_an_instance_forgets_its_pins_once_committed(_same_org):
    _pin()
    request = _request()
    asyncio.run(session_router.delete_instance(request, "inst-1", cast(Any, _Conn())))
    assert api_cert.pinned("inst-1", HOST, 8443) == "AA:BB"
    _after_commit(request)
    assert api_cert.pinned("inst-1", HOST, 8443) is None
    assert api_cert.pinned("inst-1", HOST, 443) is None
    assert api_cert.pinned("inst-2", HOST, 8443) == "EE:FF"


def test_deleting_a_site_forgets_the_pins_of_its_instances_once_committed(_same_org):
    _pin()
    request = _request()
    asyncio.run(session_router.delete_site(request, "site-1", cast(Any, _Conn())))
    assert api_cert.pinned("inst-2", HOST, 8443) == "EE:FF"
    _after_commit(request)
    assert [api_cert.pinned(row["instanceId"], row["host"], row["port"]) for row in PINS] == [None, None, None]


INSTANCE_ROW = {
    "id": "inst-1", "siteId": "site-1", "name": "edge", "description": None, "host": HOST, "port": 8443,
    "protocol": "https", "verifySsl": False, "vyosVersion": "1.5", "isActive": True, "sshPort": 22,
    "sshUsername": None, "sshKeyConfigured": False, "commitConfirmEnabled": False, "commitConfirmMinutes": 5,
    "timeout": 10, "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-01T00:00:00Z",
}


@pytest.mark.parametrize(
    "change, forgotten",
    [({"host": "192.0.2.9"}, True), ({"port": 443}, True), ({"name": "edge-2"}, False), ({"ssh_port": 2222}, False)],
)
def test_moving_an_instance_forgets_the_pin_of_the_address_it_left(_same_org, monkeypatch, change, forgotten):
    """As the SSH host key pin of the address it left goes; the pin of another address of its stays."""

    async def no_ssh_pin_change(*args, **kwargs):
        return None

    monkeypatch.setattr(session_router, "forget_replaced_router_pin", no_ssh_pin_change)
    columns = {"host": "host", "port": "port", "name": "name", "ssh_port": "sshPort"}
    updated = {**INSTANCE_ROW, **{columns[field]: value for field, value in change.items()}}

    class _Updating(_Conn):
        async def fetchrow(self, query, *args):
            return updated if query.lstrip().startswith("UPDATE") else {**INSTANCE_ROW, "org_id": "org-1"}

    _pin()
    request = _request()
    body = session_router.InstanceUpdateRequest(**change)
    asyncio.run(session_router.update_instance(request, "inst-1", body, cast(Any, _Updating())))
    assert api_cert.pinned("inst-1", HOST, 8443) == "AA:BB"  # not before the change is committed
    if forgotten:
        done = request.state.after_commit
        assert [getattr(call, "func", None) for call in done] == [None, api_cert.moved]  # the retire, and this
    _after_commit(request)
    assert api_cert.pinned("inst-1", HOST, 8443) == (None if forgotten else "AA:BB")
    if forgotten:
        # A row read before the move was committed leads nowhere any more.
        with pytest.raises(api_cert.ApiCertificateRefused) as refused:
            _present(("inst-1", HOST, 8443), _der("certificate"))
        assert refused.value.detail == api_cert.LEFT
    assert api_cert.pinned("inst-1", HOST, 443) == "old address"


def _refused_by_requests() -> Exception:
    """What pyvyos raises for a refused certificate: its own error around the one from the handshake."""
    try:
        try:
            raise api_cert.ApiCertificateRefused(api_cert.CHANGED)
        except ssl.SSLError:
            raise requests.exceptions.ConnectionError("Network error: HTTPSConnectionPool(host='192.0.2.1', port=443)")
    except requests.exceptions.ConnectionError as exc:
        return exc


def test_connect_says_that_the_certificate_changed(monkeypatch):
    from contextlib import asynccontextmanager

    class _ConnectConn:
        async def fetchval(self, query, *args):
            return "ADMIN"

        async def fetchrow(self, query, *args):
            return {
                "id": "inst-1", "name": "edge", "host": "192.0.2.1", "port": 443, "siteId": "site-1",
                "isActive": True, "apiKey": "k", "protocol": "https", "verifySsl": False,
                "vyosVersion": "1.5", "timeout": 10, "site_name": "HQ", "role": "ADMIN",
            }

    @asynccontextmanager
    async def unit_of_work(request):
        yield _ConnectConn()

    built = []

    class _Refusing:
        def __init__(self, config):
            built.append(config)

        def get_full_config(self):
            raise _refused_by_requests()

    monkeypatch.setattr(session_router, "org_unit_of_work", unit_of_work)
    monkeypatch.setattr(session_router, "VyOSService", _Refusing)
    body = session_router.ConnectRequest(instance_id="inst-1")
    with pytest.raises(HTTPException) as refused:
        asyncio.run(session_router.connect_to_instance(_request(), body))
    # The reason, and nothing of the address the transport error carries.
    assert (refused.value.status_code, refused.value.detail) == (503, api_cert.CHANGED)
    assert built[0].verify is api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", False)


def test_the_table_is_in_the_schema_and_granted_to_the_runtime_role():
    prisma = BACKEND.parent / "frontend" / "prisma"
    schema = (prisma / "schema.prisma").read_text(encoding="utf-8")
    assert '@@map("api_certificate_pins")' in schema
    migration = (prisma / "migrations" / "20261222120000_add_api_certificate_pins" / "migration.sql").read_text(encoding="utf-8")
    assert 'PRIMARY KEY ("instanceId", "host", "port")' in migration
    assert "ON DELETE CASCADE" in migration
    assert 'GRANT SELECT, INSERT, UPDATE, DELETE ON "api_certificate_pins" TO vym_runtime' in migration
