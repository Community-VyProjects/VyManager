"""Archive listing and fetch: the address rule, the pinned connection and the size cap.

Every protocol resolves the archive host once, checks every address and
connects to a checked address, so a name that answers differently on a second
lookup (DNS rebinding) cannot move the connection. No database required.
"""

import asyncio
import datetime
import ipaddress
import socket
import ssl
import threading
from typing import List, cast

import asyncssh
import httpx
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from fastapi import FastAPI

import utils.archive_url as archive_url
import utils.ssh as ssh
from tests.system_router_client import SystemService, system_client
from tests.test_ssh_host_key import _Conn, _opener

LIMIT = 64
BACKUP = "system {\n    host-name r0\n}\n"


def _run(coro):
    return asyncio.run(coro)


def _resolves_to(monkeypatch, *addresses):
    """Make every lookup answer ``addresses`` and record the names looked up."""
    looked_up: List[str] = []

    def getaddrinfo(host, port, *args, **kwargs):
        try:
            ipaddress.ip_address(host)
            answers = [host]
        except ValueError:
            if kwargs.get("flags", 0) & socket.AI_NUMERICHOST:
                # A parse of an address (asyncssh's known-hosts match), not a lookup.
                raise socket.gaierror(socket.EAI_NONAME, "Name or service not known") from None
            looked_up.append(host)
            answers = list(addresses)
        return [
            (
                socket.AF_INET6 if ":" in address else socket.AF_INET,
                socket.SOCK_STREAM, 6, "",
                (address, port or 0, 0, 0) if ":" in address else (address, port or 0),
            )
            for address in answers
        ]

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    return looked_up


def _loopback_passes(monkeypatch):
    """Let the test servers on 127.0.0.1 through the rule; everything else stays real."""
    real = archive_url._address_allowed

    def allowed(ip, *, private_allowed):
        return str(ip) == "127.0.0.1" or real(ip, private_allowed=private_allowed)

    monkeypatch.setattr(archive_url, "_address_allowed", allowed)


# -----------------------------------------------------------------------------
# The address rule
# -----------------------------------------------------------------------------

LOCAL = [
    "127.0.0.1", "127.8.9.1", "0.0.0.0", "0.1.2.3", "169.254.169.254", "224.0.0.1", "240.0.0.1",
    "255.255.255.255", "::1", "::", "fe80::1", "ff02::1",
    "64:ff9b::7f00:1",    # NAT64 form of 127.0.0.1
    "2002:7f00:1::",      # 6to4 form of 127.0.0.1
    "2002:a9fe:a9fe::",   # 6to4 form of 169.254.169.254
]
PRIVATE = [
    "10.0.0.1", "172.16.0.1", "192.168.1.10",
    "100.64.0.1",         # CGNAT: not is_private on Python 3.11
    "198.18.0.1", "192.0.2.1", "fc00::1", "fd12:3456::1", "fec0::1", "2001:db8::1",
    "2002:a00:1::",       # 6to4 form of 10.0.0.1
]
PUBLIC = ["93.184.216.34", "1.1.1.1", "2606:4700:4700::1111", "2002:5db8:d822::"]


@pytest.mark.parametrize("address", LOCAL)
def test_no_protocol_connects_to_a_local_address(address):
    ip = ipaddress.ip_address(address)
    assert archive_url._address_allowed(ip, private_allowed=True) is False
    assert archive_url._address_allowed(ip, private_allowed=False) is False


@pytest.mark.parametrize("address", PRIVATE)
def test_a_private_address_is_for_sftp_and_ftp_only(address):
    ip = ipaddress.ip_address(address)
    assert archive_url._address_allowed(ip, private_allowed=True) is True
    assert archive_url._address_allowed(ip, private_allowed=False) is False


@pytest.mark.parametrize("address", PUBLIC)
def test_a_public_address_is_allowed(address):
    ip = ipaddress.ip_address(address)
    assert archive_url._address_allowed(ip, private_allowed=True) is True
    assert archive_url._address_allowed(ip, private_allowed=False) is True


@pytest.mark.parametrize("answer, private_allowed, expected", [
    ("::ffff:93.184.216.34", False, ["93.184.216.34"]),
    ("::ffff:10.0.0.1", True, ["10.0.0.1"]),
])
def test_a_mapped_address_is_checked_and_returned_as_ipv4(monkeypatch, answer, private_allowed, expected):
    _resolves_to(monkeypatch, answer)
    assert _run(archive_url._archive_addresses("a.example", 80, private_allowed=private_allowed)) == expected


@pytest.mark.parametrize("answer, private_allowed", [
    ("::ffff:10.0.0.1", False),
    ("::ffff:100.64.0.1", False),
    ("::ffff:127.0.0.1", False),
    ("::ffff:127.0.0.1", True),
    ("::ffff:169.254.169.254", True),
])
def test_a_mapped_address_does_not_hide_the_ipv4_address(monkeypatch, answer, private_allowed):
    _resolves_to(monkeypatch, answer)
    with pytest.raises(archive_url.ArchiveAddressRefused):
        _run(archive_url._archive_addresses("a.example", 80, private_allowed=private_allowed))


def test_one_refused_answer_refuses_the_name(monkeypatch):
    _resolves_to(monkeypatch, "93.184.216.34", "10.0.0.1")
    with pytest.raises(archive_url.ArchiveAddressRefused, match="private address"):
        _run(archive_url._archive_addresses("a.example", 80, private_allowed=False))


def test_answers_keep_their_order_without_repeats(monkeypatch):
    _resolves_to(monkeypatch, "2606:4700:4700::1111", "1.1.1.1", "2606:4700:4700::1111")
    assert _run(archive_url._archive_addresses("a.example", 443, private_allowed=False)) == [
        "2606:4700:4700::1111", "1.1.1.1",
    ]


def test_the_lookup_runs_off_the_event_loop(monkeypatch):
    threads = {}

    def getaddrinfo(host, port, *args, **kwargs):
        threads["lookup"] = threading.get_ident()
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("1.1.1.1", port))]

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)

    async def scenario():
        threads["loop"] = threading.get_ident()
        return await archive_url._archive_addresses("a.example", 80, private_allowed=False)

    assert _run(scenario()) == ["1.1.1.1"]
    assert threads["lookup"] != threads["loop"]


def test_a_name_that_does_not_resolve_is_a_plain_value_error(monkeypatch):
    def getaddrinfo(*args, **kwargs):
        raise socket.gaierror(socket.EAI_NONAME, "Name or service not known")

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    with pytest.raises(ValueError) as raised:
        _run(archive_url._archive_addresses("nope.example", 80, private_allowed=False))
    assert not isinstance(raised.value, archive_url.ArchiveAddressRefused)
    assert str(raised.value) == "Cannot resolve the archive host"


@pytest.mark.parametrize("location", [
    "http://127.0.0.1/cfg/",
    "http://[::1]/cfg/",
    "http://2130706433/cfg/",          # 127.0.0.1 as one number
    "https://10.0.0.8/cfg/",
    "http://100.64.64.4/cfg/",
    "http://[::ffff:10.0.0.8]/cfg/",
    "sftp://vyos@127.0.0.1/cfg/",
    "scp://vyos@[::1]/cfg/",
    "ftp://169.254.169.254/cfg/",
    "ftp://localhost/cfg/",
])
def test_listing_and_fetch_refuse_the_location(location):
    kwargs = {"open_conn": lambda: None, "instance_id": "inst"}
    with pytest.raises(archive_url.ArchiveAddressRefused):
        _run(archive_url.list_archive_files(location, **kwargs))
    with pytest.raises(archive_url.ArchiveAddressRefused):
        _run(archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs))


# -----------------------------------------------------------------------------
# HTTP and HTTPS: the request goes to the checked address under the location's name
# -----------------------------------------------------------------------------


def _certificate(name):
    """A self-signed certificate for ``name``: (client context, server context)."""
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject).issuer_name(subject).public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(minutes=5))
        .not_valid_after(now + datetime.timedelta(hours=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(name)]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    cert_pem = cert.public_bytes(serialization.Encoding.PEM)
    key_pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
    )
    return cert_pem, key_pem


class _WebServer:
    """A one-shot HTTP(S) server on 127.0.0.1 that records what each request asked for."""

    def __init__(self, body=b"", status=200, endless=False, tls=None, headers=()):
        self.body, self.status, self.endless, self.tls, self.headers = body, status, endless, tls, headers
        self.requests: List[dict] = []
        self.server_names: List[str] = []
        self.sent = 0

    async def __aenter__(self):
        context = None
        if self.tls is not None:
            cert_pem, key_pem, directory = self.tls
            (directory / "cert.pem").write_bytes(cert_pem)
            (directory / "key.pem").write_bytes(key_pem)
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(directory / "cert.pem", directory / "key.pem")
            context.sni_callback = lambda _sock, name, _ctx: self.server_names.append(name)
        self.server = await asyncio.start_server(self._serve, "127.0.0.1", 0, ssl=context)
        self.port = self.server.sockets[0].getsockname()[1]
        return self

    async def __aexit__(self, *args):
        self.server.close()

    async def _serve(self, reader, writer):
        try:
            head = (await reader.readuntil(b"\r\n\r\n")).decode("latin-1").split("\r\n")
            request = {"line": head[0]}
            for line in head[1:]:
                if ":" in line:
                    key, value = line.split(":", 1)
                    request[key.strip().lower()] = value.strip()
            self.requests.append(request)
            writer.write(f"HTTP/1.1 {self.status} X\r\n".encode())
            for header in self.headers:
                writer.write(header.encode() + b"\r\n")
            if self.endless:
                writer.write(b"Content-Type: text/plain\r\n\r\n")
                while True:
                    writer.write(b"x" * 1024)
                    self.sent += 1024
                    await writer.drain()
            writer.write(f"Content-Length: {len(self.body)}\r\n\r\n".encode() + self.body)
            await writer.drain()
        except (ConnectionError, asyncio.IncompleteReadError, ssl.SSLError):
            return
        finally:
            writer.close()


def test_http_goes_to_the_checked_address_under_the_location_name(monkeypatch):
    _loopback_passes(monkeypatch)
    looked_up = _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        async with _WebServer(body=BACKUP.encode()) as web:
            location = f"http://backup:pw@archive.example:{web.port}/cfg"
            text = await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT)
            return web, text

    web, text = _run(scenario())
    assert text == BACKUP
    assert web.requests[0]["line"] == "GET /cfg/config.boot HTTP/1.1"
    assert web.requests[0]["host"] == f"archive.example:{web.port}"
    assert web.requests[0]["authorization"] == "Basic YmFja3VwOnB3"
    # The name was resolved once, by the check; the connection itself used the address.
    assert looked_up.count("archive.example") == 1


def test_http_listing_reads_the_index_from_the_checked_address(monkeypatch):
    _loopback_passes(monkeypatch)
    looked_up = _resolves_to(monkeypatch, "127.0.0.1")
    index = b'<a href="config.boot.2026-11-27">x</a><a href="/cfg/config.boot">y</a><a href="other.txt">z</a>'

    async def scenario():
        async with _WebServer(body=index) as web:
            files = await archive_url.list_archive_files(f"http://archive.example:{web.port}/cfg/")
            return web, files

    web, files = _run(scenario())
    assert [f["filename"] for f in files] == ["config.boot.2026-11-27", "config.boot"]
    assert web.requests[0]["line"] == "GET /cfg/ HTTP/1.1"
    assert web.requests[0]["host"] == f"archive.example:{web.port}"
    assert looked_up.count("archive.example") == 1


def test_a_second_answer_for_the_name_is_never_asked_for(monkeypatch):
    """Rebinding: the first lookup is checked; a later private answer is never used."""
    _loopback_passes(monkeypatch)
    answers = iter([["127.0.0.1"]])

    def getaddrinfo(host, port, *args, **kwargs):
        if host == "rebind.example":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (a, port)) for a in next(answers)]
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (host, port))]

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)

    async def scenario():
        async with _WebServer(body=BACKUP.encode()) as web:
            return await archive_url.fetch_archive_file_content(
                f"http://rebind.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )

    # A second lookup of the name would raise StopIteration out of the iterator.
    assert _run(scenario()) == BACKUP


def test_https_still_verifies_the_certificate_against_the_name(monkeypatch, tmp_path):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    cert_pem, key_pem = _certificate("archive.example")
    trust = ssl.create_default_context(cadata=cert_pem.decode())

    def client(timeout):
        return httpx.AsyncClient(timeout=timeout, verify=trust, trust_env=False, follow_redirects=False)

    monkeypatch.setattr(archive_url, "_http_client", client)

    async def scenario():
        async with _WebServer(body=BACKUP.encode(), tls=(cert_pem, key_pem, tmp_path)) as web:
            text = await archive_url.fetch_archive_file_content(
                f"https://archive.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )
            with pytest.raises(ValueError, match="HTTP file read failed"):
                await archive_url.fetch_archive_file_content(
                    f"https://other.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
                )
            return web, text

    web, text = _run(scenario())
    assert text == BACKUP
    assert web.server_names[0] == "archive.example"
    assert [r["host"] for r in web.requests] == [f"archive.example:{web.port}"]


def test_the_archive_client_ignores_proxies_and_redirects(monkeypatch):
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("ALL_PROXY", "http://127.0.0.1:1")

    async def scenario():
        async with archive_url._http_client(5) as client:
            return client.follow_redirects, client.trust_env, client._mounts

    follow, trust_env, mounts = _run(scenario())
    assert follow is False
    assert trust_env is False
    assert mounts == {}


def test_a_redirect_is_not_followed(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        async with _WebServer(status=302, headers=("Location: http://127.0.0.1:1/secret",)) as web:
            location = f"http://archive.example:{web.port}/cfg/"
            listed = await archive_url.list_archive_files(location)
            with pytest.raises(ValueError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT)
            return web, listed, str(raised.value)

    web, listed, error = _run(scenario())
    assert listed == []
    assert error == "HTTP file read failed: status 302"
    assert len(web.requests) == 2


def test_a_failed_http_read_does_not_name_the_address(monkeypatch):
    _resolves_to(monkeypatch, "93.184.216.34")

    class Refusing:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        def stream(self, method, url, **kwargs):
            raise httpx.ConnectError(f"refused {url}")

    monkeypatch.setattr(archive_url, "_http_client", lambda timeout: Refusing())
    with pytest.raises(ValueError) as raised:
        _run(archive_url.fetch_archive_file_content("http://archive.example/cfg/", "config.boot", max_bytes=LIMIT))
    assert str(raised.value) == "HTTP file read failed"
    assert raised.value.__cause__ is None


# -----------------------------------------------------------------------------
# The size cap stops the transfer
# -----------------------------------------------------------------------------


def test_http_fetch_stops_reading_past_the_limit(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        async with _WebServer(endless=True) as web:
            with pytest.raises(archive_url.ArchiveFileTooLarge):
                await archive_url.fetch_archive_file_content(
                    f"http://archive.example:{web.port}/cfg/", "config.boot", max_bytes=4096,
                )
            await asyncio.sleep(0.2)
            return web.sent

    # The server never ends the body; the client left after the limit.
    assert _run(scenario()) < 16 * 1024 * 1024


def test_http_listing_stops_reading_past_its_limit(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_MAX_HTTP_LISTING_BYTES", 4096)

    async def scenario():
        async with _WebServer(endless=True) as web:
            return await archive_url.list_archive_files(f"http://archive.example:{web.port}/cfg/")

    assert _run(scenario()) == []


class _FTP:
    """ftplib.FTP stand-in: serves ``chunks`` and records the session."""

    sessions: List["_FTP"] = []
    chunks: List[bytes] = []
    refuse: List[str] = []

    def __init__(self):
        self.calls: List[tuple] = []
        self.delivered = 0
        self.closed = False
        type(self).sessions.append(self)

    def connect(self, host, port, timeout=None):
        self.calls.append(("connect", host, port))
        if host in self.refuse:
            raise ConnectionRefusedError("refused")

    def login(self, user, password):
        self.calls.append(("login", user))

    def cwd(self, path):
        self.calls.append(("cwd", path))

    def retrlines(self, command, callback):
        callback("type=file;size=10;modify=20261127080000; config.boot")

    def retrbinary(self, command, callback):
        self.calls.append(("retr", command))
        for chunk in self.chunks:
            self.delivered += 1
            callback(chunk)

    def quit(self):
        self.calls.append(("quit",))

    def close(self):
        self.closed = True


@pytest.fixture
def ftp(monkeypatch):
    _FTP.sessions, _FTP.chunks, _FTP.refuse = [], [BACKUP.encode()], []
    monkeypatch.setattr(archive_url.ftplib, "FTP", _FTP)
    return _FTP


def test_ftp_connects_to_the_checked_address(monkeypatch, ftp):
    looked_up = _resolves_to(monkeypatch, "10.0.0.9")
    location = "ftp://backup:pw@ftp.example:2121/cfg"

    text = _run(archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT))
    files = _run(archive_url.list_archive_files(location))

    assert text == BACKUP
    assert files == [{"filename": "config.boot", "modified": "20261127080000", "size": 10}]
    assert [s.calls[0] for s in ftp.sessions] == [("connect", "10.0.0.9", 2121)] * 2
    assert ftp.sessions[0].calls[2] == ("retr", "RETR /cfg/config.boot")
    assert all(s.closed for s in ftp.sessions)
    assert looked_up == ["ftp.example", "ftp.example"]


def test_ftp_tries_the_next_checked_address(monkeypatch, ftp):
    _resolves_to(monkeypatch, "10.0.0.9", "10.0.0.10")
    ftp.refuse = ["10.0.0.9"]

    assert _run(archive_url.fetch_archive_file_content("ftp://ftp.example/cfg/", "config.boot", max_bytes=LIMIT)) == BACKUP
    assert [s.calls[0][1] for s in ftp.sessions] == ["10.0.0.9", "10.0.0.10"]
    assert all(s.closed for s in ftp.sessions)


def test_ftp_fetch_stops_the_transfer_past_the_limit(monkeypatch, ftp):
    _resolves_to(monkeypatch, "10.0.0.9")
    ftp.chunks = [b"x" * 40] * 50

    with pytest.raises(archive_url.ArchiveFileTooLarge):
        _run(archive_url.fetch_archive_file_content("ftp://ftp.example/cfg/", "config.boot", max_bytes=LIMIT))

    session = ftp.sessions[0]
    assert session.delivered == 2
    assert session.closed is True
    assert ("quit",) not in session.calls


def test_ftp_fetch_at_the_limit_is_returned(monkeypatch, ftp):
    _resolves_to(monkeypatch, "10.0.0.9")
    ftp.chunks = [b"x" * LIMIT]
    text = _run(archive_url.fetch_archive_file_content("ftp://ftp.example/cfg/", "config.boot", max_bytes=LIMIT))
    assert len(text) == LIMIT


def test_an_unreachable_ftp_server_is_a_400_text_not_a_500(monkeypatch, ftp):
    _resolves_to(monkeypatch, "10.0.0.9")
    ftp.refuse = ["10.0.0.9"]
    with pytest.raises(ValueError) as raised:
        _run(archive_url.fetch_archive_file_content("ftp://ftp.example/cfg/", "config.boot", max_bytes=LIMIT))
    assert str(raised.value) == "FTP file read failed"


class _SFTPServer(asyncssh.SFTPServer):
    def __init__(self, chan):
        super().__init__(chan, chroot=_SFTPServer.root)

    root = b"/"


class _AnyPassword(asyncssh.SSHServer):
    def begin_auth(self, username):
        return True

    def password_auth_supported(self):
        return True

    def validate_password(self, username, password):
        return True


def test_sftp_connects_to_the_checked_address_and_pins_the_name(monkeypatch, tmp_path):
    """The socket goes to the checked address; the pin and its check stay on the name."""
    _loopback_passes(monkeypatch)
    looked_up = _resolves_to(monkeypatch, "127.0.0.1")
    (tmp_path / "config.boot").write_text(BACKUP)
    (tmp_path / "config.boot.big").write_bytes(b"x" * (LIMIT + 1))
    (tmp_path / "config.boot.full").write_bytes(b"x" * LIMIT)
    monkeypatch.setattr(_SFTPServer, "root", str(tmp_path).encode())

    async def scenario():
        server_key = asyncssh.generate_private_key("ssh-ed25519")
        other_key = asyncssh.generate_private_key("ssh-ed25519")
        server = await asyncssh.create_server(
            _AnyPassword, "127.0.0.1", 0, server_host_keys=[server_key], sftp_factory=_SFTPServer,
        )
        port = server.sockets[0].getsockname()[1]
        db = _Conn(row=None)
        location = f"sftp://vyos:pw@backup.example:{port}/"
        kwargs = {"open_conn": _opener(db), "instance_id": "inst"}
        try:
            text = await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs)
            assert db.keys[("inst", "backup.example", port)] == server_key.export_public_key().decode().strip()
            files = await archive_url.list_archive_files(location, **kwargs)
            full = await archive_url.fetch_archive_file_content(location, "config.boot.full", max_bytes=LIMIT, **kwargs)
            with pytest.raises(archive_url.ArchiveFileTooLarge):
                await archive_url.fetch_archive_file_content(location, "config.boot.big", max_bytes=LIMIT, **kwargs)

            db.keys[("inst", "backup.example", port)] = other_key.export_public_key().decode().strip()
            with pytest.raises(ssh.SshHostKeyRejected):
                await archive_url.list_archive_files(location, **kwargs)
            return text, files, full
        finally:
            server.close()
            await server.wait_closed()

    text, files, full = _run(scenario())
    assert text == BACKUP
    assert len(full) == LIMIT
    assert [f["filename"] for f in files] == ["config.boot.full", "config.boot.big", "config.boot"]
    # One lookup of the name per connection, each by the check.
    assert looked_up.count("backup.example") == 5


def test_an_unreachable_sftp_server_lists_nothing_and_fetches_a_plain_error(monkeypatch):
    _resolves_to(monkeypatch, "10.0.0.9")

    async def refuse(addresses, port):
        assert addresses == ["10.0.0.9"]
        raise ConnectionRefusedError("refused 10.0.0.9")

    monkeypatch.setattr(archive_url, "_connected_socket", refuse)
    kwargs = {"open_conn": lambda: None, "instance_id": "inst"}
    assert _run(archive_url.list_archive_files("sftp://backup.example/cfg/", **kwargs)) == []
    with pytest.raises(ValueError) as raised:
        _run(archive_url.fetch_archive_file_content(
            "sftp://backup.example/cfg/", "config.boot", max_bytes=LIMIT, **kwargs,
        ))
    assert str(raised.value) == "SFTP connection failed"


def test_the_socket_is_closed_when_the_ssh_handshake_fails(monkeypatch):
    _resolves_to(monkeypatch, "10.0.0.9")
    left, right = socket.socketpair()

    async def connected(addresses, port):
        return left

    async def failing(**kwargs):
        assert kwargs["sock"] is left
        assert kwargs["host"] == "backup.example"
        raise asyncssh.ConnectionLost("gone")

    monkeypatch.setattr(archive_url, "_connected_socket", connected)
    monkeypatch.setattr(archive_url, "connect_ssh", failing)
    try:
        assert _run(archive_url.list_archive_files(
            "sftp://backup.example/cfg/", open_conn=lambda: None, instance_id="inst",
        )) == []
        assert left.fileno() == -1
    finally:
        right.close()


# -----------------------------------------------------------------------------
# File names
# -----------------------------------------------------------------------------


@pytest.mark.parametrize("name, valid", [
    ("config.boot", True),
    ("config.boot.2026-11-27-0800", True),
    ("config.boot\n", False),
    ("config.boot/../x", False),
    ("xconfig.boot", False),
])
def test_filename_must_match_in_full(name, valid):
    assert archive_url.validate_filename(name) is valid


# -----------------------------------------------------------------------------
# The routes
# -----------------------------------------------------------------------------

HTTP_LOCATION = "http://backup.lab/cfg/"
RUNNING = {"system": {"config-management": {"commit-archive": {"location": [HTTP_LOCATION]}}}}


@pytest.fixture
def client(monkeypatch):
    test_client = system_client(monkeypatch, SystemService(config=RUNNING))
    app = cast(FastAPI, test_client.app)

    @app.middleware("http")
    async def instance(request, call_next):
        request.state.instance = {"id": "i-1"}
        return await call_next(request)

    return test_client


def test_a_refused_address_is_a_400_on_both_routes(monkeypatch, client):
    _resolves_to(monkeypatch, "10.0.0.8")

    listed = client.get("/vyos/system/config/archive-files", params={"archive_location": HTTP_LOCATION})
    diffed = client.get(
        "/vyos/system/config/archive-diff", params={"archive_location": HTTP_LOCATION, "filename": "config.boot"},
    )

    for response in (listed, diffed):
        assert response.status_code == 400
        assert response.json()["detail"] == "Archive HTTP URL must not point to a private address"
