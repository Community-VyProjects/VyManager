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
from routers.session import session as session_router
from utils import api_cert
from pyvyos.core.device import VyDevice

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
    """Stands in for the asyncpg pool: hands out one connection that records what it is asked."""

    def __init__(self, rows: Any = (), fail: bool = False) -> None:
        self.rows = list(rows)
        self.fail = fail
        self.executed: List[Tuple[str, tuple]] = []

    def acquire(self) -> "_Pool":
        return self

    async def __aenter__(self) -> "_Pool":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        return None

    async def fetch(self, query: str, *args: Any) -> list:
        if self.fail:
            raise RuntimeError("relation does not exist")
        return self.rows

    async def execute(self, query: str, *args: Any) -> None:
        self.executed.append((" ".join(query.split()), args))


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
    assert 'ON CONFLICT ("instanceId", host, port) DO NOTHING' in query
    assert args == ("inst-1", HOST, router.port, router.fingerprint)


def test_stored_pins_are_checked_after_a_restart(router):
    stored = [{"instanceId": "inst-1", "host": HOST, "port": router.port, "fingerprint": "AA:BB"}]
    assert asyncio.run(api_cert.load_and_attach(_Pool(stored))) == 1
    assert api_cert.pinned("inst-1", HOST, router.port) == "AA:BB"
    with pytest.raises(requests.exceptions.SSLError) as refused:
        _post(router)
    assert _refusal(refused.value).detail == api_cert.CHANGED
    assert router.requests == []


def test_a_reset_lets_the_next_connection_pin_anew(router, loaded):
    _post(router)
    router.change_certificate()
    conn = _Pool()
    asyncio.run(api_cert.delete_pins(conn, "inst-1"))
    assert conn.executed == [('DELETE FROM api_certificate_pins WHERE "instanceId" = $1', ("inst-1",))]
    # Until the delete is committed (``forget``) the old pin still stands.
    with pytest.raises(requests.exceptions.SSLError):
        _post(router)
    _post(router, "inst-2")
    asyncio.run(api_cert.forget("inst-1"))
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    assert api_cert.pinned("inst-2", HOST, router.port) == router.fingerprint
    assert _post(router).status_code == 200
    assert api_cert.pinned("inst-1", HOST, router.port) == router.fingerprint


def test_a_failed_read_leaves_the_pins_as_they_were(router, loaded):
    _post(router)
    with pytest.raises(RuntimeError):
        asyncio.run(api_cert.load_and_attach(_Pool(fail=True)))
    assert api_cert.pinned("inst-1", HOST, router.port) == router.fingerprint
    assert _post(router).status_code == 200


def test_a_reload_reads_the_table_the_pins_came_from(router):
    pool = _Pool()
    asyncio.run(api_cert.reload())  # nothing was loaded yet: nothing to read again
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    asyncio.run(api_cert.load_and_attach(pool))
    _post(router)
    pool.rows = [{"instanceId": "inst-9", "host": HOST, "port": 443, "fingerprint": "CC:DD"}]
    asyncio.run(api_cert.reload())
    assert api_cert.pinned("inst-1", HOST, router.port) is None
    assert api_cert.pinned("inst-9", HOST, 443) == "CC:DD"


def test_startup_does_not_wait_for_the_table_and_loads_it_once_it_is_there(monkeypatch):
    monkeypatch.setattr(api_cert, "LOAD_RETRY_SECONDS", 0.01)
    pool = _Pool(fail=True)

    async def scenario() -> Tuple[Any, bool, bool]:
        started = await api_cert.start(pool)
        before = api_cert._loaded
        pool.fail = False
        pool.rows = [{"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "AA:BB"}]
        for _ in range(200):
            if api_cert._loaded:
                break
            await asyncio.sleep(0.01)
        after = api_cert._loaded
        await api_cert.stop()
        return started, before, after

    assert asyncio.run(scenario()) == (None, False, True)
    assert api_cert.pinned("inst-1", HOST, 443) == "AA:BB"


def test_a_stop_ends_a_load_still_being_retried(monkeypatch):
    monkeypatch.setattr(api_cert, "LOAD_RETRY_SECONDS", 60)

    async def scenario() -> bool:
        await api_cert.start(_Pool(fail=True))
        retry = api_cert._retry
        await api_cert.stop()
        return retry is not None and retry.cancelled()

    assert asyncio.run(scenario()) is True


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
    with pytest.raises(HTTPException) as refused:
        service.get_full_config(refresh=True)
    assert refused.value.status_code == 503
    assert refused.value.detail == api_cert.CHANGED
    assert router.requests == ["/show"]


def test_another_transport_failure_of_a_config_read_is_raised_as_it_was(loaded, monkeypatch):
    service = vyos_service.VyOSService(vyos_service.VyOSDeviceConfig(hostname=HOST, apikey="secret", version="1.5"))

    def unreachable(path):
        raise requests.exceptions.ConnectionError("Network error")

    monkeypatch.setattr(service.device, "show", unreachable)
    with pytest.raises(requests.exceptions.ConnectionError):
        service.get_full_config()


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
            if not (isinstance(node, ast.Call) and _dotted(node.func) == "VyOSDeviceConfig"):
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
                if not (isinstance(node, ast.Call) and _dotted(node.func).startswith("httpx.")):
                    continue
                if _dotted(node.func) not in ("httpx.AsyncClient", "httpx.Client"):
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
        return self.role

    async def fetchrow(self, query, *args):
        return self.instance

    async def execute(self, query, *args) -> str:
        self.executed.append((query, args))
        return "DELETE 1"


def _request() -> Request:
    return cast(Request, SimpleNamespace(state=SimpleNamespace(user={"id": "user-1"}), headers={}, cookies={}))


@pytest.fixture
def _same_org(monkeypatch):
    async def same_org(request, conn, org_id):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", same_org)


def _pin(fingerprint: str = "AA:BB") -> None:
    asyncio.run(api_cert.load_and_attach(_Pool([
        {"instanceId": "inst-1", "host": HOST, "port": 8443, "fingerprint": fingerprint},
        {"instanceId": "inst-1", "host": HOST, "port": 443, "fingerprint": "old address"},
    ])))


def test_an_admin_reads_the_pin_of_the_current_address(_same_org):
    _pin()
    response = asyncio.run(session_router.get_api_certificate(_request(), "inst-1", cast(Any, _Conn())))
    assert response.fingerprint == "AA:BB"
    response = asyncio.run(session_router.get_api_certificate(_request(), "inst-2", cast(Any, _Conn())))
    assert response.fingerprint is None


def test_a_reset_deletes_the_rows_and_forgets_the_pins_once_committed(_same_org):
    _pin()
    request, conn = _request(), _Conn()
    response = asyncio.run(session_router.reset_api_certificate(request, "inst-1", cast(Any, conn)))
    assert response.success is True
    assert conn.executed == [('DELETE FROM api_certificate_pins WHERE "instanceId" = $1', ("inst-1",))]
    assert api_cert.pinned("inst-1", HOST, 8443) == "AA:BB"
    (after_commit,) = request.state.after_commit
    asyncio.run(after_commit())
    assert api_cert.pinned("inst-1", HOST, 8443) is None
    assert api_cert.pinned("inst-1", HOST, 443) is None


@pytest.mark.parametrize("handler", ["get_api_certificate", "reset_api_certificate"])
@pytest.mark.parametrize(
    "conn, status",
    [(_Conn(role="USER"), 403), (_Conn(instance=None), 404), (_Conn(instance={"host": HOST, "port": 443, "org_id": None}), 404)],
)
def test_only_an_admin_of_the_instance_reaches_the_pin(_same_org, handler, conn, status):
    _pin()
    request = _request()
    with pytest.raises(HTTPException) as refused:
        asyncio.run(getattr(session_router, handler)(request, "inst-1", cast(Any, conn)))
    assert refused.value.status_code == status
    assert conn.executed == []
    assert getattr(request.state, "after_commit", None) is None


@pytest.mark.parametrize("handler", ["get_api_certificate", "reset_api_certificate"])
def test_another_organizations_instance_is_refused(monkeypatch, handler):
    async def other_org(request, conn, org_id):
        raise HTTPException(status_code=404, detail="Instance not found")

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", other_org)
    _pin()
    conn = _Conn()
    with pytest.raises(HTTPException) as refused:
        asyncio.run(getattr(session_router, handler)(_request(), "inst-1", cast(Any, conn)))
    assert refused.value.status_code == 404
    assert conn.executed == []


def test_an_unauthenticated_request_reaches_no_pin():
    request = cast(Request, SimpleNamespace(state=SimpleNamespace(user=None), headers={}, cookies={}))
    for handler in (session_router.get_api_certificate, session_router.reset_api_certificate):
        with pytest.raises(HTTPException) as refused:
            asyncio.run(handler(request, "inst-1", cast(Any, _Conn())))
        assert refused.value.status_code == 401


def test_deleting_an_instance_forgets_its_pin_once_committed(_same_org):
    _pin()

    class _Deleting(_Conn):
        async def fetchval(self, query, *args):
            return "org-1" if '"orgId"' in query else "ADMIN"

    request = _request()
    asyncio.run(session_router.delete_instance(request, "inst-1", cast(Any, _Deleting())))
    assert api_cert.pinned("inst-1", HOST, 8443) == "AA:BB"
    for done in request.state.after_commit:
        asyncio.run(done())
    assert api_cert.pinned("inst-1", HOST, 8443) is None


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
            raise HTTPException(status_code=503, detail=api_cert.CHANGED)

    monkeypatch.setattr(session_router, "org_unit_of_work", unit_of_work)
    monkeypatch.setattr(session_router, "VyOSService", _Refusing)
    body = session_router.ConnectRequest(instance_id="inst-1")
    with pytest.raises(HTTPException) as refused:
        asyncio.run(session_router.connect_to_instance(_request(), body))
    assert (refused.value.status_code, refused.value.detail) == (503, api_cert.CHANGED)
    assert built[0].verify is api_cert.verify_for("inst-1", "192.0.2.1", 443, "https", False)


def test_the_pins_are_backed_up_with_their_instances():
    from routers.session.session import BACKUP_CONFLICT_KEYS, BACKUP_EXCLUDED_TABLES, BACKUP_TABLES

    assert "api_certificate_pins" not in BACKUP_EXCLUDED_TABLES
    assert BACKUP_TABLES.index("api_certificate_pins") > BACKUP_TABLES.index("instances")
    assert BACKUP_CONFLICT_KEYS["api_certificate_pins"] == ["instanceId", "host", "port"]


def test_the_table_is_in_the_schema_and_granted_to_the_runtime_role():
    prisma = BACKEND.parent / "frontend" / "prisma"
    schema = (prisma / "schema.prisma").read_text(encoding="utf-8")
    assert '@@map("api_certificate_pins")' in schema
    migration = (prisma / "migrations" / "20261222120000_add_api_certificate_pins" / "migration.sql").read_text(encoding="utf-8")
    assert 'PRIMARY KEY ("instanceId", "host", "port")' in migration
    assert "ON DELETE CASCADE" in migration
    assert 'GRANT SELECT, INSERT, UPDATE, DELETE ON "api_certificate_pins" TO vym_runtime' in migration
