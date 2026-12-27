"""Bounds of the ``ip`` / ``ipv6`` leaves whose top fails only at apply.

Every interface type has these leaves with the same validators, and the shared
interface code of both labs (1.4 and 1.5) refuses the end of what they accept,
so the range a commit reaches is narrower than ``val_help``.
"""

from typing import Dict

# ``adjust-mss``: 65535 becomes the nft rule ``maxseg size 65536-65535``.
ADJUST_MSS_RANGE: Dict[str, int] = {"min": 536, "max": 65534}

# ``ipv6 dup-addr-detect-transmits``: the kernel sysctl is a signed int.
DAD_TRANSMITS_RANGE: Dict[str, int] = {"min": 0, "max": 2147483647}
