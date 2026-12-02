"""Hiding the secrets in config paths that are shown or kept for showing.

Used for the pending-changes list and for the history of commits: both show
operations as they were typed.
"""

from typing import List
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


def _without_password(part: str) -> str:
    """A value with the password inside a URL hidden (``sftp://user:password@host/dir``, a
    commit archive's location), wherever the URL stands.

    Whether a value holds one is asked of ``urlsplit`` itself, the parser the
    router's own code reads a URL with, not of a rule about what a URL, a
    login or a password looks like: such rules kept missing a shape (an ``@``
    in the login, a leading space, no scheme). The URL is then put together
    again around the mask, and checked: a value that would still not read as
    masked, or that the parser refuses while it has the look of a login, is
    hidden whole.
    """
    try:
        parts = urlsplit(part)
        password = parts.password
    except ValueError:
        return MASK if "@" in part else part
    if password is None:
        return part
    login, _at, host = parts.netloc.rpartition("@")
    user = login.partition(":")[0]
    try:
        shown = parts._replace(netloc=f"{user}:{MASK}@{host}").geturl()
        if urlsplit(shown).password == MASK:
            return shown
    except ValueError:
        pass  # the parser refuses what was put together: hidden whole, below
    # No value is known to get here. If one does, nothing of it is shown.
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
