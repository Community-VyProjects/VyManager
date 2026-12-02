"""Hiding the secrets in config paths that are shown or kept for showing.

Used for the pending-changes list and for the history of commits: both show
operations as they were typed.
"""

import re
from typing import List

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


# A value that is a URL can carry a password of its own (``sftp://user:password@host/dir``, a
# commit archive's location): that part is hidden wherever the URL stands. The URL is taken
# apart the way the router's own parsing (Python's urlsplit) does it, not by a pattern of what
# a user or a password looks like: the host part ends at the first ``/``, ``?`` or ``#``; what
# stands before its last ``@`` is the login; the password is what follows the login's first ``:``.
_URL_START = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*://")
_AFTER_HOST = re.compile(r"[/?#]")


def _without_password(part: str) -> str:
    start = _URL_START.match(part)
    if start is None:
        return part
    rest = part[start.end():]
    end = _AFTER_HOST.search(rest)
    host_part, tail = (rest, "") if end is None else (rest[:end.start()], rest[end.start():])
    login, at, host = host_part.rpartition("@")
    user, colon, _password = login.partition(":")
    if not at or not colon:
        return part
    return f"{start.group()}{user}:{MASK}@{host}{tail}"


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
