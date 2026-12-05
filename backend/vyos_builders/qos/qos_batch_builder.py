"""
QoS Batch Builder

Generates VyOS set/delete operations for Quality of Service (qos).

QoS is a large, regular tree (12 policy types, shared class/default/match
sub-trees, interface bindings, traffic-match-groups). Policy, class, default
and match leaves are passed as "/"-joined leaf names (``ip/destination/port``);
the mapper checks each against its lab leaf table and raises ``ValueError``
for a leaf this device lacks.

The router dispatches operations by builder-method name with comma-separated
arguments; the trailing argument (the value) absorbs any extra commas, so
free-text values such as descriptions are preserved.

The 1.5-only nodes go through ``_versioned_path``: the mapper allowlist
decides, and a node this device lacks raises ``ValueError``.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.qos.qos import QoSMapper

TMG = "traffic-match-group"
CLASS_MATCH_GROUP = "class match-group"


class QoSBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.mapper_key = "qos"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    # -----------------------------------------------------------------------
    # Core infrastructure
    # -----------------------------------------------------------------------

    @property
    def m(self) -> QoSMapper:
        return cast(QoSMapper, self.mappers[self.mapper_key])

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        mapper = self.m
        mapper.require_node(node)
        return getattr(mapper, method)(*args)

    def get_capabilities(self) -> Dict[str, Any]:
        """Feature flags, value lists and leaf tables, read from the mapper."""
        m = self.m
        nodes = m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "traffic_match_group": TMG in nodes,
                "class_match_group": CLASS_MATCH_GROUP in nodes,
                # 1.5: one flow-isolation value; 1.4: valueless mode children.
                "cake_flow_isolation_single": m.cake_flow_isolation_single(),
            },
            "values": {
                "policy_types": m.policy_types(),
                "ingress_policy_types": m.ingress_policy_types(),
                "egress_policy_types": m.egress_policy_types(),
                "flow_isolation_modes": m.flow_isolation_modes(),
                "queue_types": m.queue_types(),
                "exceed_actions": m.exceed_actions(),
                "dscp_names": m.dscp_names(),
                "ether_protocols": m.ether_protocols(),
                "ip_protocols": m.ip_protocols(),
            },
            "leaves": m.capability_leaves(),
        }

    # =======================================================================
    # Global
    # =======================================================================

    def delete_qos(self) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_qos_delete())

    # =======================================================================
    # Interface bindings
    # =======================================================================

    def set_interface_ingress(self, ifname: str, policy: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_interface_ingress(ifname, policy))

    def delete_interface_ingress(self, ifname: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_interface_ingress_delete(ifname))

    def set_interface_egress(self, ifname: str, policy: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_interface_egress(ifname, policy))

    def delete_interface_egress(self, ifname: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_interface_egress_delete(ifname))

    def delete_interface(self, ifname: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_interface(ifname))

    # =======================================================================
    # Policy lifecycle and leaves
    # =======================================================================

    def set_policy(self, ptype: str, name: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_policy(ptype, name))

    def delete_policy(self, ptype: str, name: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_policy(ptype, name))

    def set_policy_field(self, ptype: str, name: str, field: str, value: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_policy_field(ptype, name, field, value))

    def delete_policy_field(self, ptype: str, name: str, field: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_policy_field_delete(ptype, name, field))

    def set_policy_flag(self, ptype: str, name: str, field: str) -> "QoSBatchBuilder":
        """Set a valueless policy leaf (cake ack-filter, no-split-gso)."""
        return self.add_set(self.m.get_policy_flag(ptype, name, field))

    def delete_policy_flag(self, ptype: str, name: str, field: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_policy_flag(ptype, name, field))

    # ------------------------------------------------------ cake isolation
    def set_cake_flow_isolation(self, name: str, mode: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_cake_flow_isolation(name, mode))

    def delete_cake_flow_isolation_mode(self, name: str, mode: str) -> "QoSBatchBuilder":
        """Delete one mode (1.4 keeps each mode as its own child)."""
        return self.add_delete(self.m.get_cake_flow_isolation(name, mode))

    def delete_cake_flow_isolation(self, name: str) -> "QoSBatchBuilder":
        """Delete flow-isolation (every mode, and on 1.4 also nat)."""
        return self.add_delete(self.m.get_cake_flow_isolation_delete(name))

    def set_cake_flow_isolation_nat(self, name: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_cake_flow_isolation_nat(name))

    def delete_cake_flow_isolation_nat(self, name: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_cake_flow_isolation_nat(name))

    # ------------------------------------------------ random-detect precedence
    def set_precedence(self, name: str, precedence: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_precedence(name, precedence))

    def delete_precedence(self, name: str, precedence: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_precedence(name, precedence))

    def set_precedence_field(self, name: str, precedence: str, field: str, value: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_precedence_field(name, precedence, field, value))

    def delete_precedence_field(self, name: str, precedence: str, field: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_precedence_field_delete(name, precedence, field))

    # =======================================================================
    # Class / default (cls == "default" targets the default node)
    # =======================================================================

    def set_class(self, ptype: str, name: str, cls: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_class(ptype, name, cls))

    def delete_class(self, ptype: str, name: str, cls: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_class(ptype, name, cls))

    def set_class_field(self, ptype: str, name: str, cls: str, field: str, value: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_class_field(ptype, name, cls, field, value))

    def delete_class_field(self, ptype: str, name: str, cls: str, field: str) -> "QoSBatchBuilder":
        """Delete a class leaf, or a whole service curve (``linkshare``)."""
        return self.add_delete(self.m.get_class_field_delete(ptype, name, cls, field))

    def set_class_match_group(self, ptype: str, name: str, cls: str, group: str) -> "QoSBatchBuilder":
        return self.add_set(
            self._versioned_path(CLASS_MATCH_GROUP, "get_class_match_group", ptype, name, cls, group)
        )

    def delete_class_match_group(self, ptype: str, name: str, cls: str, group: str) -> "QoSBatchBuilder":
        return self.add_delete(
            self._versioned_path(CLASS_MATCH_GROUP, "get_class_match_group", ptype, name, cls, group)
        )

    # ------------------------------------------------------------ class match
    def set_class_match(self, ptype: str, name: str, cls: str, rule: str) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_class_match(ptype, name, cls, rule))

    def delete_class_match(self, ptype: str, name: str, cls: str, rule: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_class_match(ptype, name, cls, rule))

    def set_class_match_field(
        self, ptype: str, name: str, cls: str, rule: str, field: str, value: str
    ) -> "QoSBatchBuilder":
        return self.add_set(self.m.get_class_match_field(ptype, name, cls, rule, field, value))

    def delete_class_match_field(self, ptype: str, name: str, cls: str, rule: str, field: str) -> "QoSBatchBuilder":
        """Delete a match leaf, or a plain container (``ip``, ``ether``)."""
        return self.add_delete(self.m.get_class_match_field_delete(ptype, name, cls, rule, field))

    def set_class_match_flag(self, ptype: str, name: str, cls: str, rule: str, field: str) -> "QoSBatchBuilder":
        """Set a valueless match leaf, e.g. ip/tcp/ack."""
        return self.add_set(self.m.get_class_match_flag(ptype, name, cls, rule, field))

    def delete_class_match_flag(self, ptype: str, name: str, cls: str, rule: str, field: str) -> "QoSBatchBuilder":
        return self.add_delete(self.m.get_class_match_flag(ptype, name, cls, rule, field))

    # =======================================================================
    # Traffic match group (1.5 only)
    # =======================================================================

    def set_tmg(self, group: str) -> "QoSBatchBuilder":
        return self.add_set(self._versioned_path(TMG, "get_tmg", group))

    def delete_tmg(self, group: str) -> "QoSBatchBuilder":
        return self.add_delete(self._versioned_path(TMG, "get_tmg", group))

    def set_tmg_description(self, group: str, description: str) -> "QoSBatchBuilder":
        return self.add_set(self._versioned_path(TMG, "get_tmg_description", group, description))

    def delete_tmg_description(self, group: str) -> "QoSBatchBuilder":
        return self.add_delete(self._versioned_path(TMG, "get_tmg_description_delete", group))

    def set_tmg_match_group(self, group: str, ref: str) -> "QoSBatchBuilder":
        return self.add_set(self._versioned_path(TMG, "get_tmg_match_group", group, ref))

    def delete_tmg_match_group(self, group: str, ref: str) -> "QoSBatchBuilder":
        return self.add_delete(self._versioned_path(TMG, "get_tmg_match_group", group, ref))

    def set_tmg_match(self, group: str, rule: str) -> "QoSBatchBuilder":
        return self.add_set(self._versioned_path(TMG, "get_tmg_match", group, rule))

    def delete_tmg_match(self, group: str, rule: str) -> "QoSBatchBuilder":
        return self.add_delete(self._versioned_path(TMG, "get_tmg_match", group, rule))

    def set_tmg_match_field(self, group: str, rule: str, field: str, value: str) -> "QoSBatchBuilder":
        return self.add_set(self._versioned_path(TMG, "get_tmg_match_field", group, rule, field, value))

    def delete_tmg_match_field(self, group: str, rule: str, field: str) -> "QoSBatchBuilder":
        """Delete a match leaf, or a plain container (``ip``, ``ipv6``)."""
        return self.add_delete(self._versioned_path(TMG, "get_tmg_match_field_delete", group, rule, field))

    def set_tmg_match_flag(self, group: str, rule: str, field: str) -> "QoSBatchBuilder":
        return self.add_set(self._versioned_path(TMG, "get_tmg_match_flag", group, rule, field))

    def delete_tmg_match_flag(self, group: str, rule: str, field: str) -> "QoSBatchBuilder":
        return self.add_delete(self._versioned_path(TMG, "get_tmg_match_flag", group, rule, field))
