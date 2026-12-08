"""Commit-archive locations: the one place their credentials are masked.

A location is a URL such as ``sftp://user:secret@host/path``. Every response
shows it masked (``sftp://user:***@host/path``); a URL without a password is
shown unchanged. A client sends the masked form back, and the server resolves
it to the device's real location by comparing masked forms.
"""

from typing import Any, Dict, List, Sequence
from urllib.parse import urlsplit

# Stands in for a password, as the other config routes mask a secret.
MASKED_PASSWORD = "***"


def mask_archive_location(url: str) -> str:
    """``url`` with its password replaced by ``***`` (unchanged without a password)."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    if parts.password is None:
        return url
    userinfo, _at, hostport = parts.netloc.rpartition("@")
    username = userinfo.partition(":")[0]
    start = url.index(parts.netloc)
    return f"{url[:start]}{username}:{MASKED_PASSWORD}@{hostport}{url[start + len(parts.netloc):]}"


def resolve_archive_location(given: str, locations: Sequence[str]) -> str:
    """The device location ``given`` names (masked or real); ValueError unless exactly one matches."""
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
