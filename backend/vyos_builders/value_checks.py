"""Lab value checks shared by the policy builders.

Each check raises ValueError before the op is queued, so the batch router
answers 400 with the text instead of the device refusing the set.
"""

import ipaddress
import re
import unicodedata
from typing import Literal, Mapping

# The lab regex `.{0,255}` of a policy description counts bytes: 85 three-byte
# characters pass, 86 do not (prefix-list, access-list, route-map and the BGP
# policy lists, 1.4 and 1.5).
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
    cannot be part of a CLI word.
    """
    if not value or any(ch.isspace() or unicodedata.category(ch) == "Cc" for ch in value):
        raise ValueError(f"{label} must not be empty or contain whitespace or control characters")
    return unquoted(label, value)


# Interface-type prefixes the lab `vrf-name` validator refuses at the start of
# a name, on 1.4 and 1.5. Its pattern breaks the `vtun` alternative across a
# line, so a name starting with vtun passes on both labs.
_VRF_RESERVED_PREFIXES = (
    "bond", "br", "dum", "eth", "lan", "eno", "ens", "enp", "enx", "gnv", "ipoe", "l2tp", "l2tpeth",
    "ppp", "pppoe", "peth", "tun", "vti", "vxlan", "wg", "wlan", "wwan",
)  # fmt: skip
VRF_NAME_MAX_LENGTH = 15


def vrf_name(label: str, value: str, characters: str | None) -> str:
    """A VRF name the lab `vrf-name` validator takes.

    At most 15 characters, not ``lo``, not starting with a digit or an
    interface-type prefix. ``characters`` is the character class of the
    version (1.5 takes letters, digits, hyphen and underscore only; 1.4 has no
    such rule and passes None).
    """
    word(label, value)
    if (
        len(value) > VRF_NAME_MAX_LENGTH
        or value == "lo"
        or value[0].isdecimal()
        or value.startswith(_VRF_RESERVED_PREFIXES)
        or (characters is not None and not re.fullmatch(characters, value))
    ):
        allowed = "" if characters is None else ", only letters, digits, hyphen and underscore"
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


def choice(label: str, value: str, allowed: tuple[str, ...]) -> str:
    if value not in allowed:
        raise ValueError(f"{label} must be one of: {', '.join(allowed)}")
    return value


# ASCII digits with no leading zero: the lab takes `010`, but `ip` reads it as octal 8.
_DECIMAL = re.compile(r"0|[1-9]\d{0,9}", re.ASCII)
# Prefix length without a leading zero.
_PREFIX_LENGTH = re.compile(r"0|[1-9]\d{0,2}", re.ASCII)


def number(label: str, value: str, bounds: Mapping[str, int]) -> str:
    """A plain decimal (no leading zero) inside the inclusive ``min``/``max`` bounds."""
    if not _DECIMAL.fullmatch(value) or not bounds["min"] <= int(value) <= bounds["max"]:
        raise ValueError(f"{label} must be a number from {bounds['min']} to {bounds['max']}")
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
