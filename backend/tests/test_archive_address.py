"""Archive listing, fetch and load URL: the address rule, the pinned connection, the limits.

Every protocol resolves the archive host once, checks every address and
connects to a checked address, so a name that answers differently on a second
lookup (DNS rebinding) cannot move the connection. No database required.
"""

import asyncio
import datetime
import ftplib
import gzip
import ipaddress
import logging
import os
import socket
import ssl
import threading
from types import SimpleNamespace
from concurrent.futures import ThreadPoolExecutor
from typing import List, Optional, cast

import asyncssh
import httpx
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from fastapi import FastAPI

import routers.system.system as system_router
import utils.archive_url as archive_url
import utils.ssh as ssh
from tests.system_router_client import SystemService, system_client
from tests.test_ssh_host_key import _Conn, _opener

LIMIT = 64
BACKUP = "system {\n    host-name r0\n}\n"
# Long enough for a loaded test host, short enough that a hang fails the test.
PATIENCE = 20


def _run(coro):
    return asyncio.run(asyncio.wait_for(coro, PATIENCE))


def _resolves_to(monkeypatch, *addresses, then=()):
    """Make the first lookup of a name answer ``addresses`` and later ones ``then``; record the names looked up."""
    looked_up: List[str] = []

    def getaddrinfo(host, port, *args, **kwargs):
        if isinstance(host, bytes):
            host = host.decode("ascii")
        try:
            ipaddress.ip_address(host)
            answers = [host]
        except ValueError:
            if kwargs.get("flags", 0) & socket.AI_NUMERICHOST:
                # A parse of an address (asyncssh's known-hosts match), not a lookup.
                raise socket.gaierror(socket.EAI_NONAME, "Name or service not known") from None
            answers = list(then) if then and host in looked_up else list(addresses)
            looked_up.append(host)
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


def _does_not_resolve(monkeypatch):
    def getaddrinfo(host, *args, **kwargs):
        raise socket.gaierror(socket.EAI_NONAME, "Name or service not known")

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)


def _loopback_passes(monkeypatch):
    """Let the test servers on the loopback through the rule; everything else stays real."""
    real = archive_url._address_allowed

    def allowed(ip, *, private_allowed):
        return ip.is_loopback or real(ip, private_allowed=private_allowed)

    monkeypatch.setattr(archive_url, "_address_allowed", allowed)


# -----------------------------------------------------------------------------
# The address rule
# -----------------------------------------------------------------------------

LOCAL = [
    "127.0.0.1", "127.8.9.1", "0.0.0.0", "0.1.2.3", "169.254.169.254", "224.0.0.1", "240.0.0.1",
    "255.255.255.255", "::1", "::", "fe80::1", "ff02::1",
    "64:ff9b::7f00:1",    # NAT64 form of 127.0.0.1
    "64:ff9b::a9fe:a9fe",  # NAT64 form of 169.254.169.254
    "2002:7f00:1::",      # 6to4 form of 127.0.0.1
    "2002:a9fe:a9fe::",   # 6to4 form of 169.254.169.254
    # Metadata services that are not link-local.
    "168.63.129.16", "100.100.100.200", "192.0.0.192", "fd00:ec2::254", "fd20:ce::254", "fd00:c1::a9fe:a9fe",
]
PRIVATE = [
    "10.0.0.1", "172.16.0.1", "192.168.1.10",
    "100.64.0.1",         # CGNAT: not is_private on Python 3.11
    "198.18.0.1", "192.0.2.1", "fc00::1", "fd12:3456::1", "fec0::1", "2001:db8::1",
    "2002:a00:1::",       # 6to4 form of 10.0.0.1
    "64:ff9b::a00:1",     # NAT64 form of 10.0.0.1
]
PUBLIC = [
    "93.184.216.34", "1.1.1.1", "2606:4700:4700::1111",
    "2002:5db8:d822::",    # 6to4 form of 93.184.216.34
    "64:ff9b::5db8:d822",  # NAT64 form of 93.184.216.34: an IPv4 server seen from a DNS64 network
]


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


def test_a_name_that_does_not_resolve_is_not_a_refusal(monkeypatch):
    _does_not_resolve(monkeypatch)
    with pytest.raises(archive_url.ArchiveError) as raised:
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
    "http://168.63.129.16/cfg/",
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


@pytest.mark.parametrize("location", [
    "http://nope.example/cfg/", "ftp://nope.example/cfg/", "sftp://nope.example/cfg/",
])
def test_a_host_that_does_not_resolve_lists_nothing_and_fetches_a_fixed_error(monkeypatch, caplog, location):
    _does_not_resolve(monkeypatch)
    caplog.set_level(logging.WARNING)
    kwargs = {"open_conn": lambda: None, "instance_id": "inst"}

    assert _run(archive_url.list_archive_files(location, **kwargs)) == []
    # An empty listing leaves the reason in the log.
    assert [r.name for r in caplog.records] == ["utils.archive_url"]
    with pytest.raises(archive_url.ArchiveError) as raised:
        _run(archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs))
    assert str(raised.value) == "Cannot resolve the archive host"


# -----------------------------------------------------------------------------
# The location is parsed once, and its parse error never quotes it
# -----------------------------------------------------------------------------

UNPARSED = [
    ("sftp://vyos:Sup3r/secret@backup.lab/cfg/", "Sup3r"),
    ("sftp://vyos:Se#cret@backup.lab/cfg/", "Se"),
    ("ftp://vyos:pa?ss@backup.lab/cfg/", "pa"),
    ("sftp://vyos:Sup3r\u2100secret@backup.lab/cfg/", "Sup3r"),   # NFKC: netloc is quoted in full
    ("sftp://backup.lab:99999/cfg/", "99999"),
    # urlsplit drops a tab or a line break: the first would become "sftp://vyos:...@backup.lab/cfg/".
    ("sftp:\t//vyos:Sup3r@backup.lab/cfg/", "Sup3r"),
    ("sftp:/\n/vyos:Sup3r@backup.lab/cfg/", "Sup3r"),
    ("http://backup.lab/cf\x01g/", "cf"),
]


@pytest.mark.parametrize("location, quoted", UNPARSED)
def test_a_location_that_does_not_parse_is_a_fixed_error(location, quoted):
    kwargs = {"open_conn": lambda: None, "instance_id": "inst"}
    calls = [
        lambda: _run(archive_url.list_archive_files(location, **kwargs)),
        lambda: _run(archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs)),
        lambda: archive_url.transform_archive_to_load_url(location, "config.boot"),
    ]
    for call in calls:
        with pytest.raises(archive_url.ArchiveError) as raised:
            call()
        assert str(raised.value) == "Archive location is not a valid URL"
        # Neither the text nor a chained error carries the part that was quoted.
        assert raised.value.__cause__ is None
        assert raised.value.__context__ is None or raised.value.__suppress_context__ is True
        assert quoted not in str(raised.value)


@pytest.mark.parametrize("location, load_url", [
    ("scp://backup.example/cfg", "scp://backup.example/cfg/config.boot"),
    ("scp://u:pw@backup.example/cfg/", "scp://u:pw@backup.example/cfg/config.boot"),
    # With a port the router's urlsplit refuses "host:2222:/path"; SCP is written like SFTP.
    ("scp://u@backup.example:2222/cfg", "scp://u@backup.example:2222/cfg/config.boot"),
    ("sftp://u:pw@[fd00::5]:2222/cfg", "sftp://u:pw@[fd00::5]:2222/cfg/config.boot"),
    ("scp://u@[fd00::5]/cfg", "scp://u@[fd00::5]/cfg/config.boot"),
    ("ftp://u:p%40ss@h:2121/dir/", "ftp://u:p%40ss@h:2121/dir/config.boot"),
    # The router logs in to an HTTP archive with the credentials in the URL, like to the others.
    ("http://u:pw@[2001:db8::1]:8080/a", "http://u:pw@[2001:db8::1]:8080/a/config.boot"),
    ("HTTPS://u:pw@h/a/", "https://u:pw@h/a/config.boot"),
    ("https://h/a", "https://h/a/config.boot"),
    # The query the listing and the diff send.
    ("https://u:pw@h/a?tok=1", "https://u:pw@h/a/config.boot?tok=1"),
    ("tftp://h/cfg", "tftp://h/cfg/config.boot"),
    ("tftp://u@h/cfg", "tftp://h/cfg/config.boot"),
])
def test_the_load_url_is_one_the_router_can_split(location, load_url):
    assert archive_url.transform_archive_to_load_url(location, "config.boot") == load_url


@pytest.mark.parametrize("location, filename, error", [
    ("git+https://github.com/o/r.git", "config.boot", "git+https archives cannot be loaded via config_file_load"),
    ("smb://h/cfg", "config.boot", "Unsupported protocol"),
    ("sftp://h/cfg", "config.boot\n", "Invalid filename"),
    ("sftp://h/cfg", "../config.boot", "Invalid filename"),
    # No slashes: all of it is a path, and a URL built from it would log in.
    ("sftp:u:pw@h/cfg/", "config.boot", "Missing hostname in archive location"),
    ("tftp:///cfg/", "config.boot", "Missing hostname in archive location"),
])
def test_the_load_url_refusals_are_fixed_texts(location, filename, error):
    with pytest.raises(archive_url.ArchiveError) as raised:
        archive_url.transform_archive_to_load_url(location, filename)
    assert str(raised.value) == error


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
# HTTP and HTTPS: the request goes to the checked address under the location's name
# -----------------------------------------------------------------------------


def _certificate(name):
    """A self-signed certificate for ``name`` (a DNS name or an address): (certificate PEM, key PEM)."""
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = datetime.datetime.now(datetime.timezone.utc)
    try:
        alternative: x509.GeneralName = x509.IPAddress(ipaddress.ip_address(name))
    except ValueError:
        alternative = x509.DNSName(name)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject).issuer_name(subject).public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(minutes=5))
        .not_valid_after(now + datetime.timedelta(hours=1))
        .add_extension(x509.SubjectAlternativeName([alternative]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    cert_pem = cert.public_bytes(serialization.Encoding.PEM)
    key_pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
    )
    return cert_pem, key_pem


class _WebServer:
    """An HTTP(S) server on the loopback that records what each request asked for.

    ``endless`` never ends the body; ``left`` is set when the client hangs up on it.
    """

    def __init__(self, body=b"", status=200, endless=False, tls=None, headers=(), host="127.0.0.1"):
        self.body, self.status, self.endless, self.tls, self.headers = body, status, endless, tls, headers
        self.host = host
        self.requests: List[dict] = []
        self.server_names: List[Optional[str]] = []
        self.sent = 0
        self.left = asyncio.Event()

    async def __aenter__(self):
        context = None
        if self.tls is not None:
            cert_pem, key_pem, directory = self.tls
            (directory / "cert.pem").write_bytes(cert_pem)
            (directory / "key.pem").write_bytes(key_pem)
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(directory / "cert.pem", directory / "key.pem")
            context.sni_callback = lambda _sock, name, _ctx: self.server_names.append(name)
        try:
            self.server = await asyncio.start_server(self._serve, self.host, 0, ssl=context)
        except OSError:
            pytest.skip(f"cannot listen on {self.host}")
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
        except ConnectionError:
            self.left.set()
        except (asyncio.IncompleteReadError, ssl.SSLError):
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
    assert web.requests[0]["accept-encoding"] == "identity"
    # The name was resolved once, by the check; the connection itself used the address.
    assert looked_up == ["archive.example"]


def test_http_listing_reads_the_index_from_the_checked_address(monkeypatch):
    _loopback_passes(monkeypatch)
    looked_up = _resolves_to(monkeypatch, "127.0.0.1")
    index = (
        b'<a href="config.boot.2026-11-27"><img src="i.png"></a><a href="config.boot.2026-11-27">x</a>'
        b'<a href="/cfg/config.boot">y</a><a href="other.txt">z</a>'
    )

    async def scenario():
        async with _WebServer(body=index) as web:
            # No slash at the end: the directory is still asked for with one.
            files = await archive_url.list_archive_files(f"http://archive.example:{web.port}/cfg")
            return web, files

    web, files = _run(scenario())
    # A backup linked twice is listed once.
    assert [f["filename"] for f in files] == ["config.boot.2026-11-27", "config.boot"]
    assert web.requests[0]["line"] == "GET /cfg/ HTTP/1.1"
    assert web.requests[0]["host"] == f"archive.example:{web.port}"
    assert looked_up == ["archive.example"]


def test_a_second_answer_for_the_name_is_never_used(monkeypatch):
    """Rebinding: the first answer is checked and connected to; the private second answer is never asked for."""
    _loopback_passes(monkeypatch)
    looked_up = _resolves_to(monkeypatch, "127.0.0.1", then=["10.0.0.5"])

    async def scenario():
        async with _WebServer(body=BACKUP.encode()) as web:
            text = await archive_url.fetch_archive_file_content(
                f"http://rebind.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )
            return web, text

    web, text = _run(scenario())
    assert text == BACKUP
    assert len(web.requests) == 1
    assert looked_up == ["rebind.example"]


def test_http_tries_the_next_checked_address(monkeypatch):
    _loopback_passes(monkeypatch)
    # Nothing listens on 127.0.0.2: the server is bound to 127.0.0.1 only.
    _resolves_to(monkeypatch, "127.0.0.2", "127.0.0.1")

    async def scenario():
        async with _WebServer(body=BACKUP.encode()) as web:
            return await archive_url.fetch_archive_file_content(
                f"http://archive.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )

    assert _run(scenario()) == BACKUP


@pytest.mark.parametrize("host, written", [("127.0.0.1", "127.0.0.1"), ("::1", "[::1]")])
def test_an_address_in_the_location_is_the_host_header(monkeypatch, host, written):
    _loopback_passes(monkeypatch)

    async def scenario():
        async with _WebServer(body=BACKUP.encode(), host=host) as web:
            text = await archive_url.fetch_archive_file_content(
                f"http://{written}:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )
            return web, text

    web, text = _run(scenario())
    assert text == BACKUP
    assert web.requests[0]["host"] == f"{written}:{web.port}"


def test_https_verifies_the_certificate_against_the_name_with_the_configured_authorities(monkeypatch, tmp_path):
    """The production client: the server name is the location's, the CA file is SSL_CERT_FILE."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    cert_pem, key_pem = _certificate("archive.example")
    authority = tmp_path / "ca.pem"
    authority.write_bytes(cert_pem)

    async def fetch(web, name):
        return await archive_url.fetch_archive_file_content(
            f"https://{name}:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
        )

    async def scenario():
        async with _WebServer(body=BACKUP.encode(), tls=(cert_pem, key_pem, tmp_path)) as web:
            # Not signed by an authority the client knows.
            monkeypatch.delenv("SSL_CERT_FILE", raising=False)
            with pytest.raises(archive_url.ArchiveError, match="HTTP file read failed"):
                await fetch(web, "archive.example")
            monkeypatch.setenv("SSL_CERT_FILE", str(authority))
            text = await fetch(web, "archive.example")
            # Known authority, but the certificate is for another name.
            with pytest.raises(archive_url.ArchiveError, match="HTTP file read failed"):
                await fetch(web, "other.example")
            return web, text

    web, text = _run(scenario())
    assert text == BACKUP
    assert web.server_names == ["archive.example", "archive.example", "other.example"]
    assert [r["host"] for r in web.requests] == [f"archive.example:{web.port}"]


def test_https_to_an_address_sends_no_server_name_and_checks_the_address(monkeypatch, tmp_path):
    _loopback_passes(monkeypatch)
    cert_pem, key_pem = _certificate("127.0.0.1")
    authority = tmp_path / "ca.pem"
    authority.write_bytes(cert_pem)
    monkeypatch.setenv("SSL_CERT_FILE", str(authority))

    async def scenario():
        async with _WebServer(body=BACKUP.encode(), tls=(cert_pem, key_pem, tmp_path)) as web:
            text = await archive_url.fetch_archive_file_content(
                f"https://127.0.0.1:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )
            return web, text

    web, text = _run(scenario())
    assert text == BACKUP
    assert web.server_names == [None]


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


def test_a_proxy_in_the_environment_is_not_used(monkeypatch):
    """Nothing listens on the proxy port: a request through it would fail."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("ALL_PROXY", "http://127.0.0.1:1")
    monkeypatch.delenv("NO_PROXY", raising=False)

    async def scenario():
        async with _WebServer(body=BACKUP.encode()) as web:
            return await archive_url.fetch_archive_file_content(
                f"http://archive.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )

    assert _run(scenario()) == BACKUP


def test_a_redirect_is_not_followed(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        async with _WebServer(status=302, headers=("Location: http://127.0.0.1:1/secret",)) as web:
            location = f"http://archive.example:{web.port}/cfg/"
            listed = await archive_url.list_archive_files(location)
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT)
            return web, listed, str(raised.value)

    web, listed, error = _run(scenario())
    assert listed == []
    assert error == "HTTP file read failed: status 302"
    assert len(web.requests) == 2


@pytest.mark.parametrize("target", ["http://xn--/", "http://[::1%\u00e9]/"])
def test_a_redirect_to_no_host_name_is_a_failed_read(monkeypatch, caplog, target):
    """httpx parses the target although it is not followed, and raises a plain ValueError."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    caplog.set_level(logging.WARNING)

    async def scenario():
        async with _WebServer(status=302, headers=(f"Location: {target}",)) as web:
            location = f"http://archive.example:{web.port}/cfg/"
            assert await archive_url.list_archive_files(location) == []
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT)
            return str(raised.value)

    assert _run(scenario()) == "HTTP file read failed"
    assert len([r for r in caplog.records if r.name == "utils.archive_url"]) == 2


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
    with pytest.raises(archive_url.ArchiveError) as raised:
        _run(archive_url.fetch_archive_file_content("http://archive.example/cfg/", "config.boot", max_bytes=LIMIT))
    assert str(raised.value) == "HTTP file read failed"
    assert raised.value.__cause__ is None and raised.value.__suppress_context__ is True


@pytest.mark.parametrize("location, environment", [
    # httpx refuses a URL of this length before any request.
    (f"http://archive.example/{'a' * 70_000}/", {}),
    # The configured certificate authorities cannot be read.
    ("https://archive.example/cfg/", {"SSL_CERT_FILE": "/nonexistent/ca.pem"}),
])
def test_a_request_that_cannot_be_made_lists_nothing_and_fetches_a_fixed_error(monkeypatch, location, environment):
    _resolves_to(monkeypatch, "93.184.216.34")
    for name, value in environment.items():
        monkeypatch.setenv(name, value)

    assert _run(archive_url.list_archive_files(location)) == []
    with pytest.raises(archive_url.ArchiveError) as raised:
        _run(archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT))
    assert str(raised.value) == "HTTP file read failed"


# -----------------------------------------------------------------------------
# HTTP: the size cap stops the transfer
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
            # The server never ends the body: it stops because the client hung up.
            await web.left.wait()
            return web

    web = _run(scenario())
    assert len(web.requests) == 1


def test_http_listing_stops_reading_past_its_limit(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_MAX_LISTING_BYTES", 4096)

    async def scenario():
        async with _WebServer(endless=True) as web:
            files = await archive_url.list_archive_files(f"http://archive.example:{web.port}/cfg/")
            await web.left.wait()
            return web, files

    web, files = _run(scenario())
    assert files == []
    assert web.requests[0]["line"] == "GET /cfg/ HTTP/1.1"


def test_http_listing_stops_at_the_entry_limit(monkeypatch, caplog):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_MAX_LISTING_ENTRIES", 3)
    caplog.set_level(logging.WARNING)
    index = b'<a href="notes.txt">' + b"".join(b'<a href="config.boot.%d">' % n for n in range(50))

    async def scenario():
        async with _WebServer(body=index) as web:
            return await archive_url.list_archive_files(f"http://archive.example:{web.port}/cfg/")

    assert [f["filename"] for f in _run(scenario())] == ["config.boot.2", "config.boot.1", "config.boot.0"]
    assert "HTTP directory listing stopped at 3 entries" in [r.getMessage() for r in caplog.records]


@pytest.mark.parametrize("size, fits", [(LIMIT, True), (LIMIT + 1, False)])
def test_http_fetch_allows_a_file_of_exactly_the_limit(monkeypatch, size, fits):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        async with _WebServer(body=b"x" * size) as web:
            return await archive_url.fetch_archive_file_content(
                f"http://archive.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )

    if fits:
        assert len(_run(scenario())) == LIMIT
    else:
        with pytest.raises(archive_url.ArchiveFileTooLarge):
            _run(scenario())


def test_a_compressed_reply_is_refused_not_unpacked(monkeypatch):
    """A few hundred bytes of gzip unpack to megabytes: the cap counts what is sent, and only plain bodies."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    bomb = gzip.compress(b"\0" * (8 * 1024 * 1024))
    assert len(bomb) < 16 * 1024

    async def scenario():
        async with _WebServer(body=bomb, headers=("Content-Encoding: gzip",)) as web:
            location = f"http://archive.example:{web.port}/cfg/"
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=16 * 1024)
            return str(raised.value), await archive_url.list_archive_files(location)

    error, listed = _run(scenario())
    assert error == "Archive server sent a compressed reply"
    assert listed == []


def test_an_error_page_is_reported_by_its_status_and_not_read(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        async with _WebServer(status=404, endless=True) as web:
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(
                    f"http://archive.example:{web.port}/cfg/", "config.boot", max_bytes=LIMIT,
                )
            return str(raised.value)

    assert _run(scenario()) == "HTTP file read failed: status 404"


def test_a_server_that_drips_is_left_at_the_deadline(monkeypatch):
    """Each read is in time and the body stays under the cap; the whole read still ends."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_FETCH_DEADLINE", 0.5)
    monkeypatch.setattr(archive_url, "_LISTING_DEADLINE", 0.5)

    async def drip(reader, writer):
        await reader.readuntil(b"\r\n\r\n")
        writer.write(b"HTTP/1.1 200 X\r\nContent-Type: text/plain\r\n\r\n")
        try:
            while True:
                writer.write(b"x")
                await writer.drain()
                await asyncio.sleep(0.05)
        except ConnectionError:
            return
        finally:
            writer.close()

    async def scenario():
        server = await asyncio.start_server(drip, "127.0.0.1", 0)
        location = f"http://archive.example:{server.sockets[0].getsockname()[1]}/cfg/"
        try:
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=1024 * 1024)
            return str(raised.value), await archive_url.list_archive_files(location)
        finally:
            server.close()

    error, listed = _run(scenario())
    assert error == "Archive file read timed out"
    assert listed == []


# -----------------------------------------------------------------------------
# FTP
# -----------------------------------------------------------------------------


class _FTP:
    """ftplib.FTP stand-in: serves ``chunks`` and ``listing`` and records the session."""

    sessions: List["_FTP"] = []
    chunks: List[bytes] = []
    listing: List[str] = []
    names: List[str] = []
    refuse: dict = {}
    fail: dict = {}

    def __init__(self, sessions=None):
        self.calls: List[tuple] = []
        self.delivered = 0
        self.closed = False
        type(self).sessions.append(self)

    def _maybe_fail(self, step):
        if step in self.fail:
            raise self.fail[step]

    def connect(self, host, port, timeout=None):
        self.calls.append(("connect", host, port))
        if host in self.refuse:
            raise self.refuse[host]

    def login(self, user, password):
        self.calls.append(("login", user, password))
        self._maybe_fail("login")

    def cwd(self, path):
        self.calls.append(("cwd", path))

    def retrlines(self, command, callback):
        self.calls.append(("lines", command))
        self._maybe_fail(command)
        for line in self.listing if command == "MLSD" else self.names:
            self.delivered += 1
            callback(line)

    def retrbinary(self, command, callback):
        self.calls.append(("retr", command))
        self._maybe_fail("RETR")
        for chunk in self.chunks:
            self.delivered += 1
            callback(chunk)

    def quit(self):
        self.calls.append(("quit",))
        self._maybe_fail("quit")

    def close(self):
        self.closed = True


@pytest.fixture
def ftp(monkeypatch):
    _FTP.sessions, _FTP.chunks, _FTP.refuse, _FTP.fail = [], [BACKUP.encode()], {}, {}
    _FTP.listing = [
        "type=file;size=10;modify=20261127080000; config.boot",
        "type=file;size=x;modify=never; config.boot.old",
        "type=file;size=3; notes.txt",
    ]
    _FTP.names = ["/cfg/config.boot", "config.boot.old", "notes.txt"]
    monkeypatch.setattr(archive_url, "_ArchiveFTP", _FTP)
    return _FTP


def test_ftp_connects_to_the_checked_address(monkeypatch, ftp):
    looked_up = _resolves_to(monkeypatch, "10.0.0.9")
    location = "ftp://backup:p%40w@ftp.example:2121/cfg"

    text = _run(archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT))
    files = _run(archive_url.list_archive_files(location))

    assert text == BACKUP
    # The time is ISO 8601 like the SFTP listing's; a value that is not a number or a time is left out.
    assert files == [
        {"filename": "config.boot.old", "modified": None, "size": None},
        {"filename": "config.boot", "modified": "2026-11-27T08:00:00+00:00", "size": 10},
    ]
    assert [s.calls[0] for s in ftp.sessions] == [("connect", "10.0.0.9", 2121)] * 2
    # The credentials are the location's as written, as the router sends them.
    assert ftp.sessions[0].calls[1] == ("login", "backup", "p%40w")
    assert ftp.sessions[0].calls[2] == ("retr", "RETR /cfg/config.boot")
    assert ftp.sessions[1].calls[2:4] == [("cwd", "/cfg/"), ("lines", "MLSD")]
    assert all(s.closed for s in ftp.sessions)
    assert looked_up == ["ftp.example", "ftp.example"]


@pytest.mark.parametrize("refusal", [
    ConnectionRefusedError("refused"),
    ftplib.error_temp("421 too many connections"),
    ftplib.error_proto("reply too long"),
    EOFError(),
])
def test_ftp_tries_the_next_checked_address(monkeypatch, ftp, refusal):
    """connect() also reads the greeting: every way it fails closes the session and moves on."""
    _resolves_to(monkeypatch, "10.0.0.9", "10.0.0.10")
    ftp.refuse = {"10.0.0.9": refusal}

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


@pytest.mark.parametrize("failure", [
    {"refuse": {"10.0.0.9": ConnectionRefusedError("refused 10.0.0.9")}},
    {"fail": {"login": ftplib.error_perm("530 Login incorrect for backup")}},
    # ftplib parses the port of a 229 reply with int(): its error quotes the reply.
    {"fail": {"RETR": ValueError("invalid literal for int() with base 10: 'abc'")}},
    # A 227 reply naming a port no socket takes (Python 3.11).
    {"fail": {"RETR": OverflowError("Python int too large to convert to C long")}},
])
def test_a_failed_ftp_read_is_a_fixed_text(monkeypatch, ftp, failure):
    _resolves_to(monkeypatch, "10.0.0.9")
    for name, value in failure.items():
        setattr(ftp, name, value)
    with pytest.raises(archive_url.ArchiveError) as raised:
        _run(archive_url.fetch_archive_file_content("ftp://ftp.example/cfg/", "config.boot", max_bytes=LIMIT))
    assert str(raised.value) == "FTP file read failed"
    assert raised.value.__cause__ is None and raised.value.__suppress_context__ is True


def test_a_server_that_hangs_up_on_quit_has_still_served_the_file_and_the_listing(monkeypatch, ftp):
    _resolves_to(monkeypatch, "10.0.0.9")
    ftp.fail = {"quit": EOFError()}

    text = _run(archive_url.fetch_archive_file_content("ftp://ftp.example/cfg/", "config.boot", max_bytes=LIMIT))
    files = _run(archive_url.list_archive_files("ftp://ftp.example/cfg/"))

    assert text == BACKUP
    # Once, from MLSD: the lost farewell does not start the NLST fallback.
    assert [f["filename"] for f in files] == ["config.boot.old", "config.boot"]
    assert [call for call in ftp.sessions[1].calls if call[0] == "lines"] == [("lines", "MLSD")]
    assert len(ftp.sessions) == 2 and all(s.closed for s in ftp.sessions)


def test_ftp_listing_falls_back_to_nlst(monkeypatch, ftp, caplog):
    _resolves_to(monkeypatch, "10.0.0.9")
    ftp.fail = {"MLSD": ftplib.error_perm("500 MLSD not understood")}
    caplog.set_level(logging.WARNING, logger=archive_url.logger.name)

    files = _run(archive_url.list_archive_files("ftp://ftp.example/cfg/"))

    assert files == [
        {"filename": "config.boot.old", "modified": None, "size": None},
        {"filename": "config.boot", "modified": None, "size": None},
    ]
    assert "FTP directory listing failed" in [r.getMessage() for r in caplog.records]
    assert all(s.closed for s in ftp.sessions)


@pytest.mark.parametrize("broken", [
    ValueError("invalid literal for int() with base 10: 'abc'"),
    OverflowError("Python int too large to convert to C long"),
])
def test_a_listing_reply_ftplib_cannot_parse_lists_nothing(monkeypatch, ftp, caplog, broken):
    _resolves_to(monkeypatch, "10.0.0.9")
    ftp.fail = {"MLSD": broken, "NLST": broken}
    caplog.set_level(logging.WARNING, logger=archive_url.logger.name)

    assert _run(archive_url.list_archive_files("ftp://ftp.example/cfg/")) == []
    messages = [r.getMessage() for r in caplog.records]
    assert "FTP directory listing failed" in messages and "FTP NLST fallback listing failed" in messages


@pytest.mark.parametrize("size, shown", [
    ("10", 10), ("0", 0), ("", None), ("x", None), ("-1", None), ("1.5", None),
    ("\u00b2", None),          # a digit to str.isdigit, not to int()
    ("\u0663", None),          # a digit of another script
    ("9" * 5000, None),        # more digits than int() converts
])
def test_an_mlsd_size_that_is_not_a_plain_number_is_left_out(monkeypatch, ftp, size, shown):
    _resolves_to(monkeypatch, "10.0.0.9")
    ftp.listing = [f"type=file;size={size}; config.boot"]

    assert _run(archive_url.list_archive_files("ftp://ftp.example/cfg/")) == [
        {"filename": "config.boot", "modified": None, "size": shown},
    ]
    assert [call for call in ftp.sessions[0].calls if call[0] == "lines"] == [("lines", "MLSD")]


@pytest.mark.parametrize("command", ["MLSD", "NLST"])
def test_ftp_listing_stops_at_the_entry_limit(monkeypatch, ftp, command):
    _resolves_to(monkeypatch, "10.0.0.9")
    monkeypatch.setattr(archive_url, "_MAX_LISTING_ENTRIES", 3)
    ftp.listing = [f"type=file;size=1; config.boot.{n}" for n in range(500)]
    ftp.names = [f"config.boot.{n}" for n in range(500)]
    if command == "NLST":
        ftp.fail = {"MLSD": ftplib.error_perm("500 MLSD not understood")}

    files = _run(archive_url.list_archive_files("ftp://ftp.example/cfg/"))

    assert sorted(str(f["filename"]) for f in files) == ["config.boot.0", "config.boot.1", "config.boot.2"]
    session = ftp.sessions[-1]
    # The fourth line stopped the transfer; the other 496 were not read.
    assert session.delivered == 4
    assert session.closed is True


@pytest.mark.parametrize("command", ["MLSD", "NLST"])
def test_ftp_listing_stops_at_the_byte_limit(monkeypatch, ftp, command):
    """ftplib takes lines of 8 KiB: the number of entries alone allows eighty megabytes of names."""
    _resolves_to(monkeypatch, "10.0.0.9")
    monkeypatch.setattr(archive_url, "_MAX_LISTING_BYTES", 20_000)
    ftp.names = [f"config.boot.{n}{'a' * 8000}" for n in range(500)]
    ftp.listing = [f"type=file; {name}" for name in ftp.names]
    if command == "NLST":
        ftp.fail = {"MLSD": ftplib.error_perm("500 MLSD not understood")}

    files = _run(archive_url.list_archive_files("ftp://ftp.example/cfg/"))

    assert sorted(str(f["filename"])[:13] for f in files) == ["config.boot.0", "config.boot.1"]
    assert ftp.sessions[-1].delivered == 3


class _FtpServer:
    """A small FTP server on the loopback, for the real ``_ArchiveFTP``.

    ``drip``: a data connection sends a byte at a time, without end. ``banner``: the greeting never ends.
    ``greets_after``: seconds before the greeting. ``left`` is set when the client hangs up on a drip or a banner.
    ``received`` holds every command line as the bytes that arrived.
    """

    def __init__(self, files=None, listing=b"", drip=False, banner=False, mlsd=True, greets_after=0.0):
        self.files, self.listing, self.drip, self.banner, self.mlsd = files or {}, listing, drip, banner, mlsd
        self.greets_after = greets_after
        self.commands: List[str] = []
        self.received: List[bytes] = []
        self.left = asyncio.Event()

    async def __aenter__(self):
        self.server = await asyncio.start_server(self._control, "127.0.0.1", 0)
        self.port = self.server.sockets[0].getsockname()[1]
        return self

    async def __aexit__(self, *args):
        self.server.close()

    async def _control(self, reader, writer):
        data: asyncio.Queue = asyncio.Queue()

        async def say(line):
            writer.write(line.encode("latin-1") + b"\r\n")
            await writer.drain()

        async def accept(_reader, data_writer):
            await data.put(data_writer)

        listener = None
        try:
            await asyncio.sleep(self.greets_after)
            while self.banner:
                await say("220-welcome to the archive")
            await say("220 ready")
            while True:
                raw = await reader.readline()
                if not raw:
                    return
                self.received.append(raw.rstrip(b"\r\n"))
                command, _, argument = raw.decode("utf-8", errors="replace").strip().partition(" ")
                self.commands.append(command)
                if command == "USER":
                    await say("331 password")
                elif command == "PASS":
                    await say("230 logged in")
                elif command in ("CWD", "TYPE"):
                    await say("250 ok")
                elif command == "PASV":
                    listener = await asyncio.start_server(accept, "127.0.0.1", 0)
                    port = listener.sockets[0].getsockname()[1]
                    await say(f"227 Entering Passive Mode (127,0,0,1,{port >> 8},{port & 255})")
                elif command in ("RETR", "MLSD", "NLST"):
                    if command == "MLSD" and not self.mlsd:
                        await say("500 MLSD not understood")
                        continue
                    await say("150 here it comes")
                    transfer = await data.get()
                    if listener is not None:
                        listener.close()
                    try:
                        while self.drip:
                            transfer.write(b"x")
                            await transfer.drain()
                            await asyncio.sleep(0.02)
                        transfer.write(self.files[argument] if command == "RETR" else self.listing)
                        await transfer.drain()
                    finally:
                        transfer.close()
                    await say("226 done")
                elif command == "QUIT":
                    await say("221 bye")
                    return
                else:
                    await say("502 not here")
        except ConnectionError:
            self.left.set()
        finally:
            if listener is not None:
                listener.close()
            writer.close()


def test_the_real_ftp_client_reads_a_file_and_a_listing(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.2", "127.0.0.1")
    listing = (
        b"type=file;size=28;modify=20261127080000; config.boot\r\n"
        b"type=file;size=1; config.boot.\xfc\r\n"       # a name that is not UTF-8, nor a backup's
        b"type=dir; old\r\n"
    )

    async def scenario():
        async with _FtpServer(files={"/cfg/config.boot": BACKUP.encode()}, listing=listing) as server:
            location = f"ftp://backup:pw@ftp.example:{server.port}/cfg"
            text = await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT)
            files = await archive_url.list_archive_files(location)
            return server, text, files

    server, text, files = _run(scenario())
    assert text == BACKUP
    assert files == [{"filename": "config.boot", "modified": "2026-11-27T08:00:00+00:00", "size": 28}]
    assert server.commands == [
        "USER", "PASS", "TYPE", "PASV", "RETR", "QUIT",
        "USER", "PASS", "CWD", "TYPE", "PASV", "MLSD", "QUIT",
    ]


@pytest.mark.parametrize("mlsd", [True, False], ids=["MLSD", "NLST"])
def test_an_ftp_server_that_drips_is_left_at_the_deadline_and_its_thread_is_freed(monkeypatch, mlsd):
    """ftplib only times out per read. At the deadline the data connection is shut down, which ends the read."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_FETCH_DEADLINE", 0.5)
    monkeypatch.setattr(archive_url, "_LISTING_DEADLINE", 0.5)

    async def scenario():
        loop = asyncio.get_running_loop()
        # One worker: it is free again only when the FTP call's thread has ended.
        loop.set_default_executor(ThreadPoolExecutor(max_workers=1))
        async with _FtpServer(drip=True, mlsd=mlsd) as server:
            location = f"ftp://ftp.example:{server.port}/cfg/"
            listed = await archive_url.list_archive_files(location)
            await asyncio.wait_for(loop.run_in_executor(None, lambda: None), 5)
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=1024 * 1024)
            await asyncio.wait_for(loop.run_in_executor(None, lambda: None), 5)
            return server, listed, str(raised.value)

    server, listed, error = _run(scenario())
    assert listed == []
    assert error == "Archive file read timed out"
    assert ("MLSD" if mlsd else "NLST") in server.commands and "RETR" in server.commands


def test_ftp_commands_are_sent_as_utf8_whatever_replies_are_read_as(monkeypatch):
    """Replies and listings are read as Latin-1; a user name, password or path that is not ASCII is still UTF-8."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    path = "/z\u00fcrich/\u5907\u4efd/"

    async def scenario():
        async with _FtpServer(files={f"{path}config.boot": BACKUP.encode()}) as server:
            location = f"ftp://j\u00fcrg:p\u00e4ss@ftp.example:{server.port}{path}"
            text = await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT)
            await archive_url.list_archive_files(location)
            return server, text

    server, text = _run(scenario())
    assert text == BACKUP
    assert server.received[:2] == ["USER j\u00fcrg".encode("utf-8"), "PASS p\u00e4ss".encode("utf-8")]
    assert f"RETR {path}config.boot".encode("utf-8") in server.received
    assert f"CWD {path}".encode("utf-8") in server.received


def test_only_the_ftp_tcp_connect_has_an_address_s_share_of_time(monkeypatch):
    """A server that greets later than a TCP connect may take is still read; the data connection has the usual time."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_ADDRESS_TIMEOUT", 0.2)
    timeouts: List[Optional[float]] = []
    real = socket.create_connection

    def create_connection(address, timeout=None, *args, **kwargs):
        timeouts.append(timeout)
        return real(address, timeout, *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", create_connection)

    async def scenario():
        async with _FtpServer(files={"/cfg/config.boot": BACKUP.encode()}, greets_after=0.6) as server:
            return await archive_url.fetch_archive_file_content(
                f"ftp://ftp.example:{server.port}/cfg/", "config.boot", max_bytes=LIMIT,
            )

    assert _run(scenario()) == BACKUP
    # The control connection, then the data connection.
    assert timeouts == [0.2, archive_url._CONNECTION_TIMEOUT]


def test_an_ftp_greeting_without_end_is_left_after_a_limited_number_of_lines(monkeypatch):
    """ftplib joins the lines of a reply without a limit of its own."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        async with _FtpServer(banner=True) as server:
            location = f"ftp://ftp.example:{server.port}/cfg/"
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT)
            await server.left.wait()
            return str(raised.value), await archive_url.list_archive_files(location)

    assert _run(scenario()) == ("FTP file read failed", [])


def test_an_abandoned_ftp_call_shuts_its_sockets_and_takes_no_further_one():
    sessions = archive_url._FtpSessions()
    ours, theirs = socket.socketpair()
    late, late_peer = socket.socketpair()
    try:
        sessions.add(ours)
        sessions.add(ours)
        sessions.check()
        sessions.cut()
        # Shut down: the other end reads the end of the stream.
        assert theirs.recv(1) == b""
        with pytest.raises(OSError):
            sessions.check()
        with pytest.raises(OSError):
            sessions.add(late)
        assert late.fileno() == -1
    finally:
        for sock in (ours, theirs, late, late_peer):
            sock.close()


# -----------------------------------------------------------------------------
# SFTP and SCP
# -----------------------------------------------------------------------------


class _SFTPServer(asyncssh.SFTPServer):
    root = b"/"

    def __init__(self, chan):
        super().__init__(chan, chroot=_SFTPServer.root)


class _StalledSFTPServer(asyncssh.SFTPServer):
    """Logs the client in and then never answers a directory read or an open."""

    async def scandir(self, path):
        await asyncio.sleep(3600)
        yield asyncssh.SFTPName(b"never")

    async def open(self, path, pflags, attrs):
        await asyncio.sleep(3600)


class _AnyPassword(asyncssh.SSHServer):
    def begin_auth(self, username):
        return True

    def password_auth_supported(self):
        return True

    def validate_password(self, username, password):
        return True


async def _ssh_server(server_factory=_AnyPassword, **kwargs):
    server_key = asyncssh.generate_private_key("ssh-ed25519")
    server = await asyncssh.create_server(server_factory, "127.0.0.1", 0, server_host_keys=[server_key], **kwargs)
    return server, server.sockets[0].getsockname()[1], server_key


def test_sftp_connects_to_the_checked_address_and_pins_the_name(monkeypatch, tmp_path):
    """The socket goes to the checked address; the pin and its check stay on the name."""
    _loopback_passes(monkeypatch)
    # Nothing listens on 127.0.0.2: the next checked address is used.
    looked_up = _resolves_to(monkeypatch, "127.0.0.2", "127.0.0.1")
    (tmp_path / "config.boot").write_text(BACKUP)
    (tmp_path / "config.boot.big").write_bytes(b"x" * (LIMIT + 1))
    (tmp_path / "config.boot.full").write_bytes(b"x" * LIMIT)
    (tmp_path / "notes.txt").write_text("no backup")
    monkeypatch.setattr(_SFTPServer, "root", str(tmp_path).encode())
    asked: List[int] = []
    real_read = asyncssh.SFTPClientFile.read

    async def read(self, size=-1, offset=None):
        asked.append(size)
        return await real_read(self, size, offset)

    monkeypatch.setattr(asyncssh.SFTPClientFile, "read", read)

    async def scenario():
        other_key = asyncssh.generate_private_key("ssh-ed25519")
        server, port, server_key = await _ssh_server(sftp_factory=_SFTPServer)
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
    assert files[0]["size"] == LIMIT and str(files[0]["modified"]).endswith("+00:00")
    # Never more than one byte past the limit is asked of the server.
    assert asked == [LIMIT + 1] * 3
    # One lookup of the name per connection, by the check; asyncssh was handed the socket and made none.
    assert looked_up == ["backup.example"] * 5


def test_sftp_listing_stops_at_the_entry_limit(monkeypatch, tmp_path, caplog):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    for number in range(40):
        (tmp_path / f"config.boot.{number:02d}").write_text(BACKUP)
    monkeypatch.setattr(_SFTPServer, "root", str(tmp_path).encode())
    monkeypatch.setattr(archive_url, "_MAX_LISTING_ENTRIES", 5)
    caplog.set_level(logging.WARNING)

    async def scenario():
        server, port, _key = await _ssh_server(sftp_factory=_SFTPServer)
        try:
            return await archive_url.list_archive_files(
                f"sftp://vyos:pw@backup.example:{port}/", open_conn=_opener(_Conn(row=None)), instance_id="inst",
            )
        finally:
            server.close()
            await server.wait_closed()

    files = _run(scenario())
    # "." and ".." count as entries read, so at most five names and at least three.
    assert 3 <= len(files) <= 5
    assert "SFTP directory listing stopped at 5 entries" in [r.getMessage() for r in caplog.records]
    # The directory handle was closed before the connection was dropped: no task failed unseen.
    assert [r.getMessage() for r in caplog.records if r.name == "asyncio"] == []


def test_a_name_that_is_not_text_does_not_empty_the_sftp_listing(monkeypatch, tmp_path):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    (tmp_path / "config.boot").write_text(BACKUP)
    try:
        with open(os.path.join(os.fsencode(tmp_path), b"config.boot.\xfc"), "w") as other:
            other.write(BACKUP)
    except OSError:
        pytest.skip("this file system takes no name that is not UTF-8")
    monkeypatch.setattr(_SFTPServer, "root", str(tmp_path).encode())

    async def scenario():
        server, port, _key = await _ssh_server(sftp_factory=_SFTPServer)
        try:
            return await archive_url.list_archive_files(
                f"sftp://vyos:pw@backup.example:{port}/", open_conn=_opener(_Conn(row=None)), instance_id="inst",
            )
        finally:
            server.close()
            await server.wait_closed()

    assert [f["filename"] for f in _run(scenario())] == ["config.boot"]


@pytest.mark.parametrize("seconds, shown", [
    (None, None),
    (0, "1970-01-01T00:00:00+00:00"),
    (1795766400, "2026-11-27T08:00:00+00:00"),
    # SFTP 4 and later send 64 bits; asyncssh takes whichever version the server answers with.
    (10 ** 12, None),
    (2 ** 63, None),
    (2 ** 64 - 1, None),
])
def test_a_file_time_that_is_no_date_is_left_out_of_the_sftp_listing(seconds, shown):
    assert archive_url._unix_time(seconds) == shown


def test_a_backup_is_read_in_blocks_every_sftp_server_answers(monkeypatch, tmp_path):
    """Not in blocks of the size the server offers: a reply to one may be more than asyncssh takes."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    asked: List[int] = []
    real_read = asyncssh.SFTPServer.read

    def read(self, file_obj, offset, size):
        asked.append(size)
        return real_read(self, file_obj, offset, size)

    monkeypatch.setattr(asyncssh.SFTPServer, "read", read)
    size = 6 * 1024 * 1024
    (tmp_path / "config.boot").write_bytes(b"x" * size)
    monkeypatch.setattr(_SFTPServer, "root", str(tmp_path).encode())

    async def scenario():
        server, port, _key = await _ssh_server(sftp_factory=_SFTPServer)
        try:
            return await archive_url.fetch_archive_file_content(
                f"sftp://vyos:pw@backup.example:{port}/", "config.boot", max_bytes=size,
                open_conn=_opener(_Conn(row=None)), instance_id="inst",
            )
        finally:
            server.close()
            await server.wait_closed()

    assert len(_run(scenario())) == size
    # The server offers four megabytes (limits@openssh.com).
    assert max(asked) == 32 * 1024


# requirements.txt asks for a later one; an older environment would only show that asyncssh had no limit.
_limits_packets = pytest.mark.skipif(
    tuple(int(part) for part in asyncssh.__version__.split(".")[:2]) < (2, 25),
    reason="asyncssh limits the packets it takes since 2.25",
)


def _sftp_packet(kind: int, payload: bytes) -> bytes:
    body = bytes([kind]) + payload
    return len(body).to_bytes(4, "big") + body


class _HostileSFTP(asyncssh.SSHServerSession):
    """The SFTP subsystem of a server that announces a packet of 3.7 GB, or sends a reply that does not parse.

    ``mode``: "version" floods instead of its version, "reply" instead of its first reply; "unparsed" answers the
    first request with a handle that has bytes after it. ``served`` counts the requests answered that way and
    ``sent`` the bytes of the flood the client took.
    """

    def __init__(self, mode, served, sent):
        self.mode, self.served, self.sent = mode, served, sent
        self.received = b""
        self.packets = 0
        self.writable = asyncio.Event()
        self.writable.set()
        self.gone = False

    def connection_made(self, chan):
        self.chan = chan
        chan.set_encoding(None)

    def subsystem_requested(self, subsystem):
        return subsystem == "sftp"

    def session_started(self):
        if self.mode == "version":
            self.flood()

    def pause_writing(self):
        self.writable.clear()

    def resume_writing(self):
        self.writable.set()

    def connection_lost(self, exc):
        self.gone = True
        self.writable.set()

    def flood(self):
        self.served[0] += 1

        async def pump():
            # The length a packet announces; before 2.25 asyncssh waited for that many bytes.
            self.chan.write((0xDC000000).to_bytes(4, "big"))
            while not self.gone and self.sent[0] < 256 * 1024 * 1024:
                await self.writable.wait()
                if self.gone:
                    return
                self.chan.write(b"\0" * 65536)
                self.sent[0] += 65536
                await asyncio.sleep(0)

        self.pump = asyncio.ensure_future(pump())

    def data_received(self, data, datatype):
        self.received += data
        while len(self.received) >= 4:
            length = int.from_bytes(self.received[:4], "big")
            if len(self.received) < 4 + length:
                return
            request, self.received = self.received[4:4 + length], self.received[4 + length:]
            self.packets += 1
            if self.packets == 1:
                self.chan.write(_sftp_packet(2, (3).to_bytes(4, "big")))      # the version
            elif self.packets == 2 and self.mode == "reply":
                self.flood()
            elif self.packets == 2:
                self.served[0] += 1
                # A handle reply with bytes after the handle.
                self.chan.write(_sftp_packet(102, request[1:5] + (1).to_bytes(4, "big") + b"h" + b"more"))


@pytest.mark.parametrize("mode", [
    pytest.param("version", marks=_limits_packets), pytest.param("reply", marks=_limits_packets), "unparsed",
])
def test_an_sftp_server_cannot_fill_the_memory_or_fail_the_request_with_a_reply(monkeypatch, mode):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    served, sent = [0], [0]

    async def scenario():
        class Hostile(_AnyPassword):
            def session_requested(self):
                return _HostileSFTP(mode, served, sent)

        server, port, _key = await _ssh_server(Hostile)
        location = f"sftp://vyos:pw@backup.example:{port}/cfg/"
        kwargs = {"open_conn": _opener(_Conn(row=None)), "instance_id": "inst"}
        try:
            listed = await archive_url.list_archive_files(location, **kwargs)
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs)
            return listed, str(raised.value)
        finally:
            server.close()

    assert _run(scenario()) == ([], "SFTP file read failed")
    # Both calls got the hostile answer, and neither waited for the packet it announced.
    assert served[0] == 2
    assert sent[0] < 8 * 1024 * 1024


class _GenerousSFTPServer(asyncssh.SFTPServer):
    """Answers each read with thirty times what was asked for, and names its files in 8,000 characters."""

    async def scandir(self, path):
        for number in range(2000):
            yield asyncssh.SFTPName(b"config.boot." + str(number).encode() + b"a" * 8_000, attrs=asyncssh.SFTPAttrs())

    def open(self, path, pflags, attrs):
        return object()

    def read(self, file_obj, offset, size):
        return b"x" * (30 * size)

    def close(self, file_obj):
        return None


@pytest.mark.parametrize("read", ["listing", "file"])
def test_an_sftp_server_that_sends_more_than_it_is_asked_for_is_left_at_a_limit(monkeypatch, caplog, read):
    """Each packet is one asyncssh takes; together they would be 32 MB of names, or 30 MB for a file of one."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_MAX_SFTP_LISTING_BYTES", 2 * 1024 * 1024)
    monkeypatch.setattr(archive_url, "_SSH_OVERHEAD_BYTES", 1024 * 1024)
    caplog.set_level(logging.WARNING)
    taken = [0]
    received = archive_url._BoundedInput.data_received

    def counted(self, data):
        taken[0] += len(data)
        received(self, data)

    monkeypatch.setattr(archive_url._BoundedInput, "data_received", counted)

    async def scenario():
        server, port, _key = await _ssh_server(sftp_factory=_GenerousSFTPServer)
        location = f"sftp://vyos:pw@backup.example:{port}/cfg/"
        kwargs = {"open_conn": _opener(_Conn(row=None)), "instance_id": "inst"}
        try:
            if read == "listing":
                assert await archive_url.list_archive_files(location, **kwargs) == []
            else:
                with pytest.raises(archive_url.ArchiveError) as raised:
                    await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=1024 * 1024, **kwargs)
                assert str(raised.value) == "SFTP file read failed"
        finally:
            server.close()

    _run(scenario())
    assert "SFTP connection dropped: the server sent too much" in [r.getMessage() for r in caplog.records]
    # The limit of 2 or 3 MiB and at most the one read that passed it.
    assert 2 * 1024 * 1024 < taken[0] < 4 * 1024 * 1024


@_limits_packets
@pytest.mark.parametrize("phase, error", [
    ("before the key exchange", "SFTP connection failed"),
    ("after the login", "SFTP file read failed"),
])
def test_an_ssh_server_cannot_fill_the_memory_with_a_packet_it_never_ends(monkeypatch, phase, error):
    """The length of an SSH packet is the server's word, too, and comes before any login or host key."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    sent = [0]

    async def flood(transport):
        transport.write((0xDC000000).to_bytes(4, "big"))
        while not transport.is_closing() and sent[0] < 256 * 1024 * 1024:
            if transport.get_write_buffer_size() == 0:
                transport.write(b"\0" * 65536)
                sent[0] += 65536
            await asyncio.sleep(0)

    class Hostile(_AnyPassword):
        def connection_made(self, conn):
            self.transport = conn._transport

        def session_requested(self):
            # Under the encryption: with AES-GCM the length of a packet is sent as it is.
            self.flood = asyncio.ensure_future(flood(self.transport))
            return False

    async def greet(reader, writer):
        writer.write(b"SSH-2.0-backup\r\n")
        await flood(writer.transport)
        writer.close()

    async def scenario():
        if phase == "after the login":
            server, port, _key = await _ssh_server(Hostile, encryption_algs=["aes128-gcm@openssh.com"])
        else:
            server = await asyncio.start_server(greet, "127.0.0.1", 0)
            port = server.sockets[0].getsockname()[1]
        try:
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(
                    f"sftp://vyos:pw@backup.example:{port}/cfg/", "config.boot", max_bytes=LIMIT,
                    open_conn=_opener(_Conn(row=None)), instance_id="inst",
                )
            return str(raised.value)
        finally:
            server.close()

    # Refused at the announced length: not a timeout, and little was taken.
    assert _run(scenario()) == error
    assert 0 < sent[0] < 16 * 1024 * 1024


def test_a_server_without_sftp_lists_nothing_and_fetches_a_fixed_error(monkeypatch):
    """An SSH server with no SFTP subsystem refuses the channel: not an SFTPError, not an OSError."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        server, port, _key = await _ssh_server()
        location = f"scp://vyos:pw@backup.example:{port}/cfg/"
        kwargs = {"open_conn": _opener(_Conn(row=None)), "instance_id": "inst"}
        try:
            listed = await archive_url.list_archive_files(location, **kwargs)
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs)
            return listed, str(raised.value)
        finally:
            server.close()
            await server.wait_closed()

    assert _run(scenario()) == ([], "SFTP file read failed")


def test_a_server_that_stalls_after_login_is_left_at_the_deadline(monkeypatch):
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    monkeypatch.setattr(archive_url, "_FETCH_DEADLINE", 0.5)
    monkeypatch.setattr(archive_url, "_LISTING_DEADLINE", 0.5)

    async def scenario():
        server, port, _key = await _ssh_server(sftp_factory=_StalledSFTPServer)
        location = f"sftp://vyos:pw@backup.example:{port}/cfg/"
        kwargs = {"open_conn": _opener(_Conn(row=None)), "instance_id": "inst"}
        try:
            listed = await archive_url.list_archive_files(location, **kwargs)
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs)
            return listed, str(raised.value)
        finally:
            server.close()

    # _run would fail the test if either call waited for the server.
    assert _run(scenario()) == ([], "Archive file read timed out")


def test_an_unreachable_sftp_server_lists_nothing_and_fetches_a_fixed_error(monkeypatch):
    _resolves_to(monkeypatch, "10.0.0.9")

    async def refuse(addresses, port):
        assert addresses == ["10.0.0.9"]
        raise ConnectionRefusedError("refused 10.0.0.9")

    monkeypatch.setattr(archive_url, "_connected_socket", refuse)
    kwargs = {"open_conn": lambda: None, "instance_id": "inst"}
    assert _run(archive_url.list_archive_files("sftp://backup.example/cfg/", **kwargs)) == []
    with pytest.raises(archive_url.ArchiveError) as raised:
        _run(archive_url.fetch_archive_file_content(
            "sftp://backup.example/cfg/", "config.boot", max_bytes=LIMIT, **kwargs,
        ))
    assert str(raised.value) == "SFTP connection failed"
    assert raised.value.__cause__ is None and raised.value.__suppress_context__ is True


@pytest.mark.parametrize("failure, error", [
    (asyncssh.ConnectionLost("gone"), "SFTP connection failed"),
    (asyncssh.PermissionDenied("Permission denied for user vyos"), "SFTP connection failed"),
    (None, "SFTP connection timed out"),
])
def test_the_socket_is_closed_when_the_ssh_handshake_fails_or_times_out(monkeypatch, failure, error):
    _resolves_to(monkeypatch, "10.0.0.9")
    monkeypatch.setattr(archive_url, "_CONNECTION_TIMEOUT", 0.2)
    left, right = socket.socketpair()
    seen = {}

    async def connected(addresses, port):
        return left

    async def handshake(**kwargs):
        seen.update(kwargs)
        if failure is None:
            await asyncio.sleep(3600)
            return None
        raise failure

    monkeypatch.setattr(archive_url, "_connected_socket", connected)
    monkeypatch.setattr(archive_url, "connect_ssh", handshake)
    kwargs = {"open_conn": lambda: None, "instance_id": "inst"}
    try:
        with pytest.raises(archive_url.ArchiveError) as raised:
            _run(archive_url.fetch_archive_file_content(
                "sftp://backup.example/cfg/", "config.boot", max_bytes=LIMIT, **kwargs,
            ))
        assert str(raised.value) == error
        assert left.fileno() == -1
        assert seen["tunnel"].sock is left and seen["host"] == "backup.example" and seen["username"] == "vyos"
        assert seen["compression_algs"] == ["none"]
    finally:
        right.close()


def test_a_server_that_only_speaks_compressed_ssh_is_refused(monkeypatch):
    """What a server sends is counted as it comes, packed: no compression is agreed to, or the count would say little."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")

    async def scenario():
        server, port, _key = await _ssh_server(sftp_factory=_GenerousSFTPServer, compression_algs=["zlib@openssh.com"])
        location = f"sftp://vyos:pw@backup.example:{port}/"
        kwargs = {"open_conn": _opener(_Conn(row=None)), "instance_id": "inst"}
        try:
            listed = await archive_url.list_archive_files(location, **kwargs)
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs)
            return listed, str(raised.value)
        finally:
            server.close()
            await server.wait_closed()

    assert _run(scenario()) == ([], "SFTP connection failed")


@pytest.mark.parametrize("failing", ["version line", "algorithm names", "user name"])
def test_a_connect_that_fails_on_text_is_a_failed_connection(monkeypatch, caplog, failing):
    """asyncssh raises a plain ValueError for text it cannot decode or prepare, not an error of its own."""
    _loopback_passes(monkeypatch)
    _resolves_to(monkeypatch, "127.0.0.1")
    caplog.set_level(logging.WARNING)
    # A KEXINIT: the cookie, then a first name list of one byte that is not ASCII.
    kexinit = b"\x14" + b"c" * 16 + (1).to_bytes(4, "big") + b"\xe9" + (0).to_bytes(4, "big") * 9 + b"\0" * 5
    padding = 8 - (len(kexinit) + 5) % 8 + 8
    packet = (len(kexinit) + padding + 1).to_bytes(4, "big") + bytes([padding]) + kexinit + b"\0" * padding
    greeting = b"SSH-2.0-Sauvegarde\xe9\r\n" if failing == "version line" else b"SSH-2.0-backup\r\n" + packet

    async def greet(reader, writer):
        writer.write(greeting)
        await reader.read()
        writer.close()

    async def scenario():
        if failing == "user name":
            server, port, _key = await _ssh_server(sftp_factory=_SFTPServer)
        else:
            server = await asyncio.start_server(greet, "127.0.0.1", 0)
            port = server.sockets[0].getsockname()[1]
        user = "\u0221" if failing == "user name" else "vyos"
        location = f"sftp://{user}:pw@backup.example:{port}/"
        kwargs = {"open_conn": _opener(_Conn(row=None)), "instance_id": "inst"}
        try:
            assert await archive_url.list_archive_files(location, **kwargs) == []
            with pytest.raises(archive_url.ArchiveError) as raised:
                await archive_url.fetch_archive_file_content(location, "config.boot", max_bytes=LIMIT, **kwargs)
            return str(raised.value)
        finally:
            server.close()

    assert _run(scenario()) == "SFTP connection failed"
    failures = [r.getMessage() for r in caplog.records if r.name == "utils.archive_url"]
    expected = "SASLPrepError" if failing == "user name" else "UnicodeDecodeError"
    assert failures == [f"SFTP connection failed: {expected}"] * 2


def test_the_checked_addresses_are_tried_in_turn(monkeypatch):
    """A refused address, one that never answers and one of a family the host lacks all leave room for the next."""
    monkeypatch.setattr(archive_url, "_ADDRESS_TIMEOUT", 0.2)
    real_socket = socket.socket

    def no_ipv6(family, *args, **kwargs):
        if family == socket.AF_INET6:
            raise OSError(97, "Address family not supported by protocol")
        return real_socket(family, *args, **kwargs)

    async def scenario():
        loop = asyncio.get_running_loop()
        real_connect = loop.sock_connect

        async def sock_connect(sock, address):
            if address[0] == "127.0.0.3":
                await asyncio.sleep(3600)
            return await real_connect(sock, address)

        monkeypatch.setattr(loop, "sock_connect", sock_connect)
        monkeypatch.setattr(archive_url.socket, "socket", no_ipv6)
        server = await asyncio.start_server(lambda reader, writer: writer.close(), "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]
        try:
            # 127.0.0.2 refuses: the server listens on 127.0.0.1 only.
            sock = await archive_url._connected_socket(["2001:db8::1", "127.0.0.2", "127.0.0.3", "127.0.0.1"], port)
            peer = sock.getpeername()
            sock.close()
            with pytest.raises(OSError):
                await archive_url._connected_socket(["2001:db8::1", "127.0.0.2", "127.0.0.3"], port)
            return peer, port
        finally:
            server.close()

    peer, port = _run(scenario())
    assert peer == ("127.0.0.1", port)


def test_a_checked_ipv6_address_is_connected_to():
    async def scenario():
        try:
            server = await asyncio.start_server(lambda reader, writer: writer.close(), "::1", 0)
        except OSError:
            pytest.skip("no IPv6 loopback on this host")
        port = server.sockets[0].getsockname()[1]
        try:
            sock = await archive_url._connected_socket(["::1"], port)
            family, peer = sock.family, sock.getpeername()[:2]
            sock.close()
            return family, peer, port
        finally:
            server.close()

    family, peer, port = _run(scenario())
    assert family == socket.AF_INET6 and peer == ("::1", port)


# -----------------------------------------------------------------------------
# The routes
# -----------------------------------------------------------------------------

HTTP_LOCATION = "http://backup.lab/cfg/"
UNPARSED_LOCATION = "sftp://vyos:Sup3r/secret@backup.lab/cfg/"
SECRET_LOCATION = "sftp://vyos:Sup3rSecret@backup.lab/cfg/"
RUNNING = {
    "system": {"config-management": {"commit-archive": {"location": [HTTP_LOCATION, UNPARSED_LOCATION, SECRET_LOCATION]}}},
}


class _RefusingLoad(SystemService):
    """A VyOS 1.4 that cannot reach the archive: its error quotes the URL it was told to load."""

    def __init__(self, config):
        super().__init__(version="1.4", config=config)
        self.loaded: List[str] = []

    def load_config_file(self, url):
        self.loaded.append(url)
        error = f'Unable to download "{url}": [Errno 111] Connection refused\nNo such config file at \'{url}\''
        return type("Response", (), {"status": 400, "result": None, "error": error})()


@pytest.fixture
def service():
    return _RefusingLoad(RUNNING)


@pytest.fixture
def client(monkeypatch, service):
    test_client = system_client(monkeypatch, service)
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


def test_a_location_that_does_not_parse_is_a_400_that_does_not_quote_the_password(client, caplog):
    caplog.set_level(logging.DEBUG)
    params = {"archive_location": UNPARSED_LOCATION, "filename": "config.boot"}

    responses = [
        client.get("/vyos/system/config/archive-files", params={"archive_location": UNPARSED_LOCATION}),
        client.get("/vyos/system/config/archive-diff", params=params),
        client.post("/vyos/system/config/restore", json=params),
    ]

    for response in responses:
        assert response.status_code == 400, response.text
        assert response.json()["detail"] == "Archive location is not a valid URL"
    # The test client logs the request it sent, with the location in its query; the application logs nothing of it.
    assert [r.getMessage() for r in caplog.records if r.name != "httpx" and "Sup3r" in r.getMessage()] == []


def test_a_failed_restore_does_not_show_the_url_the_router_quotes(client, service):
    response = client.post(
        "/vyos/system/config/restore", json={"archive_location": SECRET_LOCATION, "filename": "config.boot"},
    )

    assert response.status_code == 200, response.text
    # The router was told the real URL, and quoted it back twice.
    assert service.loaded == ["sftp://vyos:Sup3rSecret@backup.lab/cfg/config.boot"]
    assert response.json() == {
        "success": False, "data": None, "error": system_router.RESTORE_ERROR_WITHHELD,
    }


LOCATION = "http://arch:Su%per!1@archive.example/cfg/../cfg/"
LOAD_URL = f"{LOCATION}config.boot"
SHOWN = [
    "[Errno 111] Connection refused",
    "HTTPConnectionPool(host='archive.example', port=80): Max retries exceeded with url: /cfg/config.boot",
    "Set failed\n\n  Invalid value for interface eth9",
]
HIDDEN = [
    # As given, as VyOS 1.4 quotes it.
    f'Unable to download "{LOAD_URL}": [Errno 111] Connection refused',
    # As requests reports the URL it asked for in the end: after a redirect, normalized, the login percent-encoded.
    "404 Client Error: Not Found for url: http://arch:Su%25per%211@archive.example/gone/config.boot",
    "404 Client Error: Not Found for url: http://arch:Su%per!1@archive.example/cfg/config.boot",
    # Cut where pyvyos cuts a reply that is not JSON.
    "404 Client Error: Not Found for url: http://arch:Su%25pe",
    "404 Client Error: Not Found for url: http://ar",
    # The password in any spelling, with no URL around it.
    "login failed for arch with Su%per!1",
    "login failed for arch with Su%25per%211",
    "login failed for arch with Su%25per!1",
]
TOKEN_LOCATION = "http://tok123@archive.example/cfg/"
NO_LOGIN = ["tftp://archive.example/cfg/", "https://archive.example/cfg", "sftp://[2001:db8::7]:2222/cfg/"]
# The masking takes the login up to the last "@". A login that holds more than a plain one does is ended
# elsewhere, or spelled otherwise, by the router's readers of a URL.
OTHER_LOGINS = [
    "http://arch:12\\S3cret@files.example/cfg/",
    "http://tok\\S3cret@files.example/cfg/",
    "http://arch:pw\\x@files.example/cfg/",
    "http://arch:S3c^ret@files.example/cfg/",
    "http://arch:S3c ret@files.example/cfg/",
    "http://arch:S\u00e9cret@files.example/cfg/",
    "http://[arch]:S3cret@files.example/cfg/",
    "http://tok/en99@files.example/cfg/",
    "http://arch:12/S!p3^r@files.example/cfg/",
    "http://arch:12/en%2D99@files.example/cfg/",
    "http://arch:12/a/../S3cret@files.example/cfg/",
    "http://tok/S3c?ret@files.example/cfg/",
    "http://tok#S3cret@files.example/cfg/",
    "http://arch:p@ss/word@files.example/cfg/",
    "http://arch:pw77@archive.example/a@b/",
]


@pytest.mark.parametrize("error", SHOWN)
@pytest.mark.parametrize("location", [LOCATION, TOKEN_LOCATION, *NO_LOGIN])
def test_a_load_error_that_names_no_url_is_shown(error, location):
    assert system_router._load_error(error, location) == error


@pytest.mark.parametrize("error", HIDDEN)
def test_a_load_error_that_names_a_url_or_holds_the_password_is_withheld(error):
    assert system_router._load_error(error, LOCATION) == system_router.RESTORE_ERROR_WITHHELD


@pytest.mark.parametrize("login", [
    "arch:pw77", "tok123", "arch:", ":pw77", "a.b-c_d~e:p!$&'()*+,;=%41:x", "arch:pw:77",
])
def test_a_plain_login_is_judged_by_its_secret(login):
    location = f"sftp://{login}@archive.example/cfg/"
    user, colon, password = login.partition(":")
    secret = password if colon else user

    assert system_router._load_error("[Errno 111] Connection refused", location) == "[Errno 111] Connection refused"
    if secret:
        assert system_router._load_error(f"denied: {secret}", location) == system_router.RESTORE_ERROR_WITHHELD


def test_a_token_as_the_user_name_alone_is_the_secret_and_a_user_name_beside_a_password_is_not():
    refused = "530 User tok123 cannot log in"
    assert system_router._load_error(refused, TOKEN_LOCATION) == system_router.RESTORE_ERROR_WITHHELD
    assert system_router._load_error("530 User arch cannot log in", LOCATION) == "530 User arch cannot log in"


@pytest.mark.parametrize("location", NO_LOGIN)
def test_a_location_without_a_login_has_nothing_to_withhold(location):
    error = f'Unable to download "{location}config.boot": [Errno 111] Connection refused'
    assert system_router._load_error(error, location) == error


@pytest.mark.parametrize("location", OTHER_LOGINS)
@pytest.mark.parametrize("error", [
    *SHOWN,
    # What requests on the router reports for such locations: part of the secret as the path, the host or the port.
    "HTTPConnectionPool(host='tok', port=80): Max retries exceeded with url: /en99@files.example/cfg/config.boot",
    "HTTPConnectionPool(host='arch', port=12): Max retries exceeded with url: /S!p3%5Er@files.example/cfg/config.boot",
    "Max retries exceeded with url: /en-99@files.example/cfg/config.boot",
    "Max retries exceeded with url: /S3cret@files.example/cfg/config.boot",
    "Max retries exceeded with url: /S3c/config.boot",
    "Unable to connect to port 12 on arch",
    # urllib3 also ends the host part at a backslash.
    "HTTPConnectionPool(host='arch', port=12): Max retries exceeded with url: /%5CS3cret@files.example/cfg/config.boot",
    "Failed to parse: 'arch:pw' is not a valid host or port",
])
def test_every_error_is_withheld_where_the_login_is_not_a_plain_one(location, error):
    assert system_router._load_error(error, location) == system_router.RESTORE_ERROR_WITHHELD


def test_the_restore_decides_by_the_location_not_by_the_url_the_router_loads(client, service, monkeypatch):
    """The load URL of a location cut at "?" has no "@" left."""
    location = "http://tok/S3c?ret@files.example/cfg/"
    refusal = SimpleNamespace(status=400, result=None, error="Max retries exceeded with url: /S3c/config.boot")
    monkeypatch.setattr(service, "config", {"system": {"config-management": {"commit-archive": {"location": [location]}}}})
    monkeypatch.setattr(service, "load_config_file", lambda url: refusal)

    response = client.post("/vyos/system/config/restore", json={"archive_location": location, "filename": "config.boot"})

    assert response.status_code == 200, response.text
    assert response.json()["error"] == system_router.RESTORE_ERROR_WITHHELD
