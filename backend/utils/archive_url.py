"""
Archive URL utilities for config restore from remote archive locations.

Handles:
  - Parsing archive URLs into components
  - Listing backup files at archive locations (SFTP, FTP, HTTP/S)
  - Fetching individual backup file content (SFTP, FTP, HTTP/S)
  - Transforming archive (save) URLs to load URLs (protocol-specific)
"""

import asyncio
import ftplib
import ipaddress
import logging
import re
import socket
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple, Union
from urllib.parse import urlparse, urlunparse

import asyncssh
import httpx
from utils.ssh import connect as connect_ssh

logger = logging.getLogger(__name__)

# Only allow filenames matching VyOS backup pattern
_FILENAME_RE = re.compile(r"config\.boot[\w.\-]*")

_CONNECTION_TIMEOUT = 10

_HTTP_FETCH_TIMEOUT = 30

# A directory index page far above this is not a backup folder listing.
_MAX_HTTP_LISTING_BYTES = 4 * 1024 * 1024

# 0.0.0.0/8 is "this host on this network"; Linux connects 0.0.0.0 to itself.
_THIS_NETWORK = ipaddress.ip_network("0.0.0.0/8")

_IPAddress = Union[ipaddress.IPv4Address, ipaddress.IPv6Address]


class ArchiveAddressRefused(ValueError):
    """The archive host is, or resolves to, an address VyManager does not connect to."""


class ArchiveFileTooLarge(ValueError):
    """The backup is larger than the caller's limit; the transfer was stopped."""


def parse_archive_url(archive_url: str) -> Dict[str, Optional[str]]:
    """Parse an archive URL into its components."""
    parsed = urlparse(archive_url)
    path = parsed.path
    if not path.endswith("/"):
        path += "/"
    return {
        "scheme": parsed.scheme,
        "username": parsed.username,
        "password": parsed.password,
        "hostname": parsed.hostname,
        "port": parsed.port,
        "path": path,
    }


def validate_filename(filename: str) -> bool:
    """Validate filename against allowlist to prevent path traversal."""
    return bool(_FILENAME_RE.fullmatch(filename))


def _is_local_address(ip: _IPAddress) -> bool:
    """Addresses that name the VyManager host or its own link, never an archive server."""
    if ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_multicast or ip.is_reserved:
        return True
    return isinstance(ip, ipaddress.IPv4Address) and ip in _THIS_NETWORK


def _is_public_address(ip: _IPAddress) -> bool:
    if ip.is_private or not ip.is_global:
        return False
    return not (isinstance(ip, ipaddress.IPv6Address) and ip.is_site_local)


def _address_allowed(ip: _IPAddress, *, private_allowed: bool) -> bool:
    """
    The address rule of the archive routes.

    No protocol connects to a local address (loopback, link-local such as the
    cloud metadata service, unspecified, multicast, reserved). HTTP and HTTPS
    also refuse every address that is not public, because any internal web
    service answers a GET. SFTP and FTP may use private addresses: a commit
    archive normally sits on a backup server in the LAN.

    A 6to4 address is judged by the IPv4 address it carries.
    """
    if isinstance(ip, ipaddress.IPv6Address) and ip.sixtofour is not None:
        return _address_allowed(ip.sixtofour, private_allowed=private_allowed)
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
        raise ValueError("Missing hostname in archive location")
    loop = asyncio.get_running_loop()
    try:
        infos = await asyncio.wait_for(
            loop.getaddrinfo(hostname, port, type=socket.SOCK_STREAM),
            timeout=_CONNECTION_TIMEOUT,
        )
    except (OSError, UnicodeError, asyncio.TimeoutError):
        raise ValueError("Cannot resolve the archive host") from None

    addresses: List[str] = []
    for _family, _type, _proto, _canon, sockaddr in infos:
        try:
            ip: _IPAddress = ipaddress.ip_address(sockaddr[0])
        except ValueError:
            raise ArchiveAddressRefused("Archive location must not point to a local address") from None
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        if not _address_allowed(ip, private_allowed=private_allowed):
            raise ArchiveAddressRefused(
                "Archive location must not point to a local address" if private_allowed
                else "Archive HTTP URL must not point to a private address"
            )
        if str(ip) not in addresses:
            addresses.append(str(ip))
    if not addresses:
        raise ValueError("Cannot resolve the archive host")
    return addresses


async def _connected_socket(addresses: List[str], port: int) -> socket.socket:
    """A TCP socket connected to the first of the checked addresses that answers."""
    loop = asyncio.get_running_loop()
    failure: Optional[OSError] = None
    for address in addresses:
        sock = socket.socket(socket.AF_INET6 if ":" in address else socket.AF_INET, socket.SOCK_STREAM)
        sock.setblocking(False)
        try:
            await loop.sock_connect(sock, (address, port))
        except OSError as exc:
            sock.close()
            failure = exc
            continue
        except BaseException:
            sock.close()
            raise
        return sock
    raise failure or OSError("no archive address")


async def list_archive_files(
    archive_url: str, *, open_conn=None, instance_id: Optional[str] = None,
) -> List[Dict[str, Optional[str | int]]]:
    """
    List config backup files at the given archive location.

    Returns list of {"filename": str, "modified": str|None, "size": int|None}
    sorted by filename descending (newest first, since filenames contain timestamps).
    Raises ArchiveAddressRefused when the location names an address the
    archive routes do not connect to.
    """
    parsed = urlparse(archive_url)
    scheme = (parsed.scheme or "").lower().rstrip("+")
    hostname = parsed.hostname or ""
    port = parsed.port
    username = parsed.username
    password = parsed.password
    path = parsed.path
    if not path.endswith("/"):
        path += "/"

    if scheme in ("scp", "sftp"):
        return await _list_sftp(
            hostname=hostname, port=port or 22,
            username=username or "vyos", password=password,
            path=path,
            open_conn=open_conn, instance_id=instance_id,
        )
    elif scheme == "ftp":
        try:
            addresses = await _archive_addresses(hostname, port or 21, private_allowed=True)
        except ArchiveAddressRefused:
            raise
        except ValueError:
            logger.warning("FTP archive host did not resolve")
            return []
        return await _list_ftp(
            addresses=addresses, port=port or 21,
            username=username or "anonymous", password=password or "",
            path=path,
        )
    elif scheme in ("http", "https"):
        return await _list_http(archive_url)
    elif scheme == "tftp":
        return []  # TFTP has no directory listing support
    elif scheme.startswith("git"):
        return []  # git+https not supported for listing
    else:
        return []


async def _connect_sftp(
    *, hostname: str, port: int, username: str, password: Optional[str],
    open_conn=None, instance_id: Optional[str] = None,
) -> asyncssh.SSHClientConnection:
    """
    Open the pinned SSH connection of an scp:// or sftp:// archive.

    The TCP connection goes to an address that passed the archive address
    rule; the host key pin stays keyed on the name in the location.
    Raises ArchiveAddressRefused for a refused address and ConnectionError
    when the server cannot be reached.
    """
    if open_conn is None or instance_id is None:
        raise ValueError("SFTP archive connections require an active instance")
    connect_kwargs: Dict = {}
    if password:
        connect_kwargs["password"] = password

    async def connect() -> asyncssh.SSHClientConnection:
        try:
            addresses = await _archive_addresses(hostname, port, private_allowed=True)
        except ArchiveAddressRefused:
            raise
        except ValueError:
            raise ConnectionError("SFTP archive host did not resolve") from None
        sock = await _connected_socket(addresses, port)
        try:
            return await connect_ssh(
                open_conn=open_conn,
                instance_id=instance_id,
                host=hostname,
                port=port,
                username=username,
                sock=sock,
                **connect_kwargs,
            )
        except BaseException:
            sock.close()
            raise

    try:
        return await asyncio.wait_for(connect(), timeout=_CONNECTION_TIMEOUT)
    except asyncio.TimeoutError:
        raise ConnectionError("SFTP connection timed out") from None
    except asyncssh.Error:
        raise ConnectionError("SFTP connection failed") from None


async def _list_sftp(
    *, hostname: str, port: int, username: str,
    password: Optional[str], path: str, open_conn=None, instance_id: Optional[str] = None,
) -> List[Dict]:
    """List files via SFTP (works for both scp:// and sftp:// archive URLs)."""
    try:
        conn = await _connect_sftp(
            hostname=hostname, port=port, username=username, password=password,
            open_conn=open_conn, instance_id=instance_id,
        )
    except OSError:
        logger.warning("SFTP connection failed")
        return []

    files = []
    try:
        async with conn:
            async with conn.start_sftp_client() as sftp:
                for entry in await sftp.readdir(path):
                    name = entry.filename
                    if not isinstance(name, str) or not validate_filename(name):
                        continue
                    attrs = entry.attrs
                    modified = None
                    if attrs.mtime is not None:
                        modified = datetime.fromtimestamp(
                            attrs.mtime, tz=timezone.utc
                        ).isoformat()
                    files.append({
                        "filename": name,
                        "modified": modified,
                        "size": attrs.size,
                    })
    except (asyncssh.SFTPError, OSError):
        logger.warning("SFTP directory listing failed")
        return []

    files.sort(key=lambda f: f["filename"], reverse=True)
    return files


def _ftp_login(addresses: List[str], port: int, username: str, password: str) -> ftplib.FTP:
    """Log in to the first of the checked addresses that answers (blocking)."""
    failure: Optional[OSError] = None
    for address in addresses:
        ftp = ftplib.FTP()
        try:
            ftp.connect(address, port, timeout=_CONNECTION_TIMEOUT)
        except OSError as exc:
            ftp.close()
            failure = exc
            continue
        try:
            ftp.login(username, password)
        except BaseException:
            ftp.close()
            raise
        return ftp
    raise failure or OSError("no archive address")


async def _list_ftp(
    *, addresses: List[str], port: int, username: str,
    password: str, path: str,
) -> List[Dict]:
    """List files via FTP at the checked addresses."""

    def _do_ftp() -> List[Dict]:
        files = []
        try:
            ftp = _ftp_login(addresses, port, username, password)
            try:
                ftp.cwd(path)

                listing: List[Dict] = []
                ftp.retrlines("MLSD", lambda line: listing.append(_parse_mlsd_line(line)))

                for entry in listing:
                    name = entry.get("name", "")
                    if not validate_filename(name):
                        continue
                    files.append({
                        "filename": name,
                        "modified": entry.get("modify"),
                        "size": int(entry["size"]) if entry.get("size") else None,
                    })

                ftp.quit()
            finally:
                ftp.close()
        except Exception:
            logger.warning("FTP directory listing failed")
            # Fallback: try NLST if MLSD fails
            try:
                ftp2 = _ftp_login(addresses, port, username, password)
                try:
                    ftp2.cwd(path)
                    names = ftp2.nlst()
                    for name in names:
                        if validate_filename(name):
                            files.append({"filename": name, "modified": None, "size": None})
                    ftp2.quit()
                finally:
                    ftp2.close()
            except Exception:
                logger.warning("FTP NLST fallback listing failed")

        files.sort(key=lambda f: f["filename"], reverse=True)
        return files

    return await asyncio.get_running_loop().run_in_executor(None, _do_ftp)


def _parse_mlsd_line(line: str) -> Dict:
    """Parse a single MLSD response line into a dict."""
    parts = line.split(";")
    result: Dict = {}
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
    not follow redirects (a redirect would leave the checked address).
    """
    return httpx.AsyncClient(timeout=timeout, verify=True, trust_env=False, follow_redirects=False)


async def _http_get(
    archive_url: str, filename: str = "", *, timeout: float, max_bytes: int,
) -> Tuple[int, bytes]:
    """
    GET the archive directory, or ``filename`` in it, from a checked address.

    The host is resolved once, every address must be public, and the request
    goes to that address with the location's host as Host header and as the
    TLS server name, so the certificate is still verified against the name.
    Returns (status, body); raises ArchiveFileTooLarge once the body passes
    ``max_bytes``, ValueError for an unusable location and httpx.HTTPError
    when no address answers.
    """
    parsed = urlparse(archive_url)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        raise ValueError("Unsupported HTTP scheme")
    hostname = parsed.hostname
    if not hostname:
        raise ValueError("Missing hostname in archive location")
    try:
        server_name = hostname.encode("idna").decode("ascii")
    except UnicodeError:
        raise ValueError("Cannot resolve the archive host") from None
    try:
        ipaddress.ip_address(hostname)
        literal = True
    except ValueError:
        literal = False
    host_header = f"[{hostname}]" if literal and ":" in hostname else server_name
    if parsed.port:
        host_header += f":{parsed.port}"
    port = parsed.port or (443 if scheme == "https" else 80)

    addresses = await _archive_addresses(hostname, port, private_allowed=False)

    path = parsed.path
    if filename:
        path = path.rstrip("/") + "/" + filename
    auth = (parsed.username, parsed.password or "") if parsed.username else None
    # A literal address has no server name; TLS then checks the address itself.
    extensions = {"sni_hostname": server_name} if scheme == "https" and not literal else {}

    failure: Optional[httpx.HTTPError] = None
    async with _http_client(timeout) as client:
        for address in addresses:
            netloc = f"[{address}]:{port}" if ":" in address else f"{address}:{port}"
            url = urlunparse((scheme, netloc, path, parsed.params, parsed.query, ""))
            try:
                async with client.stream(
                    "GET", url, headers={"Host": host_header}, auth=auth, extensions=extensions,
                ) as response:
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        body += chunk
                        if len(body) > max_bytes:
                            raise ArchiveFileTooLarge("Archive response is too large")
                    return response.status_code, bytes(body)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
                failure = exc
    raise failure or httpx.ConnectError("no archive address")


async def _list_http(archive_url: str) -> List[Dict]:
    """Best-effort HTTP directory listing (many servers won't support this)."""
    files = []
    try:
        status, body = await _http_get(
            archive_url, timeout=_CONNECTION_TIMEOUT, max_bytes=_MAX_HTTP_LISTING_BYTES,
        )
    except ArchiveAddressRefused:
        raise
    except Exception:
        logger.warning("HTTP directory listing failed")
        return []
    if status != 200:
        return []
    links = re.findall(r'href=["\']([^"\']+)["\']', body.decode("utf-8", errors="replace"))
    for link in links:
        name = link.rstrip("/").rsplit("/", 1)[-1]
        if validate_filename(name):
            files.append({"filename": name, "modified": None, "size": None})

    files.sort(key=lambda f: f["filename"], reverse=True)
    return files


async def fetch_archive_file_content(
    archive_url: str, filename: str, *, max_bytes: int,
    open_conn=None, instance_id: Optional[str] = None,
) -> str:
    """
    Fetch the text content of a specific backup file from an archive location.

    Supports SCP/SFTP, FTP, and HTTP/HTTPS. Raises ValueError for unsupported
    protocols (TFTP, git+https), invalid filenames, a refused address
    (ArchiveAddressRefused) and a failed read. The transfer stops with
    ArchiveFileTooLarge once the file passes ``max_bytes``.
    """
    if not validate_filename(filename):
        raise ValueError(f"Invalid filename: {filename}")

    parsed = urlparse(archive_url)
    scheme = (parsed.scheme or "").lower().rstrip("+")
    hostname = parsed.hostname or ""
    port = parsed.port
    username = parsed.username
    password = parsed.password
    path = parsed.path
    if not path.endswith("/"):
        path += "/"

    if scheme in ("scp", "sftp"):
        return await _fetch_sftp_content(
            hostname=hostname,
            port=port or 22,
            username=username or "vyos",
            password=password,
            path=path,
            filename=filename,
            max_bytes=max_bytes,
            open_conn=open_conn, instance_id=instance_id,
        )
    elif scheme == "ftp":
        return await _fetch_ftp_content(
            addresses=await _archive_addresses(hostname, port or 21, private_allowed=True),
            port=port or 21,
            username=username or "anonymous",
            password=password or "",
            path=path,
            filename=filename,
            max_bytes=max_bytes,
        )
    elif scheme in ("http", "https"):
        return await _fetch_http_content(archive_url, filename, max_bytes=max_bytes)
    else:
        raise ValueError(f"Unsupported protocol for file fetch: {scheme}")


async def _fetch_sftp_content(
    *, hostname: str, port: int, username: str,
    password: Optional[str], path: str, filename: str, max_bytes: int,
    open_conn=None, instance_id: Optional[str] = None,
) -> str:
    try:
        conn = await _connect_sftp(
            hostname=hostname, port=port, username=username, password=password,
            open_conn=open_conn, instance_id=instance_id,
        )
    except OSError as exc:
        logger.warning("SFTP connection failed: %s", type(exc).__name__)
        raise ValueError("SFTP connection failed") from None

    data = b""
    try:
        async with conn:
            async with conn.start_sftp_client() as sftp:
                async with sftp.open(path + filename, "rb") as f:
                    # One byte past the limit tells a file at the limit from a larger one.
                    data = await f.read(max_bytes + 1)
    except (asyncssh.SFTPError, OSError) as exc:
        logger.warning("SFTP file read failed: %s", type(exc).__name__)
        raise ValueError("SFTP file read failed") from None
    if len(data) > max_bytes:
        raise ArchiveFileTooLarge("Backup file is too large")
    return data.decode("utf-8", errors="replace")


async def _fetch_ftp_content(
    *, addresses: List[str], port: int, username: str,
    password: str, path: str, filename: str, max_bytes: int,
) -> str:
    def _do_ftp() -> str:
        buf = bytearray()

        def take(chunk: bytes) -> None:
            buf.extend(chunk)
            if len(buf) > max_bytes:
                # Leaves retrbinary; the finally below drops the data connection.
                raise ArchiveFileTooLarge("Backup file is too large")

        ftp = _ftp_login(addresses, port, username, password)
        try:
            ftp.retrbinary(f"RETR {path}{filename}", take)
            ftp.quit()
        finally:
            ftp.close()
        return buf.decode("utf-8", errors="replace")

    try:
        return await asyncio.get_running_loop().run_in_executor(None, _do_ftp)
    except ftplib.all_errors as exc:
        logger.warning("FTP file read failed: %s", type(exc).__name__)
        raise ValueError("FTP file read failed") from None


async def _fetch_http_content(archive_url: str, filename: str, *, max_bytes: int) -> str:
    try:
        status, body = await _http_get(
            archive_url, filename, timeout=_HTTP_FETCH_TIMEOUT, max_bytes=max_bytes,
        )
    except httpx.HTTPError as exc:
        logger.warning("HTTP file read failed: %s", type(exc).__name__)
        raise ValueError("HTTP file read failed") from None
    if status != 200:
        raise ValueError(f"HTTP file read failed: status {status}")
    return body.decode("utf-8", errors="replace")


def transform_archive_to_load_url(archive_url: str, filename: str) -> str:
    """
    Transform an archive (save) URL + filename into a load URL.

    Protocol-specific transformations:
      - SCP: Insert ':' between host and path -> scp://user:pass@host:/path/file
      - HTTP/HTTPS: Strip credentials
      - SFTP/FTP: Append filename to path as-is
      - TFTP: Append filename
      - git+https: Not supported for load
    """
    if not validate_filename(filename):
        raise ValueError(f"Invalid filename: {filename}")

    parts = parse_archive_url(archive_url)
    scheme = (parts["scheme"] or "").lower()

    if scheme.startswith("git"):
        raise ValueError("git+https archives cannot be loaded via config_file_load")

    hostname = parts["hostname"] or ""
    port_str = f":{parts['port']}" if parts["port"] else ""
    path = parts["path"]
    if not path.endswith("/"):
        path += "/"

    username = parts["username"] or ""
    password = parts["password"] or ""
    cred_str = ""
    if username:
        cred_str = f"{username}:{password}@" if password else f"{username}@"

    if scheme == "scp":
        # SCP load format uses colon before path: scp://user:pass@host:/path/file
        return f"scp://{cred_str}{hostname}{port_str}:{path}{filename}"

    elif scheme in ("http", "https"):
        # Strip credentials from HTTP/HTTPS URLs
        return f"{scheme}://{hostname}{port_str}{path}{filename}"

    elif scheme in ("sftp", "ftp"):
        return f"{scheme}://{cred_str}{hostname}{port_str}{path}{filename}"

    elif scheme == "tftp":
        return f"tftp://{hostname}{port_str}{path}{filename}"

    else:
        raise ValueError(f"Unsupported protocol: {scheme}")
