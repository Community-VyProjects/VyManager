"""VyOS 1.4 Salt Minion mapper.

``service salt-minion`` exists only on 1.4. Path methods do not re-check the
node: the builder already called ``require_node``.

Leaves under ``service salt-minion``:

  hash <md5|sha1|sha224|sha256|sha384|sha512>
  id <txt>
  interval <1-1440>
  master <ip|fqdn>              multi
  master-key <txt>
  source-interface <interface>
"""

from __future__ import annotations

import ipaddress
import re
from typing import List

from ..salt_minion import INTERVAL_MAX, INTERVAL_MIN, SaltMinionMapper

BASE = ["service", "salt-minion"]

# Lab `allowed:` line for hash.
HASH_VALUES = ("md5", "sha1", "sha224", "sha256", "sha384", "sha512")

# Lab fqdn validator. \Z and ASCII so a trailing newline cannot pass.
_FQDN = re.compile(r"[A-Za-z0-9][-.A-Za-z0-9]*\Z", re.ASCII)
# Interface names from the 1.4 source-interface node.def.
_INTERFACE = re.compile(
    r"(?:(?:bond|br|dum|en|ersp|eth|gnv|ifb|ipoe|lan|l2tp|l2tpeth|macsec|peth|ppp|pppoe|pptp|sstp|sstpc|tun|veth|vti|vtun|vxlan|wg|wlan|wwan)[0-9]+(?:\.\d+)?|pod-[-_a-zA-Z0-9]{1,11}|lo)\Z",
    re.ASCII,
)


def _text(value: str, label: str) -> str:
    """A free-text leaf: set, and no control character (a newline)."""
    if not value or any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in value):
        raise ValueError(f"Invalid {label}")
    return value


def _is_ip_address(value: str) -> bool:
    """One IPv4 or IPv6 address; a zone (`fe80::1%eth0`) is not one."""
    if "%" in value:
        return False
    try:
        ipaddress.ip_address(value)
    except ValueError:
        return False
    return True


class SaltMinionMapperV1_4(SaltMinionMapper):
    """Salt Minion mapper for VyOS 1.4."""

    # ------------------------------------------------------------------
    # Value lists
    # ------------------------------------------------------------------

    def hash_values(self) -> List[str]:
        return list(HASH_VALUES)

    # ------------------------------------------------------------------
    # Service
    # ------------------------------------------------------------------

    def get_salt_minion_delete(self) -> List[str]:
        return list(BASE)

    # ------------------------------------------------------------------
    # Single-value leaves
    # ------------------------------------------------------------------

    def get_hash(self, value: str) -> List[str]:
        if value not in self.hash_values():
            raise ValueError("Invalid hash algorithm")
        return BASE + ["hash", value]

    def get_hash_delete(self) -> List[str]:
        return BASE + ["hash"]

    def get_id(self, value: str) -> List[str]:
        return BASE + ["id", _text(value, "minion ID")]

    def get_id_delete(self) -> List[str]:
        return BASE + ["id"]

    def get_interval(self, value: str) -> List[str]:
        if not value.isascii() or not value.isdigit():
            raise ValueError("Invalid interval")
        if not INTERVAL_MIN <= int(value) <= INTERVAL_MAX:
            raise ValueError(f"Interval must be {INTERVAL_MIN}-{INTERVAL_MAX} minutes")
        return BASE + ["interval", value]

    def get_interval_delete(self) -> List[str]:
        return BASE + ["interval"]

    def get_master_key(self, value: str) -> List[str]:
        return BASE + ["master-key", _text(value, "master key URL")]

    def get_master_key_delete(self) -> List[str]:
        return BASE + ["master-key"]

    def get_source_interface(self, name: str) -> List[str]:
        if not _INTERFACE.match(name):
            raise ValueError("Invalid interface name")
        return BASE + ["source-interface", name]

    def get_source_interface_delete(self) -> List[str]:
        return BASE + ["source-interface"]

    # ------------------------------------------------------------------
    # Masters (multi)
    # ------------------------------------------------------------------

    def get_master(self, address: str) -> List[str]:
        return BASE + ["master", self._master(address)]

    def get_master_delete(self, address: str) -> List[str]:
        return self.get_master(address)

    def get_all_masters_delete(self) -> List[str]:
        return BASE + ["master"]

    # ------------------------------------------------------------------
    # Value checks
    # ------------------------------------------------------------------

    @staticmethod
    def _master(address: str) -> str:
        """IP address or host name, as the lab ip-address and fqdn validators take."""
        if _is_ip_address(address) or _FQDN.match(address):
            return address
        raise ValueError("Invalid Salt master address")
