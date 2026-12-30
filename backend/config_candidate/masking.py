"""Hiding the secrets in config paths that are shown or kept for showing.

Used for the pending-changes list and for the history of commits, which show
operations as they were typed, for the unsaved changes, which show nodes of
the running config (``masked_node``), and for the error of a commit, in which
the router can quote both (``without_secrets``).
"""

import re
import unicodedata
from collections import deque
from typing import Any, Dict, Iterable, List, Tuple
from urllib.parse import urlsplit

from config_candidate import kinds, restore, tree
from config_state import node_at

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
# The nodes and leaves whose value is a URL, a host, a host's address or a domain (not only a
# network, a prefix or a range). None of these is written with a ``:`` and an ``@`` behind it, but
# for a URL's path or query, so there a login needs no scheme in front to be hidden
# (``user:password@host``); elsewhere such a text can be a banner or an image name. A name that also
# stands for free text or a command is written with the node over it: ``service snmp location`` is
# free text, a WireGuard ``peer`` an alias. tests/test_pending_changes.py walks both trees and fails
# on a name that looks like one of these and is neither here nor in its list of names known not to
# be.
URL_OR_HOST_NODES = frozenset({
    "address", "agent-address", "aggregator ip", "alias", "allow-origin", "append-domain", "authoritative-domain",
    "axfr", "bfd peer", "bootfile-name", "bootfile-server", "browse-domain", "cache", "cache-peer",
    "captive-portal", "capwap-controller", "client ip", "collector", "commit-archive location", "default-router",
    "dhcp-relay", "dns-server", "dnssl", "domain-block", "domain-name", "domain-noncache", "domain-search",
    "edns-subnet-allow-list", "exclude-throttle-address", "excluded-address", "forward-domain", "forwarding domain",
    "fqdn", "gateway", "gateway ipv4", "gateway ipv6", "gateway-address", "giaddr", "health-check ping",
    "hello-source-address", "host", "host-name", "hostname", "ignore-address", "inet", "interface peer",
    "ip-address", "ip-next-hop", "ipv6-address", "ipv6-next-hop global", "ipv6-next-hop local", "issuer",
    "join source", "jwks-url", "listen-address", "local-address", "local-block", "local-block-url", "local-host",
    "local-ok", "local-ok-url", "management-address", "match peer", "multi-hop source", "multicast", "name-server",
    "nas-ip-address", "nbma", "nbma-address", "nbma-domain-name", "neighbor", "neighbor-proxy arp",
    "neighbor-proxy nd", "next-hop", "nexthop", "nis-domain", "nis-server", "nisplus-domain", "nisplus-server",
    "ntp-server", "options domain", "outgoing-address", "outside-address", "peer-address", "permitted-peer",
    "pop-server", "qualifying-suffix", "query-name", "real-server", "records a", "records aaaa", "records cname",
    "records mx", "records naptr", "records ns", "records ptr", "records spf", "records srv", "records txt",
    "recursion-exclude-address", "redirect-location", "redirect-url", "registry", "reject", "remote",
    "remote-address", "remote-host", "replacement", "reverse-domain", "router-address", "salt-minion master",
    "server", "server-active", "server-identifier", "set src", "sip-server", "smtp-server", "smux-peer",
    "sntp-server", "source-address", "source-group domain", "source-peer", "split-dns", "static-ip", "target",
    "tftp-server", "tftp-server-name", "time-server", "transport-ipv4-address", "transport-ipv6-address",
    "trap-source", "trap-target", "tunnel-ip", "twice-nat-address", "unifi-controller", "update-source", "uri",
    "url", "virtual-address", "virtual-server", "wins-server", "wpad-url", "zone", "zone-cache",
})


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
# A URL's scheme with its slashes: the ``:`` in it is not a login's (``sftp://user@host``), and
# what stands behind it is looked at as after any ``//``.
_SCHEME_AND_SLASHES = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*://")


def _colon_then_at(text: str) -> bool:
    return "@" in text.partition(":")[2]


def _may_hold_a_login(part: str, url_or_host: bool) -> bool:
    """Whether some URL parser can read a login with a password in a value: a ``:`` with an
    ``@`` somewhere behind it, after a ``//`` or after one of the web's schemes in front; or
    a plain ``word:user:password@`` in front. In the value of a URL_OR_HOST_NODES node
    (``url_or_host``) nothing has to stand in front: ``user:password@host`` is a login for a
    program that guesses the scheme.

    The web's schemes are for browser-style parsers, which read ``http:user:password@host`` and
    ``http:\\\\user:password@host`` as logins although the router's own does not: the list and
    the history are read by people, whatever the router makes of the value. Compatibility
    characters are folded first (a full-width ``＠`` counts).
    """
    seen = unicodedata.normalize("NFKC", part).translate(_AS_PARSERS_READ).lstrip(_SKIPPED_IN_FRONT)
    scheme = _SCHEME.match(seen)
    return (
        (url_or_host and _SCHEME_AND_SLASHES.match(seen) is None and _colon_then_at(seen))
        or _colon_then_at(seen.partition("//")[2])
        or (scheme is not None and _colon_then_at(seen[scheme.end():]))
        or _LOGIN_AFTER_A_WORD.match(seen) is not None
    )


def _without_password(part: str, url_or_host: bool = False) -> str:
    """A value with the password inside a URL hidden (``sftp://user:password@host/dir``, a
    commit archive's location), wherever the URL stands. In the value of a
    URL_OR_HOST_NODES node (``url_or_host``) a login with no URL around it is hidden too.

    The rule fails closed. A value that cannot hold a login with a password
    (_may_hold_a_login) is shown. One that can is shown with the mask in the
    password's place only when that place is certain: ``urlsplit``, the parser
    the router's own code reads a URL with, finds the password, no ``@``
    (nor a full-width one) stands after the host part (so nothing typed as
    part of the password, with a ``/``, ``?`` or ``#`` in it, is left over),
    and the URL put together again reads as masked. Every other such value is hidden whole: what was
    typed is kept whether or not the router takes it, and a rule about where
    a password ends kept missing a shape.
    """
    if not _may_hold_a_login(part, url_or_host):
        return part
    try:
        parts = urlsplit(part)
        behind_the_host = unicodedata.normalize("NFKC", parts.path + parts.query + parts.fragment)
        if parts.password is not None and "@" not in behind_the_host:
            login, _at, host = parts.netloc.rpartition("@")
            shown = parts._replace(netloc=f"{login.partition(':')[0]}:{MASK}@{host}").geturl()
            if urlsplit(shown).password == MASK:
                return shown
    except ValueError:
        pass  # the parser refuses the value, or what was put together from it: hidden whole
    return MASK


def _follows_a_url_or_host_node(path: List[str], index: int) -> bool:
    """Whether the part at ``index`` is the value of a URL_OR_HOST_NODES node.

    The node over it is the part before it, or the one before that when an
    object's name stands between them (``bfd peer``, ``client <name> ip``).
    """
    if index == 0:
        return False
    *over, name = path[max(index - 3, 0):index]
    return name in URL_OR_HOST_NODES or any(f"{node} {name}" in URL_OR_HOST_NODES for node in over)


def _parts(path: List[str], train: str) -> List[Tuple[str, str, bool]]:
    """Each part of the path, what ``masked`` shows for it, and whether it is a config node's name."""
    try:
        steps, value = tree.split_path(kinds.kinds_of(train), path)
    except (tree.PathError, ValueError):
        parts, hidden = [], False
        for index, part in enumerate(path):
            shown = MASK if hidden else _without_password(part, _follows_a_url_or_host_node(path, index))
            parts.append((part, shown, False))
            hidden = hidden or part in SECRET_NODES or part in SECRET_LEAVES
        return parts
    parts, hidden = [], False
    for index, step in enumerate(steps):
        shown = MASK if hidden else _without_password(step.name, _follows_a_url_or_host_node(path, index))
        parts.append((step.name, shown, step.role != tree.TAG_VALUE))
        if step.role != tree.TAG_VALUE and (
            step.name in SECRET_NODES or (step.role == tree.LEAF and step.name in SECRET_LEAVES)
        ):
            hidden = True
    if value is not None:
        shown = MASK if hidden else _without_password(value, _follows_a_url_or_host_node(path, len(steps)))
        parts.append((value, shown, False))
    return parts


def masked(path: List[str], train: str) -> List[str]:
    """The path with everything after a node that holds a secret hidden.

    Everything, not only the next part: the secret can be an object's name
    (``snmp community <name> ...``) or sit a level further down
    (``isis area-password md5 <secret>``). An object's own name is never
    taken for a node (a user called ``password``). A path the release
    train's tree does not know is hidden after anything that could be one.
    The password inside a URL is hidden wherever the URL stands, and a login
    without a scheme (``user:password@host``) where the value is a URL or a host.
    """
    return [shown for _part, shown, _is_name in _parts(path, train)]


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


# A secret shorter than this is hidden in a text only where it stands as a word of its own:
# hiding a container variable's ``1`` or a community ``lab`` everywhere would make the text
# unreadable (``10.0.0.1``, ``label``). So is one that reads as an address: ``10.0.0.1`` is
# not in ``10.0.0.10``.
_SHORT_SECRET = 8
_ADDRESS = re.compile(r"[0-9A-Fa-f./:-]*[.:][0-9A-Fa-f./:-]*")
_WORD_BEFORE = re.compile(r"\w[./-]?\Z")
_WORD_AFTER = re.compile(r"[./-]?\w")
# What an address, a MAC or a pair of ports around it is made of; none is longer than _LONGEST_ADDRESS.
_ADDRESS_BEFORE = re.compile(r"[\w./:-]*\Z")
_ADDRESS_AFTER = re.compile(r"[\w./:-]*")
_LONGEST_ADDRESS = 64


def _stands_alone(text: str, start: int, end: int) -> bool:
    """Whether ``text[start:end]`` is a word of its own, not a part of a longer word or an address."""
    before, after = text[max(start - _LONGEST_ADDRESS, 0):start], text[end:end + _LONGEST_ADDRESS]
    if _WORD_BEFORE.search(before) or _WORD_AFTER.match(after):
        return False
    if after.startswith("@"):  # the password of a login, whatever the user is called
        return True
    left, right = _ADDRESS_BEFORE.search(before), _ADDRESS_AFTER.match(after)
    beside = [left.group() if left else "", right.group() if right else ""]
    # Not alone in ``2001:db8::1``, ``00:50:56:aa:bb:01`` or ``8080:80``; alone in ``value:1`` and ``bad:1``.
    return not (
        (beside[0].endswith(":") or beside[1].startswith(":"))
        and re.search(r"\d|::", " ".join(beside))
        and _ADDRESS.fullmatch(text[start:end].join(beside))
    )


def _secrets_in(paths: Iterable[List[str]], train: str) -> Dict[str, str]:
    """The values in these paths that are not shown as they are, each with what is shown for it."""
    found: Dict[str, str] = {}
    for path in paths:
        for part, shown, is_name in _parts(path, train):
            if is_name or shown == part:
                continue
            if shown == MASK:
                found[part] = MASK  # also where the same URL stands elsewhere and is shown but for its password
            else:
                found.setdefault(part, shown)
                found[urlsplit(part).password or part] = MASK  # it can be quoted without the URL
    return found


def without_secrets(
    text: str, operations: Iterable[tree.Operation], configs: Iterable[tree.Config], train: str,
) -> str:
    """The router's error text for these operations with every secret it quotes hidden.

    The router quotes values as they are: the whole path it does not take
    (``Configuration path: [service snmp community <name> ...] is not valid``),
    or a value its own check names, which need not be one of the operations'
    (``Key "<key>" for source-address ... is already used``). So what is hidden
    is every secret of the operations, and every secret ``configs`` (the
    router's, as read at different times) hold in the same parts of the
    config, by the first two names of the operations' paths. The router folds
    its messages into lines, within a long word too, so a secret is found
    whatever whitespace is in it. The time this takes grows with the length
    of the text times the secrets': the caller limits the text.
    """
    paths = [[str(part) for part in operation["path"]] for operation in operations]
    features = {tuple(path[:2]) for path in paths}
    for config in configs:
        for feature in features:
            node = node_at(config, feature)
            if isinstance(node, dict):
                paths.extend(operation["path"] for operation in restore.operations_between({}, node, feature))

    at = [index for index, character in enumerate(text) if not character.isspace()]
    folded = "".join(text[index] for index in at)
    # (start, end, what is shown, the secret without whitespace)
    spans: List[Tuple[int, int, str, str]] = []
    for secret, shown in _secrets_in(paths, train).items():
        wanted = "".join(secret.split())
        # The length first: the pattern takes long on a long value of dots.
        an_address = len(wanted) <= _LONGEST_ADDRESS and _ADDRESS.fullmatch(wanted)
        anywhere = len(wanted) >= _SHORT_SECRET and not an_address
        found = folded.find(wanted) if wanted else -1
        while found >= 0:
            start, end = at[found], at[found + len(wanted) - 1] + 1
            if anywhere or _stands_alone(text, start, end):
                if spans and spans[-1][3] == wanted and start < spans[-1][1]:
                    # A value that repeats itself (``aaaa``) is found at every character: one span.
                    spans[-1] = (spans[-1][0], end, MASK, wanted)
                else:
                    spans.append((start, end, shown, wanted))
            found = folded.find(wanted, found + 1)

    out, done = "", 0
    pending = deque(sorted(spans, key=lambda span: (span[0], -span[1])))
    while pending:
        start, end, shown, _secret = pending.popleft()
        shown_folded = "".join(shown.split())
        while pending and pending[0][0] < end:  # one in another, or two that overlap
            _start, other_end, _shown, inner = pending.popleft()
            if other_end > end or (shown != MASK and inner in shown_folded):
                end, shown = max(end, other_end), MASK
        out, done = out + text[done:start] + shown, end
    return out + text[done:]
