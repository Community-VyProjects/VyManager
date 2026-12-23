"""
System Connections — parser of the op-mode ``show system connections`` output.

The command is ``netstat -an`` on both labs::

    Proto Recv-Q Send-Q Local Address           Foreign Address         State
    tcp        0      0 198.51.100.2:443        203.0.113.10:50026      ESTABLISHED

Used by ``wan_access`` to see which address VyManager's own API call comes from, and which it goes to.
"""

from dataclasses import dataclass
from ipaddress import IPv6Address, ip_address
from typing import List, Optional

# netstat cuts an address so that it fits, with ":<port>", into this many characters.
_CUT_AT = 23
_ESTABLISHED = "ESTABLISHED"


@dataclass(frozen=True)
class Connection:
    """One established TCP connection of the router; an address is None when the table may not show it in full."""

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


def parse_established(text: str) -> List[Connection]:
    """The established TCP connections of the command's table."""
    found: List[Connection] = []
    for line in text.splitlines():
        columns = line.split()
        if len(columns) != 6 or not columns[0].startswith("tcp") or columns[5] != _ESTABLISHED:
            continue
        local, remote = columns[3], columns[4]
        found.append(Connection(_address(local), local.rpartition(":")[2], _address(remote)))
    return found
