"""
OpenFabric Batch Builder

Generates VyOS set/delete operations under ``protocols openfabric``.

The node exists only on VyOS 1.5: every op reads its path through
``_versioned_path``, so 1.4 raises ``ValueError``. The mapper path methods
check every name and value against the lab validators (``ValueError``, a 400
at the router).

Lab verify (1.5): ``net`` and at least one ``domain`` are required, every
domain needs an interface and every interface an address-family. Deleting the
last of any of them fails, so removing OpenFabric is ``delete_openfabric``.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.openfabric.openfabric import OPENFABRIC_NODE, OpenfabricMapper


class OpenfabricBatchBuilder(BatchBuilder):
    """Batch builder for OpenFabric protocol configuration."""

    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(OpenfabricMapper, CommandMapperRegistry.get_mapper("openfabric", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    # ── Capabilities ──────────────────────────────────────────────────────

    def get_capabilities(self) -> Dict[str, Any]:
        """Support flag, ranges and the NET pattern, read from the mapper."""
        return {
            "version": self.version,
            "features": {
                "openfabric": {
                    "supported": OPENFABRIC_NODE in self.m.versioned_nodes(),
                    "description": "OpenFabric routing protocol",
                },
            },
            "ranges": self.m.ranges(),
            "patterns": {"net": self.m.net_regex()},
        }

    # ── Protocol ──────────────────────────────────────────────────────────

    def delete_openfabric(self) -> "OpenfabricBatchBuilder":
        """Remove OpenFabric entirely (the last domain, interface or NET cannot go alone)."""
        return self.add_delete(self._versioned_path(OPENFABRIC_NODE, "get_openfabric_path"))

    # ── NET ───────────────────────────────────────────────────────────────

    def set_net(self, net: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(OPENFABRIC_NODE, "get_net_path", net))

    def delete_net(self) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(OPENFABRIC_NODE, "get_net_delete_path"))

    # ── Domain lifecycle ──────────────────────────────────────────────────

    def set_domain(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(OPENFABRIC_NODE, "get_domain_path", domain))

    def delete_domain(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(OPENFABRIC_NODE, "get_domain_path", domain))

    # ── Domain – Fabric Tier ──────────────────────────────────────────────

    def set_domain_fabric_tier(self, domain: str, tier: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_fabric_tier_path",
            domain,
            tier,
        ))

    def delete_domain_fabric_tier(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_fabric_tier_delete_path", domain)
        )

    # ── Domain – Flags ────────────────────────────────────────────────────

    def set_domain_log_adjacency_changes(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_log_adjacency_changes_path", domain)
        )

    def delete_domain_log_adjacency_changes(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_log_adjacency_changes_path", domain)
        )

    def set_domain_purge_originator(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_purge_originator_path", domain)
        )

    def delete_domain_purge_originator(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_purge_originator_path", domain)
        )

    def set_domain_set_overload_bit(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_set_overload_bit_path", domain)
        )

    def delete_domain_set_overload_bit(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_set_overload_bit_path", domain)
        )

    # ── Domain – Timers / LSP ─────────────────────────────────────────────

    def set_domain_lsp_gen_interval(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_lsp_gen_interval_path",
            domain,
            value,
        ))

    def delete_domain_lsp_gen_interval(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_lsp_gen_interval_delete_path", domain)
        )

    def set_domain_lsp_refresh_interval(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_lsp_refresh_interval_path",
            domain,
            value,
        ))

    def delete_domain_lsp_refresh_interval(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_lsp_refresh_interval_delete_path", domain)
        )

    def set_domain_max_lsp_lifetime(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_max_lsp_lifetime_path",
            domain,
            value,
        ))

    def delete_domain_max_lsp_lifetime(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_max_lsp_lifetime_delete_path", domain)
        )

    def set_domain_spf_interval(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_spf_interval_path",
            domain,
            value,
        ))

    def delete_domain_spf_interval(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_spf_interval_delete_path", domain)
        )

    # ── Domain – Password ─────────────────────────────────────────────────
    # A type switch is delete_domain_password + set in one batch. Removing the
    # password alone fails at FRR apply on 1.5; the router rejects that batch.

    def set_domain_password_md5(self, domain: str, password: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_password_md5_path",
            domain,
            password,
        ))

    def set_domain_password_plaintext(self, domain: str, password: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_password_plaintext_path",
            domain,
            password,
        ))

    def delete_domain_password(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_password_path", domain)
        )

    # ── Domain – Interface lifecycle ──────────────────────────────────────

    def set_domain_interface(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_interface_path", domain, iface)
        )

    def delete_domain_interface(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_interface_path", domain, iface)
        )

    # ── Domain – Interface – Address Family ───────────────────────────────

    def set_domain_interface_address_family_ipv4(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv4_path", domain, iface
        ))

    def delete_domain_interface_address_family_ipv4(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv4_path", domain, iface
        ))

    def set_domain_interface_address_family_ipv6(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv6_path", domain, iface
        ))

    def delete_domain_interface_address_family_ipv6(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv6_path", domain, iface
        ))

    def delete_domain_interface_address_family(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_path", domain, iface
        ))

    # ── Domain – Interface – Timers ───────────────────────────────────────

    def set_domain_interface_csnp_interval(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_csnp_interval_path",
            domain,
            iface,
            value,
        ))

    def delete_domain_interface_csnp_interval(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_csnp_interval_delete_path", domain, iface
        ))

    def set_domain_interface_hello_interval(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_interval_path",
            domain,
            iface,
            value,
        ))

    def delete_domain_interface_hello_interval(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_interval_delete_path", domain, iface
        ))

    def set_domain_interface_hello_multiplier(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_multiplier_path",
            domain,
            iface,
            value,
        ))

    def delete_domain_interface_hello_multiplier(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_multiplier_delete_path", domain, iface
        ))

    def set_domain_interface_psnp_interval(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_psnp_interval_path",
            domain,
            iface,
            value,
        ))

    def delete_domain_interface_psnp_interval(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_psnp_interval_delete_path", domain, iface
        ))

    # ── Domain – Interface – Metric ───────────────────────────────────────

    def set_domain_interface_metric(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_metric_path",
            domain,
            iface,
            value,
        ))

    def delete_domain_interface_metric(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_metric_delete_path", domain, iface
        ))

    # ── Domain – Interface – Passive ──────────────────────────────────────

    def set_domain_interface_passive(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_passive_path", domain, iface
        ))

    def delete_domain_interface_passive(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_passive_path", domain, iface
        ))

    # ── Domain – Interface – Password ─────────────────────────────────────
    # A type switch is delete_domain_interface_password + set in one batch.

    def set_domain_interface_password_md5(self, domain: str, iface: str, password: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_password_md5_path",
            domain,
            iface,
            password,
        ))

    def set_domain_interface_password_plaintext(
        self, domain: str, iface: str, password: str
    ) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_password_plaintext_path",
            domain,
            iface,
            password,
        ))

    def delete_domain_interface_password(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_password_path", domain, iface
        ))
