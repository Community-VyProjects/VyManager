"""Hiding the secrets in config paths that are shown or kept for showing.

Used for the pending-changes list and for the history of commits, which show
operations as they were typed, and for the unsaved changes, which show nodes of
the running config (``masked_node``).
"""

import re
import unicodedata
from typing import Any, List
from urllib.parse import urlsplit

from config_candidate import kinds, tree

MASK = "********"
# A staged path holds values as they were typed: a password before the router
# hashes it, a key, a shared secret. The list shows that one is set, not what
# it is. These are the config nodes, by name, under which everything is
# hidden. Each name is in a VyOS reference tree; tests/test_pending_changes.py
# walks both trees and fails on a node that looks like a secret's and is
# neither here nor in its list of names known to be harmless.
# ``environment`` is a container's or a script's variables: their values are often passwords.
SECRET_NODES = frozenset({
    "area-password", "auth-key", "cak", "cisco-authentication", "client-secret", "community", "crypt-key",
    "domain-password", "encrypted-password", "environment", "ipv6-peer-interface-id-secret", "key", "local-key", "master-key", "maxmind-license-key", "md5-key",
    "otp", "passphrase", "password", "plaintext-password", "pre-shared-secret", "preshared-key", "private",
    "private-key", "psk", "remote-key", "secret", "shared-secret", "shared-secret-key", "token", "totp", "tsig-key",
})
# Hidden only as a leaf: NHRP's ``authentication <secret>``. Other leaves of
# that name hold a mode (OSPF area, stunnel) and are hidden with it. As a node
# it is a feature's whole authentication block, most of it not secret.
SECRET_LEAVES = frozenset({"authentication"})


# How URL parsers come to see a value: tab, CR and LF are skipped; a browser-style parser
# takes a backslash for a slash, and skips spaces and control characters in front.
_AS_PARSERS_READ = str.maketrans({"\t": None, "\r": None, "\n": None, "\\": "/"})
_SKIPPED_IN_FRONT = "".join(map(chr, range(33)))
# The schemes after which a browser-style parser reads a login without any slash. After any
# other word and a colon it reads none (``Contact: noc@isp.example``, ``registry:5000/app:1@sha256:..``).
_SCHEME = re.compile(r"(?:https?|wss?|ftp):", re.IGNORECASE)
# After any other scheme only what is plainly a login: ``sftp:user:password@host``, a location
# typed without its slashes, with no space, ``/``, ``?`` or ``#`` up to the ``@``. The user part
# ends at the first ``:`` so that a value made of colons is not tried at every one of them.
_LOGIN_AFTER_A_WORD = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*:[^\s/?#:]*:[^\s/?#]*@")


def _colon_then_at(text: str) -> bool:
    return "@" in text.partition(":")[2]


def _may_hold_a_login(part: str) -> bool:
    """Whether some URL parser can read a login with a password in a value: a ``:`` with an
    ``@`` somewhere behind it, after a ``//`` or after one of the web's schemes in front; or
    a plain ``word:user:password@`` in front.

    The second is for browser-style parsers, which read ``http:user:password@host`` and
    ``http:\\\\user:password@host`` as logins although the router's own does not: the list and
    the history are read by people, whatever the router makes of the value. Compatibility
    characters are folded first (a full-width ``＠`` counts).
    """
    seen = unicodedata.normalize("NFKC", part).translate(_AS_PARSERS_READ).lstrip(_SKIPPED_IN_FRONT)
    scheme = _SCHEME.match(seen)
    return (
        _colon_then_at(seen.partition("//")[2])
        or (scheme is not None and _colon_then_at(seen[scheme.end():]))
        or _LOGIN_AFTER_A_WORD.match(seen) is not None
    )


def _without_password(part: str) -> str:
    """A value with the password inside a URL hidden (``sftp://user:password@host/dir``, a
    commit archive's location), wherever the URL stands.

    The rule fails closed. A value that cannot hold a login with a password
    (_may_hold_a_login) is shown. One that can is shown with the mask in the
    password's place only when that place is certain: ``urlsplit``, the parser
    the router's own code reads a URL with, finds the password, no ``@``
    stands after the host part (so nothing typed as part of the password, with
    a ``/``, ``?`` or ``#`` in it, is left over), and the URL put together
    again reads as masked. Every other such value is hidden whole: what was
    typed is kept whether or not the router takes it, and a rule about where
    a password ends kept missing a shape.
    """
    if not _may_hold_a_login(part):
        return part
    try:
        parts = urlsplit(part)
        if parts.password is not None and "@" not in parts.path + parts.query + parts.fragment:
            login, _at, host = parts.netloc.rpartition("@")
            shown = parts._replace(netloc=f"{login.partition(':')[0]}:{MASK}@{host}").geturl()
            if urlsplit(shown).password == MASK:
                return shown
    except ValueError:
        pass  # the parser refuses the value, or what was put together from it: hidden whole
    return MASK


def masked(path: List[str], train: str) -> List[str]:
    """The path with everything after a node that holds a secret hidden.

    Everything, not only the next part: the secret can be an object's name
    (``snmp community <name> ...``) or sit a level further down
    (``isis area-password md5 <secret>``). An object's own name is never
    taken for a node (a user called ``password``). A path the release
    train's tree does not know is hidden after anything that could be one.
    The password inside a URL is hidden wherever the URL stands.
    """
    try:
        steps, value = tree.split_path(kinds.kinds_of(train), path)
    except (tree.PathError, ValueError):
        shown, hidden = [], False
        for part in path:
            shown.append(MASK if hidden else _without_password(part))
            hidden = hidden or part in SECRET_NODES or part in SECRET_LEAVES
        return shown
    shown, hidden = [], False
    for step in steps:
        shown.append(MASK if hidden else _without_password(step.name))
        if step.role != tree.TAG_VALUE and (
            step.name in SECRET_NODES or (step.role == tree.LEAF and step.name in SECRET_LEAVES)
        ):
            hidden = True
    if value is not None:
        shown.append(MASK if hidden else _without_password(value))
    return shown


def masked_node(path: List[str], value: Any, train: str) -> Any:
    """The node at ``path`` of a config tree with every secret in it hidden (``masked``).

    A name that is a secret (an SNMP community) is hidden with all that is
    under it, so several of them show as one.
    """
    if isinstance(value, dict):
        shown = {}
        for name, child in value.items():
            here = [*path, str(name)]
            seen = masked(here, train)[-1]
            shown[seen] = MASK if seen == MASK else masked_node(here, child, train)
        return shown
    if isinstance(value, list):
        return [masked_node(path, item, train) for item in value]
    return masked([*path, value], train)[-1] if isinstance(value, str) else value
