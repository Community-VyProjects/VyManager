"""
VRF OSPFv3 Command Mapper

``vrf name <NAME> protocols ospfv3`` is the global ``protocols ospfv3`` tree on
both labs, with the same leaves on VyOS 1.4 and 1.5. VRF OSPFv3 ops run the
global ``Ospfv3BatchBuilder`` first, and its mapper owns every path that
builder serves.

This mapper holds only the op and verb pairs the global builder has no method
for, which VRF dispatch falls back to by name:

- the delete of ``area <id> area-type stub`` and of ``area-type nssa`` (the
  global builder deletes the whole ``area-type`` node);
- ``parameters router-id`` under the op name the VRF screen sends
  (``parameters_router_id``; the global op is ``router_id``).
"""

from typing import List

from ..base import BaseFeatureMapper


class VrfOspfv3Mapper(BaseFeatureMapper):
    """VRF OSPFv3 fallback paths the global OSPFv3 builder does not serve."""

    def _base(self, name: str) -> List[str]:
        return ["vrf", "name", name, "protocols", "ospfv3"]

    # ========================================================================
    # Area
    # ========================================================================

    def get_ospfv3_area_type_stub_delete(self, name: str, area: str) -> List[str]:
        return self._base(name) + ["area", area, "area-type", "stub"]

    def get_ospfv3_area_type_nssa_delete(self, name: str, area: str) -> List[str]:
        return self._base(name) + ["area", area, "area-type", "nssa"]

    # ========================================================================
    # Parameters
    # ========================================================================

    def get_ospfv3_parameters_router_id(self, name: str, value: str) -> List[str]:
        return self._base(name) + ["parameters", "router-id", value]
