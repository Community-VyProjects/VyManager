"""
System Updates — shared model, read and parser.

Parses the op-mode ``show system updates`` output, which is available when the
operator has configured ``set system update-check url <url>`` on the VyOS box.

Example output::

    Current version: 2026.03

    Update available: 2026.06.04-1035-rolling
    Update URL: https://github.com/vyos/vyos-nightly-build/releases/download/2026.06.04-1035-rolling/vyos-2026.06.04-1035-rolling-generic-amd64.iso

When the running image is the newest one the device writes it in lower case::

    No available updates for your system
    current version: 1.4.3
    remote version: 1.4.3

An unset ``update-check url`` is still an HTTP 200, with ``system update-check
not configured``. When the URL gave no usable version list the text ends in
``Update not found``.

Shared by the per-instance endpoint (routers/show.py) and the site-level
fan-out (routers/site_updates).
"""

import re
from typing import Literal, Optional, cast

import requests
from pydantic import BaseModel

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system.updates import SystemUpdatesMapper
from vyos_service import VyOSService, _transport_failure


class SystemUpdatesInfo(BaseModel):
    """Normalized result of ``show system updates`` for a single instance."""

    # not_configured: update-check url is unset. check_failed: the router got no
    # version from the URL.
    status: Literal["ok", "not_configured", "check_failed"]
    current_version: Optional[str] = None
    update_available: bool = False
    available_version: Optional[str] = None  # the newer version string, when one exists
    update_url: Optional[str] = None  # the ISO URL reported by VyOS (display only — never fetched)


_NOT_CONFIGURED = "update-check not configured"
# "Current version: 2026.03", or "current version: 2026.03" when up to date
_RE_CURRENT = re.compile(r"^\s*Current version:\s*(\S+)", re.MULTILINE | re.IGNORECASE)
# "Update available: 2026.06.04-1035-rolling"
_RE_AVAILABLE = re.compile(r"^\s*Update available:\s*(\S+)", re.MULTILINE)
# "Update URL: https://...iso"
_RE_URL = re.compile(r"^\s*Update URL:\s*(\S+)", re.MULTILINE)


def parse_system_updates(output: Optional[str]) -> SystemUpdatesInfo:
    """Parse ``show system updates`` text into a :class:`SystemUpdatesInfo`."""
    text = output or ""
    if _NOT_CONFIGURED in text:
        return SystemUpdatesInfo(status="not_configured")

    current = _RE_CURRENT.search(text)
    available = _RE_AVAILABLE.search(text)
    # The device prints "None" for a field the version list does not have.
    if not current or (available and available.group(1) == "None"):
        return SystemUpdatesInfo(
            status="check_failed",
            current_version=current.group(1) if current else None,
        )

    url = _RE_URL.search(text)
    return SystemUpdatesInfo(
        status="ok",
        current_version=current.group(1),
        update_available=available is not None,
        available_version=available.group(1) if available else None,
        update_url=url.group(1) if url and url.group(1) != "None" else None,
    )


class UpdatesRefused(Exception):
    """The router answered, but not with the command's output. For the log: the text is the device's."""


def read_system_updates(service: VyOSService) -> SystemUpdatesInfo:
    """Blocking: run ``show system updates`` on the instance.

    The router fetches the URL while the request waits, with no time limit of
    its own: a URL that does not answer shows as a reply that never comes.
    """
    mapper = cast(
        SystemUpdatesMapper,
        CommandMapperRegistry.get_mapper("system_updates", service.get_version() or ""),
    )
    try:
        response = service.device.show(path=mapper.get_updates_show_path())
    except requests.exceptions.RequestException as exc:
        if _transport_failure(exc, "show").status == 504:
            return SystemUpdatesInfo(status="check_failed")
        raise
    if response.status != 200 or response.error:
        raise UpdatesRefused(f"status {response.status}: {response.error}")
    return parse_system_updates(response.result if isinstance(response.result, str) else "")
