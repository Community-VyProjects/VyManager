"""Commit-archive locations: the one place their credentials are masked.

A location is a URL such as ``sftp://user:secret@host/path``. Every response
shows it masked: the password becomes ``***`` (``sftp://user:***@host/path``),
a user part with no password (a token passed as the user name) becomes
``***`` as a whole, and a URL without a user part is shown unchanged. A URL
that does not parse has everything between ``://`` and its last ``@``
masked. A client sends the masked form back, and the server resolves it to
the device's real location.
"""

from typing import Any, Dict, List, Sequence
from urllib.parse import urlsplit

# Stands in for a secret, as the other config routes mask one.
MASKED_SECRET = "***"


def mask_archive_location(url: str) -> str:
    """``url`` with its credentials replaced by ``***`` (unchanged without a user part)."""
    scheme, sep, rest = url.partition("://")
    if not sep:
        return url
    try:
        netloc = urlsplit(url).netloc
    except ValueError:
        if "@" not in rest:
            return url
        return f"{scheme}://{MASKED_SECRET}@{rest.rpartition('@')[2]}"
    if "@" not in netloc:
        return url
    userinfo, _at, hostport = netloc.rpartition("@")
    username, colon, _password = userinfo.partition(":")
    masked_user = f"{username}:{MASKED_SECRET}" if colon else MASKED_SECRET
    start = url.index(netloc)
    return f"{url[:start]}{masked_user}@{hostport}{url[start + len(netloc):]}"


def resolve_archive_location(given: str, locations: Sequence[str]) -> str:
    """The device location ``given`` names (real or masked); ValueError unless exactly one matches.

    An exact match wins; otherwise ``given`` is compared in its masked form.
    """
    if given in locations:
        return given
    wanted = mask_archive_location(given)
    matches = [location for location in locations if mask_archive_location(location) == wanted]
    if not matches:
        raise ValueError("Archive location not found in device configuration")
    if len(matches) > 1:
        raise ValueError("Archive location matches more than one configured location")
    return matches[0]


def archive_locations(system_config: Dict[str, Any]) -> List[str]:
    """The real ``config-management commit-archive location`` values of a ``system`` node."""
    cm_raw = system_config.get("config-management")
    archive = cm_raw.get("commit-archive") if isinstance(cm_raw, dict) else None
    value = archive.get("location") if isinstance(archive, dict) else None
    if not value:
        return []
    if isinstance(value, list):
        return [str(item) for item in value]
    if isinstance(value, dict):
        return list(value)
    return [str(value)]
