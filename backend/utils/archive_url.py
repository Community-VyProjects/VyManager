"""
Archive URL utilities for config restore from remote archive locations.

Handles:
  - Listing backup files at archive locations (SFTP, FTP, HTTP/S)
  - Fetching individual backup file content (SFTP, FTP, HTTP/S)
  - Transforming archive (save) URLs to load URLs (protocol-specific)

Every connection made here goes to an address that passed the archive address
rule (``_address_allowed``): the host is resolved once, off the event loop,
every answer is checked, and the connection is opened to a checked address,
never to the name. A name that answers differently on a second lookup cannot
move the connection.
"""

import asyncio
import contextlib
import ftplib
import ipaddress
import logging
import re
import socket
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, AsyncGenerator, Awaitable, Callable, Dict, List, Optional, Tuple, TypeVar, Union, cast
from urllib.parse import urlsplit, urlunsplit

import asyncssh
import httpx
from utils.ssh import connect as connect_ssh

logger = logging.getLogger(__name__)

# Only allow filenames matching VyOS backup pattern
_FILENAME_RE = re.compile(r"config\.boot[\w.\-]*", re.ASCII)

_CONTROL_CHARACTER = re.compile(r"[\x00-\x1f\x7f]")

# One network operation: a lookup, an SSH handshake, an FTP or HTTP read.
_CONNECTION_TIMEOUT = 10
# One TCP connect, so that an address that drops packets leaves time for the next one.
_ADDRESS_TIMEOUT = 4
# A whole listing and a whole file read, however slowly the server answers.
_LISTING_DEADLINE = 30
_FETCH_DEADLINE = 120

# A directory index page or an FTP listing far above this is not that of a backup folder.
_MAX_LISTING_BYTES = 4 * 1024 * 1024
# Directory entries, or links to backups on an index page, read before the listing stops.
_MAX_LISTING_ENTRIES = 10_000
# Lines of one FTP reply (a greeting may be a banner); ftplib limits the length of a line itself.
_MAX_FTP_REPLY_LINES = 200
# The part of a file asked for in one SFTP request: the size every SFTP server answers in full.
# Left to asyncssh it is what the server offers, which may be more than asyncssh takes in one packet.
_SFTP_READ_BLOCK_BYTES = 32 * 1024
# Everything a server may send over SSH, whatever it is asked for: for a listing (ten thousand
# names take about 3 MB), and for a file twice its limit and this much more.
_MAX_SFTP_LISTING_BYTES = 16 * 1024 * 1024
_SSH_OVERHEAD_BYTES = 4 * 1024 * 1024

# 0.0.0.0/8 is "this host on this network"; Linux connects 0.0.0.0 to itself.
_THIS_NETWORK = ipaddress.ip_network("0.0.0.0/8")
# The well-known NAT64 prefix: the last 32 bits are the IPv4 address reached.
_NAT64 = ipaddress.ip_network("64:ff9b::/96")
# Metadata services of cloud providers that are not on a link-local address.
_METADATA_SERVICES = tuple(ipaddress.ip_network(network) for network in (
    "168.63.129.16/32",    # Azure
    "100.100.100.200/32",  # Alibaba Cloud
    "192.0.0.192/32",      # Oracle Cloud
    "fd00:ec2::254/128",   # AWS over IPv6
    "fd20:ce::254/128",    # Google Cloud over IPv6
    "fd00:c1::a9fe:a9fe/128",  # Oracle Cloud over IPv6
))

_IPAddress = Union[ipaddress.IPv4Address, ipaddress.IPv6Address]
_T = TypeVar("_T")


class ArchiveError(ValueError):
    """A failed archive read. Its text is fixed: it never holds a part of the location or of a reply."""


class ArchiveAddressRefused(ArchiveError):
    """The archive host is, or resolves to, an address VyManager does not connect to."""


class ArchiveFileTooLarge(ArchiveError):
    """The backup is larger than the caller's limit; the transfer was stopped."""


@dataclass(frozen=True)
class _Location:
    """An archive location in its parts. ``path`` ends with a slash; ``host`` is ``hostname`` as a URL writes it."""

    scheme: str
    hostname: str
    port: Optional[int]
    username: Optional[str]
    password: Optional[str]
    path: str
    query: str

    @property
    def host(self) -> str:
        return f"[{self.hostname}]" if ":" in self.hostname else self.hostname


def _location(archive_url: str) -> _Location:
    """
    Parse an archive location.

    The parse error of the standard library quotes the text it could not
    read, which is a part of the password when the password holds ``/``,
    ``?`` or ``#``; it is replaced by a fixed text. The user name and the
    password are taken as written, without percent-decoding, as the router
    does when it writes the archive (``vyos.remote``).

    A control character is refused: ``urlsplit`` drops tabs and line breaks
    without a word, and what is left is another location than the one written.
    """
    if _CONTROL_CHARACTER.search(archive_url):
        raise ArchiveError("Archive location is not a valid URL")
    try:
        parsed = urlsplit(archive_url)
        path = parsed.path if parsed.path.endswith("/") else parsed.path + "/"
        return _Location(
            scheme=(parsed.scheme or "").lower(),
            hostname=parsed.hostname or "",
            port=parsed.port,
            username=parsed.username,
            password=parsed.password,
            path=path,
            query=parsed.query,
        )
    except ValueError:
        raise ArchiveError("Archive location is not a valid URL") from None


def validate_filename(filename: str) -> bool:
    """Validate filename against allowlist to prevent path traversal."""
    return bool(_FILENAME_RE.fullmatch(filename))


# =============================================================================
# The address rule
# =============================================================================


def _is_local_address(ip: _IPAddress) -> bool:
    """Addresses that name the VyManager host, its own link or a metadata service, never an archive server."""
    if ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_multicast or ip.is_reserved:
        return True
    if isinstance(ip, ipaddress.IPv4Address) and ip in _THIS_NETWORK:
        return True
    return any(ip.version == network.version and ip in network for network in _METADATA_SERVICES)


def _is_public_address(ip: _IPAddress) -> bool:
    if ip.is_private or not ip.is_global:
        return False
    return not (isinstance(ip, ipaddress.IPv6Address) and ip.is_site_local)


def _carried_ipv4(ip: _IPAddress) -> Optional[ipaddress.IPv4Address]:
    """The IPv4 address a 6to4 or NAT64 address reaches, if it is one."""
    if not isinstance(ip, ipaddress.IPv6Address):
        return None
    if ip.sixtofour is not None:
        return ip.sixtofour
    if ip in _NAT64:
        return ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
    return None


def _address_allowed(ip: _IPAddress, *, private_allowed: bool) -> bool:
    """
    The address rule of the archive routes.

    No protocol connects to a local address (loopback, link-local, a cloud
    metadata service, unspecified, multicast, reserved). HTTP and HTTPS also
    refuse every address that is not public, because any internal web
    service answers a GET. SFTP and FTP may use private addresses: a commit
    archive normally sits on a backup server in the LAN.

    A 6to4 or NAT64 address is judged by the IPv4 address it carries.
    """
    carried = _carried_ipv4(ip)
    if carried is not None:
        return _address_allowed(carried, private_allowed=private_allowed)
    if _is_local_address(ip):
        return False
    return private_allowed or _is_public_address(ip)


async def _archive_addresses(hostname: str, port: int, *, private_allowed: bool) -> List[str]:
    """
    Resolve the archive host once and return the addresses to connect to.

    The caller connects to one of the returned addresses, never to the name:
    a second lookup could answer with a different address than the one checked
    here. Every address the name resolves to must pass the rule. An
    IPv4-mapped IPv6 address is checked and returned as its IPv4 address.
    """
    if not hostname:
        raise ArchiveError("Missing hostname in archive location")
    loop = asyncio.get_running_loop()
    try:
        infos = await asyncio.wait_for(
            loop.getaddrinfo(hostname, port, type=socket.SOCK_STREAM),
            timeout=_CONNECTION_TIMEOUT,
        )
    except (OSError, UnicodeError, asyncio.TimeoutError):
        raise ArchiveError("Cannot resolve the archive host") from None

    refused = (
        "Archive location must not point to a local address" if private_allowed
        else "Archive HTTP URL must not point to a private address"
    )
    addresses: List[str] = []
    for _family, _type, _proto, _canon, sockaddr in infos:
        ip: _IPAddress = ipaddress.ip_address(sockaddr[0])
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        if not _address_allowed(ip, private_allowed=private_allowed):
            raise ArchiveAddressRefused(refused)
        if str(ip) not in addresses:
            addresses.append(str(ip))
    if not addresses:
        raise ArchiveError("Cannot resolve the archive host")
    return addresses


async def _connected_socket(addresses: List[str], port: int) -> socket.socket:
    """A TCP socket connected to the first of the checked addresses that answers."""
    loop = asyncio.get_running_loop()
    failure: Optional[BaseException] = None
    for address in addresses:
        sock: Optional[socket.socket] = None
        try:
            sock = socket.socket(socket.AF_INET6 if ":" in address else socket.AF_INET, socket.SOCK_STREAM)
            sock.setblocking(False)
            await asyncio.wait_for(loop.sock_connect(sock, (address, port)), timeout=_ADDRESS_TIMEOUT)
        except (OSError, asyncio.TimeoutError) as exc:
            # Unreachable, refused, timed out, or a family this host does not have.
            if sock is not None:
                sock.close()
            failure = exc
            continue
        except BaseException:
            if sock is not None:
                sock.close()
            raise
        return sock
    raise OSError("no archive address answered") from failure


# =============================================================================
# Listing
# =============================================================================


async def list_archive_files(
    archive_url: str, *, open_conn=None, instance_id: Optional[str] = None,
) -> List[Dict[str, Optional[str | int]]]:
    """
    List config backup files at the given archive location.

    Returns list of {"filename": str, "modified": str|None, "size": int|None}
    sorted by filename descending (newest first, since filenames contain timestamps).
    A server that cannot be reached or read lists nothing. Raises ArchiveError
    for a location that is not a URL and ArchiveAddressRefused when it names
    an address the archive routes do not connect to.
    """
    location = _location(archive_url)
    if location.scheme in ("scp", "sftp"):
        listing = _list_sftp(location, open_conn=open_conn, instance_id=instance_id)
    elif location.scheme == "ftp":
        listing = _list_ftp(location)
    elif location.scheme in ("http", "https"):
        listing = _list_http(location)
    else:
        return []  # TFTP has no directory listing; git+https is not a folder of backups
    try:
        files = await asyncio.wait_for(listing, timeout=_LISTING_DEADLINE)
    except asyncio.TimeoutError:
        logger.warning("Archive listing timed out")
        return []
    # An index page may link a backup twice.
    by_name = {str(entry["filename"]): entry for entry in reversed(files)}
    return [by_name[name] for name in sorted(by_name, reverse=True)]


class _BoundedInput(asyncio.Protocol):
    """
    Passes an SSH connection what its socket receives, and drops the socket past ``most`` bytes.

    asyncssh limits a packet, not their number or their use: a server may
    answer a read of 32 KiB with 4 MiB, name files in megabytes, or send
    packets that carry nothing. Counted here, none of it goes on. The count
    is what asyncssh handles only because ``_connect_sftp`` agrees to no
    compression.
    """

    def __init__(self, conn: Any, most: int) -> None:
        self.conn = conn
        self._left = most
        self._transport: Optional[asyncio.Transport] = None

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self._transport = cast(asyncio.Transport, transport)
        self.conn.connection_made(transport)

    def data_received(self, data: bytes) -> None:
        if self._left < 0:
            return
        self._left -= len(data)
        if self._left >= 0:
            self.conn.data_received(data)
            return
        logger.warning("SFTP connection dropped: the server sent too much")
        if self._transport is not None:
            self._transport.abort()

    def eof_received(self) -> Optional[bool]:
        return self.conn.eof_received()

    def connection_lost(self, exc: Optional[Exception]) -> None:
        self.conn.connection_lost(exc)

    def pause_writing(self) -> None:
        self.conn.pause_writing()

    def resume_writing(self) -> None:
        self.conn.resume_writing()


class _CheckedConnector:
    """
    What asyncssh opens the connection with (its ``tunnel``): the socket connected to the checked address.

    With ``sock=`` nothing would stand between the socket and asyncssh to
    count what the server sends. The host and the port asyncssh asks for are
    not used.
    """

    def __init__(self, sock: socket.socket, most: int) -> None:
        self.sock = sock
        self._most = most

    async def create_connection(
        self, session_factory: Callable[[], Any], remote_host: str, remote_port: int,
    ) -> Tuple[asyncio.BaseTransport, Any]:
        transport, bounded = await asyncio.get_running_loop().create_connection(
            lambda: _BoundedInput(session_factory(), self._most), sock=self.sock,
        )
        return transport, bounded.conn


async def _connect_sftp(
    location: _Location, *, most: int, open_conn=None, instance_id: Optional[str] = None,
) -> asyncssh.SSHClientConnection:
    """
    Open the pinned SSH connection of an scp:// or sftp:// archive.

    The TCP connection goes to an address that passed the archive address
    rule; the host key pin stays keyed on the name in the location. The
    server is dropped once it has sent more than ``most`` bytes. Raises
    ArchiveAddressRefused for a refused address and ArchiveError when the
    server cannot be reached.
    """
    if open_conn is None or instance_id is None:
        raise RuntimeError("SFTP archive connections require an active instance")
    port = location.port or 22
    # No compression: _BoundedInput counts what arrives, and a few packed megabytes unpack to gigabytes.
    connect_kwargs: Dict[str, Any] = {"compression_algs": ["none"]}
    if location.password:
        connect_kwargs["password"] = location.password

    try:
        addresses = await _archive_addresses(location.hostname, port, private_allowed=True)
    except ArchiveAddressRefused:
        raise
    except ArchiveError:
        logger.warning("SFTP archive host did not resolve")
        raise
    try:
        sock = await _connected_socket(addresses, port)
    except OSError as exc:
        logger.warning("SFTP connection failed: %s", type(exc.__cause__ or exc).__name__)
        raise ArchiveError("SFTP connection failed") from None
    try:
        return await asyncio.wait_for(
            connect_ssh(
                open_conn=open_conn,
                instance_id=instance_id,
                host=location.hostname,
                port=port,
                username=location.username or "vyos",
                tunnel=_CheckedConnector(sock, most),
                **connect_kwargs,
            ),
            timeout=_CONNECTION_TIMEOUT,
        )
    except BaseException as exc:
        sock.close()
        if isinstance(exc, asyncio.TimeoutError):
            logger.warning("SFTP connection timed out")
            raise ArchiveError("SFTP connection timed out") from None
        if isinstance(exc, (OSError, asyncssh.Error, ValueError)):
            # ValueError: a version line or an algorithm name that is not ASCII, a user name SSH has no form for.
            logger.warning("SFTP connection failed: %s", type(exc).__name__)
            raise ArchiveError("SFTP connection failed") from None
        raise


async def _over_sftp(
    location: _Location, work: Callable[[asyncssh.SFTPClient], Awaitable[_T]],
    *, most: int, open_conn=None, instance_id: Optional[str] = None,
) -> _T:
    """
    Run ``work`` on an SFTP session of the archive server, which may send ``most`` bytes in all.

    One packet is limited by asyncssh (2.25 and later): 256 KiB for SSH and
    4 MiB for SFTP, from the first byte on.

    Paths and names are bytes (``path_encoding=None``): a name that is not
    text does not fail a listing.

    The connection is dropped afterwards, not closed in turn: a polite close
    waits for the server, and a server that stopped answering would hold the
    request past its deadline. For the same reason the work runs as its own
    task: when the caller's deadline cancels the wait, dropping the
    connection ends whatever the work waits for, its own clean-up included
    (asyncssh closes a directory handle with one more request).
    """
    conn = await _connect_sftp(location, most=most, open_conn=open_conn, instance_id=instance_id)

    async def session() -> _T:
        return await work(await conn.start_sftp_client(path_encoding=None))

    task = asyncio.ensure_future(session())
    # Its failure after the connection was dropped is expected and nobody waits for it.
    task.add_done_callback(lambda done: done.cancelled() or done.exception())
    try:
        return await asyncio.shield(task)
    finally:
        conn.abort()


def _unix_time(seconds: Optional[int]) -> Optional[str]:
    """A file time of an SFTP listing as ISO 8601; None for one that is no date (the server sends any number)."""
    if seconds is None:
        return None
    try:
        return datetime.fromtimestamp(seconds, tz=timezone.utc).isoformat()
    except (ValueError, OverflowError, OSError):
        return None


# What an SFTP session fails with: the server's refusal, a lost connection, a reply that does not parse (ValueError).
_SFTP_FAILURES = (asyncssh.Error, OSError, ValueError)


async def _list_sftp(
    location: _Location, *, open_conn=None, instance_id: Optional[str] = None,
) -> List[Dict]:
    """List files via SFTP (works for both scp:// and sftp:// archive URLs)."""

    async def read(sftp: asyncssh.SFTPClient) -> List[Dict]:
        files = []
        seen = 0
        # Closed here, while the connection is up: left open, its clean-up would run after the drop.
        listing = cast(AsyncGenerator[asyncssh.SFTPName, None], sftp.scandir(location.path.encode("utf-8")))
        async with contextlib.aclosing(listing) as entries:
            async for entry in entries:
                seen += 1
                if seen > _MAX_LISTING_ENTRIES:
                    logger.warning("SFTP directory listing stopped at %d entries", _MAX_LISTING_ENTRIES)
                    break
                raw = entry.filename
                name = raw.decode("ascii", errors="replace") if isinstance(raw, bytes) else raw
                if not validate_filename(name):
                    continue
                attrs = entry.attrs
                files.append({"filename": name, "modified": _unix_time(attrs.mtime), "size": attrs.size})
        return files

    try:
        return await _over_sftp(
            location, read, most=_MAX_SFTP_LISTING_BYTES, open_conn=open_conn, instance_id=instance_id,
        )
    except ArchiveAddressRefused:
        raise
    except ArchiveError:
        return []  # _connect_sftp logged why
    except _SFTP_FAILURES as exc:
        logger.warning("SFTP directory listing failed: %s", type(exc).__name__)
        return []


class _FtpSessions:
    """The sockets of one blocking FTP call, so that the waiting side can cut them."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._sockets: List[socket.socket] = []
        self._cut = False

    def check(self) -> None:
        with self._lock:
            if self._cut:
                raise OSError("the archive read was abandoned")

    def add(self, sock: socket.socket) -> None:
        """Register a control or data connection; refused once the call was abandoned."""
        with self._lock:
            if self._cut:
                sock.close()
                raise OSError("the archive read was abandoned")
            if sock not in self._sockets:
                self._sockets.append(sock)

    def cut(self) -> None:
        """End every read the thread is blocked in, and refuse it new connections."""
        with self._lock:
            self._cut = True
            for sock in self._sockets:
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    # The thread closed it first.
                    continue


class _ArchiveFTP(ftplib.FTP):
    """
    ftplib.FTP for a server that may be slow or hostile.

    Every connection it opens, the data connections too, is registered with
    the call's ``_FtpSessions``. A reply is limited in its lines. Replies and
    listings are read as Latin-1, which decodes any bytes: a name that is not
    ASCII is then simply not a backup's name. Commands are still sent as
    UTF-8, as ftplib sends them by default and the router does.
    """

    def __init__(self, sessions: _FtpSessions) -> None:
        super().__init__(encoding="latin-1")
        self._sessions = sessions

    def ntransfercmd(self, cmd, rest=None):
        conn, size = super().ntransfercmd(cmd, rest)
        self._sessions.add(conn)
        return conn, size

    def putline(self, line):
        # ftplib has one encoding for both directions.
        self.encoding = "utf-8"
        try:
            super().putline(line)
        finally:
            self.encoding = "latin-1"

    def getline(self):
        # Before every read of the control connection, the greeting's included: the socket
        # can be cut from here on, and a read gets the usual time, not the TCP connect's.
        if self.sock is not None:
            self._sessions.add(self.sock)
            self.sock.settimeout(_CONNECTION_TIMEOUT)
        return super().getline()

    def getmultiline(self):
        line = self.getline()
        if line[3:4] == "-":
            code = line[:3]
            for _ in range(_MAX_FTP_REPLY_LINES):
                following = self.getline()
                line = line + ("\n" + following)
                if following[:3] == code and following[3:4] != "-":
                    break
            else:
                raise ftplib.error_proto("reply too long")
        return line


async def _in_ftp_thread(work: Callable[[_FtpSessions], _T]) -> _T:
    """
    Run blocking FTP work in a thread.

    ftplib has a timeout per socket operation only. When the caller's
    deadline ends the wait, the thread's connections are cut, so it does not
    stay with a server that answers a byte at a time.
    """
    sessions = _FtpSessions()
    try:
        return await asyncio.get_running_loop().run_in_executor(None, work, sessions)
    except asyncio.CancelledError:
        sessions.cut()
        raise


# What an FTP session fails with. ftplib takes numbers out of replies unchecked: ValueError from
# int() (the port of a 229), OverflowError from a port no socket takes (a 227).
_FTP_FAILURES = (*ftplib.all_errors, ValueError, OverflowError)


def _ftp_login(location: _Location, addresses: List[str], sessions: _FtpSessions) -> ftplib.FTP:
    """Log in to the first of the checked addresses that answers (blocking)."""
    failure: Optional[BaseException] = None
    for address in addresses:
        sessions.check()
        ftp = _ArchiveFTP(sessions)
        try:
            # connect() also reads the greeting: a refusal (421), an early close, a banner without end.
            # Its timeout is the TCP connect's; _ArchiveFTP gives every read the usual one.
            ftp.connect(address, location.port or 21, timeout=_ADDRESS_TIMEOUT)
            ftp.timeout = _CONNECTION_TIMEOUT
        except ftplib.all_errors as exc:
            ftp.close()
            failure = exc
            continue
        try:
            ftp.login(location.username or "anonymous", location.password or "")
        except BaseException:
            ftp.close()
            raise
        return ftp
    raise OSError("no archive address answered") from failure


def _ftp_quit(ftp: ftplib.FTP) -> None:
    """Say goodbye when the work is done; a server that hangs up first has not failed it."""
    try:
        ftp.quit()
    except ftplib.all_errors:
        # The transfer is complete; only the farewell was lost.
        ftp.close()


class _ListingFull(Exception):
    """The listing reached its limit of entries or bytes; what was read so far is used."""


def _mlsd_time(value: Optional[str]) -> Optional[str]:
    """An MLSD ``modify`` fact (``YYYYMMDDHHMMSS[.sss]``, UTC) as ISO 8601, like the SFTP listing."""
    try:
        return datetime.strptime((value or "")[:14], "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc).isoformat()
    except ValueError:
        return None


def _mlsd_size(value: Optional[str]) -> Optional[int]:
    """An MLSD ``size`` fact; None for anything that is not a plain number of bytes."""
    if value and value.isascii() and value.isdigit() and len(value) <= 18:
        return int(value)
    return None


async def _list_ftp(location: _Location) -> List[Dict]:
    """List files via FTP at the checked addresses."""
    try:
        addresses = await _archive_addresses(location.hostname, location.port or 21, private_allowed=True)
    except ArchiveAddressRefused:
        raise
    except ArchiveError:
        logger.warning("FTP archive host did not resolve")
        return []

    def lines(sessions: _FtpSessions, command: str) -> List[str]:
        """The reply lines of a listing command, up to ``_MAX_LISTING_ENTRIES`` and ``_MAX_LISTING_BYTES``."""
        read: List[str] = []
        size = 0

        def take(line: str) -> None:
            nonlocal size
            sessions.check()
            size += len(line)
            if len(read) >= _MAX_LISTING_ENTRIES or size > _MAX_LISTING_BYTES:
                raise _ListingFull()
            read.append(line)

        ftp = _ftp_login(location, addresses, sessions)
        try:
            ftp.cwd(location.path)
            try:
                ftp.retrlines(command, take)
            except _ListingFull:
                logger.warning("FTP directory listing stopped at %d entries", len(read))
                return read
            _ftp_quit(ftp)
        finally:
            ftp.close()
        return read

    def _do_ftp(sessions: _FtpSessions) -> List[Dict]:
        try:
            files = []
            for entry in (_parse_mlsd_line(line) for line in lines(sessions, "MLSD")):
                name = entry.get("name", "")
                if not validate_filename(name):
                    continue
                files.append({
                    "filename": name,
                    "modified": _mlsd_time(entry.get("modify")),
                    "size": _mlsd_size(entry.get("size")),
                })
            return files
        except _FTP_FAILURES:
            logger.warning("FTP directory listing failed")
        # Fallback: try NLST if MLSD fails
        try:
            return [
                {"filename": name, "modified": None, "size": None}
                for name in (line.rsplit("/", 1)[-1] for line in lines(sessions, "NLST"))
                if validate_filename(name)
            ]
        except _FTP_FAILURES:
            logger.warning("FTP NLST fallback listing failed")
            return []

    return await _in_ftp_thread(_do_ftp)


def _parse_mlsd_line(line: str) -> Dict[str, str]:
    """Parse a single MLSD response line into a dict."""
    parts = line.split(";")
    result: Dict[str, str] = {}
    # Last part after space is the filename
    last = parts[-1]
    if " " in last:
        key_val, name = last.split(" ", 1)
        parts[-1] = key_val
        result["name"] = name.strip()
    for part in parts:
        part = part.strip()
        if "=" in part:
            k, v = part.split("=", 1)
            result[k.lower()] = v
    return result


def _http_client(timeout: float) -> httpx.AsyncClient:
    """
    The client of the HTTP archive requests.

    It does not read proxy settings from the environment (a proxy would open
    the connection itself, to whatever the name resolves to there) and does
    not follow redirects (a redirect would leave the checked address). The
    certificate authorities are still the configured ones (``SSL_CERT_FILE``,
    which the image sets for mounted CAs, or ``SSL_CERT_DIR``).
    """
    return httpx.AsyncClient(
        timeout=httpx.Timeout(timeout, connect=_ADDRESS_TIMEOUT),
        verify=httpx.create_ssl_context(verify=True, trust_env=True),
        trust_env=False,
        follow_redirects=False,
    )


async def _http_get(
    location: _Location, filename: str = "", *, max_bytes: int,
) -> Tuple[int, bytes]:
    """
    GET the archive directory, or ``filename`` in it, from a checked address.

    The host is resolved once, every address must be public, and the request
    goes to that address with the location's host as Host header and as the
    TLS server name, so the certificate is still verified against the name.
    The body is asked for and counted as it is sent, without compression: a
    small compressed reply could otherwise unpack far past the limit.

    Returns (status, body), the body only for a 200. Raises
    ArchiveFileTooLarge once the body passes ``max_bytes``, ArchiveError for
    an unusable location or reply and httpx.HTTPError when no address answers.
    """
    hostname = location.hostname
    if not hostname:
        raise ArchiveError("Missing hostname in archive location")
    try:
        server_name = hostname.encode("idna").decode("ascii")
    except UnicodeError:
        raise ArchiveError("Cannot resolve the archive host") from None
    try:
        ipaddress.ip_address(hostname)
        literal = True
    except ValueError:
        literal = False
    host_header = location.host if literal else server_name
    if location.port:
        host_header += f":{location.port}"
    port = location.port or (443 if location.scheme == "https" else 80)

    addresses = await _archive_addresses(hostname, port, private_allowed=False)

    auth = (location.username, location.password or "") if location.username else None
    # A literal address has no server name; TLS then checks the address itself.
    extensions = {"sni_hostname": server_name} if location.scheme == "https" and not literal else {}

    failure: Optional[httpx.HTTPError] = None
    async with _http_client(_CONNECTION_TIMEOUT) as client:
        for address in addresses:
            netloc = f"[{address}]:{port}" if ":" in address else f"{address}:{port}"
            url = urlunsplit((location.scheme, netloc, location.path + filename, location.query, ""))
            try:
                async with client.stream(
                    "GET", url, auth=auth, extensions=extensions,
                    headers={"Host": host_header, "Accept-Encoding": "identity"},
                ) as response:
                    if response.status_code != 200:
                        return response.status_code, b""
                    if response.headers.get("content-encoding", "identity").strip().lower() != "identity":
                        raise ArchiveError("Archive server sent a compressed reply")
                    body = bytearray()
                    async for chunk in response.aiter_raw():
                        body += chunk
                        if len(body) > max_bytes:
                            raise ArchiveFileTooLarge("Backup file is too large")
                    return 200, bytes(body)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
                failure = exc
    raise failure or httpx.ConnectError("no archive address answered")


# What an HTTP request fails with. InvalidURL: a location httpx does not take (one longer than it
# allows). OSError: the configured certificate authorities cannot be read. ValueError: a redirect to a
# host that is no name, which httpx reads although it is not followed.
_HTTP_FAILURES = (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError)


async def _list_http(location: _Location) -> List[Dict]:
    """Best-effort HTTP directory listing (many servers won't support this)."""
    try:
        status, body = await _http_get(location, max_bytes=_MAX_LISTING_BYTES)
    except ArchiveAddressRefused:
        raise
    except _HTTP_FAILURES as exc:
        logger.warning("HTTP directory listing failed: %s", type(exc).__name__)
        return []
    if status != 200:
        return []
    files = []
    for link in re.finditer(r'href=["\']([^"\']+)["\']', body.decode("utf-8", errors="replace")):
        name = link.group(1).rstrip("/").rsplit("/", 1)[-1]
        if not validate_filename(name):
            continue
        if len(files) >= _MAX_LISTING_ENTRIES:
            logger.warning("HTTP directory listing stopped at %d entries", _MAX_LISTING_ENTRIES)
            break
        files.append({"filename": name, "modified": None, "size": None})
    return files


# =============================================================================
# Fetch
# =============================================================================


async def fetch_archive_file_content(
    archive_url: str, filename: str, *, max_bytes: int,
    open_conn=None, instance_id: Optional[str] = None,
) -> str:
    """
    Fetch the text content of a specific backup file from an archive location.

    Supports SCP/SFTP, FTP, and HTTP/HTTPS. Raises ArchiveError for
    unsupported protocols (TFTP, git+https), invalid filenames, a refused
    address (ArchiveAddressRefused) and a failed read. The transfer stops
    with ArchiveFileTooLarge once the file passes ``max_bytes``.
    """
    if not validate_filename(filename):
        raise ArchiveError("Invalid filename")

    location = _location(archive_url)
    if location.scheme in ("scp", "sftp"):
        fetch = _fetch_sftp_content(
            location, filename, max_bytes=max_bytes, open_conn=open_conn, instance_id=instance_id,
        )
    elif location.scheme == "ftp":
        fetch = _fetch_ftp_content(location, filename, max_bytes=max_bytes)
    elif location.scheme in ("http", "https"):
        fetch = _fetch_http_content(location, filename, max_bytes=max_bytes)
    else:
        raise ArchiveError("Unsupported protocol for file fetch")
    try:
        data = await asyncio.wait_for(fetch, timeout=_FETCH_DEADLINE)
    except asyncio.TimeoutError:
        logger.warning("Archive file read timed out")
        raise ArchiveError("Archive file read timed out") from None
    return data.decode("utf-8", errors="replace")


async def _fetch_sftp_content(
    location: _Location, filename: str, *, max_bytes: int,
    open_conn=None, instance_id: Optional[str] = None,
) -> bytes:
    async def read(sftp: asyncssh.SFTPClient) -> bytes:
        remote = await sftp.open(
            (location.path + filename).encode("utf-8"), "rb", block_size=_SFTP_READ_BLOCK_BYTES,
        )
        # One byte past the limit tells a file at the limit from a larger one.
        return await remote.read(max_bytes + 1)

    try:
        data = await _over_sftp(
            location, read, most=2 * max_bytes + _SSH_OVERHEAD_BYTES, open_conn=open_conn, instance_id=instance_id,
        )
    except ArchiveError:
        raise
    except _SFTP_FAILURES as exc:
        logger.warning("SFTP file read failed: %s", type(exc).__name__)
        raise ArchiveError("SFTP file read failed") from None
    if len(data) > max_bytes:
        raise ArchiveFileTooLarge("Backup file is too large")
    return data


async def _fetch_ftp_content(location: _Location, filename: str, *, max_bytes: int) -> bytes:
    addresses = await _archive_addresses(location.hostname, location.port or 21, private_allowed=True)

    def _do_ftp(sessions: _FtpSessions) -> bytes:
        buf = bytearray()

        def take(chunk: bytes) -> None:
            sessions.check()
            buf.extend(chunk)
            if len(buf) > max_bytes:
                # Leaves retrbinary; the finally below drops the data connection.
                raise ArchiveFileTooLarge("Backup file is too large")

        ftp = _ftp_login(location, addresses, sessions)
        try:
            ftp.retrbinary(f"RETR {location.path}{filename}", take)
            _ftp_quit(ftp)
        finally:
            ftp.close()
        return bytes(buf)

    try:
        return await _in_ftp_thread(_do_ftp)
    except ArchiveError:
        raise
    except _FTP_FAILURES as exc:
        logger.warning("FTP file read failed: %s", type(exc).__name__)
        raise ArchiveError("FTP file read failed") from None


async def _fetch_http_content(location: _Location, filename: str, *, max_bytes: int) -> bytes:
    try:
        status, body = await _http_get(location, filename, max_bytes=max_bytes)
    except ArchiveError:
        raise
    except _HTTP_FAILURES as exc:
        logger.warning("HTTP file read failed: %s", type(exc).__name__)
        raise ArchiveError("HTTP file read failed") from None
    if status != 200:
        raise ArchiveError(f"HTTP file read failed: status {status}")
    return body


# =============================================================================
# Restore
# =============================================================================


def transform_archive_to_load_url(archive_url: str, filename: str) -> str:
    """
    Transform an archive (save) URL + filename into the URL the router loads.

    The router reads it with ``urlsplit`` (``vyos.remote``) and logs in with
    the user name and password in it, for HTTP as for the others. So an IPv6
    host keeps its brackets, SCP is written like SFTP, and the credentials
    stay. A caller that shows the URL, or an error quoting it, masks it.

      - SCP/SFTP/FTP: the location with the filename appended to its path
      - HTTP/HTTPS: the same, with the location's query as the diff asks for it
      - TFTP: the same; it has no login
      - git+https: Not supported for load

    Raises ArchiveError.
    """
    if not validate_filename(filename):
        raise ArchiveError("Invalid filename")

    location = _location(archive_url)
    if location.scheme.startswith("git"):
        raise ArchiveError("git+https archives cannot be loaded via config_file_load")
    if not location.hostname:
        # "sftp:user:password@host/cfg/" is all path; put together again it would be a URL with a login.
        raise ArchiveError("Missing hostname in archive location")

    port = f":{location.port}" if location.port else ""
    credentials = ""
    if location.username:
        credentials = f"{location.username}:{location.password}@" if location.password else f"{location.username}@"

    if location.scheme in ("scp", "sftp", "ftp", "http", "https"):
        query = f"?{location.query}" if location.query and location.scheme in ("http", "https") else ""
        return f"{location.scheme}://{credentials}{location.host}{port}{location.path}{filename}{query}"
    if location.scheme == "tftp":
        return f"{location.scheme}://{location.host}{port}{location.path}{filename}"
    raise ArchiveError("Unsupported protocol")
