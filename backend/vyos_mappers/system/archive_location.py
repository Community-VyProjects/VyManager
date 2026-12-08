"""Commit-archive locations: the one place their credentials are masked.

A location is a URL such as ``sftp://user:secret@host/path``. Every response
shows it masked: everything between ``://`` and the last ``@`` is the user
part, whatever characters the password holds (``/``, ``?``, ``#`` and ``@``
included). With a ``:`` in it the text after the first ``:`` becomes ``***``
(``sftp://user:***@host/path``); without one (a token passed as the user
name) the whole user part becomes ``***``. A URL without ``@`` after ``://``
is shown unchanged. A client sends the masked form back, and the server
resolves it to the device's real location.
"""

from typing import Any, Dict, List, Sequence

# Stands in for a secret, as the other config routes mask one.
MASKED_SECRET = "***"


def mask_archive_location(url: str) -> str:
    """``url`` with its credentials replaced by ``***`` (unchanged without a user part).

    The user part runs to the last ``@``, so a password holding ``/``, ``?``,
    ``#`` or ``@`` is never cut short; a path that holds ``@`` is masked with it.
    """
    scheme, sep, rest = url.partition("://")
    if not sep or "@" not in rest:
        return url
    userinfo, _at, after = rest.rpartition("@")
    username, colon, _password = userinfo.partition(":")
    masked_user = f"{username}:{MASKED_SECRET}" if colon else MASKED_SECRET
    return f"{scheme}://{masked_user}@{after}"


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
