"""Config walk for ``interfaces openvpn``.

Returns plain dicts in the shape the openvpn client type declares; the router
builds its response models from them. A container the device holds is reported
by key membership: a bare node (left by deleting its last leaf, or set bare)
gives the section with empty values, an absent node gives ``None``. ``ip`` and
``ipv6`` are always present objects. A leaf only one version has is read only
when the mapper has its node. The stored ``authentication password`` never
leaves the backend.

``parse_export_options`` and ``parse_client_export_source`` are the walks of
the client-export routes (``pki`` names and the server interface's TLS
settings).
"""

from typing import TYPE_CHECKING, Any, Dict, List, Optional

from ..masked_secret import MASKED_SECRET
from .ethernet_config_parse import (
    config_list,
    config_section,
    config_value,
    parse_ip,
    parse_ipv6,
)

if TYPE_CHECKING:
    from .openvpn import OpenvpnInterfaceMapper

TOTP_LEAVES = ("challenge", "digits", "drift", "slop", "step")


def _parse_authentication(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Username and a masked password; the stored password never leaves the backend."""
    if "authentication" not in config:
        return None
    auth = config_section(config, "authentication")
    return {
        "username": config_value(auth, "username"),
        "password": MASKED_SECRET if auth.get("password") else None,
    }


def _parse_replace_default_route(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "replace-default-route" not in config:
        return None
    return {"local": config_value(config_section(config, "replace-default-route"), "local")}


def _parse_keep_alive(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "keep-alive" not in config:
        return None
    keep_alive = config_section(config, "keep-alive")
    return {
        "failure_count": config_value(keep_alive, "failure-count"),
        "interval": config_value(keep_alive, "interval"),
    }


def _parse_encryption(mapper: "OpenvpnInterfaceMapper", config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "encryption" not in config:
        return None
    encryption = config_section(config, "encryption")
    nodes = mapper.versioned_nodes()
    return {
        "cipher": config_value(encryption, "cipher"),
        "ncp_ciphers": (
            config_list(encryption.get("ncp-ciphers")) if "encryption ncp-ciphers" in nodes else []
        ),
        "data_ciphers": (
            config_list(encryption.get("data-ciphers")) if "encryption data-ciphers" in nodes else []
        ),
        "data_ciphers_fallback": (
            config_value(encryption, "data-ciphers-fallback")
            if "encryption data-ciphers-fallback" in nodes else None
        ),
    }


def _parse_tls(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "tls" not in config:
        return None
    tls = config_section(config, "tls")
    return {
        "auth_key": config_value(tls, "auth-key"),
        "ca_certificates": config_list(tls.get("ca-certificate")),
        "certificate": config_value(tls, "certificate"),
        "crypt_key": config_value(tls, "crypt-key"),
        "dh_params": config_value(tls, "dh-params"),
        "peer_fingerprints": config_list(tls.get("peer-fingerprint")),
        "role": config_value(tls, "role"),
        "tls_version_min": config_value(tls, "tls-version-min"),
    }


def _parse_local_addresses(config: Dict[str, Any]) -> List[Dict[str, Any]]:
    """``local-address <address>`` with its ``subnet-mask``."""
    return [
        {
            "address": str(address),
            "subnet_mask": config_value(raw if isinstance(raw, dict) else {}, "subnet-mask"),
        }
        for address, raw in config_section(config, "local-address").items()
    ]


def _parse_server_bridge(server: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "bridge" not in server:
        return None
    bridge = config_section(server, "bridge")
    return {
        "gateway": config_value(bridge, "gateway"),
        "start": config_value(bridge, "start"),
        "stop": config_value(bridge, "stop"),
        "subnet_mask": config_value(bridge, "subnet-mask"),
        "disable": "disable" in bridge,
    }


def _parse_client_ip_pool(server: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "client-ip-pool" not in server:
        return None
    pool = config_section(server, "client-ip-pool")
    return {
        "start": config_value(pool, "start"),
        "stop": config_value(pool, "stop"),
        "subnet_mask": config_value(pool, "subnet-mask"),
        "disable": "disable" in pool,
    }


def _parse_client_ipv6_pool(server: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "client-ipv6-pool" not in server:
        return None
    pool = config_section(server, "client-ipv6-pool")
    return {"base": config_value(pool, "base"), "disable": "disable" in pool}


def _parse_mfa_totp(server: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """A bare ``server mfa totp`` is TOTP with every default: an object of ``None`` values."""
    mfa = config_section(server, "mfa")
    if "totp" not in mfa:
        return None
    totp = config_section(mfa, "totp")
    return {leaf: config_value(totp, leaf) for leaf in TOTP_LEAVES}


def _parse_server(config: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if "server" not in config:
        return None
    server = config_section(config, "server")
    clients = []
    for name, raw in config_section(server, "client").items():
        client = raw if isinstance(raw, dict) else {}
        clients.append({
            "name": str(name),
            "disable": "disable" in client,
            "ip": config_list(client.get("ip")),
            "push_route": config_list(client.get("push-route")),
            "subnet": config_list(client.get("subnet")),
        })
    push_routes = [
        {"route": str(route), "metric": config_value(raw if isinstance(raw, dict) else {}, "metric")}
        for route, raw in config_section(server, "push-route").items()
    ]
    return {
        "subnet": config_list(server.get("subnet")),
        "topology": config_value(server, "topology"),
        "domain_name": config_value(server, "domain-name"),
        "max_connections": config_value(server, "max-connections"),
        "name_server": config_list(server.get("name-server")),
        "reject_unconfigured_clients": "reject-unconfigured-clients" in server,
        "push_route": push_routes,
        "bridge": _parse_server_bridge(server),
        "client_ip_pool": _parse_client_ip_pool(server),
        "client_ipv6_pool": _parse_client_ipv6_pool(server),
        "clients": clients,
        "mfa_totp": _parse_mfa_totp(server),
    }


def _parse_interface(mapper: "OpenvpnInterfaceMapper", name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    nodes = mapper.versioned_nodes()
    mirror = config_section(config, "mirror")
    ipv6 = parse_ipv6(config)
    if "ipv6 address interface-identifier" not in nodes:
        ipv6["address_interface_identifier"] = None
    return {
        "name": name,
        "type": "openvpn",
        "description": config_value(config, "description"),
        "disabled": "disable" in config,
        "device_type": config_value(config, "device-type"),
        "mode": config_value(config, "mode"),
        "protocol": config_value(config, "protocol"),
        "vrf": config_value(config, "vrf"),
        "ip_version": config_value(config, "ip-version") if "ip-version" in nodes else None,
        "persistent_tunnel": "persistent-tunnel" in config,
        "use_lzo_compression": "use-lzo-compression" in config,
        "redirect": config_value(config, "redirect"),
        "replace_default_route": _parse_replace_default_route(config),
        "offload_dco": "dco" in config_section(config, "offload"),
        "openvpn_options": config_list(config.get("openvpn-option")),
        "authentication": _parse_authentication(config),
        "local_addresses": _parse_local_addresses(config),
        "local_host": config_value(config, "local-host"),
        "local_port": config_value(config, "local-port"),
        "remote_address": config_list(config.get("remote-address")),
        "remote_host": config_list(config.get("remote-host")),
        "remote_port": config_value(config, "remote-port"),
        "keep_alive": _parse_keep_alive(config),
        "shared_secret_key": config_value(config, "shared-secret-key"),
        "encryption": _parse_encryption(mapper, config),
        "hash": config_value(config, "hash"),
        "tls": _parse_tls(config),
        "server": _parse_server(config),
        "ip": parse_ip(config),
        "ipv6": ipv6,
        # Deleting both mirror leaves leaves a bare `mirror {}` that still
        # blocks redirect; the screen deletes that node by this flag.
        "mirror_configured": "mirror" in config,
        "mirror_ingress": config_value(mirror, "ingress"),
        "mirror_egress": config_value(mirror, "egress"),
    }


def parse_config(mapper: "OpenvpnInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every openvpn interface, with the total."""
    raw = config_section(config_section(full_config, "interfaces"), "openvpn")
    interfaces = [
        _parse_interface(mapper, name, config if isinstance(config, dict) else {})
        for name, config in raw.items()
    ]
    return {"interfaces": interfaces, "total": len(interfaces)}


def parse_export_options(full_config: Dict[str, Any]) -> Dict[str, Any]:
    """PKI CA names and certificate names with the stored certificate (never a private key)."""
    pki = config_section(full_config, "pki")
    certificates = config_section(pki, "certificate")
    return {
        "cas": sorted(str(name) for name in config_section(pki, "ca")),
        "certificates": [
            {"name": str(name), "certificate": config_value(config_section(certificates, name), "certificate")}
            for name in sorted(certificates, key=str)
        ],
    }


def parse_client_export_source(full_config: Dict[str, Any], interface: str) -> Optional[Dict[str, Any]]:
    """What a client export needs from the config; ``None`` when the interface is absent.

    ``tls_key`` is the interface's ``tls crypt-key`` (preferred) or ``tls
    auth-key`` with the secret stored under ``pki openvpn shared-secret``.
    """
    interfaces = config_section(config_section(full_config, "interfaces"), "openvpn")
    if interface not in interfaces:
        return None
    config = config_section(interfaces, interface)
    tls = config_section(config, "tls")
    pki = config_section(full_config, "pki")
    crypt_key = config_value(tls, "crypt-key")
    key_name = crypt_key or config_value(tls, "auth-key")
    tls_key = None
    if key_name:
        secrets = config_section(config_section(pki, "openvpn"), "shared-secret")
        tls_key = {
            "kind": "crypt" if crypt_key else "auth",
            "secret": config_value(config_section(secrets, key_name), "key"),
        }
    return {
        "mode": config_value(config, "mode"),
        "ca_certificates": config_list(tls.get("ca-certificate")),
        "tls_key": tls_key,
        "pki_cas": [str(name) for name in config_section(pki, "ca")],
        "pki_certificates": [str(name) for name in config_section(pki, "certificate")],
    }
