"""Every interface type that serves adjust-mss and DAD bounds serves the ones a commit reaches.

Both labs (1.4.3 and rolling 1.5) pass ``adjust-mss 65535`` and
``ipv6 dup-addr-detect-transmits 2147483648`` at set and fail them at apply;
65534 and 2147483647 commit.
"""

import pytest

from vyos_mappers import CommandMapperRegistry

ROLLING = "2026.09.23-0027-rolling"
# The registered mappers that serve an adjust-mss range.
SERVING = {
    "interface_bonding",
    "interface_bridge",
    "interface_ethernet",
    "interface_geneve",
    "interface_l2tpv3",
    "interface_macsec",
    "interface_openvpn",
    "interface_pppoe",
    "interface_pseudo_ethernet",
    "interface_tunnel",
    "interface_virtual_ethernet",
    "interface_vti",
    "interface_vxlan",
    "interface_wireless",
    "interface_wwan",
    "wireguard",
}
# `interfaces pppoe` has no dup-addr-detect-transmits leaf.
NO_DAD = {"interface_pppoe"}


def _served(version):
    """Mapper key -> its ranges, for every registered mapper that serves an adjust-mss range."""
    found = {}
    for key, mapper in CommandMapperRegistry.get_all_mappers(version).items():
        ranges = getattr(mapper, "ranges", None)
        served = ranges() if callable(ranges) else ranges
        if isinstance(served, dict) and "adjust_mss" in served:
            found[key] = served
    return found


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_served_bounds_are_the_ones_a_commit_reaches(version):
    served = _served(version)
    assert set(served) == SERVING
    for key, ranges in served.items():
        assert ranges["adjust_mss"] == {"min": 536, "max": 65534}, key
        dad = ranges.get("dup_addr_detect_transmits")
        assert dad == (None if key in NO_DAD else {"min": 0, "max": 2147483647}), key
