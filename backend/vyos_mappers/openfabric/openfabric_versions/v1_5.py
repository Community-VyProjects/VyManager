"""VyOS 1.5 OpenFabric mapper.

``protocols openfabric`` exists only on 1.5. Path methods do not re-check the
node: the builder already called ``require_node``. They do check every
name and value with the lab validators of the shared mapper module and of
``vyos_builders.value_checks``. Value leaves have a
``*_delete_path`` without the value, so a delete never carries a dummy.

Leaves under ``protocols openfabric``:

  net <NET>
  domain <name>
    domain-password {md5|plaintext-password} <txt>
    fabric-tier <0-14>
    log-adjacency-changes
    lsp-gen-interval <1-120>
    lsp-refresh-interval <1-65235>
    max-lsp-lifetime <360-65535>
    purge-originator
    set-overload-bit
    spf-interval <1-120>
    interface <iface>
      address-family {ipv4|ipv6}
      csnp-interval <1-600>
      hello-interval <1-600>
      hello-multiplier <2-100>
      metric <0-16777215>
      passive
      password {md5|plaintext-password} <txt>
      psnp-interval <0-120>
"""

from __future__ import annotations

from typing import Dict, List

from vyos_builders.value_checks import interface_name, padded_number, secret

from ..openfabric import OpenfabricMapper, domain_name, net

BASE = ["protocols", "openfabric"]

# Lab `numeric --range` validators, keyed by the response field name.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "fabric_tier": {"min": 0, "max": 14},
    "lsp_gen_interval": {"min": 1, "max": 120},
    "lsp_refresh_interval": {"min": 1, "max": 65235},
    "max_lsp_lifetime": {"min": 360, "max": 65535},
    "spf_interval": {"min": 1, "max": 120},
    "csnp_interval": {"min": 1, "max": 600},
    "hello_interval": {"min": 1, "max": 600},
    "hello_multiplier": {"min": 2, "max": 100},
    "psnp_interval": {"min": 0, "max": 120},
    "metric": {"min": 0, "max": 16777215},
}


def ranged_number(value: str, key: str) -> str:
    """A lab `numeric --range` leaf, named as the CLI spells it."""
    return padded_number(key.replace("_", "-"), value, RANGES_V1_5[key])


def _domain(domain: str) -> List[str]:
    return BASE + ["domain", domain_name(domain)]


def _interface(domain: str, iface: str) -> List[str]:
    return _domain(domain) + ["interface", interface_name("interface", iface)]


class OpenfabricMapperV1_5(OpenfabricMapper):
    """OpenFabric mapper for VyOS 1.5."""

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    # ── Root ──────────────────────────────────────────────────────────────
    def get_openfabric_path(self) -> List[str]:
        return list(BASE)

    # ── NET ───────────────────────────────────────────────────────────────
    def get_net_path(self, value: str) -> List[str]:
        return BASE + ["net", net(value)]

    def get_net_delete_path(self) -> List[str]:
        return BASE + ["net"]

    # ── Domain ────────────────────────────────────────────────────────────
    def get_domain_path(self, domain: str) -> List[str]:
        return _domain(domain)

    def get_domain_fabric_tier_path(self, domain: str, tier: str) -> List[str]:
        return _domain(domain) + ["fabric-tier", ranged_number(tier, "fabric_tier")]

    def get_domain_fabric_tier_delete_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["fabric-tier"]

    def get_domain_log_adjacency_changes_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["log-adjacency-changes"]

    def get_domain_purge_originator_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["purge-originator"]

    def get_domain_set_overload_bit_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["set-overload-bit"]

    def get_domain_lsp_gen_interval_path(self, domain: str, value: str) -> List[str]:
        return _domain(domain) + ["lsp-gen-interval", ranged_number(value, "lsp_gen_interval")]

    def get_domain_lsp_gen_interval_delete_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["lsp-gen-interval"]

    def get_domain_lsp_refresh_interval_path(self, domain: str, value: str) -> List[str]:
        return _domain(domain) + ["lsp-refresh-interval", ranged_number(value, "lsp_refresh_interval")]

    def get_domain_lsp_refresh_interval_delete_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["lsp-refresh-interval"]

    def get_domain_max_lsp_lifetime_path(self, domain: str, value: str) -> List[str]:
        return _domain(domain) + ["max-lsp-lifetime", ranged_number(value, "max_lsp_lifetime")]

    def get_domain_max_lsp_lifetime_delete_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["max-lsp-lifetime"]

    def get_domain_spf_interval_path(self, domain: str, value: str) -> List[str]:
        return _domain(domain) + ["spf-interval", ranged_number(value, "spf_interval")]

    def get_domain_spf_interval_delete_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["spf-interval"]

    # ── Domain password ───────────────────────────────────────────────────
    def get_domain_password_md5_path(self, domain: str, password: str) -> List[str]:
        return _domain(domain) + ["domain-password", "md5", secret("password", password)]

    def get_domain_password_plaintext_path(self, domain: str, password: str) -> List[str]:
        return _domain(domain) + ["domain-password", "plaintext-password", secret("password", password)]

    def get_domain_password_path(self, domain: str) -> List[str]:
        return _domain(domain) + ["domain-password"]

    # ── Interface ─────────────────────────────────────────────────────────
    def get_domain_interface_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface)

    def get_domain_interface_address_family_ipv4_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["address-family", "ipv4"]

    def get_domain_interface_address_family_ipv6_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["address-family", "ipv6"]

    def get_domain_interface_address_family_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["address-family"]

    def get_domain_interface_csnp_interval_path(self, domain: str, iface: str, value: str) -> List[str]:
        return _interface(domain, iface) + ["csnp-interval", ranged_number(value, "csnp_interval")]

    def get_domain_interface_csnp_interval_delete_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["csnp-interval"]

    def get_domain_interface_hello_interval_path(self, domain: str, iface: str, value: str) -> List[str]:
        return _interface(domain, iface) + ["hello-interval", ranged_number(value, "hello_interval")]

    def get_domain_interface_hello_interval_delete_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["hello-interval"]

    def get_domain_interface_hello_multiplier_path(self, domain: str, iface: str, value: str) -> List[str]:
        return _interface(domain, iface) + ["hello-multiplier", ranged_number(value, "hello_multiplier")]

    def get_domain_interface_hello_multiplier_delete_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["hello-multiplier"]

    def get_domain_interface_psnp_interval_path(self, domain: str, iface: str, value: str) -> List[str]:
        return _interface(domain, iface) + ["psnp-interval", ranged_number(value, "psnp_interval")]

    def get_domain_interface_psnp_interval_delete_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["psnp-interval"]

    def get_domain_interface_metric_path(self, domain: str, iface: str, value: str) -> List[str]:
        return _interface(domain, iface) + ["metric", ranged_number(value, "metric")]

    def get_domain_interface_metric_delete_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["metric"]

    def get_domain_interface_passive_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["passive"]

    # ── Interface password ────────────────────────────────────────────────
    def get_domain_interface_password_md5_path(self, domain: str, iface: str, password: str) -> List[str]:
        return _interface(domain, iface) + ["password", "md5", secret("password", password)]

    def get_domain_interface_password_plaintext_path(
        self, domain: str, iface: str, password: str
    ) -> List[str]:
        return _interface(domain, iface) + ["password", "plaintext-password", secret("password", password)]

    def get_domain_interface_password_path(self, domain: str, iface: str) -> List[str]:
        return _interface(domain, iface) + ["password"]
