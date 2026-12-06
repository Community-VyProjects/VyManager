"""
OpenFabric Batch Builder

Generates VyOS set/delete operations under ``protocols openfabric``.

The node exists only on VyOS 1.5: every op reads its path through
``_versioned_path``, so 1.4 raises ``ValueError``. Values are checked the way
the lab validators check them, so a bad value is a 400 instead of a failed
commit.

Lab verify (1.5): ``net`` and at least one ``domain`` are required, every
domain needs an interface and every interface an address-family. Deleting the
last of any of them fails, so removing OpenFabric is ``delete_openfabric``.
"""

from typing import Any, Dict, List, cast

from vyos_builders.base import BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.openfabric.openfabric import (
    NET_PATTERN,
    OPENFABRIC_NODE,
    OpenfabricMapper,
)


def _domain(value: str) -> str:
    """A domain name (lab `txt`): set, and every character printable."""
    if not value or not value.isprintable():
        raise ValueError("Invalid domain name")
    return value


def _secret(value: str) -> str:
    """A password (lab `txt`): set, and every character printable."""
    if not value or not value.isprintable():
        raise ValueError("Invalid password")
    return value


def _iface(value: str) -> str:
    """The lab takes a name its regex matches OR one that exists on the
    device, so only the device can reject a name by existence. A Linux
    interface name has no whitespace and no `/`."""
    if not value or not value.isprintable() or " " in value or "/" in value:
        raise ValueError("Invalid interface name")
    return value


class OpenfabricBatchBuilder(BatchBuilder):
    """Batch builder for OpenFabric protocol configuration."""

    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(OpenfabricMapper, CommandMapperRegistry.get_mapper("openfabric", version))

    def _versioned_path(self, node: str, method: str, *args: Any) -> List[str]:
        """Path for a node only one VyOS version has; ValueError elsewhere."""
        self.m.require_node(node)
        return getattr(self.m, method)(*args)

    def _number(self, key: str, leaf: str, value: str) -> str:
        """A lab `numeric --range` leaf: ASCII digits inside the mapper range."""
        bounds = self.m.ranges()[key]
        if not value.isascii() or not value.isdigit():
            raise ValueError(f"Invalid {leaf}")
        if not bounds["min"] <= int(value) <= bounds["max"]:
            raise ValueError(f"{leaf} must be {bounds['min']}-{bounds['max']}")
        return value

    # ── Capabilities ──────────────────────────────────────────────────────

    def get_capabilities(self) -> Dict[str, Any]:
        """Feature flags, ranges and the NET pattern, read from the mapper."""
        supported = OPENFABRIC_NODE in self.m.versioned_nodes()
        return {
            "version": self.version,
            "features": {
                "openfabric": {
                    "supported": supported,
                    "description": "OpenFabric routing protocol",
                },
                "domain": {
                    "supported": supported,
                    "description": "OpenFabric domain configuration",
                },
                "domain_password": {
                    "supported": supported,
                    "description": "Domain authentication (MD5 / plaintext)",
                },
                "interface_address_family": {
                    "supported": supported,
                    "description": "Per-interface IPv4/IPv6 address-family",
                },
                "interface_password": {
                    "supported": supported,
                    "description": "Per-interface authentication (MD5 / plaintext)",
                },
                "fabric_tier": {
                    "supported": supported,
                    "description": "Static fabric tier",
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
        if not NET_PATTERN.fullmatch(net):
            raise ValueError("Invalid NET")
        return self.add_set(self._versioned_path(OPENFABRIC_NODE, "get_net_path", net))

    def delete_net(self) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(OPENFABRIC_NODE, "get_net_delete_path"))

    # ── Domain lifecycle ──────────────────────────────────────────────────

    def set_domain(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(OPENFABRIC_NODE, "get_domain_path", _domain(domain)))

    def delete_domain(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(OPENFABRIC_NODE, "get_domain_path", _domain(domain)))

    # ── Domain – Fabric Tier ──────────────────────────────────────────────

    def set_domain_fabric_tier(self, domain: str, tier: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_fabric_tier_path",
            _domain(domain),
            self._number("fabric_tier", "fabric-tier", tier),
        ))

    def delete_domain_fabric_tier(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_fabric_tier_delete_path", _domain(domain))
        )

    # ── Domain – Flags ────────────────────────────────────────────────────

    def set_domain_log_adjacency_changes(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_log_adjacency_changes_path", _domain(domain))
        )

    def delete_domain_log_adjacency_changes(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_log_adjacency_changes_path", _domain(domain))
        )

    def set_domain_purge_originator(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_purge_originator_path", _domain(domain))
        )

    def delete_domain_purge_originator(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_purge_originator_path", _domain(domain))
        )

    def set_domain_set_overload_bit(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_set_overload_bit_path", _domain(domain))
        )

    def delete_domain_set_overload_bit(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_set_overload_bit_path", _domain(domain))
        )

    # ── Domain – Timers / LSP ─────────────────────────────────────────────

    def set_domain_lsp_gen_interval(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_lsp_gen_interval_path",
            _domain(domain),
            self._number("lsp_gen_interval", "lsp-gen-interval", value),
        ))

    def delete_domain_lsp_gen_interval(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_lsp_gen_interval_delete_path", _domain(domain))
        )

    def set_domain_lsp_refresh_interval(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_lsp_refresh_interval_path",
            _domain(domain),
            self._number("lsp_refresh_interval", "lsp-refresh-interval", value),
        ))

    def delete_domain_lsp_refresh_interval(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_lsp_refresh_interval_delete_path", _domain(domain))
        )

    def set_domain_max_lsp_lifetime(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_max_lsp_lifetime_path",
            _domain(domain),
            self._number("max_lsp_lifetime", "max-lsp-lifetime", value),
        ))

    def delete_domain_max_lsp_lifetime(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_max_lsp_lifetime_delete_path", _domain(domain))
        )

    def set_domain_spf_interval(self, domain: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_spf_interval_path",
            _domain(domain),
            self._number("spf_interval", "spf-interval", value),
        ))

    def delete_domain_spf_interval(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_spf_interval_delete_path", _domain(domain))
        )

    # ── Domain – Password ─────────────────────────────────────────────────
    # A type switch is delete_domain_password + set in one batch. Removing the
    # password alone fails at FRR apply on 1.5; the screen blocks that save.

    def set_domain_password_md5(self, domain: str, password: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_password_md5_path",
            _domain(domain),
            _secret(password),
        ))

    def set_domain_password_plaintext(self, domain: str, password: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_password_plaintext_path",
            _domain(domain),
            _secret(password),
        ))

    def delete_domain_password(self, domain: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_password_path", _domain(domain))
        )

    # ── Domain – Interface lifecycle ──────────────────────────────────────

    def set_domain_interface(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_interface_path", _domain(domain), _iface(iface))
        )

    def delete_domain_interface(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(
            self._versioned_path(OPENFABRIC_NODE, "get_domain_interface_path", _domain(domain), _iface(iface))
        )

    # ── Domain – Interface – Address Family ───────────────────────────────

    def set_domain_interface_address_family_ipv4(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv4_path", _domain(domain), _iface(iface)
        ))

    def delete_domain_interface_address_family_ipv4(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv4_path", _domain(domain), _iface(iface)
        ))

    def set_domain_interface_address_family_ipv6(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv6_path", _domain(domain), _iface(iface)
        ))

    def delete_domain_interface_address_family_ipv6(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_ipv6_path", _domain(domain), _iface(iface)
        ))

    def delete_domain_interface_address_family(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_address_family_path", _domain(domain), _iface(iface)
        ))

    # ── Domain – Interface – Timers ───────────────────────────────────────

    def set_domain_interface_csnp_interval(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_csnp_interval_path",
            _domain(domain),
            _iface(iface),
            self._number("csnp_interval", "csnp-interval", value),
        ))

    def delete_domain_interface_csnp_interval(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_csnp_interval_delete_path", _domain(domain), _iface(iface)
        ))

    def set_domain_interface_hello_interval(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_interval_path",
            _domain(domain),
            _iface(iface),
            self._number("hello_interval", "hello-interval", value),
        ))

    def delete_domain_interface_hello_interval(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_interval_delete_path", _domain(domain), _iface(iface)
        ))

    def set_domain_interface_hello_multiplier(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_multiplier_path",
            _domain(domain),
            _iface(iface),
            self._number("hello_multiplier", "hello-multiplier", value),
        ))

    def delete_domain_interface_hello_multiplier(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_hello_multiplier_delete_path", _domain(domain), _iface(iface)
        ))

    def set_domain_interface_psnp_interval(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_psnp_interval_path",
            _domain(domain),
            _iface(iface),
            self._number("psnp_interval", "psnp-interval", value),
        ))

    def delete_domain_interface_psnp_interval(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_psnp_interval_delete_path", _domain(domain), _iface(iface)
        ))

    # ── Domain – Interface – Metric ───────────────────────────────────────

    def set_domain_interface_metric(self, domain: str, iface: str, value: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_metric_path",
            _domain(domain),
            _iface(iface),
            self._number("metric", "metric", value),
        ))

    def delete_domain_interface_metric(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_metric_delete_path", _domain(domain), _iface(iface)
        ))

    # ── Domain – Interface – Passive ──────────────────────────────────────

    def set_domain_interface_passive(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_passive_path", _domain(domain), _iface(iface)
        ))

    def delete_domain_interface_passive(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_passive_path", _domain(domain), _iface(iface)
        ))

    # ── Domain – Interface – Password ─────────────────────────────────────
    # A type switch is delete_domain_interface_password + set in one batch.

    def set_domain_interface_password_md5(self, domain: str, iface: str, password: str) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_password_md5_path",
            _domain(domain),
            _iface(iface),
            _secret(password),
        ))

    def set_domain_interface_password_plaintext(
        self, domain: str, iface: str, password: str
    ) -> "OpenfabricBatchBuilder":
        return self.add_set(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_password_plaintext_path",
            _domain(domain),
            _iface(iface),
            _secret(password),
        ))

    def delete_domain_interface_password(self, domain: str, iface: str) -> "OpenfabricBatchBuilder":
        return self.add_delete(self._versioned_path(
            OPENFABRIC_NODE,
            "get_domain_interface_password_path", _domain(domain), _iface(iface)
        ))
