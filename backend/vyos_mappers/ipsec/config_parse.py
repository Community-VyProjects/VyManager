"""Read-model for ``vpn ipsec``.

Mappers own VyOS tree shape. The router returns this dict unchanged as the
config response: names are listed in config order, proposals and tunnels by
number. Secrets come back as ``MASKED_SECRET`` when set, never in plaintext.
"""

from typing import Any, Dict, Optional

from ..masked_secret import MASKED_SECRET


def _list(value: Any) -> list:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    return [value]


def _masked(value: Any) -> Optional[str]:
    return MASKED_SECRET if value else None


def _number(item: Dict[str, Any]) -> int:
    """A proposal's or tunnel's number, to sort 2 before 10."""
    return int(item.get("number") or 0)


def _parse_esp_group(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    proposals = []
    for prop_num, prop_config in config.get("proposal", {}).items():
        proposals.append({
            "number": prop_num,
            "encryption": prop_config.get("encryption"),
            "hash": prop_config.get("hash"),
            "esn": prop_config.get("esn"),
        })
    return {
        "name": name,
        "compression": "compression" in config,
        "disable_rekey": "disable-rekey" in config,
        "life_bytes": config.get("life-bytes"),
        "life_packets": config.get("life-packets"),
        "lifetime": config.get("lifetime"),
        "mode": config.get("mode"),
        "pfs": config.get("pfs"),
        "proposals": sorted(proposals, key=_number),
    }


def _parse_ike_group(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    proposals = []
    for prop_num, prop_config in config.get("proposal", {}).items():
        proposals.append({
            "number": prop_num,
            "dh_group": prop_config.get("dh-group"),
            "encryption": prop_config.get("encryption"),
            "hash": prop_config.get("hash"),
            "prf": prop_config.get("prf"),
            "esn": prop_config.get("esn"),
        })
    dpd = config.get("dead-peer-detection", {})
    return {
        "name": name,
        "close_action": config.get("close-action"),
        "dpd_action": dpd.get("action"),
        "dpd_interval": dpd.get("interval"),
        "dpd_timeout": dpd.get("timeout"),
        "disable_mobike": "disable-mobike" in config,
        "ikev2_reauth": "ikev2-reauth" in config,
        "key_exchange": config.get("key-exchange"),
        "lifetime": config.get("lifetime"),
        "mode": config.get("mode"),
        "proposals": sorted(proposals, key=_number),
    }


def _parse_s2s_peer(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    auth = config.get("authentication", {})
    x509 = auth.get("x509", {})
    rsa = auth.get("rsa", {})
    tunnels = []
    for tunnel_num, tunnel_config in config.get("tunnel", {}).items():
        local = tunnel_config.get("local", {})
        remote = tunnel_config.get("remote", {})
        tunnels.append({
            "number": tunnel_num,
            "disabled": "disable" in tunnel_config,
            "esp_group": tunnel_config.get("esp-group"),
            "local_prefix": _list(local.get("prefix")),
            "local_port": local.get("port"),
            "remote_prefix": _list(remote.get("prefix")),
            "remote_port": remote.get("port"),
            "priority": tunnel_config.get("priority"),
            "protocol": tunnel_config.get("protocol"),
        })
    vti = config.get("vti", {})
    vti_ts = vti.get("traffic-selector", {})
    return {
        "name": name,
        "description": config.get("description"),
        "disabled": "disable" in config,
        "ike_group": config.get("ike-group"),
        "default_esp_group": config.get("default-esp-group"),
        "local_address": config.get("local-address"),
        "remote_address": _list(config.get("remote-address")),
        "dhcp_interface": config.get("dhcp-interface"),
        "connection_type": config.get("connection-type"),
        "force_udp_encapsulation": "force-udp-encapsulation" in config,
        "ikev2_reauth": config.get("ikev2-reauth"),
        "replay_window": config.get("replay-window"),
        "virtual_address": _list(config.get("virtual-address")),
        "unique": config.get("unique"),
        "childless": config.get("childless"),
        "authentication": {
            "mode": auth.get("mode"),
            "ppk_id": (auth.get("ppk") or {}).get("id") if isinstance(auth.get("ppk"), dict) else None,
            "ppk_required": "required" in (auth.get("ppk") or {}),
            "local_id": auth.get("local-id"),
            "remote_id": auth.get("remote-id"),
            "use_x509_id": "use-x509-id" in auth,
            "x509": {
                "ca_certificate": _list(x509.get("ca-certificate")),
                "certificate": x509.get("certificate"),
                "passphrase": _masked(x509.get("passphrase")),
            },
            "rsa": {
                "local_key": rsa.get("local-key"),
                "remote_key": rsa.get("remote-key"),
                "passphrase": _masked(rsa.get("passphrase")),
            },
        },
        "tunnels": sorted(tunnels, key=_number),
        "vti": {
            "bind": vti.get("bind"),
            "esp_group": vti.get("esp-group"),
            "traffic_selector": {
                "local_prefix": _list(vti_ts.get("local", {}).get("prefix")),
                "remote_prefix": _list(vti_ts.get("remote", {}).get("prefix")),
            },
        },
    }


def _parse_ra_connection(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    auth = config.get("authentication", {})
    x509 = auth.get("x509", {})
    local_users = []
    for username, user_config in auth.get("local-users", {}).get("username", {}).items():
        user_config = user_config or {}
        local_users.append({
            "username": username,
            "disabled": "disable" in user_config,
            "password": _masked(user_config.get("password")),
        })
    return {
        "name": name,
        "description": config.get("description"),
        "esp_group": config.get("esp-group"),
        "ike_group": config.get("ike-group"),
        "local_address": config.get("local-address"),
        "pools": _list(config.get("pool")),
        "auth_server_mode": auth.get("server-mode"),
        "auth_client_mode": auth.get("client-mode"),
        "auth_local_id": auth.get("local-id"),
        "auth_psk": _masked(auth.get("pre-shared-secret")),
        "auth_always_send_cert": "always-send-cert" in auth,
        "auth_x509_ca_cert": _list(x509.get("ca-certificate")),
        "auth_x509_cert": x509.get("certificate"),
        "auth_x509_passphrase": _masked(x509.get("passphrase")),
        "auth_eap_id": auth.get("eap-id"),
        "auth_ppk_id": (auth.get("ppk") or {}).get("id") if isinstance(auth.get("ppk"), dict) else None,
        "auth_ppk_required": "required" in (auth.get("ppk") or {}),
        "disabled": "disable" in config,
        "dhcp_interface": config.get("dhcp-interface") if isinstance(config.get("dhcp-interface"), str) else None,
        "replay_window": config.get("replay-window"),
        "timeout": config.get("timeout"),
        "unique": config.get("unique"),
        "local_prefix": _list((config.get("local") or {}).get("prefix")),
        "local_port": (config.get("local") or {}).get("port"),
        "bind": config.get("bind") if isinstance(config.get("bind"), str) else None,
        "childless": config.get("childless"),
        "local_users": local_users,
    }


def _parse_ra_pool(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    rng = config.get("range", {})
    return {
        "name": name,
        "prefix": config.get("prefix") if isinstance(config.get("prefix"), str) else None,
        "name_servers": _list(config.get("name-server")),
        "exclude": _list(config.get("exclude")),
        "range_start": rng.get("start"),
        "range_stop": rng.get("stop"),
    }


def _parse_auth_key(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    """The leaves a PSK and a PPK share."""
    return {
        "name": name,
        "identities": _list(config.get("id")),
        "secret": _masked(config.get("secret")),
        "secret_type": config.get("secret-type"),
    }


def _parse_profile(name: str, config: Dict[str, Any]) -> Dict[str, Any]:
    auth = config.get("authentication") or {}
    return {
        "name": name,
        "disabled": "disable" in config,
        "ike_group": config.get("ike-group"),
        "esp_group": config.get("esp-group"),
        "auth_mode": auth.get("mode"),
        "auth_psk": _masked(auth.get("pre-shared-secret")),
        "bind_tunnels": _list((config.get("bind") or {}).get("tunnel")),
    }


def _parse_radius_server(address: str, config: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "address": address,
        "key": _masked(config.get("key")),
        "port": config.get("port"),
        "disabled": "disable" in config,
        "disable_accounting": "disable-accounting" in config,
    }


def _parse_options(options: Dict[str, Any]) -> Dict[str, Any]:
    retransmission = options.get("retransmission")
    if not isinstance(retransmission, dict):
        retransmission = {}
    return {
        "disable_route_autoinstall": "disable-route-autoinstall" in options,
        "flexvpn": "flexvpn" in options,
        "virtual_ip": "virtual-ip" in options,
        "interface": options.get("interface") if isinstance(options.get("interface"), str) else None,
        "retransmission_attempts": retransmission.get("attempts"),
        "retransmission_base": retransmission.get("base"),
        "retransmission_timeout": retransmission.get("timeout"),
    }


def parse_config(_mapper: Any, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """The whole ``vpn ipsec`` tree; every key is present when nothing is configured."""
    ipsec = (full_config.get("vpn") or {}).get("ipsec") or {}
    auth = ipsec.get("authentication") or {}
    remote_access = ipsec.get("remote-access") or {}
    dhcp = remote_access.get("dhcp") or {}
    radius = remote_access.get("radius") or {}
    log = ipsec.get("log") or {}
    interfaces = ipsec.get("interface")

    ike_groups = [_parse_ike_group(name, node or {}) for name, node in (ipsec.get("ike-group") or {}).items()]
    esp_groups = [_parse_esp_group(name, node or {}) for name, node in (ipsec.get("esp-group") or {}).items()]
    peers = [
        _parse_s2s_peer(name, node or {})
        for name, node in ((ipsec.get("site-to-site") or {}).get("peer") or {}).items()
    ]
    connections = [
        _parse_ra_connection(name, node or {}) for name, node in (remote_access.get("connection") or {}).items()
    ]
    pools = [_parse_ra_pool(name, node or {}) for name, node in (remote_access.get("pool") or {}).items()]
    profiles = [_parse_profile(name, node or {}) for name, node in (ipsec.get("profile") or {}).items()]

    return {
        "ike_groups": ike_groups,
        "esp_groups": esp_groups,
        "site_to_site_peers": peers,
        "remote_access": {
            "connections": connections,
            "pools": pools,
            "dhcp": {
                "interface": dhcp.get("interface") if isinstance(dhcp.get("interface"), str) else None,
                "server": dhcp.get("server") if isinstance(dhcp.get("server"), str) else None,
            },
            "radius": {
                "nas_identifier": radius.get("nas-identifier"),
                "timeout": radius.get("timeout"),
                "servers": [
                    _parse_radius_server(address, node or {})
                    for address, node in (radius.get("server") or {}).items()
                ],
            },
        },
        "profiles": profiles,
        "authentication": {
            "psk": [
                {**_parse_auth_key(name, node or {}), "dhcp_interface": _list((node or {}).get("dhcp-interface"))}
                for name, node in (auth.get("psk") or {}).items()
            ],
            "ppk": [_parse_auth_key(name, node or {}) for name, node in (auth.get("ppk") or {}).items()],
        },
        "options": _parse_options(ipsec.get("options") or {}),
        "log": {"level": log.get("level"), "subsystems": _list(log.get("subsystem"))},
        "interfaces": list(interfaces) if isinstance(interfaces, dict) else _list(interfaces),
        "disable_uniqreqids": "disable-uniqreqids" in ipsec,
        "totals": {
            "ike_groups": len(ike_groups),
            "esp_groups": len(esp_groups),
            "site_to_site_peers": len(peers),
            "remote_access_connections": len(connections),
            "remote_access_pools": len(pools),
            "profiles": len(profiles),
        },
    }
