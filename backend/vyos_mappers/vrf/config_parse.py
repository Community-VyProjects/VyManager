"""Read-model for VRF config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. VRF static routes are read by the global static route walker, and
the VRF RPKI, failover, OSPF, OSPFv3, IS-IS, BGP, DHCP server and DHCPv6
server trees by the global read models.
"""

from typing import Any, Dict, Iterator, List, Optional, Tuple, cast

from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.bgp.bgp import BgpMapper
from vyos_mappers.dhcp_server.dhcp_server import DHCPServerMapper
from vyos_mappers.dhcpv6_server.dhcpv6_server import DHCPv6ServerMapper
from vyos_mappers.failover.failover import FailoverMapper
from vyos_mappers.isis.isis import IsisMapper
from vyos_mappers.ospf.ospf import OspfMapper
from vyos_mappers.ospfv3.ospfv3 import Ospfv3Mapper
from vyos_mappers.rpki.rpki import RpkiMapper
from vyos_mappers.static_routes.config_parse import parse_routes
from vyos_mappers.static_routes.static_routes import StaticRoutesMapper

MASKED_SECRET = "***"

# Secret leaves in each raw sub-tree the response returns; "*" is a tag node.
_SECRET_PATHS: Dict[str, Tuple[Tuple[str, ...], ...]] = {
    "bgp": (
        ("neighbor", "*", "password"),
        ("peer-group", "*", "password"),
    ),
    "isis": (
        ("area-password", "md5"),
        ("area-password", "plaintext-password"),
        ("domain-password", "md5"),
        ("domain-password", "plaintext-password"),
        ("interface", "*", "password", "md5"),
        ("interface", "*", "password", "plaintext-password"),
    ),
    "ospf": (
        ("interface", "*", "authentication", "plaintext-password"),
        ("interface", "*", "authentication", "md5", "key-id", "*", "md5-key"),
        ("area", "*", "virtual-link", "*", "authentication", "plaintext-password"),
        ("area", "*", "virtual-link", "*", "authentication", "md5", "key-id", "*", "md5-key"),
    ),
    "dhcp-server": (
        ("dynamic-dns-update", "tsig-key", "*", "secret"),
    ),
}


def parse_config(mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/vrf/config payload."""
    vrf_config = full_config.get("vrf", {})
    if not vrf_config:
        return {"bind_to_all": False, "instances": []}

    # The static route, RPKI, failover, OSPF, OSPFv3, IS-IS, BGP, DHCP server
    # and DHCPv6 server trees are the global ones; their mappers pick the
    # version form.
    static_mapper = cast(
        StaticRoutesMapper, CommandMapperRegistry.get_mapper("static_routes", mapper.version)
    )
    dhcp_mapper = cast(
        DHCPServerMapper, CommandMapperRegistry.get_mapper("dhcp_server", mapper.version)
    )
    dhcpv6_mapper = cast(
        DHCPv6ServerMapper, CommandMapperRegistry.get_mapper("dhcpv6_server", mapper.version)
    )
    rpki_mapper = cast(RpkiMapper, CommandMapperRegistry.get_mapper("rpki", mapper.version))
    failover_mapper = cast(FailoverMapper, CommandMapperRegistry.get_mapper("failover", mapper.version))
    ospf_mapper = cast(OspfMapper, CommandMapperRegistry.get_mapper("ospf", mapper.version))
    ospfv3_mapper = cast(Ospfv3Mapper, CommandMapperRegistry.get_mapper("ospfv3", mapper.version))
    isis_mapper = cast(IsisMapper, CommandMapperRegistry.get_mapper("isis", mapper.version))
    bgp_mapper = cast(BgpMapper, CommandMapperRegistry.get_mapper("bgp", mapper.version))
    # IS-IS in a VRF picks its SRv6 locator from the global segment-routing tree.
    protocols = full_config.get("protocols")
    segment_routing = protocols.get("segment-routing") if isinstance(protocols, dict) else None
    return {
        "bind_to_all": "bind-to-all" in vrf_config,
        "instances": parse_vrf_instances(
            vrf_config.get("name", {}),
            parse_vrf_members(full_config.get("interfaces")),
            static_mapper,
            dhcp_mapper,
            dhcpv6_mapper,
            rpki_mapper,
            failover_mapper,
            ospf_mapper,
            ospfv3_mapper,
            isis_mapper,
            bgp_mapper,
            segment_routing,
            full_config.get("interfaces"),
        ),
    }


def _vrf_bindings(interfaces_config: Any) -> Iterator[Tuple[str, str, Tuple[str, ...]]]:
    """Each interface or sub-interface in a VRF: the VRF, its kernel name and its config path."""

    def visit(name: str, path: Tuple[str, ...], node: Any) -> Iterator[Tuple[str, str, Tuple[str, ...]]]:
        if not isinstance(node, dict):
            return
        vrf = node.get("vrf")
        if isinstance(vrf, str):
            yield vrf, name, path
        for key in ("vif", "vif-s", "vif-c"):
            children = node.get(key)
            if isinstance(children, dict):
                for child, child_node in children.items():
                    yield from visit(f"{name}.{child}", (*path, key, child), child_node)

    if isinstance(interfaces_config, dict):
        for kind, entries in interfaces_config.items():
            if isinstance(entries, dict):
                for name, node in entries.items():
                    yield from visit(name, ("interfaces", kind, name), node)


def parse_vrf_members(interfaces_config: Any) -> Dict[str, List[str]]:
    """Interface names bound to each VRF (``interfaces <type> <if> [vif ...] vrf <vrf>``).

    A VRF routing protocol takes only its member interfaces, so the VRF tabs
    offer those. Sub-interfaces are named as the kernel names them:
    ``<if>.<vif>``, ``<if>.<vif-s>`` and ``<if>.<vif-s>.<vif-c>``.
    """
    members: Dict[str, List[str]] = {}
    for vrf, name, _path in _vrf_bindings(interfaces_config):
        members.setdefault(vrf, []).append(name)
    return {vrf: sorted(names) for vrf, names in members.items()}


def vrf_member_paths(interfaces_config: Any, vrf: str) -> List[Tuple[str, ...]]:
    """The path of each ``vrf`` leaf that puts an interface or sub-interface in this VRF."""
    return [(*path, "vrf") for bound, _name, path in _vrf_bindings(interfaces_config) if bound == vrf]


def _mask_path(node: Any, path: Tuple[str, ...]) -> Any:
    """Copy ``node`` with the leaf at ``path`` replaced by the mask."""
    if not isinstance(node, dict):
        return node
    head, rest = path[0], path[1:]
    keys = list(node) if head == "*" else [head] if head in node else []
    if not keys:
        return node
    out = dict(node)
    for key in keys:
        out[key] = _mask_path(node[key], rest) if rest else MASKED_SECRET
    return out


def masked_raw(feature: str, raw: Any) -> Any:
    """Return the raw sub-tree with every secret leaf of ``feature`` masked."""
    for path in _SECRET_PATHS[feature]:
        raw = _mask_path(raw, path)
    return raw


def parse_ip_settings(config: dict, family: str) -> Dict[str, Any]:
    """Parse IP or IPv6 settings from VRF config."""
    family_config = config.get(family, {})
    if not family_config:
        return {
            "disable_forwarding": False,
            "nht_no_resolve_via_default": False,
            "protocol_route_maps": [],
        }

    disable_forwarding = "disable-forwarding" in family_config
    nht_no_resolve = "no-resolve-via-default" in family_config.get("nht", {})

    protocol_route_maps = []
    protocol_config = family_config.get("protocol", {})
    for proto_name, proto_settings in protocol_config.items():
        if proto_settings and isinstance(proto_settings, dict):
            route_map = proto_settings.get("route-map")
            if route_map:
                protocol_route_maps.append(
                    {"protocol": proto_name, "route_map": route_map}
                )

    return {
        "disable_forwarding": disable_forwarding,
        "nht_no_resolve_via_default": nht_no_resolve,
        "protocol_route_maps": protocol_route_maps,
    }


def parse_static_config(
    protocols_config: dict, static_mapper: StaticRoutesMapper
) -> Optional[Dict[str, Any]]:
    """Static routes under ``vrf name <vrf> protocols static``.

    The tree is the global ``protocols static`` route tree, so the global
    walker reads it.
    """
    if "static" not in protocols_config:
        return None
    static_config = protocols_config.get("static")
    return {
        "routes": parse_routes(static_mapper, static_config, "ipv4"),
        "routes6": parse_routes(static_mapper, static_config, "ipv6"),
    }


def parse_rpki_config(protocols_config: dict, rpki_mapper: RpkiMapper) -> Optional[Dict[str, Any]]:
    """Summarise ``vrf name <vrf> protocols rpki``.

    The tree is the global ``protocols rpki`` tree, so the global read model
    parses it. Presence is key membership: a bare ``protocols rpki`` parses
    as ``{}`` and is still a node the screen can remove.
    """
    if "rpki" not in protocols_config:
        return None
    parsed = rpki_mapper.parse_config({"protocols": protocols_config})
    return {**parsed, "raw_config": protocols_config["rpki"] or {}}


def parse_failover_config(
    protocols_config: dict, failover_mapper: FailoverMapper
) -> Optional[Dict[str, Any]]:
    """Summarise ``vrf name <vrf> protocols failover``.

    The tree is the global ``protocols failover`` tree, so the global read
    model parses it.
    """
    if "failover" not in protocols_config:
        return None
    parsed = failover_mapper.parse_config({"protocols": protocols_config})
    return {**parsed, "raw_config": protocols_config["failover"] or {}}


def parse_ospf_summary(protocols_config: dict, ospf_mapper: OspfMapper) -> Dict[str, Any]:
    """OSPF under ``vrf name <vrf> protocols ospf``.

    The tree is the global ``protocols ospf`` tree, so the global read model
    parses it (secrets masked there). ``configured`` is key membership, and
    an unconfigured VRF returns the same shape.
    """
    configured = "ospf" in protocols_config
    scoped = {"ospf": protocols_config["ospf"] or {}} if configured else {}
    return {
        "configured": configured,
        "raw_config": masked_raw("ospf", protocols_config["ospf"] or {}) if configured else None,
        "config": ospf_mapper.parse_config({"protocols": scoped}),
    }


def parse_ospfv3_summary(protocols_config: dict, ospfv3_mapper: Ospfv3Mapper) -> Dict[str, Any]:
    """OSPFv3 under ``vrf name <vrf> protocols ospfv3``.

    The tree is the global ``protocols ospfv3`` tree, so the global read model
    parses it. ``configured`` is key membership, and an unconfigured VRF
    returns the same shape.
    """
    configured = "ospfv3" in protocols_config
    scoped = {"ospfv3": protocols_config["ospfv3"] or {}} if configured else {}
    return {
        "configured": configured,
        "raw_config": (protocols_config["ospfv3"] or {}) if configured else None,
        "config": ospfv3_mapper.parse_config({"protocols": scoped}),
    }


def parse_isis_summary(
    protocols_config: dict, isis_mapper: IsisMapper, segment_routing: Any
) -> Dict[str, Any]:
    """IS-IS under ``vrf name <vrf> protocols isis``.

    The tree is the global ``protocols isis`` tree, so the global read model
    parses it. ``configured`` is key membership (a bare node parses as {}),
    and an unconfigured VRF returns the same shape.
    """
    configured = "isis" in protocols_config
    scoped: Dict[str, Any] = {"segment-routing": segment_routing}
    if configured:
        scoped["isis"] = protocols_config["isis"]
    return {
        "configured": configured,
        "raw_config": masked_raw("isis", protocols_config["isis"] or {}) if configured else None,
        "config": isis_mapper.parse_config({"protocols": scoped}),
    }


def parse_bgp_summary(
    protocols_config: dict, bgp_mapper: BgpMapper, segment_routing: Any, interfaces: Any
) -> Dict[str, Any]:
    """BGP under ``vrf name <vrf> protocols bgp``.

    The tree is the global ``protocols bgp`` tree, so the global read model
    parses it (secrets masked there). ``configured`` is key membership, and
    an unconfigured VRF returns the same shape. The SRv6 locator and
    update-source pick lists are the router's, so the global segment-routing
    and interfaces trees go in with it.
    """
    configured = "bgp" in protocols_config
    scoped: Dict[str, Any] = {"segment-routing": segment_routing}
    if configured:
        scoped["bgp"] = protocols_config["bgp"] or {}
    return {
        "configured": configured,
        "raw_config": masked_raw("bgp", protocols_config["bgp"] or {}) if configured else None,
        "config": bgp_mapper.parse_config({"protocols": scoped, "interfaces": interfaces}),
    }


def parse_dhcp_config(
    service_config: dict, dhcp_mapper: DHCPServerMapper
) -> Optional[Dict[str, Any]]:
    """Summarise ``vrf name <vrf> service dhcp-server``.

    The tree is the global ``service dhcp-server`` tree, so the global read
    model parses it.
    """
    if "dhcp-server" not in service_config:
        return None
    parsed = dhcp_mapper.parse_config({"service": service_config})
    return {
        "configured": True,
        "disabled": parsed["global_config"]["disable"],
        "shared_networks": [
            {
                "name": network["name"],
                "description": network["description"],
                "disabled": network["disable"],
                "subnets": [
                    {
                        "prefix": subnet["subnet"],
                        "default_router": subnet["default_router"],
                        "ranges": len(subnet["ranges"]),
                        "static_mappings": len(subnet["static_mappings"]),
                    }
                    for subnet in network["subnets"]
                ],
            }
            for network in parsed["shared_networks"]
        ],
        "raw_config": masked_raw("dhcp-server", service_config["dhcp-server"] or {}),
    }


def parse_dhcpv6_config(
    service_config: dict, dhcpv6_mapper: DHCPv6ServerMapper
) -> Optional[Dict[str, Any]]:
    """Summarise ``vrf name <vrf> service dhcpv6-server``.

    The tree is the global ``service dhcpv6-server`` tree, so the global read
    model parses it.
    """
    if "dhcpv6-server" not in service_config:
        return None
    parsed = dhcpv6_mapper.parse_config({"service": service_config})
    return {
        "configured": True,
        "disabled": parsed["disabled"],
        "shared_networks": [
            {
                "name": network["name"],
                "description": network["description"],
                "disabled": network["disabled"],
                "subnets": [
                    {
                        "prefix": subnet["subnet"],
                        "ranges": len(subnet["address_ranges"]),
                        "static_mappings": len(subnet["static_mappings"]),
                    }
                    for subnet in network["subnets"]
                ],
            }
            for network in parsed["shared_networks"]
        ],
        "raw_config": service_config["dhcpv6-server"] or {},
    }


def parse_vrf_instances(
    names_raw: dict,
    members: Dict[str, List[str]],
    static_mapper: StaticRoutesMapper,
    dhcp_mapper: DHCPServerMapper,
    dhcpv6_mapper: DHCPv6ServerMapper,
    rpki_mapper: RpkiMapper,
    failover_mapper: FailoverMapper,
    ospf_mapper: OspfMapper,
    ospfv3_mapper: Ospfv3Mapper,
    isis_mapper: IsisMapper,
    bgp_mapper: BgpMapper,
    segment_routing: Any,
    interfaces: Any,
) -> List[Dict[str, Any]]:
    """Parse VRF instance configurations."""
    instances = []

    for vrf_name, vrf_config in names_raw.items():
        if vrf_config is None:
            vrf_config = {}

        protocols = []
        protocols_config = vrf_config.get("protocols", {})
        if isinstance(protocols_config, dict):
            protocols = list(protocols_config.keys())

        services = []
        service_config = vrf_config.get("service", {})
        if isinstance(service_config, dict):
            services = list(service_config.keys())

        static = parse_static_config(protocols_config, static_mapper) if isinstance(protocols_config, dict) else None
        rpki = parse_rpki_config(protocols_config, rpki_mapper) if isinstance(protocols_config, dict) else None
        failover = (
            parse_failover_config(protocols_config, failover_mapper) if isinstance(protocols_config, dict) else None
        )
        ospf = parse_ospf_summary(protocols_config if isinstance(protocols_config, dict) else {}, ospf_mapper)
        ospfv3 = parse_ospfv3_summary(protocols_config if isinstance(protocols_config, dict) else {}, ospfv3_mapper)
        isis = parse_isis_summary(
            protocols_config if isinstance(protocols_config, dict) else {}, isis_mapper, segment_routing
        )
        bgp = parse_bgp_summary(
            protocols_config if isinstance(protocols_config, dict) else {}, bgp_mapper, segment_routing, interfaces
        )

        dhcp = parse_dhcp_config(service_config, dhcp_mapper) if isinstance(service_config, dict) else None
        dhcpv6 = parse_dhcpv6_config(service_config, dhcpv6_mapper) if isinstance(service_config, dict) else None

        instances.append(
            {
                "name": vrf_name,
                "description": vrf_config.get("description"),
                "disabled": "disable" in vrf_config,
                "table": int(vrf_config["table"]) if vrf_config.get("table") else None,
                "vni": int(vrf_config["vni"]) if vrf_config.get("vni") else None,
                "interfaces": members.get(vrf_name, []),
                "ip": parse_ip_settings(vrf_config, "ip"),
                "ipv6": parse_ip_settings(vrf_config, "ipv6"),
                "protocols": protocols,
                "services": services,
                "static": static,
                "rpki": rpki,
                "failover": failover,
                "ospf": ospf,
                "ospfv3": ospfv3,
                "isis": isis,
                "bgp": bgp,
                "dhcp": dhcp,
                "dhcpv6": dhcpv6,
            }
        )

    return instances
