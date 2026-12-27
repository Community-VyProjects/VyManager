"""Neighbor addresses in the live BGP summary.

VyOS turns each run of ``.``/``:`` in a result key into one ``_``, so the peer
``2001:db8::1`` arrives as ``2001_db8_1``.
"""

import asyncio

from dashboard_broadcaster import DeviceDataBroadcaster


class _Service:
    def get_full_config(self, refresh=False):
        neighbors = ["2001:db8::1", "2001:0DB8:0000::0002", "::1", "192.0.2.1", "eth1.100"]
        return {"protocols": {"bgp": {"neighbor": {n: {} for n in neighbors}}}}

    def get_version(self):
        return "1.5"


def _summary(peers):
    result = {"ipv6_unicast": {"peers": {key: {"id_type": kind} for key, kind in peers.items()}}}
    return {"Bgp": {"success": True, "data": {"result": result}}}


def test_configured_neighbors_keep_their_address():
    async def scenario():
        broadcaster = DeviceDataBroadcaster("instance", service=_Service())
        pushed = []
        broadcaster._push_to_all = pushed.append
        await broadcaster._refresh_config_state()
        broadcaster._broadcast_bgp(_summary({
            "2001_db8_1": "ipv6",
            "2001_db8_2": "ipv6",
            "1": "ipv6",
            "192_0_2_1": "ipv4",
            "eth1_100": "interface",
            "198_51_100_7": "ipv4",  # a dynamic peer, not in the config
        }))
        family = pushed[-1]["data"]["address_families"][0]
        assert sorted(peer["neighbor"] for peer in family["peers"]) == sorted([
            "2001:db8::1", "2001:db8::2", "::1", "192.0.2.1", "eth1.100", "198.51.100.7",
        ])

    asyncio.run(scenario())
