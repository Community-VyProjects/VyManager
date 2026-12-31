"""Lab value checks shared by the builders and mappers that take client values.

Each check raises ValueError before the op is queued, so the batch router
answers 400 with the text instead of the device refusing the set. The public
constants are the lab bounds and patterns more than one feature reads
(capabilities serve them to the screen).
"""

import datetime
import ipaddress
import re
import unicodedata
from typing import Container, Literal, Mapping

# The lab regex `.{0,255}` of a policy description counts bytes: 85 three-byte
# characters pass, 86 do not (prefix-list, access-list, route-map, policy route,
# the BGP policy lists and firewall groups, 1.4 and 1.5).
DESCRIPTION_MAX_LENGTH = 255


def unquoted(label: str, value: str) -> str:
    """Both labs refuse a single or double quote in any config value at set."""
    if "'" in value or '"' in value:
        raise ValueError(f"{label} must not contain a quote character")
    return value


def word(label: str, value: str) -> str:
    """A name the builder passes through as one CLI word.

    Whitespace splits the routing daemon command (a list name with a space
    passes set and then fails the commit on both labs) and a control character
    cannot be part of a CLI word. Half of a surrogate pair is not text: it has
    no UTF-8 form to send.
    """
    if not value or any(ch.isspace() or unicodedata.category(ch) in ("Cc", "Cs") for ch in value):
        raise ValueError(f"{label} must not be empty or contain whitespace or control characters")
    return unquoted(label, value)


_OP_ARGUMENT = re.compile(r"(?!-)(?!(?:.*/)?\.{1,2}(?:/|$))[^=]+", re.DOTALL)


def op_argument(label: str, value: str) -> str:
    """A client value sent as one argument of an op-mode command (``show``, ``reset``).

    The routers' op wrapper evaluates an argument with a ``=`` as a shell assignment, so
    ``enp=$(...)`` runs the command inside, and looks an argument up as a path below the
    command's templates, where a ``.`` or ``..`` part leads to another command. The program
    behind the command reads a leading ``-`` as an option. Same on 1.4 and 1.5.
    """
    if not _OP_ARGUMENT.fullmatch(value):
        raise ValueError(f"{label} must not contain '=', start with '-' or hold a '.' or '..' path part")
    return value


# An interface leaf whose template takes any existing interface: only a shape
# that cannot reach the CLI as one word is refused (printable ASCII without a
# comma or a quote). Whether the interface exists is the device's check.
_INTERFACE_NAME = re.compile(r"(?:(?![,'\"])[\x21-\x7e])+")


def interface_name(label: str, value: str) -> str:
    if not _INTERFACE_NAME.fullmatch(value):
        raise ValueError(f"{label} must be an interface name")
    return value


def interface_names(label: str, value: str) -> str:
    """An interface match: a name or a pattern such as ``eth*``, or several joined by commas.

    The value goes to the router as it is. NAT, NAT66 and a policy route become an
    nftables set of the names, on 1.4 also a firewall rule, group and zone, and an
    lldp interface a pattern list. 1.5 takes a list in a firewall leaf as one literal
    name; it is not refused there, so a stored one can still be deleted or moved.
    A ``!`` inverts a rule match and leaves one name out of an lldp list. The labs
    commit a NAT rule with spaces beside a comma and with an empty item after the first.
    """
    first, *others = value.split(",")
    names = [first.rstrip(" ") if others else first, *(name.strip(" ") for name in others if name.strip(" "))]
    if any(name == "!" or not _INTERFACE_NAME.fullmatch(name) for name in names):
        raise ValueError(f"{label} must be an interface name")
    return value


def address_or_interface(label: str, value: str) -> str:
    """A leaf that takes one of the router's addresses or an interface."""
    try:
        return interface_name(label, value)
    except ValueError:
        raise ValueError(f"{label} must be an IP address or an interface name") from None


# Lab tag regexes of the objects other features name (the same on 1.4 and 1.5).
# The prefix-list one is also the tag regex of an extcommunity-list and a
# large-community-list name; capabilities serve its text to the screen.
PREFIX_LIST_NAME_PATTERN = r"[-_a-zA-Z0-9]+"
_ROUTE_MAP_NAME = re.compile(r"[-_a-zA-Z0-9][\w\-\.\+]*", re.ASCII)
_PREFIX_LIST_NAME = re.compile(PREFIX_LIST_NAME_PATTERN, re.ASCII)
_BFD_PROFILE_NAME = re.compile(r"[-_a-zA-Z0-9]{1,32}", re.ASCII)


def route_map_name(label: str, value: str) -> str:
    """A `policy route-map` name."""
    if not _ROUTE_MAP_NAME.fullmatch(value):
        raise ValueError(
            f"{label} must start with a letter, digit, hyphen or underscore and contain only "
            "letters, digits, hyphen, underscore, dot and plus"
        )
    return value


def prefix_list_name(label: str, value: str) -> str:
    """A `policy prefix-list` or `prefix-list6` name."""
    if not _PREFIX_LIST_NAME.fullmatch(value):
        raise ValueError(f"{label} may only contain letters, digits, hyphen and underscore")
    return value


def bfd_profile_name(label: str, value: str) -> str:
    """A `protocols bfd profile` name. The leaves that take one are free text
    on the lab, so a name no profile can have would commit and point at nothing."""
    if not _BFD_PROFILE_NAME.fullmatch(value):
        raise ValueError(f"{label} must be 1-32 letters, digits, hyphens or underscores")
    return value


def secret(label: str, value: str) -> str:
    """Free text the lab takes as one value: set, every character printable,
    and no quote. Used for passwords, keys and other free text (the
    salt-minion ``id`` and ``master-key``)."""
    if not value or not value.isprintable():
        raise ValueError(f"{label} must not be empty or contain control characters")
    return unquoted(label, value)


def limited_text(label: str, value: str, max_bytes: int) -> str:
    """Free text of one line the lab takes as ``.{1,max}``, which counts UTF-8 bytes. Spaces are part of it."""
    if any(unicodedata.category(ch) in ("Cc", "Cs") for ch in value) or not 1 <= len(value.encode("utf-8")) <= max_bytes:
        raise ValueError(f"{label} must be 1 to {max_bytes} bytes without control characters")
    return unquoted(label, value)


def ipv4_address(label: str, value: str) -> str:
    """A dotted IPv4 address as the lab ``ipv4-address`` validator takes it."""
    try:
        ipaddress.IPv4Address(value)
    except ValueError:
        raise ValueError(f"{label} must be an IPv4 address") from None
    return value


def ip_address(label: str, value: str) -> str:
    """An IPv4 or IPv6 address as the lab ``ip-address`` validator takes it:
    no prefix length, no zone index and no dotted IPv4 tail in an IPv6 value."""
    try:
        if "%" in value or (":" in value and "." in value):
            raise ValueError
        ipaddress.ip_address(value)
    except ValueError:
        raise ValueError(f"{label} must be an IPv4 or IPv6 address") from None
    return value


def host_address(label: str, value: str, ipv6_network: bool) -> str:
    """An address, or an address of a host with its prefix length (the lab ``ip-address`` and ``ip-host`` validators).

    An IPv4 network address below /31 is refused. So is an IPv6 one below /127 unless
    ``ipv6_network`` (1.5 takes it), and ``::/0`` always.
    """
    address, slash, length = value.partition("/")
    try:
        ip_address(label, address)
        if slash:
            if not _PREFIX_LENGTH.fullmatch(length):
                raise ValueError
            host = ipaddress.ip_interface(value)
            network = host.network
            if host.ip == network.network_address and network.prefixlen < network.max_prefixlen - 1:
                if host.version == 4 or not ipv6_network or network.prefixlen == 0:
                    raise ValueError
    except ValueError:
        raise ValueError(f"{label} must be the IPv4 or IPv6 address of a host, with or without a prefix length") from None
    return value


def listen_address(label: str, value: str) -> str:
    """An address a service can bind without an interface: an IPv6 link-local one
    is refused, with its zone index (``fe80::1%eth0``) or without."""
    address, zone, _interface = value.partition("%")
    parsed = ipaddress.ip_address(ip_address(label, address))
    if parsed.version == 6 and parsed.is_link_local:
        raise ValueError(f"{label} must not be an IPv6 link-local address")
    return ip_address(label, value) if zone else value


# Interface-type prefixes the lab `vrf-name` validator refuses at the start of
# a name, on 1.4 and 1.5. Its pattern breaks the `vtun` alternative across a
# line, so a name starting with vtun passes on both labs.
VRF_RESERVED_PREFIXES = (
    "bond", "br", "dum", "eth", "lan", "eno", "ens", "enp", "enx", "gnv", "ipoe", "l2tp", "l2tpeth",
    "ppp", "pppoe", "peth", "tun", "vti", "vxlan", "wg", "wlan", "wwan",
)  # fmt: skip
VRF_NAME_MAX_LENGTH = 15


def vrf_name(label: str, value: str, characters: str | None) -> str:
    """A VRF name the lab `vrf-name` validator takes.

    At most 15 characters, not ``lo``, not starting with a digit or an
    interface-type prefix. ``characters`` is the regex the whole name has to
    match on the version (``vyos_mappers/vrf_names.py``); None where a leaf
    only names a VRF and the version's validator has no such rule (1.4).
    """
    word(label, value)
    if (
        len(value) > VRF_NAME_MAX_LENGTH
        or value == "lo"
        or value[0].isdecimal()
        or value.startswith(VRF_RESERVED_PREFIXES)
        or (characters is not None and not re.fullmatch(characters, value))
    ):
        allowed = "" if characters is None else ", only letters, digits, hyphen and underscore and starting with a letter"
        raise ValueError(
            f"{label} must be a VRF name: at most {VRF_NAME_MAX_LENGTH} characters{allowed}, "
            "not lo, and not starting with a digit or an interface type"
        )
    return value


def description(value: str) -> str:
    # `.` takes no line break.
    if len(value.encode("utf-8")) > DESCRIPTION_MAX_LENGTH or "\n" in value or "\r" in value:
        raise ValueError(f"description must be one line of at most {DESCRIPTION_MAX_LENGTH} bytes")
    return unquoted("description", value)


# A longer list (the time zones) is counted in the text, not written out.
_LISTED_CHOICES = 300


def choice(label: str, value: str, allowed: tuple[str, ...]) -> str:
    if value not in allowed:
        if len(allowed) > _LISTED_CHOICES:
            raise ValueError(f"{label} must be one of the {len(allowed)} allowed values")
        raise ValueError(f"{label} must be one of: {', '.join(allowed)}")
    return value


def supported(label: str, value: str, allowed: Container[str]) -> str:
    """The gate of a list the mapper serves for this device (a redistribute source, an address
    family, a leaf of a family): the answer names the refused value, where ``choice`` writes out
    the allowed ones."""
    if value not in allowed:
        raise ValueError(f"{label} {value} is not supported on this device")
    return value


# ASCII digits with no leading zero.
_PLAIN_DECIMAL = re.compile(r"0|[1-9]\d*", re.ASCII)
# Digits with an optional fraction.
_DECIMAL = re.compile(r"\d+(?:\.\d+)?", re.ASCII)
# Prefix length without a leading zero.
_PREFIX_LENGTH = re.compile(r"0|[1-9]\d{0,2}", re.ASCII)


def _in_bounds(label: str, digits: str, bounds: Mapping[str, int]) -> None:
    """Refuse ``digits`` (ASCII digits with no leading zero) outside the inclusive bounds."""
    # The length is read first: a number longer than the upper bound is outside it, however long.
    if len(digits) > len(str(bounds["max"])) or not bounds["min"] <= int(digits) <= bounds["max"]:
        raise ValueError(f"{label} must be a number from {bounds['min']} to {bounds['max']}")


def number(label: str, value: str, bounds: Mapping[str, int]) -> str:
    """A number the op writes, inside the inclusive ``min``/``max`` bounds: a plain decimal.

    The rule of every numeric leaf value and of a new numeric tag. Both labs
    take ``010`` at set and store it as typed, and what reads the stored text
    does not agree on it: ``ip`` reads a leading zero as octal (a VRF table
    ``0201`` commits and creates table 129). So nothing is written padded; the
    screens send a typed number without its leading zeros.
    """
    if not _PLAIN_DECIMAL.fullmatch(value):
        raise ValueError(f"{label} must be a number from {bounds['min']} to {bounds['max']}")
    _in_bounds(label, value, bounds)
    return value


def decimal_number(label: str, value: str, bounds: Mapping[str, int]) -> str:
    """A number of a ``--float`` leaf: digits with an optional fraction, inside the inclusive bounds."""
    if not _DECIMAL.fullmatch(value) or not bounds["min"] <= float(value) <= bounds["max"]:
        raise ValueError(f"{label} must be a decimal number from {bounds['min']} to {bounds['max']}")
    return value


def stored_number(label: str, value: str, bounds: Mapping[str, int]) -> str:
    """A number that names what may already be on the router: leading zeros are taken.

    The rule of a numeric tag in a path (a rule, an access-list, a key id), of
    a leaf that picks such a tag by its spelling (an access-list number), and
    of the value a delete names. The CLI stores ``010`` as its own tag beside
    ``10``, so the op has to take the spelling the device holds; ``number`` is
    the rule of everything written new. A route-map ``continue`` or ``on-match
    goto`` is not a pick: it holds a rule's number as a number (FRR reads it as
    one), so it is a written value and takes ``number``.
    """
    # ASCII digits only: ``isdigit`` alone takes every digit of Unicode.
    if not (value.isascii() and value.isdigit()):
        raise ValueError(f"{label} must be a number from {bounds['min']} to {bounds['max']}")
    _in_bounds(label, value.lstrip("0") or "0", bounds)
    return value


def ospf_area_id(value: str, bounds: Mapping[str, int]) -> str:
    """An OSPF or OSPFv3 area ID as both labs take it: a decimal in the bounds or an IPv4 address."""
    text = str(value).strip()
    try:
        # Only an address has a dot.
        if "." in text:
            return ipv4_address("area_id", text)
        return stored_number("area_id", text, bounds)
    except ValueError:
        raise ValueError(f"area_id must be {bounds['min']}-{bounds['max']} or an IPv4 address") from None


def number_or_span(label: str, value: str, bounds: Mapping[str, int]) -> str:
    """A number, or two joined by ``-`` with the first not above the second.

    Both labs take a backwards span at set and then fail the commit.
    """
    ends = value.split("-")
    try:
        if len(ends) > 2:
            raise ValueError
        for end in ends:
            number(label, end, bounds)
    except ValueError:
        raise ValueError(f"{label} must be a number from {bounds['min']} to {bounds['max']}, or a range") from None
    if int(ends[0]) > int(ends[-1]):
        raise ValueError(f"{label} must be a range whose first number is not above the last")
    return value


def address_or_prefix(label: str, value: str, family: Literal["ipv4", "ipv6"]) -> str:
    """An address, or a prefix with no host bits set, of one family.

    As the lab validators take it: no zone index, no leading-zero octet, and no
    dotted IPv4 tail in an IPv6 value.
    """
    address, slash, length = value.partition("/")
    try:
        if "%" in value or (family == "ipv6" and "." in address):
            raise ValueError
        if slash and not _PREFIX_LENGTH.fullmatch(length):
            raise ValueError
        if family == "ipv6":
            ipaddress.IPv6Network(value, strict=True)
        else:
            ipaddress.IPv4Network(value, strict=True)
    except ValueError:
        name = "IPv6" if family == "ipv6" else "IPv4"
        raise ValueError(f"{label} must be an {name} address, or an {name} prefix with no host bits set") from None
    return value


def ip_address_or_prefix(label: str, value: str) -> str:
    """An address, or a prefix with no host bits set, of either family."""
    try:
        # Only an IPv6 value has a colon.
        return address_or_prefix(label, value, "ipv6" if ":" in value else "ipv4")
    except ValueError:
        raise ValueError(f"{label} must be an IPv4 or IPv6 address, or a prefix with no host bits set") from None


def address_or_range(label: str, value: str, family: Literal["ipv4", "ipv6"]) -> str:
    """One address, or two joined by ``-`` with the first not above the second."""
    ends = value.split("-")
    try:
        if len(ends) > 2 or "/" in value:
            raise ValueError
        for end in ends:
            address_or_prefix(label, end, family)
    except ValueError:
        name = "IPv6" if family == "ipv6" else "IPv4"
        raise ValueError(f"{label} must be an {name} address or range") from None
    first, last = ipaddress.ip_address(ends[0]), ipaddress.ip_address(ends[-1])
    if int(first) > int(last):
        raise ValueError(f"{label} must be a range whose first address is not above the last")
    return value


def prefix(label: str, value: str, family: Literal["ipv4", "ipv6"]) -> str:
    """A prefix with its length written out and no host bits set."""
    try:
        if "/" not in value:
            raise ValueError
        return address_or_prefix(label, value, family)
    except ValueError:
        name = "IPv6" if family == "ipv6" else "IPv4"
        raise ValueError(f"{label} must be an {name} prefix with no host bits set") from None


PORT = {"min": 1, "max": 65535}
# IP protocol numbers the lab ``ip-protocol`` validator takes.
IP_PROTOCOL = {"min": 0, "max": 255}
# A name of the router's /etc/services; whether it is listed there is the device's check.
_SERVICE_NAME = re.compile(r"[a-z][a-z0-9_-]*", re.ASCII | re.IGNORECASE)


def port_or_range(label: str, value: str) -> str:
    """A port number, a service name, or two port numbers joined by ``-``."""
    if _SERVICE_NAME.fullmatch(value):
        return value
    ends = value.split("-")
    if len(ends) == 2 and all(_PLAIN_DECIMAL.fullmatch(end) for end in ends):
        # Two numbers: the span check names what is wrong with them.
        return number_or_span(label, value, PORT)
    try:
        return number(label, value, PORT)
    except ValueError:
        raise ValueError(
            f"{label} must be a port from {PORT['min']} to {PORT['max']}, a port range or a service name"
        ) from None


def port_list(label: str, value: str) -> str:
    """Comma-separated ports, port ranges and service names, without spaces."""
    for entry in value.split(","):
        port_or_range(label, entry)
    return value


# What a firewall and a WAN rule match on: each ``match_*`` check takes a leading ``!``, which inverts the match.


def match_address(label: str, value: str, family: Literal["ipv4", "ipv6"]) -> str:
    """An address, prefix or range.

    An IPv6 prefix may have host bits set (``2001:db8::1/64``); an IPv4 one may not.
    """
    plain = value.removeprefix("!")
    if family == "ipv6" and "/" in plain:
        address, _, length = plain.partition("/")
        address_or_prefix(label, address, "ipv6")
        address_or_prefix(label, f"::/{length}", "ipv6")
        return value
    (address_or_range if "-" in plain else address_or_prefix)(label, plain, family)
    return value


def match_ports(label: str, value: str) -> str:
    """Comma-separated ports, ranges and service names; one leading ``!`` inverts them all."""
    port_list(label, value.removeprefix("!"))
    return value


def firewall_group_name(label: str, value: str) -> str:
    word(label, value)
    if value.startswith("!"):
        raise ValueError(f"{label} must be a group name")
    return value


def match_group(label: str, value: str) -> str:
    firewall_group_name(label, value.removeprefix("!"))
    return value


def match_protocol(value: str, names: tuple[str, ...]) -> str:
    """A protocol name, or a number (which takes no ``!``)."""
    if value == "!all":
        raise ValueError("protocol all cannot be inverted")
    try:
        if value.isdecimal():
            return number("protocol", value, IP_PROTOCOL)
        choice("protocol", value.removeprefix("!"), names)
    except ValueError:
        raise ValueError(
            f"protocol must be a number from {IP_PROTOCOL['min']} to {IP_PROTOCOL['max']}, "
            f"or a name with an optional '!', one of: {', '.join(names)}"
        ) from None
    return value


_MAC_ADDRESS = re.compile(r"([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}")


def mac_address(label: str, value: str) -> str:
    if not _MAC_ADDRESS.fullmatch(value):
        raise ValueError(f"{label} must be a MAC address such as 00:11:22:33:44:55")
    return value


_FQDN = re.compile(r"[A-Za-z0-9][-.A-Za-z0-9]*")


def fqdn(label: str, value: str) -> str:
    """The lab `fqdn` validator: a letter or digit, then letters, digits, ``-`` and ``.``."""
    if not _FQDN.fullmatch(value):
        raise ValueError(
            f"{label} must be a domain name: letters, digits, hyphens and dots, starting with a letter or digit"
        )
    return value


# After the last `@` of the authority, at least one character that is not the port's colon.
_HTTP_URL = re.compile(r"https?://(?:[^/?#]*@)?[^/?#:@][^/?#@]*(?:[/?#].*)?", re.IGNORECASE | re.DOTALL)


def http_url(label: str, value: str) -> str:
    """An HTTP(S) URL that names a host, as one CLI word; the device checks the rest of it."""
    if not _HTTP_URL.fullmatch(value):
        raise ValueError(f"{label} must start with http:// or https:// and name a host")
    return word(label, value)


_TIME_UNITS = {"s": 1, "m": 60, "h": 3600, "d": 86400, "w": 604800}
# The count is a written number: a plain decimal, as in ``number``.
_TIME_PART = re.compile(f"({_PLAIN_DECIMAL.pattern})([smhdw])", re.ASCII)


def seconds_or_units(label: str, value: str, bounds: Mapping[str, int]) -> str:
    """Seconds, or numbers with a time unit (``4h``, ``1d12h``), inside the bounds in seconds."""
    try:
        if not re.fullmatch(f"(?:{_TIME_PART.pattern})+", value, re.ASCII):
            return number(label, value, bounds)
        total = sum(int(count) * _TIME_UNITS[unit] for count, unit in _TIME_PART.findall(value))
        if not bounds["min"] <= total <= bounds["max"]:
            raise ValueError
    except ValueError:
        raise ValueError(
            f"{label} must be from {bounds['min']} to {bounds['max']} seconds, "
            "as a number or with the units s, m, h, d and w (4h, 1d12h)"
        ) from None
    return value


def iso_date(label: str, value: str) -> str:
    """A ``YYYY-MM-DD`` calendar date; the lab checks only the digits at set."""
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value, re.ASCII):
            raise ValueError
        datetime.date.fromisoformat(value)
    except ValueError:
        raise ValueError(f"{label} must be a date such as 2026-01-31") from None
    return value


def clock_time(label: str, value: str) -> str:
    """``HH:MM`` or ``HH:MM:SS``; the lab takes an hour up to 29 at set."""
    if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?", value, re.ASCII):
        raise ValueError(f"{label} must be a time such as 08:30 or 08:30:00")
    return value


def ipv6_address(label: str, value: str) -> str:
    """An IPv6 address as the lab ``ipv6-address`` validator takes it: no
    prefix length, no zone index and no dotted IPv4 tail."""
    try:
        if "%" in value or "." in value:
            raise ValueError
        ipaddress.IPv6Address(value)
    except ValueError:
        raise ValueError(f"{label} must be an IPv6 address") from None
    return value
