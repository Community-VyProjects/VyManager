"""Op-mode ``show system connections``.

Both lab op trees have the command (``netstat -an``), so one class serves
every version. ``show system connections tcp`` is not used: it runs
``ss -t -r``, which prints host names in place of addresses.
"""
from dataclasses import dataclass
from ipaddress import IPv6Address, ip_address
from typing import List, Optional

from ..base import BaseFeatureMapper

# netstat cuts an address so that it fits, with ":<port>", into this many characters.
_CUT_AT = 23
_ESTABLISHED = "ESTABLISHED"


@dataclass(frozen=True)
class Connection:
    """One established TCP connection of the router. An address the table does not show in full is None."""

    local_address: Optional[str]
    local_port: str
    remote_address: Optional[str]


def _address(column: str) -> Optional[str]:
    """The address of an ``<address>:<port>`` column; None for one that is cut off or is none."""
    address = column.rpartition(":")[0]
    if len(column) >= _CUT_AT:
        return None
    try:
        parsed = ip_address(address)
    except ValueError:
        return None
    if isinstance(parsed, IPv6Address) and parsed.ipv4_mapped is not None:
        return str(parsed.ipv4_mapped)
    return str(parsed)


class SystemConnectionsMapper(BaseFeatureMapper):
    """Shared mapper for ``show system connections`` on every VyOS version."""

    def get_connections_show_path(self) -> List[str]:
        """Op path of ``show system connections``."""
        return ["system", "connections"]

    def parse_established(self, text: str) -> List[Connection]:
        """The established TCP connections of the command's table."""
        found: List[Connection] = []
        for line in text.splitlines():
            columns = line.split()
            if len(columns) != 6 or not columns[0].startswith("tcp") or columns[5] != _ESTABLISHED:
                continue
            local, remote = columns[3], columns[4]
            found.append(Connection(_address(local), local.rpartition(":")[2], _address(remote)))
        return found
