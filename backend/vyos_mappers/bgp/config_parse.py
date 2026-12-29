"""Read-model for BGP config.

Mappers own VyOS tree shape. Routers call parse_config and do not rebuild
the tree. Functions return plain dicts, lists, or None.
"""

from typing import Any, Dict, List, Optional

from ..local_addresses import local_addresses
from ..masked_secret import mask_secret
from ..segment_routing_names import srv6_locator_names


def _deep_get(d: Any, *keys):
    """Safely traverse nested dicts."""
    for key in keys:
        if not isinstance(d, dict):
            return None
        d = d.get(key)
        if d is None:
            return None
    return d


def _safe_int(value) -> Optional[int]:
    """Safely convert to int."""
    if value is None:
        return None
    try:
        return int(value)
    except (ValueError, TypeError):
        return None


def _to_list(value) -> List[str]:
    """Convert VyOS config value to list (handles string or list)."""
    if value is None:
        return []
    if isinstance(value, list):
        return value
    if isinstance(value, str):
        return [value]
    return []


def parse_config(mapper, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise full VyOS config into the GET /vyos/bgp/config payload.

    An absent or bare ``protocols bgp`` returns the same shape, empty;
    ``configured`` is key membership, so a bare node still reads as present.
    """
    protocols = full_config.get("protocols") or {}
    bgp_config = protocols.get("bgp") or {}

    srv6 = bgp_config.get("srv6")
    return {
        "configured": "bgp" in protocols,
        "system_as": bgp_config.get("system-as"),
        "timers": parse_timers(bgp_config.get("timers", {})),
        "parameters": parse_parameters(bgp_config.get("parameters", {})),
        "neighbors": parse_neighbors(bgp_config.get("neighbor", {})),
        "peer_groups": parse_peer_groups(bgp_config.get("peer-group", {})),
        "address_families": parse_address_families(
            bgp_config.get("address-family", {}), mapper
        ),
        "listen": parse_listen(bgp_config.get("listen", {})),
        "bmp": parse_bmp(bgp_config.get("bmp", {})),
        "interfaces": parse_interfaces(bgp_config.get("interface", {})),
        "srv6_locator": srv6.get("locator") if srv6 else None,
        # ``srv6 locator`` picks from the configured segment-routing locators.
        "srv6_locator_names": srv6_locator_names(protocols),
        # ``update-source`` picks one of the router's own addresses.
        "local_addresses": local_addresses(full_config.get("interfaces")),
        "sid_vpn_per_vrf_export": _deep_get(
            bgp_config, "sid", "vpn", "per-vrf", "export"
        ),
        "dependent_vrfs": parse_dependent_vrfs(full_config),
    }


def find_summary_peers(_mapper, full_config: Dict[str, Any]) -> Dict[str, List[str]]:
    """``{"neighbors": [...], "listen_ranges": [...]}`` for naming the peers of ``show bgp summary``.

    The neighbors and the dynamic-neighbor listen ranges of the default VRF,
    as they were typed. The summary read covers the default VRF only.
    """
    bgp = _dict(_dict(_dict(full_config).get("protocols")).get("bgp"))
    return {
        "neighbors": list(_dict(bgp.get("neighbor"))),
        "listen_ranges": list(_dict(_dict(bgp.get("listen")).get("range"))),
    }


def parse_dependent_vrfs(full_config: Dict[str, Any]) -> List[str]:
    """VRFs with a ``vrf name <x> protocols bgp`` node, sorted.

    The router refuses ``delete protocols bgp`` while any exists. A VRF
    read passes only its own protocols tree, so this is empty there.
    """
    names = _deep_get(full_config, "vrf", "name")
    if not isinstance(names, dict):
        return []
    return sorted(
        name for name, vrf in names.items()
        if isinstance(vrf, dict) and isinstance(vrf.get("protocols"), dict) and "bgp" in vrf["protocols"]
    )


def parse_interfaces(raw: dict) -> List[Dict[str, Any]]:
    """``interface <if>``: the MPLS forwarding interfaces."""
    return [
        {"name": name, "mpls_forwarding": "forwarding" in _dict(_dict(config).get("mpls"))}
        for name, config in _dict(raw).items()
    ]


def parse_timers(raw: dict) -> Dict[str, Any]:
    raw = raw or {}
    return {
        "keepalive": _safe_int(raw.get("keepalive")),
        "holdtime": _safe_int(raw.get("holdtime")),
    }


def parse_parameters(raw: dict) -> Dict[str, Any]:
    raw = raw or {}
    bestpath_raw = raw.get("bestpath", {}) or {}
    as_path_raw = bestpath_raw.get("as-path", {}) or {}
    # as-path can be a dict of flags or a list
    if isinstance(as_path_raw, dict):
        as_path_confed = "confed" in as_path_raw
        as_path_ignore = "ignore" in as_path_raw
        as_path_multipath_relax = "multipath-relax" in as_path_raw
    elif isinstance(as_path_raw, list):
        as_path_confed = "confed" in as_path_raw
        as_path_ignore = "ignore" in as_path_raw
        as_path_multipath_relax = "multipath-relax" in as_path_raw
    else:
        as_path_confed = as_path_ignore = as_path_multipath_relax = False

    med_raw = bestpath_raw.get("med")
    med_list = _to_list(med_raw) if med_raw else None

    dampening_raw = raw.get("dampening", {}) or {}
    confederation_raw = raw.get("confederation", {}) or {}
    distance_raw = (
        raw.get("distance", {}).get("global", {}) if raw.get("distance") else {}
    )
    distance_prefix_raw = _dict(_dict(raw.get("distance")).get("prefix"))
    tcp_raw = raw.get("tcp-keepalive", {}) or {}
    gr_raw = raw.get("graceful-restart", {}) or {}

    confederation_peers = confederation_raw.get("peers")
    if confederation_peers is not None:
        confederation_peers = _to_list(confederation_peers)

    return {
        "router_id": raw.get("router-id"),
        "cluster_id": raw.get("cluster-id"),
        "default_local_pref": _safe_int(_deep_get(raw, "default", "local-pref")),
        "minimum_holdtime": _safe_int(raw.get("minimum-holdtime")),
        "labeled_unicast": raw.get("labeled-unicast"),
        "log_neighbor_changes": "log-neighbor-changes" in raw,
        "always_compare_med": "always-compare-med" in raw,
        "deterministic_med": "deterministic-med" in raw,
        "ebgp_requires_policy": "ebgp-requires-policy" in raw,
        "graceful_shutdown": "graceful-shutdown" in raw,
        "no_client_to_client_reflection": "no-client-to-client-reflection" in raw,
        "no_fast_external_failover": "no-fast-external-failover" in raw,
        "allow_martian_nexthop": "allow-martian-nexthop" in raw,
        "disable_ebgp_connected_route_check": "disable-ebgp-connected-route-check" in raw,
        "fast_convergence": "fast-convergence" in raw,
        "network_import_check": "network-import-check" in raw,
        "reject_as_sets": "reject-as-sets" in raw,
        "route_reflector_allow_outbound_policy": (
            "route-reflector-allow-outbound-policy" in raw
        ),
        "suppress_fib_pending": "suppress-fib-pending" in raw,
        "shutdown": "shutdown" in raw,
        "no_hard_administrative_reset": "no-hard-administrative-reset" in raw,
        "no_suppress_duplicates": "no-suppress-duplicates" in raw,
        "no_ipv6_auto_ra": "no-ipv6-auto-ra" in raw,
        "bestpath": {
            "as_path_confed": as_path_confed,
            "as_path_ignore": as_path_ignore,
            "as_path_multipath_relax": as_path_multipath_relax,
            "bandwidth": bestpath_raw.get("bandwidth"),
            "compare_routerid": "compare-routerid" in bestpath_raw,
            "med": med_list,
            "peer_type_multipath_relax": "multipath-relax"
            in (bestpath_raw.get("peer-type", {}) or {}),
        },
        "dampening": {
            "half_life": _safe_int(dampening_raw.get("half-life")),
            "re_use": _safe_int(dampening_raw.get("re-use")),
            "start_suppress_time": _safe_int(dampening_raw.get("start-suppress-time")),
            "max_suppress_time": _safe_int(dampening_raw.get("max-suppress-time")),
        },
        "confederation": {
            "identifier": _safe_int(confederation_raw.get("identifier")),
            "peers": confederation_peers,
        },
        "distance_global": {
            "external": _safe_int(distance_raw.get("external")) if distance_raw else None,
            "internal": _safe_int(distance_raw.get("internal")) if distance_raw else None,
            "local": _safe_int(distance_raw.get("local")) if distance_raw else None,
        },
        "distance_prefixes": [
            {"prefix": prefix, "distance": _safe_int(_dict(config).get("distance"))}
            for prefix, config in distance_prefix_raw.items()
        ],
        "graceful_restart_stalepath_time": (
            _safe_int(gr_raw.get("stalepath-time")) if gr_raw else None
        ),
        "conditional_advertisement_timer": _safe_int(
            _deep_get(raw, "conditional-advertisement", "timer")
        ),
        "tcp_keepalive": {
            "idle": _safe_int(tcp_raw.get("idle")),
            "interval": _safe_int(tcp_raw.get("interval")),
            "probes": _safe_int(tcp_raw.get("probes")),
        },
        "as_notation": raw.get("as-notation"),
        "input_queue_limit": _safe_int(raw.get("input-queue-limit")),
        "output_queue_limit": _safe_int(raw.get("output-queue-limit")),
        "update_delay_establish_wait": _safe_int(
            _deep_get(raw, "update-delay", "establish-wait")
        ),
        "update_delay_max_delay": _safe_int(
            _deep_get(raw, "update-delay", "max-delay")
        ),
    }


def _dict(value) -> dict:
    return value if isinstance(value, dict) else {}


def parse_neighbor_interface(config: dict) -> Optional[Dict[str, Any]]:
    """``neighbor <if> interface``: the unnumbered session of an interface
    neighbor. None when the neighbor has no interface node."""
    if "interface" not in config:
        return None
    raw = _dict(config.get("interface"))
    v6only_present = "v6only" in raw
    v6only = _dict(raw.get("v6only"))
    return {
        "remote_as": raw.get("remote-as"),
        "peer_group": raw.get("peer-group"),
        "source_interface": raw.get("source-interface"),
        "v6only": v6only_present,
        "v6only_remote_as": v6only.get("remote-as"),
        "v6only_peer_group": v6only.get("peer-group"),
    }


def parse_neighbor_af_config(af_raw: dict) -> Dict[str, Any]:
    """Parse per-AFI neighbor/peer-group address-family config."""
    if not af_raw:
        return {}

    rm = af_raw.get("route-map", {}) or {}
    pl = af_raw.get("prefix-list", {}) or {}
    fl = af_raw.get("filter-list", {}) or {}
    dl = af_raw.get("distribute-list", {}) or {}
    au = af_raw.get("attribute-unchanged", {}) or {}
    dsc = af_raw.get("disable-send-community", {}) or {}
    do = af_raw.get("default-originate", {}) or {}
    rpa = af_raw.get("remove-private-as", {}) or {}
    ns = af_raw.get("nexthop-self", {}) or {}
    orf = _dict(_deep_get(af_raw, "capability", "orf", "prefix-list"))
    ca = _dict(af_raw.get("conditionally-advertise"))
    nhl = _dict(af_raw.get("nexthop-local"))

    # default-originate is either a flag (empty dict) or has route-map
    do_enabled = "default-originate" in af_raw
    do_route_map = do.get("route-map") if isinstance(do, dict) else None

    return {
        "route_map_export": rm.get("export"),
        "route_map_import": rm.get("import"),
        "prefix_list_export": pl.get("export"),
        "prefix_list_import": pl.get("import"),
        "filter_list_export": fl.get("export"),
        "filter_list_import": fl.get("import"),
        "distribute_list_export": (
            dl.get("export")
            if isinstance(dl.get("export"), str)
            else (_safe_int(dl.get("export")) if dl.get("export") else None)
        ),
        "distribute_list_import": (
            dl.get("import")
            if isinstance(dl.get("import"), str)
            else (_safe_int(dl.get("import")) if dl.get("import") else None)
        ),
        "soft_reconfiguration_inbound": "inbound"
        in (af_raw.get("soft-reconfiguration", {}) or {}),
        "route_reflector_client": "route-reflector-client" in af_raw,
        "route_server_client": "route-server-client" in af_raw,
        "nexthop_self": "nexthop-self" in af_raw,
        "nexthop_self_force": "force" in ns if isinstance(ns, dict) else False,
        "addpath_tx_all": "addpath-tx-all" in af_raw,
        "addpath_tx_per_as": "addpath-tx-per-as" in af_raw,
        "allowas_in_number": _safe_int(_deep_get(af_raw, "allowas-in", "number")),
        "as_override": "as-override" in af_raw,
        "attribute_unchanged_as_path": "as-path" in au if isinstance(au, dict) else False,
        "attribute_unchanged_med": "med" in au if isinstance(au, dict) else False,
        "attribute_unchanged_next_hop": (
            "next-hop" in au if isinstance(au, dict) else False
        ),
        "default_originate": do_enabled,
        "default_originate_route_map": do_route_map,
        "maximum_prefix": _safe_int(af_raw.get("maximum-prefix")),
        "maximum_prefix_out": _safe_int(af_raw.get("maximum-prefix-out")),
        "remove_private_as": "remove-private-as" in af_raw,
        "remove_private_as_all": "all" in rpa if isinstance(rpa, dict) else False,
        "disable_send_community_extended": (
            "extended" in dsc if isinstance(dsc, dict) else False
        ),
        "disable_send_community_standard": (
            "standard" in dsc if isinstance(dsc, dict) else False
        ),
        "weight": _safe_int(af_raw.get("weight")),
        "unsuppress_map": af_raw.get("unsuppress-map"),
        "capability_orf_prefix_list_receive": "receive" in orf,
        "capability_orf_prefix_list_send": "send" in orf,
        "conditionally_advertise_advertise_map": ca.get("advertise-map"),
        "conditionally_advertise_exist_map": ca.get("exist-map"),
        "conditionally_advertise_non_exist_map": ca.get("non-exist-map"),
        "nexthop_local_unchanged": "unchanged" in nhl,
    }


def _local_as(config: dict) -> Dict[str, Any]:
    """``local-as <asn>`` is a tag node (one value): the number, bare
    ``no-prepend``, and ``no-prepend replace-as`` are three states."""
    for asn, asn_config in _dict(config.get("local-as")).items():
        asn_config = _dict(asn_config)
        return {
            "asn": str(asn),
            "no_prepend": "no-prepend" in asn_config,
            "no_prepend_replace_as": "replace-as" in _dict(asn_config.get("no-prepend")),
        }
    return {"asn": None, "no_prepend": False, "no_prepend_replace_as": False}


def _path_attribute(config: dict) -> Dict[str, Any]:
    """``path-attribute``: the ``multi:`` discard list and the single
    treat-as-withdraw value; ``configured`` is the node itself."""
    raw = _dict(config.get("path-attribute"))
    return {
        "configured": "path-attribute" in config,
        "discard": [number for number in map(_safe_int, _to_list(raw.get("discard"))) if number is not None],
        "treat_as_withdraw": _safe_int(raw.get("treat-as-withdraw")),
    }


def _bfd(config: dict) -> Dict[str, Any]:
    bfd_raw = config.get("bfd", {}) or {}
    if not isinstance(bfd_raw, dict):
        bfd_raw = {}
    strict_raw = bfd_raw.get("strict")
    return {
        "enabled": bool(bfd_raw) or "bfd" in config,
        "check_control_plane_failure": "check-control-plane-failure" in bfd_raw,
        "profile": bfd_raw.get("profile"),
        "strict": "strict" in bfd_raw,
        "strict_hold_time": (
            _safe_int(strict_raw.get("hold-time"))
            if isinstance(strict_raw, dict)
            else None
        ),
    }


def _link_state(config: dict) -> bool:
    af_raw = config.get("address-family") or {}
    return isinstance(af_raw, dict) and "link-state" in af_raw


def parse_neighbor_address_families(neighbor_config: dict) -> Dict[str, Dict[str, Any]]:
    """Parse address-families for a neighbor or peer-group.

    ``link-state`` is a valueless 1.5 node, not a configured family. It is
    reported as ``link_state`` on the parent.
    """
    af_raw = neighbor_config.get("address-family", {})
    if not af_raw:
        return {}

    result = {}
    for afi, afi_config in af_raw.items():
        if afi == "link-state":
            continue
        if afi_config is None:
            afi_config = {}
        result[afi] = parse_neighbor_af_config(afi_config)
    return result


def parse_neighbors(raw: dict) -> List[Dict[str, Any]]:
    """Parse BGP neighbor configurations."""
    neighbors = []

    for addr, config in raw.items():
        if config is None:
            config = {}

        cap_raw = config.get("capability", {}) or {}
        timers_raw = config.get("timers", {}) or {}
        local_role_raw = config.get("local-role", {}) or {}

        # local-role is a tag node: {"customer": {"strict": {}}} or just "customer"
        local_role_value = None
        local_role_strict = False
        if local_role_raw:
            if isinstance(local_role_raw, str):
                local_role_value = local_role_raw
            elif isinstance(local_role_raw, dict):
                for role, role_config in local_role_raw.items():
                    local_role_value = role
                    if isinstance(role_config, dict):
                        local_role_strict = "strict" in role_config
                    break

        neighbors.append(
            {
                "address": addr,
                "remote_as": config.get("remote-as"),
                "description": config.get("description"),
                "peer_group": config.get("peer-group"),
                "update_source": config.get("update-source"),
                "password": mask_secret(config.get("password")),
                "port": _safe_int(config.get("port")),
                "shutdown": "shutdown" in config,
                "passive": "passive" in config,
                "solo": "solo" in config,
                "enforce_first_as": "enforce-first-as" in config,
                "override_capability": "override-capability" in config,
                "strict_capability_match": "strict-capability-match" in config,
                "disable_capability_negotiation": "disable-capability-negotiation" in config,
                "disable_connected_check": "disable-connected-check" in config,
                "ebgp_multihop": _safe_int(config.get("ebgp-multihop")),
                "advertisement_interval": _safe_int(config.get("advertisement-interval")),
                "graceful_restart": config.get("graceful-restart"),
                "local_as": _local_as(config),
                "path_attribute": _path_attribute(config),
                "local_role": local_role_value,
                "local_role_strict": local_role_strict,
                "bfd": _bfd(config),
                "link_state": _link_state(config),
                "capability": {
                    "dynamic": (
                        "dynamic" in cap_raw if isinstance(cap_raw, dict) else False
                    ),
                    "extended_nexthop": (
                        "extended-nexthop" in cap_raw
                        if isinstance(cap_raw, dict)
                        else False
                    ),
                    "software_version": (
                        "software-version" in cap_raw
                        if isinstance(cap_raw, dict)
                        else False
                    ),
                },
                "timers": {
                    "connect": _safe_int(timers_raw.get("connect")),
                    "keepalive": _safe_int(timers_raw.get("keepalive")),
                    "holdtime": _safe_int(timers_raw.get("holdtime")),
                },
                "ttl_security_hops": _safe_int(_deep_get(config, "ttl-security", "hops")),
                "interface": parse_neighbor_interface(config),
                "address_families": parse_neighbor_address_families(config),
            }
        )

    return neighbors


def parse_peer_groups(raw: dict) -> List[Dict[str, Any]]:
    """Parse BGP peer-group configurations."""
    peer_groups = []

    for name, config in raw.items():
        if config is None:
            config = {}

        cap_raw = config.get("capability", {}) or {}
        local_role_raw = config.get("local-role", {}) or {}

        local_role_value = None
        local_role_strict = False
        if local_role_raw:
            if isinstance(local_role_raw, str):
                local_role_value = local_role_raw
            elif isinstance(local_role_raw, dict):
                for role, role_config in local_role_raw.items():
                    local_role_value = role
                    if isinstance(role_config, dict):
                        local_role_strict = "strict" in role_config
                    break

        peer_groups.append(
            {
                "name": name,
                "remote_as": config.get("remote-as"),
                "description": config.get("description"),
                "update_source": config.get("update-source"),
                "password": mask_secret(config.get("password")),
                "port": _safe_int(config.get("port")),
                "shutdown": "shutdown" in config,
                "passive": "passive" in config,
                "solo": "solo" in config,
                "override_capability": "override-capability" in config,
                "disable_capability_negotiation": "disable-capability-negotiation" in config,
                "disable_connected_check": "disable-connected-check" in config,
                "ebgp_multihop": _safe_int(config.get("ebgp-multihop")),
                "graceful_restart": config.get("graceful-restart"),
                "local_as": _local_as(config),
                "path_attribute": _path_attribute(config),
                "local_role": local_role_value,
                "local_role_strict": local_role_strict,
                "bfd": _bfd(config),
                "link_state": _link_state(config),
                "capability": {
                    "dynamic": (
                        "dynamic" in cap_raw if isinstance(cap_raw, dict) else False
                    ),
                    "extended_nexthop": (
                        "extended-nexthop" in cap_raw
                        if isinstance(cap_raw, dict)
                        else False
                    ),
                    "software_version": (
                        "software-version" in cap_raw
                        if isinstance(cap_raw, dict)
                        else False
                    ),
                },
                "ttl_security_hops": _safe_int(_deep_get(config, "ttl-security", "hops")),
                "address_families": parse_neighbor_address_families(config),
            }
        )

    return peer_groups


def parse_address_families(raw: dict, mapper) -> List[Dict[str, Any]]:
    """Parse global address-family configurations."""
    families = []
    evpn_flag_names = mapper.l2vpn_evpn_control_flags()

    for afi, afi_config in raw.items():
        if afi_config is None:
            afi_config = {}

        networks = []
        for prefix, net_config in (afi_config.get("network", {}) or {}).items():
            if net_config is None:
                net_config = {}
            networks.append(
                {
                    "prefix": prefix,
                    "route_map": net_config.get("route-map"),
                    "backdoor": "backdoor" in net_config,
                    "path_limit": _safe_int(net_config.get("path-limit")),
                    "label": net_config.get("label"),
                    "rd": net_config.get("rd"),
                }
            )

        aggregates = []
        for prefix, agg_config in (afi_config.get("aggregate-address", {}) or {}).items():
            if agg_config is None:
                agg_config = {}
            aggregates.append(
                {
                    "prefix": prefix,
                    "as_set": "as-set" in agg_config,
                    "summary_only": "summary-only" in agg_config,
                    "route_map": agg_config.get("route-map"),
                }
            )

        redistribute = []
        for protocol, redist_config in (afi_config.get("redistribute", {}) or {}).items():
            if redist_config is None:
                redist_config = {}
            if protocol == "table":
                # table is a tag node
                for table_id, table_config in (
                    redist_config if isinstance(redist_config, dict) else {}
                ).items():
                    if table_config is None:
                        table_config = {}
                    redistribute.append(
                        {
                            "protocol": "table",
                            "metric": table_config.get("metric"),
                            "route_map": table_config.get("route-map"),
                            "table": str(table_id),
                        }
                    )
            else:
                redistribute.append(
                    {
                        "protocol": protocol,
                        "metric": (
                            redist_config.get("metric")
                            if isinstance(redist_config, dict)
                            else None
                        ),
                        "route_map": (
                            redist_config.get("route-map")
                            if isinstance(redist_config, dict)
                            else None
                        ),
                    }
                )

        max_paths = afi_config.get("maximum-paths", {}) or {}
        evpn_flags = []
        if afi == "l2vpn-evpn":
            evpn_flags = [flag for flag in evpn_flag_names if flag in afi_config]

        local_install = _dict(afi_config.get("local-install"))
        distance = afi_config.get("distance", {}) or {}
        distance_prefixes = [
            {"prefix": prefix, "distance": _safe_int((prefix_config or {}).get("distance"))}
            for prefix, prefix_config in (distance.get("prefix", {}) or {}).items()
        ]

        families.append(
            {
                "afi": afi,
                "networks": networks,
                "aggregate_addresses": aggregates,
                "redistribute": redistribute,
                "maximum_paths_ebgp": _safe_int(max_paths.get("ebgp")),
                "maximum_paths_ibgp": _safe_int(max_paths.get("ibgp")),
                "evpn_flags": evpn_flags,
                "distance_external": _safe_int(distance.get("external")),
                "distance_internal": _safe_int(distance.get("internal")),
                "distance_local": _safe_int(distance.get("local")),
                "distance_prefixes": distance_prefixes,
                "vpn": _parse_af_vpn(afi_config),
                "local_install": "local-install" in afi_config,
                "local_install_interfaces": _to_list(local_install.get("interface")),
                # rd and route-target are VPN containers on the unicast families.
                "evpn": _parse_af_evpn(afi_config if afi == "l2vpn-evpn" else {}),
            }
        )

    return families


def _parse_af_vpn(afi_config: dict) -> Dict[str, Any]:
    """The VPN export/import leaves of one global address-family."""
    import_raw = afi_config.get("import", {}) or {}
    import_vrfs = import_raw.get("vrf") or []
    label_vpn = _deep_get(afi_config, "label", "vpn") or {}
    route_target_vpn = _deep_get(afi_config, "route-target", "vpn") or {}
    route_map = afi_config.get("route-map", {}) or {}
    return {
        "export_vpn": "vpn" in (afi_config.get("export", {}) or {}),
        "import_vpn": "vpn" in import_raw,
        "import_vrfs": [import_vrfs] if isinstance(import_vrfs, str) else list(import_vrfs),
        "label_vpn_export": label_vpn.get("export"),
        "label_vpn_per_nexthop": "per-nexthop" in (label_vpn.get("allocation-mode", {}) or {}),
        "nexthop_vpn_export": _deep_get(afi_config, "nexthop", "vpn", "export"),
        "rd_vpn_export": _deep_get(afi_config, "rd", "vpn", "export"),
        "route_target_vpn_both": route_target_vpn.get("both"),
        "route_target_vpn_import": route_target_vpn.get("import"),
        "route_target_vpn_export": route_target_vpn.get("export"),
        "route_map_vpn_import": _deep_get(route_map, "vpn", "import"),
        "route_map_vpn_export": _deep_get(route_map, "vpn", "export"),
        "route_map_vrf_import": _deep_get(route_map, "vrf", "import"),
        "sid_vpn_export": _deep_get(afi_config, "sid", "vpn", "export"),
    }


def _route_targets(raw: dict) -> Dict[str, Any]:
    """A ``route-target`` node: each direction is a ``multi:`` list."""
    targets = _dict(raw.get("route-target"))
    return {
        "route_target": "route-target" in raw,
        "route_target_both": _to_list(targets.get("both")),
        "route_target_import": _to_list(targets.get("import")),
        "route_target_export": _to_list(targets.get("export")),
    }


def _parse_af_evpn(afi_config: dict) -> Dict[str, Any]:
    """The l2vpn-evpn leaves other than the control flags. A plain container
    is reported by key membership, so a bare one can still be deleted."""
    advertise = _dict(afi_config.get("advertise"))
    default_originate = _dict(afi_config.get("default-originate"))
    flooding = _dict(afi_config.get("flooding"))
    result: Dict[str, Any] = {
        "advertise_pip": afi_config.get("advertise-pip"),
        "advertise": "advertise" in afi_config,
        "default_originate": "default-originate" in afi_config,
        "default_originate_ipv4": "ipv4" in default_originate,
        "default_originate_ipv6": "ipv6" in default_originate,
        "rd": afi_config.get("rd"),
        **_route_targets(afi_config),
        "flooding": "flooding" in afi_config,
        "flooding_disable": "disable" in flooding,
        "flooding_head_end_replication": "head-end-replication" in flooding,
        "mac_vrf": "mac-vrf" in afi_config,
        "mac_vrf_soo": _dict(afi_config.get("mac-vrf")).get("soo"),
        "ead_es_frag": "ead-es-frag" in afi_config,
        "ead_es_frag_evi_limit": _safe_int(_dict(afi_config.get("ead-es-frag")).get("evi-limit")),
        "ead_es_route_target": "ead-es-route-target" in afi_config,
        "ead_es_route_target_export": _to_list(_dict(afi_config.get("ead-es-route-target")).get("export")),
        "vnis": [
            {
                "vni": str(vni),
                "advertise_default_gw": "advertise-default-gw" in _dict(vni_config),
                "advertise_svi_ip": "advertise-svi-ip" in _dict(vni_config),
                "rd": _dict(vni_config).get("rd"),
                **_route_targets(_dict(vni_config)),
            }
            for vni, vni_config in _dict(afi_config.get("vni")).items()
        ],
    }
    for family in ("ipv4", "ipv6"):
        family_raw = _dict(advertise.get(family))
        result[f"advertise_{family}"] = family in advertise
        result[f"advertise_{family}_unicast"] = "unicast" in family_raw
        result[f"advertise_{family}_unicast_route_map"] = _dict(family_raw.get("unicast")).get("route-map")
    return result


def parse_listen(raw: dict) -> Dict[str, Any]:
    """Parse BGP listen (dynamic neighbors) configuration."""
    raw = raw or {}

    ranges = []
    for prefix, range_config in (raw.get("range", {}) or {}).items():
        if range_config is None:
            range_config = {}
        ranges.append(
            {
                "prefix": prefix,
                "peer_group": range_config.get("peer-group"),
            }
        )

    return {
        "limit": _safe_int(raw.get("limit")),
        "ranges": ranges,
    }


def parse_bmp(raw: dict) -> Dict[str, Any]:
    """Parse BGP BMP targets. Absent node is an empty target list."""
    if not raw:
        return {"mirror_buffer_limit": None, "targets": []}

    targets = []
    for name, target_raw in (raw.get("target") or {}).items():
        if target_raw is None:
            target_raw = {}
        if not isinstance(target_raw, dict):
            target_raw = {}
        monitors = []
        monitor_raw = target_raw.get("monitor") or {}
        if isinstance(monitor_raw, dict):
            for afi, policies in monitor_raw.items():
                if isinstance(policies, dict):
                    for policy in policies:
                        monitors.append({"afi": afi, "policy": policy})
                elif policies:
                    monitors.append({"afi": afi, "policy": str(policies)})
        targets.append(
            {
                "name": name,
                "address": target_raw.get("address"),
                "port": _safe_int(target_raw.get("port")),
                "min_retry": _safe_int(target_raw.get("min-retry")),
                "max_retry": _safe_int(target_raw.get("max-retry")),
                "mirror": "mirror" in target_raw,
                "source_interface": target_raw.get("source-interface"),
                "monitors": monitors,
            }
        )
    return {
        "mirror_buffer_limit": _safe_int(raw.get("mirror-buffer-limit")),
        "targets": targets,
    }
