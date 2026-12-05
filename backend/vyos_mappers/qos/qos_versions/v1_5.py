"""VyOS 1.5 QoS mapper.

These nodes exist only on 1.5: ``qos traffic-match-group``, the class
``match-group`` reference, and cake ``ack-filter`` (with ``aggressive``) and
``no-split-gso``. On 1.5 cake ``flow-isolation`` holds one mode value and NAT
lookup is the sibling ``flow-isolation-nat``; cake ``rtt`` and fair-queue
``hash-interval`` take wider ranges. Path methods do not re-check the node:
the builder already called ``require_node``.
"""

from typing import Dict, List, Tuple

from ..qos import BASE, LeafTable, QoSMapper


class QoSMapperV1_5(QoSMapper):
    """VyOS 1.5 QoS mapper with the 1.5-only nodes."""

    # ========================================================================
    # Leaf tables
    # ========================================================================

    def policy_leaves(self) -> Dict[str, LeafTable]:
        leaves = super().policy_leaves()
        leaves["cake"]["rtt"] = (1, 1000000000)
        leaves["fair-queue"]["hash-interval"] = (0, 2147483647)
        return leaves

    def policy_flags(self) -> Dict[str, Tuple[str, ...]]:
        return {"cake": ("ack-filter", "ack-filter/aggressive", "no-split-gso")}

    def tmg_match_leaves(self) -> LeafTable:
        """Class match leaves without ``ether`` and ``interface``."""
        return {
            leaf: bounds
            for leaf, bounds in self.match_leaves().items()
            if leaf != "interface" and not leaf.startswith("ether/")
        }

    def tmg_match_flags(self) -> Tuple[str, ...]:
        return self.match_flags()

    def cake_flow_isolation_single(self) -> bool:
        return True

    # ========================================================================
    # Paths
    # ========================================================================

    def get_cake_flow_isolation_nat(self, name: str) -> List[str]:
        return self.get_policy("cake", name) + ["flow-isolation-nat"]

    def get_class_match_group(self, ptype: str, name: str, cls: str, group: str) -> List[str]:
        if cls == "default":
            raise ValueError("The qos default class has no match-group")
        return self.get_class(ptype, name, cls) + ["match-group", self._object_name(group)]

    # ------------------------------------------------- traffic match group
    def get_tmg(self, group: str) -> List[str]:
        return BASE + ["traffic-match-group", self._object_name(group)]

    def get_tmg_description(self, group: str, description: str) -> List[str]:
        return self.get_tmg_description_delete(group) + [description]

    def get_tmg_description_delete(self, group: str) -> List[str]:
        return self.get_tmg(group) + ["description"]

    def get_tmg_match_group(self, group: str, ref: str) -> List[str]:
        return self.get_tmg(group) + ["match-group", self._object_name(ref)]

    def get_tmg_match(self, group: str, rule: str) -> List[str]:
        return self.get_tmg(group) + ["match", self._object_name(rule)]

    def get_tmg_match_field(self, group: str, rule: str, leaf: str, value: str) -> List[str]:
        return self.get_tmg_match(group, rule) + self._leaf(self.tmg_match_leaves(), leaf, "match") + [value]

    def get_tmg_match_flag(self, group: str, rule: str, leaf: str) -> List[str]:
        return self.get_tmg_match(group, rule) + self._leaf(self.tmg_match_flags(), leaf, "match")

    def get_tmg_match_field_delete(self, group: str, rule: str, leaf: str) -> List[str]:
        return self.get_tmg_match(group, rule) + self._delete_leaf(
            self.tmg_match_leaves(), self.tmg_match_flags(), leaf, "match"
        )
