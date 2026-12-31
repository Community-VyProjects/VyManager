"""Read-model for OpenFabric config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. ``protocols openfabric`` exists only on 1.5; on 1.4 the node is
never present, so the parse reports it disabled. A stored domain or
interface password comes back as MASKED_SECRET.
"""

from typing import Any, Dict, List, Optional, Tuple

from ..masked_secret import MASKED_SECRET


def _safe_int(value: Any) -> Optional[int]:
    if value is None:
        return None
    try:
        return int(value)
    except (ValueError, TypeError):
        return None


def _password(raw: Any) -> Tuple[Optional[str], Optional[str]]:
    """(type, masked value) of a ``{md5|plaintext-password} <txt>`` node."""
    if not isinstance(raw, dict):
        return None, None
    if "md5" in raw:
        return "md5", MASKED_SECRET
    if "plaintext-password" in raw:
        return "plaintext", MASKED_SECRET
    return None, None


def _parse_interface(name: str, raw: Any) -> Dict[str, Any]:
    raw = raw if isinstance(raw, dict) else {}
    af_raw = raw.get("address-family") or {}
    password_type, password_value = _password(raw.get("password"))
    return {
        "name": name,
        "address_family_ipv4": "ipv4" in af_raw,
        "address_family_ipv6": "ipv6" in af_raw,
        "csnp_interval": _safe_int(raw.get("csnp-interval")),
        "hello_interval": _safe_int(raw.get("hello-interval")),
        "hello_multiplier": _safe_int(raw.get("hello-multiplier")),
        "psnp_interval": _safe_int(raw.get("psnp-interval")),
        "metric": _safe_int(raw.get("metric")),
        "passive": "passive" in raw,
        "password_type": password_type,
        "password_value": password_value,
    }


def _parse_domain(name: str, raw: Any) -> Dict[str, Any]:
    raw = raw if isinstance(raw, dict) else {}
    password_type, password_value = _password(raw.get("domain-password"))
    interfaces_raw = raw.get("interface") or {}
    interfaces: List[Dict[str, Any]] = []
    if isinstance(interfaces_raw, dict):
        interfaces = [
            _parse_interface(iface, cfg) for iface, cfg in sorted(interfaces_raw.items())
        ]
    return {
        "name": name,
        "fabric_tier": _safe_int(raw.get("fabric-tier")),
        "log_adjacency_changes": "log-adjacency-changes" in raw,
        "purge_originator": "purge-originator" in raw,
        "set_overload_bit": "set-overload-bit" in raw,
        "lsp_gen_interval": _safe_int(raw.get("lsp-gen-interval")),
        "lsp_refresh_interval": _safe_int(raw.get("lsp-refresh-interval")),
        "max_lsp_lifetime": _safe_int(raw.get("max-lsp-lifetime")),
        "spf_interval": _safe_int(raw.get("spf-interval")),
        "domain_password_type": password_type,
        "domain_password_value": password_value,
        "interfaces": interfaces,
    }


def parse_config(_mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/openfabric/config payload.

    ``enabled`` is key membership: a bare ``protocols openfabric`` still
    exists and parses as ``{}``.
    """
    protocols = full_config.get("protocols") or {}
    enabled = "openfabric" in protocols
    of_raw = protocols.get("openfabric") or {}

    net = of_raw.get("net")
    domains_raw = of_raw.get("domain") or {}
    domains: List[Dict[str, Any]] = []
    if isinstance(domains_raw, dict):
        domains = [_parse_domain(name, cfg) for name, cfg in sorted(domains_raw.items())]

    return {
        "enabled": enabled,
        "net": net if isinstance(net, str) else None,
        "domains": domains,
    }
