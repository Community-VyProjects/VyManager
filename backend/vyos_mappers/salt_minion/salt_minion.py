"""Salt Minion command mapper.

``service salt-minion`` exists only on VyOS 1.4; 1.5 has no such node. This
shared class is the 1.5 mapper: it has no path methods and reports no Salt
Minion node. The paths live on ``salt_minion_versions.v1_4.SaltMinionMapperV1_4``.
The builder calls ``require_node`` before it reads a path, so 1.5 gets a
``ValueError``.
"""

from __future__ import annotations

from typing import Any, Dict, FrozenSet, List, Tuple

from ..base import BaseFeatureMapper

SALT_MINION_NODE = "service salt-minion"


class SaltMinionMapper(BaseFeatureMapper):
    # Version-only CLI node -> every path method under it (on the subclass).
    _VERSIONED_NODES: Dict[str, Tuple[str, ...]] = {
        SALT_MINION_NODE: (
            "get_salt_minion_delete",
            "get_hash",
            "get_hash_delete",
            "get_id",
            "get_id_delete",
            "get_interval",
            "get_interval_delete",
            "get_master_key",
            "get_master_key_delete",
            "get_master",
            "get_master_delete",
            "get_all_masters_delete",
            "get_source_interface",
            "get_source_interface_delete",
        ),
    }

    # ------------------------------------------------------------------
    # Version allowlist
    # ------------------------------------------------------------------

    def versioned_nodes(self) -> FrozenSet[str]:
        """Salt Minion nodes only some VyOS versions have.

        A node counts when every path method below it is on this mapper.
        Capabilities and the builder read this set instead of the version
        string.
        """
        return frozenset(
            node
            for node, methods in self._VERSIONED_NODES.items()
            if all(callable(getattr(self, method, None)) for method in methods)
        )

    def require_node(self, node: str) -> None:
        if node not in self.versioned_nodes():
            raise ValueError("Salt Minion is not supported on this device")

    # ------------------------------------------------------------------
    # Value lists
    # ------------------------------------------------------------------

    def hash_values(self) -> List[str]:
        """``hash`` values. The leaf does not exist on 1.5."""
        return []

    def ranges(self) -> Dict[str, Dict[str, int]]:
        """Numeric leaf bounds. The leaves do not exist on 1.5."""
        return {}

    # ------------------------------------------------------------------
    # Config read
    # ------------------------------------------------------------------

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_salt_minion_config

        return parse_salt_minion_config(self, full_config)
