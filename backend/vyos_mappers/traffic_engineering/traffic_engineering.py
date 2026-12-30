"""Traffic Engineering command mapper.

``protocols traffic-engineering`` exists only on VyOS 1.5. This shared class
is the 1.4 mapper: it has no path methods and reports no Traffic Engineering
node. The paths live on
``traffic_engineering_versions.v1_5.TrafficEngineeringMapperV1_5``. The
builder calls ``require_node`` before it reads a path, so 1.4 gets a
``ValueError``.
"""

from __future__ import annotations

from typing import Any, Dict, Tuple

from ..base import VersionedNodeMapper

TRAFFIC_ENGINEERING_NODE = "protocols traffic-engineering"


class TrafficEngineeringMapper(VersionedNodeMapper):
    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        TRAFFIC_ENGINEERING_NODE: (
            "get_te_delete",
            "get_admin_group",
            "get_admin_group_delete",
            "get_admin_group_bit_position",
            "get_admin_group_bit_position_delete",
            "get_interface",
            "get_interface_delete",
            "get_interface_admin_group",
            "get_interface_admin_group_delete",
            "get_interface_max_bandwidth",
            "get_interface_max_bandwidth_delete",
            "get_interface_max_reservable_bandwidth",
            "get_interface_max_reservable_bandwidth_delete",
            "get_interface_metric",
            "get_interface_metric_delete",
        ),
    }
    _NODE_LABEL = "Traffic Engineering"

    # ------------------------------------------------------------------
    # Value ranges
    # ------------------------------------------------------------------

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Numeric leaf bounds. The leaves do not exist on 1.4."""
        return {}

    # ------------------------------------------------------------------
    # Config read
    # ------------------------------------------------------------------

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_traffic_engineering_config

        return parse_traffic_engineering_config(self, full_config)
