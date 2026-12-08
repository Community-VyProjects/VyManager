"""Read-model for bridge firewall config.

Mappers own the VyOS tree. Routers call parse_config and do not walk it.
Multi leaves come back as lists: VyOS returns one value as a string and
several as a list, so both shapes are normalized here.
"""

from typing import Any, Dict, List, Optional


_INTERFACE_TYPES = (
    "bonding",
    "bridge",
    "dummy",
    "ethernet",
    "geneve",
    "input",
    "l2tpv3",
    "loopback",
    "macsec",
    "openvpn",
    "pppoe",
    "pseudo-ethernet",
    "sstpc",
    "tunnel",
    "virtual-ethernet",
    "vti",
    "vxlan",
    "wireguard",
    "wireless",
    "wwan",
)

# Parsed field suffix -> group leaf under ``source group`` / ``destination group``.
_GROUP_FIELDS = (
    ("ipv4_address", "ipv4-address-group"),
    ("ipv4_network", "ipv4-network-group"),
    ("ipv6_address", "ipv6-address-group"),
    ("ipv6_network", "ipv6-network-group"),
    ("mac", "mac-group"),
    ("port", "port-group"),
)


def _dict(value: Any) -> dict:
    return value if isinstance(value, dict) else {}


def _list(value: Any) -> List[str]:
    """A multi leaf: absent is [], one value is a string, several are a list."""
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value]
    return [str(value)]


def _side(prefix: str, node: dict) -> Dict[str, Any]:
    """source / destination leaves under one prefix."""
    group = _dict(node.get("group"))
    row: Dict[str, Any] = {
        f"{prefix}_mac": node.get("mac-address"),
        f"{prefix}_address": node.get("address"),
        f"{prefix}_address_mask": node.get("address-mask"),
        f"{prefix}_mac_mask": node.get("mac-address-mask"),
        f"{prefix}_port": node.get("port"),
    }
    for suffix, leaf in _GROUP_FIELDS:
        row[f"{prefix}_group_{suffix}"] = group.get(leaf)
    return row


def parse_rule(mapper, rule_number: int, rule_config: dict) -> Dict[str, Any]:
    """Parse one bridge rule into the router model's field names."""
    flag_names = mapper.tcp_flag_names()

    vlan = _dict(rule_config.get("vlan"))
    inbound = _dict(rule_config.get("inbound-interface"))
    outbound = _dict(rule_config.get("outbound-interface"))
    set_opts = _dict(rule_config.get("set"))
    time_opts = _dict(rule_config.get("time"))
    limit_opts = _dict(rule_config.get("limit"))
    icmp_opts = _dict(rule_config.get("icmp"))
    icmpv6_opts = _dict(rule_config.get("icmpv6"))
    tcp_opts = _dict(rule_config.get("tcp"))
    tcp_flags = _dict(tcp_opts.get("flags"))
    not_flags = _dict(tcp_flags.get("not"))
    fragment_opts = _dict(rule_config.get("fragment"))
    ipsec_opts = _dict(rule_config.get("ipsec"))
    ttl_opts = _dict(rule_config.get("ttl"))
    hop_limit_opts = _dict(rule_config.get("hop-limit"))
    log_opts = _dict(rule_config.get("log-options"))
    connection_status = _dict(rule_config.get("connection-status"))

    return {
        "rule_number": rule_number,
        "action": rule_config.get("action"),
        "description": rule_config.get("description"),
        "disabled": "disable" in rule_config,
        "log": "log" in rule_config,
        **_side("source", _dict(rule_config.get("source"))),
        **_side("destination", _dict(rule_config.get("destination"))),
        "vlan_id": vlan.get("id"),
        "vlan_priority": vlan.get("priority"),
        "vlan_ethernet_type": vlan.get("ethernet-type"),
        "inbound_interface": inbound.get("name"),
        "inbound_interface_group": inbound.get("group"),
        "outbound_interface": outbound.get("name"),
        "outbound_interface_group": outbound.get("group"),
        "protocol": rule_config.get("protocol"),
        "ethernet_type": rule_config.get("ethernet-type"),
        "icmp_type": icmp_opts.get("type"),
        "icmp_code": icmp_opts.get("code"),
        "icmp_type_name": icmp_opts.get("type-name"),
        "icmpv6_type": icmpv6_opts.get("type"),
        "icmpv6_code": icmpv6_opts.get("code"),
        "icmpv6_type_name": icmpv6_opts.get("type-name"),
        "tcp_flags": [flag for flag in flag_names if flag in tcp_flags],
        "tcp_flags_not": [flag for flag in flag_names if flag in not_flags],
        "tcp_mss": tcp_opts.get("mss"),
        "limit_rate": limit_opts.get("rate"),
        "limit_burst": limit_opts.get("burst"),
        "time_startdate": time_opts.get("startdate"),
        "time_stopdate": time_opts.get("stopdate"),
        "time_starttime": time_opts.get("starttime"),
        "time_stoptime": time_opts.get("stoptime"),
        "time_weekdays": time_opts.get("weekdays"),
        "mark": rule_config.get("mark"),
        "connection_mark": _list(rule_config.get("connection-mark")),
        "connection_status_nat": connection_status.get("nat"),
        "state": _list(rule_config.get("state")),
        "last_used": "last-used" in rule_config,
        "dscp": _list(rule_config.get("dscp")),
        "dscp_exclude": _list(rule_config.get("dscp-exclude")),
        "ttl_eq": ttl_opts.get("eq"),
        "ttl_gt": ttl_opts.get("gt"),
        "ttl_lt": ttl_opts.get("lt"),
        "hop_limit_eq": hop_limit_opts.get("eq"),
        "hop_limit_gt": hop_limit_opts.get("gt"),
        "hop_limit_lt": hop_limit_opts.get("lt"),
        "packet_type": rule_config.get("packet-type"),
        "packet_length": _list(rule_config.get("packet-length")),
        "packet_length_exclude": _list(rule_config.get("packet-length-exclude")),
        "fragment_match_frag": "match-frag" in fragment_opts,
        "fragment_match_non_frag": "match-non-frag" in fragment_opts,
        "ipsec_match_ipsec_in": "match-ipsec-in" in ipsec_opts,
        "ipsec_match_ipsec_out": "match-ipsec-out" in ipsec_opts,
        "ipsec_match_none_in": "match-none-in" in ipsec_opts,
        "ipsec_match_none_out": "match-none-out" in ipsec_opts,
        "log_options_level": log_opts.get("level"),
        "log_options_group": log_opts.get("group"),
        "log_options_queue_threshold": log_opts.get("queue-threshold"),
        "log_options_snapshot_length": log_opts.get("snapshot-length"),
        "jump_target": rule_config.get("jump-target"),
        "queue": rule_config.get("queue"),
        "queue_options": _list(rule_config.get("queue-options")),
        "set_dscp": set_opts.get("dscp"),
        "set_mark": set_opts.get("mark"),
        "set_connection_mark": set_opts.get("connection-mark"),
        "set_ttl": set_opts.get("ttl"),
        "set_hop_limit": set_opts.get("hop-limit"),
        "set_tcp_mss": set_opts.get("tcp-mss"),
    }


def parse_chain(mapper, chain_name: str, chain_data: dict) -> Dict[str, Any]:
    """Parse one chain, including its rules, into plain dicts."""
    rules = []
    for rule_num, rule_config in _dict(chain_data.get("rule")).items():
        if isinstance(rule_config, dict):
            rules.append(parse_rule(mapper, int(rule_num), rule_config))
    rules.sort(key=lambda row: row["rule_number"])
    return {
        "name": chain_name,
        "default_action": chain_data.get("default-action"),
        "default_jump_target": chain_data.get("default-jump-target"),
        "default_log": "default-log" in chain_data,
        "description": chain_data.get("description"),
        "rules": rules,
        "rule_count": len(rules),
    }


def parse_config(mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Parse firewall bridge from a full device config."""
    bridge = _dict(_dict((full_config or {}).get("firewall")).get("bridge"))
    if not bridge:
        return {"chains": [], "custom_chains": [], "total_rules": 0}

    chains = []
    total_rules = 0
    for chain_name in mapper.get_supported_chains():
        raw = bridge.get(chain_name)
        if not isinstance(raw, dict):
            continue
        chain_data = raw["filter"] if isinstance(raw.get("filter"), dict) else raw
        chain = parse_chain(mapper, chain_name, chain_data)
        chains.append(chain)
        total_rules += chain["rule_count"]

    custom_chains = []
    for chain_name, chain_data in _dict(bridge.get("name")).items():
        if not isinstance(chain_data, dict):
            continue
        chain = parse_chain(mapper, str(chain_name), chain_data)
        custom_chains.append(chain)
        total_rules += chain["rule_count"]

    return {
        "chains": chains,
        "custom_chains": custom_chains,
        "total_rules": total_rules,
    }


def interface_options(full_config: Dict[str, Any]) -> List[Dict[str, Optional[str]]]:
    """Interface names a bridge rule can match, including VLAN subinterfaces."""
    interfaces_config = _dict((full_config or {}).get("interfaces"))
    interfaces: List[Dict[str, Optional[str]]] = []
    for iface_type in _INTERFACE_TYPES:
        type_config = interfaces_config.get(iface_type)
        if not isinstance(type_config, dict):
            continue
        for iface_name, iface_data in type_config.items():
            data = iface_data if isinstance(iface_data, dict) else {}
            interfaces.append({
                "name": str(iface_name),
                "type": iface_type,
                "description": data.get("description"),
            })
            vif = data.get("vif")
            if isinstance(vif, dict):
                for vlan_id, vlan_data in vif.items():
                    vlan_desc = vlan_data.get("description") if isinstance(vlan_data, dict) else None
                    interfaces.append({
                        "name": f"{iface_name}.{vlan_id}",
                        "type": iface_type,
                        "description": vlan_desc or f"VLAN {vlan_id}",
                    })
            vif_s = data.get("vif-s")
            if not isinstance(vif_s, dict):
                continue
            for s_vlan_id, s_vlan_data in vif_s.items():
                s_desc = s_vlan_data.get("description") if isinstance(s_vlan_data, dict) else None
                interfaces.append({
                    "name": f"{iface_name}.{s_vlan_id}",
                    "type": iface_type,
                    "description": s_desc or f"Service VLAN {s_vlan_id}",
                })
                vif_c = s_vlan_data.get("vif-c") if isinstance(s_vlan_data, dict) else None
                if not isinstance(vif_c, dict):
                    continue
                for c_vlan_id, c_vlan_data in vif_c.items():
                    c_desc = c_vlan_data.get("description") if isinstance(c_vlan_data, dict) else None
                    interfaces.append({
                        "name": f"{iface_name}.{s_vlan_id}.{c_vlan_id}",
                        "type": iface_type,
                        "description": c_desc or f"Customer VLAN {c_vlan_id}",
                    })
    interfaces.sort(key=lambda row: row["name"] or "")
    return interfaces
