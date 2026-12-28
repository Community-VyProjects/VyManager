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

from typing import Dict, List

from vyos_builders.value_checks import choice, fqdn, interface_name, ip_address, padded_number, secret

from ..salt_minion import SaltMinionMapper

BASE = ["service", "salt-minion"]

# Lab `allowed:` line for hash.
HASH_VALUES = ("md5", "sha1", "sha224", "sha256", "sha384", "sha512")

# Lab `numeric --range` on interval, in minutes.
RANGES_V1_4: Dict[str, Dict[str, int]] = {
    "interval": {"min": 1, "max": 1440},
}


def _is_ip_address(value: str) -> bool:
    """One address as the lab's ipaddrcheck takes it.

    A zone (`fe80::1%eth0`) and an IPv6 address with a dotted IPv4 tail
    (`::ffff:192.0.2.1`) are rejected there.
    """
    try:
        ip_address("address", value)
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

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_4.items()}}

    # ------------------------------------------------------------------
    # Service
    # ------------------------------------------------------------------

    def get_salt_minion_delete(self) -> List[str]:
        return list(BASE)

    # ------------------------------------------------------------------
    # Single-value leaves
    # ------------------------------------------------------------------

    def get_hash(self, value: str) -> List[str]:
        return BASE + ["hash", choice("hash", value, tuple(self.hash_values()))]

    def get_hash_delete(self) -> List[str]:
        return BASE + ["hash"]

    def get_id(self, value: str) -> List[str]:
        """Lab `txt`: the shared free-text rule (set, printable, no quote). The
        1.4 conf script writes `id` unescaped into the minion YAML, where a
        line separator (U+2028, U+0085) starts a new key."""
        return BASE + ["id", secret("minion ID", value)]

    def get_id_delete(self) -> List[str]:
        return BASE + ["id"]

    def get_interval(self, value: str) -> List[str]:
        return BASE + ["interval", padded_number("Interval in minutes", value, RANGES_V1_4["interval"])]

    def get_interval_delete(self) -> List[str]:
        return BASE + ["interval"]

    def get_master_key(self, value: str) -> List[str]:
        return BASE + ["master-key", secret("master key URL", value)]

    def get_master_key_delete(self) -> List[str]:
        return BASE + ["master-key"]

    def get_source_interface(self, name: str) -> List[str]:
        """The lab takes a name its regex matches OR one in /sys/class/net
        (`pim6reg`), so only the device can reject a name by existence."""
        return BASE + ["source-interface", interface_name("source-interface", name)]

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
        if _is_ip_address(address):
            return address
        try:
            return fqdn("address", address)
        except ValueError:
            raise ValueError("Invalid Salt master address") from None
