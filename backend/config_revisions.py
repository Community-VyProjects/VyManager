"""Which config a page was built from.

Every config read from a router gets a short name, its revision. A response
whose handler read the config carries it (``REVISION_HEADER``); the page
sends it back with its save (``BASE_HEADER``), and the save is then judged
against that config, not against whatever the router holds by the time the
user presses Save: a change someone else committed in between shows up as a
conflict at commit instead of being overwritten unseen.

The configs are kept per router, the last ``KEPT_PER_ROUTER`` distinct ones
that requests read, in memory only. A revision this process no longer has
(restart, too many changes since) cannot be checked against: the save is
refused and the page reloaded.
"""

import contextvars
import hashlib
import hmac
import json
import re
import secrets
import threading
from collections import OrderedDict
from typing import Any, Dict, Optional

from starlette.datastructures import MutableHeaders

REVISION_HEADER = "X-VyManager-Config-Revision"
BASE_HEADER = "X-VyManager-Base-Revision"
# On the response of a request that staged a change: the save is pending, not on the router.
STAGED_HEADER = "X-VyManager-Staged"
KEPT_PER_ROUTER = 32
STALE_PAGE = (
    "This page was loaded too long ago to check your change against what it showed. "
    "Reload the page and make the change again."
)

Config = Dict[str, Any]

# The name is a keyed hash: the same config gives the same name while this
# process runs, and the name says nothing about the config (it holds secrets)
# to someone who only sees the header.
_key = secrets.token_bytes(32)
_NAME = re.compile(r"^[0-9a-f]{32}$")
_lock = threading.Lock()
_snapshots: Dict[str, "OrderedDict[str, Config]"] = {}

# What this request read: a dict shared with the request's state, so a read
# on a worker thread is seen by the middleware that writes the header.
_read: contextvars.ContextVar[Optional[Dict[str, str]]] = contextvars.ContextVar("config_read", default=None)
# The revision the request's page was built from, or None when it named none.
base: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("config_base_revision", default=None)


def name_of(config: Config) -> str:
    """The revision of a config: equal configs have equal names."""
    # ASCII with escapes: any string json.loads gave back can be written, a lone surrogate too.
    text = json.dumps(config, sort_keys=True, separators=(",", ":"))
    return hmac.new(_key, text.encode("ascii"), hashlib.sha256).hexdigest()[:32]


def begin_request(request: Any) -> None:
    """Start noting what this request reads, and take the base revision it names.

    A handler may come through here more than once (a helper that asks for
    the session's service again): what it read so far stays noted.
    """
    read = getattr(request.state, "config_read", None)
    if not isinstance(read, dict):
        read = request.state.config_read = {}
    _read.set(read)
    headers = getattr(request, "headers", None)
    base.set(headers.get(BASE_HEADER) if headers is not None else None)


def in_request() -> bool:
    return _read.get() is not None


def outside_request() -> None:
    """For a task that outlives the request that started it: its reads are no request's."""
    _read.set(None)
    base.set(None)


def note_read(router: str, revision: str, config: Config) -> None:
    """A request read this config from this router: keep it, and name it in the response."""
    read = _read.get()
    if read is None:
        return
    with _lock:
        kept = _snapshots.setdefault(router, OrderedDict())
        kept[revision] = config
        kept.move_to_end(revision)
        while len(kept) > KEPT_PER_ROUTER:
            kept.popitem(last=False)
    read["revision"] = revision


def note_staged() -> None:
    """This request staged a change: say so in the response."""
    read = _read.get()
    if read is not None:
        read["staged"] = True


def snapshot(router: str, revision: Optional[str]) -> Optional[Config]:
    """The config of that revision as read from this router, or None when it is not kept."""
    if not isinstance(revision, str) or not _NAME.match(revision):
        return None
    with _lock:
        return _snapshots.get(router, {}).get(revision)


def reset() -> None:
    """Forget every kept config (tests)."""
    with _lock:
        _snapshots.clear()


class ConfigRevisionMiddleware:
    """Puts the revision a handler read, and whether it staged a change, into its response's headers."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_revision(message: Any) -> None:
            if message["type"] == "http.response.start":
                read = (scope.get("state") or {}).get("config_read")
                revision = read.get("revision") if read else None
                if revision:
                    MutableHeaders(scope=message)[REVISION_HEADER] = revision
                if read and read.get("staged"):
                    MutableHeaders(scope=message)[STAGED_HEADER] = "1"
            await send(message)

        await self.app(scope, receive, send_with_revision)
