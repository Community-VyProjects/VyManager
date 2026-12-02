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
# commit archive's location): that part is hidden wherever the URL stands. The password runs
# to the last ``@`` before the path, as the router's own URL parsing reads it, so one typed
# with an ``@`` in it is hidden whole.
_URL_PASSWORD = re.compile(r"^([A-Za-z][A-Za-z0-9+.-]*://[^/?#@:]*):[^/?#]*@")


def _without_password(part: str) -> str:
    return _URL_PASSWORD.sub(lambda found: f"{found.group(1)}:{MASK}@", part)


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
