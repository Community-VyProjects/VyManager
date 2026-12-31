"""Reuse global feature builders under a VRF path prefix.

VRF configuration is the same command tree as the global feature, with
``vrf name <vrf>`` in front. For ``FEATURE_BUILDERS`` the global builder runs
on a ``PathPrefixMapper`` that applies the prefix. For ``PROTOCOL_BUILDERS``
the global builder builds the global path and ``VrfMapper.get_vrf_subtree``
puts the prefix in front: these builders check values against lists their
mapper returns, which a ``PathPrefixMapper`` would prefix too. Version differences stay on the feature mapper.
"""

from __future__ import annotations

import inspect
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from vyos_builders.batch_values import extra_part_note
from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.dhcp_server.dhcp_server_batch_builder import DHCPServerBatchBuilder
from vyos_builders.dhcpv6_server.dhcpv6_server_batch_builder import DHCPv6ServerBatchBuilder
from vyos_builders.failover.failover_batch_builder import FailoverBatchBuilder
from vyos_builders.isis.isis_batch_builder import IsisBatchBuilder
from vyos_builders.ospf.ospf_batch_builder import OspfBatchBuilder
from vyos_builders.ospfv3.ospfv3_batch_builder import Ospfv3BatchBuilder
from vyos_builders.rpki.rpki_batch_builder import RpkiBatchBuilder
from vyos_builders.static_routes.static_routes_batch_builder import StaticRoutesBatchBuilder
from vyos_builders.value_checks import supported
from vyos_builders.vrf.feature_modes import DIRECT, DROP
from vyos_builders.vrf.legacy_ops import LEGACY_OPS
from vyos_mappers.feature_leaves import (
    DhcpExtraLeaves,
    Dhcpv6ExtraLeaves,
    FailoverExtraLeaves,
    RpkiExtraLeaves,
    StaticExtraLeaves,
)
from vyos_mappers.path_prefix import PathPrefixMapper

# Longest name first so "ospfv3" is not parsed as "ospf" and "dhcpv6" is not "dhcp".
PROTOCOL_BUILDERS = {
    "ospfv3": Ospfv3BatchBuilder,
    "ospf": OspfBatchBuilder,
    "isis": IsisBatchBuilder,
    "bgp": BgpBatchBuilder,
}
# Service and static trees. A set of the root exists for RPKI, DHCP and DHCPv6: a
# bare RPKI node commits, a DHCP server once the same commit gives it a shared
# network with a subnet. A delete of the feature root exists for every entry.
FEATURE_BUILDERS = {
    "dhcpv6": DHCPv6ServerBatchBuilder,
    "dhcp": DHCPServerBatchBuilder,
    "static": StaticRoutesBatchBuilder,
    "failover": FailoverBatchBuilder,
    "rpki": RpkiBatchBuilder,
}
_ALL_BUILDERS = {**FEATURE_BUILDERS, **PROTOCOL_BUILDERS}
# Global builder sets FRR refuses below a VRF: per protocol, the capability
# flag that hides them and their op suffixes. IS-IS on both labs: "LDP-Sync
# only runs on Default VRF" (the interface ldp-sync leaves do commit). OSPF
# on both labs (1.5 names the reason, 1.4 fails the commit silently): router
# and interface `ldp-sync` ("ldp-sync only runs on DEFAULT VRF"), `parameters
# opaque-lsa` and `capability opaque` ("OSPF Opaque LSA is only supported in
# default VRF"), `mpls-te` ("MPLS TE is only supported in default VRF") and
# `segment-routing` ("Segment Routing is only supported in default VRF").
# The deletes stay, since the node is in the VRF template tree.
# BGP on both labs: advertise-all-vni below a VRF is refused ("Please
# unconfigure EVPN in VRF default" on 1.5, the commit fails on 1.4).
DEFAULT_VRF_ONLY: Dict[str, Dict[str, Tuple[str, ...]]] = {
    "ospf": {
        "ldp_sync": (
            "ldp_sync",
            "ldp_sync_holddown",
            "interface_ldp_sync",
            "interface_ldp_sync_disable",
            "interface_ldp_sync_holddown",
        ),
        "opaque_lsa": ("opaque_lsa", "capability_opaque"),
        "mpls_te": ("mpls_te_enable", "mpls_te_router_address"),
        "segment_routing": (
            "segment_routing_global_block_low",
            "segment_routing_global_block_high",
            "segment_routing_local_block_low",
            "segment_routing_local_block_high",
            "segment_routing_maximum_label_depth",
            "segment_routing_prefix",
            "segment_routing_prefix_explicit_null",
            "segment_routing_prefix_no_php_flag",
        ),
    },
    "isis": {"ldp_sync": ("ldp_sync", "ldp_sync_holddown")},
    "bgp": {"l2vpn_evpn_advertise_all_vni": ("af_l2vpn_evpn_advertise_all_vni",)},
}
# Global builder sets one version refuses below a VRF while the other takes
# them: per protocol, the capability flag, the mapper method saying whether
# the leaf commits below a VRF, and the set op suffixes. The deletes stay.
# BGP on 1.5: `address-family l2vpn-evpn advertise-pip` below a VRF fails the
# commit and leaves FRR unable to commit anything until it is restarted (1.4
# commits it); the version split is on the mapper.
DEFAULT_VRF_ONLY_BY_VERSION: Dict[str, Dict[str, Tuple[str, Tuple[str, ...]]]] = {
    "bgp": {
        "l2vpn_evpn_advertise_pip": ("vrf_l2vpn_evpn_advertise_pip", ("af_l2vpn_evpn_advertise_pip",)),
    },
}
# Address-family leaves FRR never takes below a VRF, so nothing can be stored
# there: per protocol, the capability flag, the leaf dropped from the VRF
# `address_family_leaves`, and the op suffixes (sets and deletes are both
# refused). BGP on both labs: flowspec `local-install` ("Only
# Unicast/Multicast/EVPN SAFIs supported in non-core instances").
DEFAULT_VRF_ONLY_AF_LEAVES: Dict[str, Dict[str, Tuple[str, Tuple[str, ...]]]] = {
    "bgp": {
        "flowspec_local_install": ("local-install", ("af_local_install_interface", "af_local_install")),
    },
}
# Global builder leaves the VRF template tree does not have: per protocol,
# the capability flag that hides them and their op suffixes. Sets and
# deletes are both refused. BGP on 1.5: the global tree has parameters
# input-queue-limit and output-queue-limit, `vrf name <v> protocols bgp`
# has neither (1.4 has them in neither tree).
NOT_IN_VRF_TREE: Dict[str, Dict[str, Tuple[str, ...]]] = {
    "bgp": {
        "input_queue_limit": ("parameters_input_queue_limit",),
        "output_queue_limit": ("parameters_output_queue_limit",),
    },
}
# Global builder sets whose AFI list is shorter below a VRF: per protocol,
# the capability list, the mapper method giving it below a VRF, the leaf
# label for the error, and the set op suffixes it covers (the AFI is the
# first value). The deletes stay. BGP:
# 1.4 fails the commit of `redistribute table` under `vrf name <v> protocols
# bgp` while the global leaf commits; the version split is on the mapper.
VRF_AFI_LISTS: Dict[str, Dict[str, Tuple[str, str, Tuple[str, ...]]]] = {
    "bgp": {
        "redistribute_table_afis": (
            "vrf_redistribute_table_afis",
            "redistribute table",
            ("af_redistribute_table", "af_redistribute_table_metric", "af_redistribute_table_route_map"),
        ),
    },
}
_PROTO_KEYS = tuple(sorted(_ALL_BUILDERS, key=len, reverse=True))


def vrf_protocol_capabilities(proto: str, version: str) -> Dict[str, Any]:
    """The global builder's capabilities as they hold below a VRF."""
    builder = _ALL_BUILDERS[proto](version)
    capabilities = builder.get_capabilities()
    for flag in (*DEFAULT_VRF_ONLY.get(proto, {}), *NOT_IN_VRF_TREE.get(proto, {})):
        capabilities["features"][flag] = {**capabilities["features"][flag], "supported": False}
    for flag, (method, _suffixes) in DEFAULT_VRF_ONLY_BY_VERSION.get(proto, {}).items():
        capabilities["features"][flag] = {
            **capabilities["features"][flag], "supported": bool(getattr(builder.m, method)()),
        }
    for flag, (leaf, _suffixes) in DEFAULT_VRF_ONLY_AF_LEAVES.get(proto, {}).items():
        capabilities["features"][flag] = {**capabilities["features"][flag], "supported": False}
        families = capabilities["address_family_leaves"]["global"]
        emptied = [afi for afi, leaves in families.items() if leaves and all(name == leaf for name in leaves)]
        for afi, leaves in families.items():
            families[afi] = [name for name in leaves if name != leaf]
        # A family left with nothing to edit is not offered below a VRF.
        types = capabilities["address_family_types"]
        types["global"] = [afi for afi in types["global"] if afi not in emptied]
    for key, (method, _label, _suffixes) in VRF_AFI_LISTS.get(proto, {}).items():
        capabilities[key] = sorted(getattr(builder.m, method)())
    return capabilities


def _refused_in_a_vrf(verb: str, proto: str) -> Dict[str, Tuple[str, ...]]:
    """Capability flag -> the global builder's op suffixes no version takes below a VRF."""
    refused = {
        **NOT_IN_VRF_TREE.get(proto, {}),
        **{flag: suffixes for flag, (_leaf, suffixes) in DEFAULT_VRF_ONLY_AF_LEAVES.get(proto, {}).items()},
    }
    if verb == "set":
        refused.update(DEFAULT_VRF_ONLY.get(proto, {}))
    return refused


def _require_vrf_support(inner: Any, verb: str, proto: str, suffix: str, value: Optional[str]) -> None:
    for flag, suffixes in _refused_in_a_vrf(verb, proto).items():
        if suffix in suffixes:
            raise ValueError(f"{proto} {flag.replace('_', '-')} is not supported in a VRF")
    if verb != "set":
        return
    for flag, (method, suffixes) in DEFAULT_VRF_ONLY_BY_VERSION.get(proto, {}).items():
        if suffix in suffixes and not getattr(inner.m, method)():
            raise ValueError(f"{proto} {flag.replace('_', '-')} is not supported in a VRF on this device")
    for method, label, suffixes in VRF_AFI_LISTS.get(proto, {}).values():
        if suffix not in suffixes:
            continue
        afi = (value or "").split(",", 1)[0]
        # No AFI: the builder call below raises the arity error.
        if afi:
            supported(f"VRF {proto} {label} address-family", afi, getattr(inner.m, method)())


def vrf_protocol_op_exists(owner: Any, verb: str, proto: str, suffix: Optional[str]) -> bool:
    if proto in FEATURE_BUILDERS:
        return _feature_op_exists(owner, verb, proto, suffix)
    if suffix is None:
        return True
    return hasattr(PROTOCOL_BUILDERS[proto], f"{verb}_{suffix}")


def parse_vrf_protocol_op(name: str) -> Optional[Tuple[str, str, Optional[str]]]:
    """Return (verb, proto, suffix) for set/delete_vrf_<proto>[_suffix]."""
    for verb in ("set", "delete"):
        prefix = f"{verb}_vrf_"
        if not name.startswith(prefix):
            continue
        rest = name[len(prefix) :]
        for proto in _PROTO_KEYS:
            if rest == proto:
                return verb, proto, None
            tagged = proto + "_"
            if rest.startswith(tagged):
                return verb, proto, rest[len(tagged) :]
    return None


class ArityError(ValueError):
    """Packed value does not fit the global builder method's arity: a part is missing, or one too many was refused."""


def _split_value(value: Optional[str], count: int) -> List[str]:
    """Split a packed value into ``count`` parts; none may be empty.

    The VRF builder names the op in front of the message.
    """
    if not value:
        raise ArityError("requires a value")
    parts = [value] if count == 1 else value.split(",", count - 1)
    if len(parts) != count:
        raise ArityError(f"expects {count} comma-separated value(s), got {len(parts)}")
    if not all(parts):
        raise ArityError("has an empty comma-separated value")
    return parts


def _call_with_parts(inner: Any, call: Callable[..., Any], parts: Sequence[str]) -> Any:
    """Run ``call`` with the split parts; a refusal caused by an extra part says so."""
    try:
        return call(*parts)
    except ValueError as e:
        note = extra_part_note(inner, call, parts, ",", e)
        if note is None:
            raise
        raise ArityError(f"{note}: {e}") from e


def _parameters(method: Callable[..., Any]) -> List[str]:
    return [name for name in inspect.signature(method).parameters if name != "self"]


def _call_with_packed_value(inner: Any, method: Callable[..., Any], value: Optional[str]) -> None:
    params = _parameters(method)
    if not params:
        if value is not None:
            # Dropping it would run a wider op than the one asked for.
            raise ArityError("takes no value")
        method()
        return
    _call_with_parts(inner, method, _split_value(value, len(params)))


def _alias(proto: str, suffix: str) -> str:
    """Map one VRF suffix onto one global builder method name."""
    if proto == "static":
        if suffix.startswith("route6"):
            return "ipv6_route" + suffix[len("route6") :]
        if suffix == "route" or suffix.startswith("route_"):
            return "ipv4_" + suffix
    elif proto == "failover" and suffix.startswith("route_"):
        return suffix[len("route_") :]
    elif proto == "dhcp":
        if suffix == "disable":
            return "global_disable"
        if suffix == "subnet_lease_default":
            return "subnet_lease"
        if suffix.startswith("ha_"):
            return "failover_" + suffix[len("ha_") :]
    elif proto == "dhcpv6":
        if suffix == "subnet_vendor_option_cisco_tftp_server":
            return "subnet_cisco_tftp_server"
        if suffix == "subnet_lease_time_default":
            return "subnet_lease_default"
        if suffix == "subnet_lease_time_minimum":
            return "subnet_lease_minimum"
        if suffix == "subnet_lease_time_maximum":
            return "subnet_lease_maximum"
        if suffix.startswith("subnet_static_mapping"):
            return suffix[len("subnet_") :]
        if suffix.startswith("subnet_option_"):
            # The global subnet option ops carry no ``option_`` in the name.
            return "subnet_" + suffix[len("subnet_option_") :]
        if suffix.startswith("shared_network_"):
            return "network_" + suffix[len("shared_network_") :]
    return suffix


_LEAF_CLASSES = {
    "static": StaticExtraLeaves,
    "failover": FailoverExtraLeaves,
    "dhcp": DhcpExtraLeaves,
    "dhcpv6": Dhcpv6ExtraLeaves,
    "rpki": RpkiExtraLeaves,
}


def _mode_key(proto: str, verb: str, suffix: Optional[str]) -> str:
    return f"{proto}:{verb}:{suffix or ''}"


def _leaf_name(verb: str, suffix: Optional[str]) -> str:
    if suffix is None:
        return "get_root" if verb == "set" else "get_root_delete"
    return f"get_{suffix}" if verb == "set" else f"get_{suffix}_delete"


def _feature_mapper_cls(proto: str):
    if proto == "dhcp":
        from vyos_mappers.dhcp_server.dhcp_server import DHCPServerMapper
        return DHCPServerMapper
    if proto == "dhcpv6":
        from vyos_mappers.dhcpv6_server.dhcpv6_server import DHCPv6ServerMapper
        return DHCPv6ServerMapper
    if proto == "static":
        from vyos_mappers.static_routes.static_routes import StaticRoutesMapper
        return StaticRoutesMapper
    if proto == "rpki":
        from vyos_mappers.rpki.rpki import RpkiMapper
        return RpkiMapper
    from vyos_mappers.failover.failover import FailoverMapper
    return FailoverMapper


def _feature_op_exists(owner: Any, verb: str, proto: str, suffix: Optional[str]) -> bool:
    name = f"{verb}_vrf_{proto}" if not suffix else f"{verb}_vrf_{proto}_{suffix}"
    return name in LEGACY_OPS


def _install_prefix(inner: Any, prefix: List[str]) -> None:
    if getattr(inner, "mapper_key", None) and getattr(inner, "mappers", None) is not None:
        key = inner.mapper_key
        inner.mappers[key] = PathPrefixMapper(inner.mappers[key], prefix)
        return
    if hasattr(inner, "m"):
        inner.m = PathPrefixMapper(inner.m, prefix)


def _queue(owner: Any, inner: Any) -> Any:
    owner._operations.extend(inner.get_operations())
    return owner


def _call_aliased(inner: Any, verb: str, proto: str, suffix: str, value: Optional[str]) -> None:
    method = getattr(inner, f"{verb}_{_alias(proto, suffix)}")
    _call_with_packed_value(inner, method, value)


def _leaf_method(proto: str, verb: str, suffix: Optional[str]) -> Optional[Callable[..., List[str]]]:
    """The mapper method giving the path of a leaf the global builder does not expose."""
    name = _leaf_name(verb, suffix)
    return getattr(_LEAF_CLASSES[proto], name, None) or getattr(_feature_mapper_cls(proto), name, None)


def _emit_leaf(
    inner: Any,
    proto: str,
    verb: str,
    suffix: Optional[str],
    vrf_path: List[str],
    value: Optional[str],
) -> bool:
    """Queue one leaf the global builder does not expose.

    PathPrefixMapper adds the VRF prefix. The feature builder then records
    that path with add_set or add_delete.
    """
    gname = _leaf_name(verb, suffix)
    raw = _leaf_method(proto, verb, suffix)
    if raw is None:
        return False
    params = _parameters(raw)
    if not params and value is not None:
        raise ArityError("takes no value")
    args = tuple(_split_value(value, len(params))) if params else ()
    wrapped = inner.mappers[inner.mapper_key] if getattr(inner, "mappers", None) else inner.m
    if not hasattr(wrapped, gname):
        wrapped = PathPrefixMapper(_LEAF_CLASSES[proto](), vrf_path)
    path = _call_with_parts(inner, getattr(wrapped, gname), args)
    if verb == "set":
        inner.add_set(path)
    else:
        inner.add_delete(path)
    return True


def _drop_set_leaf(inner: Any, proto: str, suffix: str, value: Optional[str]) -> None:
    method = getattr(inner, f"set_{_alias(proto, suffix)}")
    params = _parameters(method)
    tokens = _split_value(value, len(params) - 1) if len(params) > 1 else []
    _call_with_parts(inner, lambda *names: method(*names, "_"), tokens)
    ops = inner.get_operations()
    inner._operations.clear()
    for op in ops:
        inner.add_delete(op["path"][:-1])


def _run_feature_op(
    owner: Any,
    verb: str,
    proto: str,
    suffix: Optional[str],
    vrf_name: str,
    value: Optional[str],
) -> Any:
    owner.mappers["vrf"].require_feature(proto)
    inner = FEATURE_BUILDERS[proto](owner.version)
    vrf_path = owner.mappers["vrf"].get_vrf_path(vrf_name)
    _install_prefix(inner, vrf_path)
    key = _mode_key(proto, verb, suffix)
    if suffix and key in DIRECT:
        _call_aliased(inner, verb, proto, suffix, value)
        return _queue(owner, inner)
    if suffix and key in DROP:
        _drop_set_leaf(inner, proto, suffix, value)
        return _queue(owner, inner)
    if suffix:
        method = getattr(inner, f"{verb}_{_alias(proto, suffix)}", None)
        if method is not None:
            _call_with_packed_value(inner, method, value)
            return _queue(owner, inner)
    if not _emit_leaf(inner, proto, verb, suffix, vrf_path, value):
        raise AttributeError(f"{verb}_vrf_{proto}" + (f"_{suffix}" if suffix else ""))
    return _queue(owner, inner)


def run_vrf_protocol_op(
    owner: Any,
    verb: str,
    proto: str,
    suffix: Optional[str],
    vrf_name: str,
    value: Optional[str] = None,
) -> Any:
    """Queue one VRF-prefixed feature op onto ``owner``."""
    owner._checked_name(vrf_name)
    if value == "":
        # A blank value would end the path in '' or, on a feature leaf
        # delete that drops the value, widen it to the parent node.
        raise ArityError("requires a value")
    if proto in FEATURE_BUILDERS:
        return _run_feature_op(owner, verb, proto, suffix, vrf_name, value)

    if suffix is None:
        if value is not None:
            raise ArityError("takes no value")
        path = owner.mappers["vrf"].get_vrf_protocol(vrf_name, proto)
        return owner.add_set(path) if verb == "set" else owner.add_delete(path)

    inner = PROTOCOL_BUILDERS[proto](owner.version)
    _require_vrf_support(inner, verb, proto, suffix, value)
    inner_name = f"{verb}_{suffix}"
    method = getattr(inner, inner_name, None)
    if method is None:
        raise AttributeError(inner_name)
    _call_with_packed_value(inner, method, value)
    for op in inner.get_operations():
        path = owner.mappers["vrf"].get_vrf_subtree(vrf_name, op["path"])
        if op["op"] == "set":
            owner.add_set(path)
        else:
            owner.add_delete(path)
    return owner


def _op_target(verb: str, proto: str, suffix: Optional[str]) -> Tuple[Optional[Callable[..., Any]], List[str]]:
    """The global builder method an op runs, None for a bare leaf, and the parameters its packed value fills."""
    if suffix is None and proto in PROTOCOL_BUILDERS:
        return None, []
    if suffix is not None:
        builder = _ALL_BUILDERS[proto]
        if _mode_key(proto, verb, suffix) in DROP:
            # The global set runs with a placeholder for its last parameter.
            return None, _parameters(getattr(builder, f"set_{_alias(proto, suffix)}"))[:-1]
        method = getattr(builder, f"{verb}_{_alias(proto, suffix)}", None)
        if method is not None:
            return method, _parameters(method)
    leaf = _leaf_method(proto, verb, suffix)
    if leaf is None:
        raise AttributeError(f"{verb}_vrf_{proto}_{suffix}")
    return None, _parameters(leaf)


def vrf_protocol_ops() -> List[Tuple[str, Optional[Callable[..., Any]], List[str]]]:
    """Every per-protocol op ``VrfBatchBuilder`` resolves by name: name, global builder method, parameters.

    The parameters are the instance, then what the packed value holds. An op
    no version takes below a VRF is left out.
    """
    names = set(LEGACY_OPS)
    for proto, builder in PROTOCOL_BUILDERS.items():
        for verb in ("set", "delete"):
            names.add(f"{verb}_vrf_{proto}")
            names.update(
                f"{verb}_vrf_{proto}_{method[len(verb) + 1:]}"
                for method, _ in inspect.getmembers(builder, inspect.isfunction)
                if method.startswith(f"{verb}_")
            )
    rows: List[Tuple[str, Optional[Callable[..., Any]], List[str]]] = []
    for name in sorted(names):
        parsed = parse_vrf_protocol_op(name)
        if parsed is None:
            raise AttributeError(name)
        verb, proto, suffix = parsed
        if any(suffix in suffixes for suffixes in _refused_in_a_vrf(verb, proto).values()):
            continue
        method, params = _op_target(verb, proto, suffix)
        rows.append((name, method, ["vrf_name", *params]))
    return rows
