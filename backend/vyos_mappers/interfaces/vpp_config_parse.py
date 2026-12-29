"""Config walk for ``interfaces vpp``.

Returns plain dicts in the shape the VPP client type declares; the router
builds its response models from them. ``settings_interfaces`` lists the
``vpp settings interface`` names: the lab only takes those (and VPP's own
interfaces) as bond, bridge and cross-connect members.
"""

from typing import TYPE_CHECKING, Any, Dict, List, cast

from ..interface_nodes import interface_nodes

if TYPE_CHECKING:
    from .vpp import VppInterfaceMapper

SUB_TYPES = ("bonding", "bridge", "gre", "ipip", "loopback", "vxlan", "xconnect")


def _as_list(value: Any) -> List[str]:
    """A ``multi:`` leaf: one value comes back as a string, several as a list."""
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, str):
        return [value]
    return []


def _section(config: Dict[str, Any], key: str) -> Dict[str, Any]:
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def _tags(config: Dict[str, Any], key: str) -> Dict[str, Dict[str, Any]]:
    """A tag node: name -> child dict (a bare tag comes back as ``{}``)."""
    return {name: data if isinstance(data, dict) else {} for name, data in _section(config, key).items()}


def _vif(vlan_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "vlan_id": vlan_id,
        "description": data.get("description"),
        "disabled": "disable" in data,
        "addresses": _as_list(data.get("address")),
        "mtu": data.get("mtu"),
    }


def _vifs(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [_vif(vid, vd) for vid, vd in _tags(data, "vif").items()]


def _bonding(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "description": data.get("description"),
        "disabled": "disable" in data,
        "mode": data.get("mode"),
        "hash_policy": data.get("hash-policy"),
        "mac": data.get("mac"),
        "mtu": data.get("mtu"),
        "addresses": _as_list(data.get("address")),
        "members": _as_list(_section(data, "member").get("interface")),
        "vif": _vifs(data),
    }


def _bridge(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    members = [
        {"interface": iface, "bvi": "bvi" in member}
        for iface, member in _tags(_section(data, "member"), "interface").items()
    ]
    return {"name": name, "description": data.get("description"), "members": members}


def _gre(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "description": data.get("description"),
        "disabled": "disable" in data,
        "addresses": _as_list(data.get("address")),
        "mtu": data.get("mtu"),
        "remote": data.get("remote"),
        "source_address": data.get("source-address"),
        "tunnel_type": data.get("tunnel-type"),
        "key": data.get("key"),
    }


def _ipip(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "description": data.get("description"),
        "disabled": "disable" in data,
        "addresses": _as_list(data.get("address")),
        "mtu": data.get("mtu"),
        "remote": data.get("remote"),
        "source_address": data.get("source-address"),
    }


def _loopback(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "description": data.get("description"),
        "disabled": "disable" in data,
        "addresses": _as_list(data.get("address")),
        "mac": data.get("mac"),
        "mtu": data.get("mtu"),
        "vif": _vifs(data),
    }


def _vxlan(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "description": data.get("description"),
        "disabled": "disable" in data,
        "addresses": _as_list(data.get("address")),
        "mtu": data.get("mtu"),
        "remote": data.get("remote"),
        "source_address": data.get("source-address"),
        "vni": data.get("vni"),
    }


def _xconnect(name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "description": data.get("description"),
        "disabled": "disable" in data,
        "members": _as_list(_section(data, "member").get("interface")),
    }


_PARSERS = {
    "bonding": _bonding,
    "bridge": _bridge,
    "gre": _gre,
    "ipip": _ipip,
    "loopback": _loopback,
    "vxlan": _vxlan,
    "xconnect": _xconnect,
}


def _feature_interfaces(vpp_root: Dict[str, Any]) -> List[str]:
    """Interfaces a VPP feature (NAT, ACL, IPFIX, sFlow) already uses.

    The lab's ``verify_vpp_interface_not_in_feature`` refuses these as bond,
    bridge or cross-connect members.
    """
    names = set()
    nat = _section(vpp_root, "nat")
    nat44 = _section(nat, "nat44")
    for family in (_section(nat, "cgnat"), nat44):
        interface = _section(family, "interface")
        for side in ("inside", "outside"):
            names.update(_as_list(interface.get(side)))
    pool = _section(nat44, "address-pool")
    for kind in ("translation", "twice-nat"):
        names.update(_as_list(_section(pool, kind).get("interface")))
    for rule in _tags(_section(nat44, "exclude"), "rule").values():
        names.update(_as_list(rule.get("external-interface")))
    acl = _section(vpp_root, "acl")
    for family in ("ip", "mac"):
        names.update(_tags(_section(acl, family), "interface"))
    names.update(_tags(_section(vpp_root, "ipfix"), "interface"))
    names.update(_as_list(_section(vpp_root, "sflow").get("interface")))
    return sorted(names)


def _pppoe_server_interfaces(version: str, full_config: Dict[str, Any]) -> List[str]:
    """Interfaces ``service pppoe-server`` listens on, read through its mapper.

    The lab's bonding verify refuses to delete a bond, or one of its VLANs,
    that the PPPoE server still uses.
    """
    from vyos_mappers import CommandMapperRegistry
    from vyos_mappers.pppoe_server.pppoe_server import PPPoEServerMapper

    pppoe = cast(PPPoEServerMapper, CommandMapperRegistry.get_mapper("pppoe_server", version))
    return sorted(row["interface"] for row in pppoe.parse_config(full_config)["interfaces"])


def _tunnel_source_addresses(full_config: Dict[str, Any], settings: List[str]) -> List[str]:
    """Static addresses on the VPP ethernets and their ``vif``/``vif-s``.

    The lab's ``verify_vpp_tunnel_source_address`` takes a GRE, IPIP or VXLAN
    source only when it is assigned on one of those interfaces. A DHCP lease
    also counts there, so the screen offers these and still takes free text.
    """
    ports = set(settings)
    addresses = set()
    for found in interface_nodes(full_config.get("interfaces")):
        if found.kind != "ethernet" or found.path[2] not in ports or found.vlan_tag == "vif-c":
            continue
        for address in _as_list(found.node.get("address")):
            if "/" in address:
                addresses.add(address.split("/", 1)[0])
    return sorted(addresses)


def parse_config(mapper: "VppInterfaceMapper", full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Every VPP interface by sub-type, plus the VPP settings interface names,
    the interfaces VPP features hold, the PPPoE server interfaces and the
    addresses a tunnel may use as its source.

    An unconfigured device returns the same keys with empty lists.
    """
    vpp = _section(_section(full_config, "interfaces"), "vpp")
    result: Dict[str, Any] = {
        sub_type: [_PARSERS[sub_type](name, data) for name, data in _tags(vpp, sub_type).items()]
        for sub_type in SUB_TYPES
    }
    result["total"] = sum(len(result[sub_type]) for sub_type in SUB_TYPES)
    vpp_root = _section(full_config, "vpp")
    result["settings_interfaces"] = sorted(_tags(_section(vpp_root, "settings"), "interface"))
    result["feature_interfaces"] = _feature_interfaces(vpp_root)
    result["pppoe_server_interfaces"] = _pppoe_server_interfaces(mapper.version, full_config)
    result["tunnel_source_addresses"] = _tunnel_source_addresses(full_config, result["settings_interfaces"])
    return result
