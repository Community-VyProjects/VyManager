"""BGP l2vpn-evpn leaves, value checks, ranges and the read model (issue #1919).

The value lists and bounds are the lab node.def ``allowed:`` / ``val_help``
lines, the same on 1.4 and 1.5 and below ``vrf name <v> protocols bgp``.
"""

import pytest

from routers.bgp.bgp import BgpAddressFamilyEvpn, BgpConfig
from vyos_builders.bgp.bgp_batch_builder import BgpBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder
from vyos_mappers.bgp.bgp import BgpMapper
from vyos_mappers.bgp.bgp_versions import get_bgp_mapper

VERSIONS = ["1.4", "1.5", "2026.09.23-0027-rolling"]
EVPN = ["protocols", "bgp", "address-family", "l2vpn-evpn"]
ROLES = ["customer", "peer", "provider", "rs-client", "rs-server"]


# ---------------------------------------------------------------------------
# Value lists
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method", [
    "get_neighbor_local_role", "get_neighbor_local_role_strict",
    "get_peer_group_local_role", "get_peer_group_local_role_strict",
])
def test_local_role_takes_the_lab_roles_only(version, method):
    mapper = get_bgp_mapper(version)
    assert mapper.local_roles() == ROLES
    for role in ROLES:
        path = getattr(mapper, method)("X", role)
        assert role in path
        assert (path[-1] == "strict") is method.endswith("_strict")
    for role in ("transit", "Customer", "", "rs_client", "customer "):
        with pytest.raises(ValueError, match="^local-role .* is not supported on this device$"):
            getattr(mapper, method)("X", role)


@pytest.mark.parametrize("version", VERSIONS)
def test_bmp_monitor_takes_the_two_unicast_families(version):
    mapper = get_bgp_mapper(version)
    assert mapper.bmp_monitor_afis() == ["ipv4-unicast", "ipv6-unicast"]
    for afi in mapper.bmp_monitor_afis():
        assert mapper.get_bmp_target_monitor("T1", afi, "pre-policy")[-2:] == [afi, "pre-policy"]
    for afi in ("ipv4-multicast", "l2vpn-evpn", "ipv4", ""):
        with pytest.raises(ValueError, match="^BMP monitor address-family .* is not supported on this device$"):
            mapper.get_bmp_target_monitor("T1", afi, "pre-policy")
        for verb in ("set", "delete"):
            with pytest.raises(ValueError, match="BMP monitor address-family"):
                getattr(BgpBatchBuilder(version), f"{verb}_bmp_target_monitor")("T1", afi, "pre-policy")


@pytest.mark.parametrize("version", VERSIONS)
def test_vni_flags_are_an_allowlist(version):
    mapper = get_bgp_mapper(version)
    assert mapper.l2vpn_evpn_vni_flags() == frozenset({"advertise-default-gw", "advertise-svi-ip"})
    assert mapper.get_af_l2vpn_evpn_vni_flag("100", "advertise-svi-ip") == EVPN + ["vni", "100", "advertise-svi-ip"]
    for flag in ("advertise-all-vni", "rt-auto-derive", "rd", ""):
        with pytest.raises(ValueError, match="^l2vpn-evpn vni flag .* is not supported on this device$"):
            mapper.get_af_l2vpn_evpn_vni_flag("100", flag)


@pytest.mark.parametrize("version", VERSIONS)
def test_advertise_pip_is_a_value_leaf_not_a_flag(version):
    mapper = get_bgp_mapper(version)
    assert "advertise-pip" not in mapper.l2vpn_evpn_control_flags()
    with pytest.raises(ValueError, match="l2vpn-evpn flag advertise-pip is not supported"):
        mapper.get_af_l2vpn_evpn_flag("advertise-pip")
    assert mapper.get_af_l2vpn_evpn_advertise_pip("192.0.2.91") == EVPN + ["advertise-pip", "192.0.2.91"]
    assert mapper.get_af_l2vpn_evpn_advertise_pip_delete() == EVPN + ["advertise-pip"]
    for value in ("192.0.2.091", "192.0.2", "192.0.2.1/32", "2001:db8::1", "192.0.2.256", " 192.0.2.1", "", "x"):
        with pytest.raises(ValueError, match="^advertise-pip must be an IPv4 address$"):
            mapper.get_af_l2vpn_evpn_advertise_pip(value)
    capabilities = BgpBatchBuilder(version).get_capabilities()
    assert "advertise-pip" not in capabilities["features"]["l2vpn_evpn_control_flags"]["flags"]


# ---------------------------------------------------------------------------
# Numbers
# ---------------------------------------------------------------------------

#: (path method, args before the number, range key, lowest, highest)
NUMERIC = [
    ("get_af_l2vpn_evpn_vni", (), "vni", 1, 16777215),
    ("get_af_l2vpn_evpn_ead_es_frag_evi_limit", (), "evi_limit", 1, 1000),
    ("get_neighbor_path_attribute_discard", ("192.0.2.1",), "path_attribute", 1, 255),
    ("get_neighbor_path_attribute_treat_as_withdraw", ("192.0.2.1",), "path_attribute", 1, 255),
    ("get_peer_group_path_attribute_discard", ("PG",), "path_attribute", 1, 255),
    ("get_peer_group_path_attribute_treat_as_withdraw", ("PG",), "path_attribute", 1, 255),
    ("get_af_network_path_limit", ("ipv6-unicast", "2001:db8::/48"), "network_path_limit", 0, 255),
    ("get_listen_limit", (), "listen_limit", 1, 5000),
    ("get_parameters_tcp_keepalive_idle", (), "tcp_keepalive_idle", 1, 65535),
    ("get_parameters_tcp_keepalive_interval", (), "tcp_keepalive_interval", 1, 65535),
    ("get_parameters_tcp_keepalive_probes", (), "tcp_keepalive_probes", 1, 30),
    ("get_parameters_graceful_restart_stalepath_time", (), "graceful_restart_stalepath_time", 1, 3600),
    ("get_parameters_dampening_half_life", (), "dampening_half_life", 1, 45),
    ("get_parameters_dampening_max_suppress_time", (), "dampening_max_suppress_time", 1, 255),
    ("get_parameters_dampening_re_use", (), "dampening_re_use", 1, 20000),
    ("get_parameters_dampening_start_suppress_time", (), "dampening_start_suppress_time", 1, 20000),
    ("get_parameters_confederation_identifier", (), "asn", 1, 4294967294),
    ("get_parameters_confederation_peers", (), "asn", 1, 4294967294),
    ("get_parameters_minimum_holdtime", (), "minimum_holdtime", 1, 65535),
    ("get_parameters_distance_prefix", ("198.51.100.0/24",), "distance", 1, 255),
    ("get_parameters_conditional_advertisement_timer", (), "conditional_advertisement_timer", 5, 240),
    ("get_parameters_default_local_pref", (), "default_local_pref", 0, 4294967295),
    ("get_system_as", (), "asn", 1, 4294967294),
    ("get_timers_keepalive", (), "timers_keepalive", 1, 65535),
    ("get_timers_holdtime", (), "timers_holdtime", 0, 65535),
    ("get_neighbor_timers_connect", ("192.0.2.1",), "timers_connect", 0, 65535),
    ("get_neighbor_advertisement_interval", ("192.0.2.1",), "advertisement_interval", 0, 600),
    ("get_neighbor_ttl_security_hops", ("192.0.2.1",), "ttl_security_hops", 1, 254),
    ("get_peer_group_ebgp_multihop", ("PG",), "ebgp_multihop", 1, 255),
    ("get_peer_group_port", ("PG",), "port", 1, 65535),
    ("get_neighbor_af_allowas_in_number", ("192.0.2.1", "ipv4-unicast"), "allowas_in_number", 1, 10),
    ("get_neighbor_af_weight", ("192.0.2.1", "ipv4-unicast"), "weight", 1, 65535),
    ("get_peer_group_af_maximum_prefix_out", ("PG", "ipv4-unicast"), "maximum_prefix", 1, 4294967295),
    ("get_peer_group_af_distribute_list_import", ("PG", "ipv4-unicast"), "distribute_list", 1, 65535),
    ("get_af_maximum_paths_ebgp", ("ipv4-unicast",), "maximum_paths", 1, 256),
    ("get_af_redistribute_metric", ("ipv4-unicast", "connected"), "redistribute_metric", 1, 4294967295),
    ("get_af_redistribute_table", ("ipv4-unicast",), "redistribute_table", 1, 200),
    ("get_af_network_label", ("ipv4-vpn", "198.51.100.0/24"), "label", 0, 1048575),
    ("get_af_distance_local", ("ipv4-unicast",), "distance", 1, 255),
    ("get_bmp_mirror_buffer_limit", (), "bmp_mirror_buffer_limit", 0, 4294967294),
    ("get_bmp_target_min_retry", ("T1",), "bmp_min_retry", 100, 86400000),
    ("get_bmp_target_max_retry", ("T1",), "bmp_max_retry", 100, 4294967295),
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args, key, low, high", NUMERIC, ids=[row[0] for row in NUMERIC])
def test_numeric_leaf_is_held_to_its_lab_range(version, method, args, key, low, high):
    mapper = get_bgp_mapper(version)
    assert mapper.ranges()[key] == {"min": low, "max": high}
    for value in (str(low), str(high)):
        assert value in getattr(mapper, method)(*args, value)
    label = key.replace("_", "-")
    refused = [str(high + 1), "-1", "1.5", "", " 5", "5 ", "x", "１０", "+5", "0x10"]
    if low > 0:
        refused.append(str(low - 1))
    for value in refused:
        with pytest.raises(ValueError) as error:
            getattr(mapper, method)(*args, value)
        assert str(error.value) == f"{label} must be a number from {low} to {high}", value


def test_a_leading_zero_is_refused():
    """``0100`` and ``100`` would be two tag nodes for one VNI."""
    mapper = get_bgp_mapper("1.5")
    with pytest.raises(ValueError, match="vni must be a number"):
        mapper.get_af_l2vpn_evpn_vni("0100")


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_every_vni_path_checks_the_vni(version):
    mapper = get_bgp_mapper(version)
    for method, args in [
        ("get_af_l2vpn_evpn_vni_delete", ()),
        ("get_af_l2vpn_evpn_vni_flag", ("advertise-svi-ip",)),
        ("get_af_l2vpn_evpn_vni_rd", ("65010:1",)),
        ("get_af_l2vpn_evpn_vni_rd_delete", ()),
        ("get_af_l2vpn_evpn_vni_route_target_both", ("65010:1",)),
        ("get_af_l2vpn_evpn_vni_route_target_import", ("65010:1",)),
        ("get_af_l2vpn_evpn_vni_route_target_export", ("65010:1",)),
        ("get_af_l2vpn_evpn_vni_route_target_delete", ()),
    ]:
        assert getattr(mapper, method)("100", *args)[:6] == EVPN + ["vni", "100"]
        with pytest.raises(ValueError, match="^vni must be a number from 1 to 16777215$"):
            getattr(mapper, method)("16777216", *args)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args, low", [
    ("get_af_label_vpn_export", ("ipv4-unicast",), 0),
    ("get_af_sid_vpn_export", ("ipv4-unicast",), 1),
    ("get_sid_vpn_per_vrf_export", (), 1),
])
def test_export_leaves_take_auto_or_a_number(version, method, args, low):
    mapper = get_bgp_mapper(version)
    assert mapper.export_keywords() == ["auto"]
    for value in ("auto", str(low), "1048575"):
        assert getattr(mapper, method)(*args, value)[-1] == value
    for value in ("1048576", "Auto", "any", str(low - 1)):
        with pytest.raises(ValueError, match="must be a number from"):
            getattr(mapper, method)(*args, value)


@pytest.mark.parametrize("method", [
    "get_neighbor_remote_as", "get_peer_group_remote_as",
    "get_neighbor_interface_remote_as", "get_neighbor_interface_v6only_remote_as",
])
def test_remote_as_is_a_keyword_or_an_as_number(method):
    for version in ("1.4", "1.5"):
        mapper = get_bgp_mapper(version)
        assert mapper.remote_as_keywords() == ["external", "internal"]
        for value in ("external", "internal", "1", "4294967294"):
            assert getattr(mapper, method)("X", value)[-1] == value
        for value in ("0", "4294967295", "65000.1", "ebgp"):
            with pytest.raises(ValueError, match="^asn must be a number from 1 to 4294967294$"):
                getattr(mapper, method)("X", value)


def test_ranges_of_1_5_only_leaves_live_on_the_subclass():
    only_15 = {
        "bfd_strict_hold_time": {"min": 1, "max": 4294967295},
        "input_queue_limit": {"min": 1, "max": 4294967295},
        "output_queue_limit": {"min": 1, "max": 4294967295},
        "update_delay_establish_wait": {"min": 1, "max": 3600},
        "update_delay_max_delay": {"min": 0, "max": 3600},
    }
    old, new = get_bgp_mapper("1.4").ranges(), get_bgp_mapper("1.5").ranges()
    assert {key: new[key] for key in new if key not in old} == only_15
    assert {key: new[key] for key in old} == old
    builder = BgpBatchBuilder("1.5")
    for method, args, label, high in [
        ("set_parameters_input_queue_limit", (), "input-queue-limit", 4294967295),
        ("set_parameters_output_queue_limit", (), "output-queue-limit", 4294967295),
        ("set_parameters_update_delay_establish_wait", (), "update-delay-establish-wait", 3600),
        ("set_neighbor_bfd_strict_hold_time", ("192.0.2.1",), "bfd-strict-hold-time", 4294967295),
        ("set_peer_group_bfd_strict_hold_time", ("PG",), "bfd-strict-hold-time", 4294967295),
    ]:
        getattr(builder, method)(*args, str(high))
        with pytest.raises(ValueError, match=f"^{label} must be a number from 1 to {high}$"):
            getattr(builder, method)(*args, "0")
    builder.set_parameters_update_delay_max_delay("0")
    with pytest.raises(ValueError, match="^update-delay-max-delay must be a number from 0 to 3600$"):
        builder.set_parameters_update_delay_max_delay("3601")


# ---------------------------------------------------------------------------
# Text and interface values
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("method, args, label", [
    ("get_af_l2vpn_evpn_rd", (), "rd"),
    ("get_af_l2vpn_evpn_route_target_both", (), "route-target"),
    ("get_af_l2vpn_evpn_route_target_import", (), "route-target"),
    ("get_af_l2vpn_evpn_route_target_export", (), "route-target"),
    ("get_af_l2vpn_evpn_mac_vrf_soo", (), "soo"),
    ("get_af_l2vpn_evpn_ead_es_route_target_export", (), "route-target"),
    ("get_af_l2vpn_evpn_vni_rd", ("100",), "rd"),
    ("get_af_l2vpn_evpn_vni_route_target_both", ("100",), "route-target"),
    ("get_af_l2vpn_evpn_vni_route_target_import", ("100",), "route-target"),
    ("get_af_l2vpn_evpn_vni_route_target_export", ("100",), "route-target"),
])
def test_evpn_text_values_are_one_cli_word(method, args, label):
    """The device validates the format; only what cannot be one word is refused."""
    mapper = get_bgp_mapper("1.5")
    for value in ("65010:1", "192.0.2.91:7", "anything-the-device-may-take"):
        assert getattr(mapper, method)(*args, value)[-1] == value
    for value in ("", " ", "65010:1 65010:2", "65010:1\n", "65010:\t1", "65010:\x001"):
        with pytest.raises(ValueError, match=f"^{label} must not be empty or contain whitespace or control"):
            getattr(mapper, method)(*args, value)
    for value in ("65010:'1", '65010:"1'):
        with pytest.raises(ValueError, match=f"^{label} must not contain a quote character$"):
            getattr(mapper, method)(*args, value)


@pytest.mark.parametrize("method, args, label", [
    ("get_af_local_install_interface", ("ipv4-flowspec",), "local-install interface"),
    ("get_af_local_install_interface_delete", ("ipv6-flowspec",), "local-install interface"),
    ("get_neighbor_interface_source_interface", ("dum91",), "source-interface"),
])
def test_interface_values_are_one_cli_word(method, args, label):
    mapper = get_bgp_mapper("1.4")
    for value in ("dum91", "eth0.100.10", "br0", "wg-uplink"):
        assert getattr(mapper, method)(*args, value)[-1] == value
    for value in ("", "dum 91", "dum91,dum92", "dum'91", 'dum"91', "dum91\n", "dümmy"):
        with pytest.raises(ValueError, match=f"^{label} must be an interface name$"):
            getattr(mapper, method)(*args, value)


def test_local_install_is_a_flowspec_leaf():
    builder = BgpBatchBuilder("1.5")
    for name, args in [
        ("set_af_local_install_interface", ("ipv4-unicast", "dum91")),
        ("delete_af_local_install_interface", ("ipv4-unicast", "dum91")),
        ("delete_af_local_install", ("l2vpn-evpn",)),
    ]:
        with pytest.raises(ValueError, match="local-install is not supported for address-family"):
            getattr(builder, name)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_route_map_vrf_import_is_an_ipv4_unicast_leaf(version):
    """Both labs have ``route-map vrf import`` under ipv4-unicast only."""
    builder = BgpBatchBuilder(version)
    builder.set_af_route_map_vrf_import("ipv4-unicast", "RM").delete_af_route_map_vrf_import("ipv4-unicast")
    builder.set_af_route_map_vpn_import("ipv6-unicast", "RM")
    for name, args in [("set_af_route_map_vrf_import", ("RM",)), ("delete_af_route_map_vrf_import", ())]:
        with pytest.raises(ValueError, match="route-map vrf is not supported for address-family ipv6-unicast"):
            getattr(builder, name)("ipv6-unicast", *args)
    leaves = builder.get_capabilities()["address_family_leaves"]["global"]
    assert "route-map vrf" in leaves["ipv4-unicast"]
    assert "route-map vrf" not in leaves["ipv6-unicast"] and "route-map" in leaves["ipv6-unicast"]


def test_path_limit_is_an_ipv6_network_leaf():
    builder = BgpBatchBuilder("1.4")
    for afi in ("ipv6-unicast", "ipv6-multicast"):
        builder.set_af_network_path_limit(afi, "2001:db8::/48", "0")
        builder.delete_af_network_path_limit(afi, "2001:db8::/48")
    for afi in ("ipv4-unicast", "ipv4-multicast", "ipv6-labeled-unicast", "ipv6-vpn"):
        for name, args in [("set_af_network_path_limit", ("5",)), ("delete_af_network_path_limit", ())]:
            with pytest.raises(ValueError, match="network path-limit is not supported for address-family"):
                getattr(builder, name)(afi, "2001:db8::/48", *args)
    assert len(builder.get_operations()) == 4


# ---------------------------------------------------------------------------
# local-as steps
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("kind, owner, base", [
    ("neighbor", "192.0.2.1", ["protocols", "bgp", "neighbor", "192.0.2.1"]),
    ("peer_group", "PG", ["protocols", "bgp", "peer-group", "PG"]),
])
def test_local_as_steps_down_without_deleting_the_tag(kind, owner, base):
    builder = BgpBatchBuilder("1.4")
    getattr(builder, f"set_{kind}_local_as")(owner, "65010")
    getattr(builder, f"set_{kind}_local_as_no_prepend")(owner, "65010")
    getattr(builder, f"set_{kind}_local_as_no_prepend_replace_as")(owner, "65010")
    getattr(builder, f"delete_{kind}_local_as_no_prepend_replace_as")(owner, "65010")
    getattr(builder, f"delete_{kind}_local_as_no_prepend")(owner, "65010")
    getattr(builder, f"delete_{kind}_local_as")(owner)
    tag = base + ["local-as", "65010"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("set", tag),
        ("set", tag + ["no-prepend"]),
        ("set", tag + ["no-prepend", "replace-as"]),
        ("delete", tag + ["no-prepend", "replace-as"]),
        ("delete", tag + ["no-prepend"]),
        ("delete", base + ["local-as"]),
    ]
    for step in ("", "_no_prepend", "_no_prepend_replace_as"):
        with pytest.raises(ValueError, match="^asn must be a number from 1 to 4294967294$"):
            getattr(builder, f"set_{kind}_local_as{step}")(owner, "0")


@pytest.mark.parametrize("local_as, expected", [
    ({}, {"asn": None, "no_prepend": False, "no_prepend_replace_as": False}),
    ({"65010": {}}, {"asn": "65010", "no_prepend": False, "no_prepend_replace_as": False}),
    ({"65010": None}, {"asn": "65010", "no_prepend": False, "no_prepend_replace_as": False}),
    ({"65010": {"no-prepend": {}}}, {"asn": "65010", "no_prepend": True, "no_prepend_replace_as": False}),
    ({"65010": {"no-prepend": {"replace-as": {}}}}, {"asn": "65010", "no_prepend": True, "no_prepend_replace_as": True}),
])
def test_local_as_parses_three_states(local_as, expected):
    tree = {"protocols": {"bgp": {
        "neighbor": {"192.0.2.1": {"local-as": local_as} if local_as else {}},
        "peer-group": {"PG": {"local-as": local_as} if local_as else {}},
    }}}
    model = BgpConfig(**get_bgp_mapper("1.5").parse_config(tree))
    assert model.neighbors[0].local_as.model_dump() == expected
    assert model.peer_groups[0].local_as.model_dump() == expected


# ---------------------------------------------------------------------------
# Capabilities
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("version", VERSIONS)
def test_capabilities_serve_the_mapper_lists_and_ranges(version):
    mapper = get_bgp_mapper(version)
    capabilities = BgpBatchBuilder(version).get_capabilities()
    features = capabilities["features"]
    assert capabilities["ranges"] == mapper.ranges()
    assert capabilities["ranges"]["vni"] == {"min": 1, "max": 16777215}
    assert features["local_role"]["values"] == ROLES
    assert features["bmp"]["monitor_afis"] == ["ipv4-unicast", "ipv6-unicast"]
    assert features["l2vpn_evpn_vni_flags"] == {
        "supported": True, "flags": ["advertise-default-gw", "advertise-svi-ip"],
    }
    assert features["remote_as"] == {"supported": True, "values": ["external", "internal"]}
    assert features["label_vpn_export"] == {"supported": True, "values": ["auto"]}
    assert features["sid_export"] == {"supported": True, "values": ["auto"]}
    assert features["labeled_unicast"]["values"] == mapper.labeled_unicast_values()
    # FRR bgpd aborts when a stored discard value is removed or changed (#1952).
    assert features["path_attribute_discard"] == {"supported": False}
    assert features["path_attribute"]["supported"] is True
    vrf = VrfBatchBuilder(version).get_capabilities()["bgp"]
    for key in ("local_role", "bmp", "l2vpn_evpn_vni_flags", "path_attribute_discard", "sid_export"):
        assert vrf["features"][key] == features[key]
    assert vrf["ranges"] == capabilities["ranges"]


def test_capabilities_read_the_mapper_not_a_copy(monkeypatch):
    monkeypatch.setattr(BgpMapper, "_RANGES", {**BgpMapper._RANGES, "vni": (1, 9)})
    monkeypatch.setattr(BgpMapper, "local_roles", lambda self: ["peer"])
    monkeypatch.setattr(BgpMapper, "bmp_monitor_afis", lambda self: ["ipv6-unicast"])
    monkeypatch.setattr(BgpMapper, "path_attribute_discard_safe", lambda self: True)
    builder = BgpBatchBuilder("1.4")
    capabilities = builder.get_capabilities()
    assert capabilities["ranges"]["vni"] == {"min": 1, "max": 9}
    assert capabilities["features"]["local_role"]["values"] == ["peer"]
    assert capabilities["features"]["bmp"]["monitor_afis"] == ["ipv6-unicast"]
    assert capabilities["features"]["path_attribute_discard"] == {"supported": True}
    with pytest.raises(ValueError, match="vni must be a number from 1 to 9"):
        builder.set_af_l2vpn_evpn_vni("10")
    with pytest.raises(ValueError, match="local-role customer"):
        builder.set_neighbor_local_role("192.0.2.1", "customer")
    with pytest.raises(ValueError, match="BMP monitor address-family ipv4-unicast"):
        builder.set_bmp_target_monitor("T1", "ipv4-unicast", "pre-policy")


# ---------------------------------------------------------------------------
# Read model
# ---------------------------------------------------------------------------

def _tree():
    return {"protocols": {"bgp": {
        "parameters": {"distance": {"prefix": {"198.51.100.0/24": {"distance": "90"}}}},
        "interface": {"dum91": {"mpls": {"forwarding": {}}}, "dum92": {}},
        "neighbor": {
            "dum91": {"interface": {"source-interface": "dum92"}},
            "192.0.2.1": {
                "local-as": {"65010": {"no-prepend": {}}},
                "path-attribute": {"discard": ["10", "20"], "treat-as-withdraw": "30"},
            },
            "192.0.2.2": {"path-attribute": {"discard": "10"}},
            "192.0.2.3": {"path-attribute": {}},
        },
        "peer-group": {"PG": {"path-attribute": {"discard": ["11"], "treat-as-withdraw": "31"}}},
        "address-family": {
            "ipv6-unicast": {"network": {"2001:db8::/48": {"path-limit": "7"}}},
            "ipv4-flowspec": {"local-install": {"interface": ["dum91", "dum92"]}},
            "ipv6-flowspec": {"local-install": {}},
            "l2vpn-evpn": {
                "advertise-all-vni": {},
                "advertise-pip": "192.0.2.91",
                "advertise": {
                    "ipv4": {"unicast": {"route-map": "RM4"}},
                    "ipv6": {"unicast": {}},
                },
                "default-originate": {"ipv4": {}, "ipv6": {}},
                "rd": "65010:1",
                "route-target": {"both": ["65010:1", "65010:2"], "import": "65010:3", "export": ["65010:4"]},
                "flooding": {"head-end-replication": {}},
                "mac-vrf": {"soo": "65010:9"},
                "ead-es-frag": {"evi-limit": "500"},
                "ead-es-route-target": {"export": ["65010:5", "65010:6"]},
                "vni": {
                    "100": {
                        "advertise-default-gw": {},
                        "advertise-svi-ip": {},
                        "rd": "65010:100",
                        "route-target": {"both": "65010:100", "import": ["65010:101", "65010:102"]},
                    },
                    "200": {},
                },
            },
        },
    }}}


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_every_new_leaf_parses_into_the_response_model(version):
    model = BgpConfig(**get_bgp_mapper(version).parse_config(_tree()))
    assert [p.model_dump() for p in model.parameters.distance_prefixes] == [
        {"prefix": "198.51.100.0/24", "distance": 90},
    ]
    assert [i.model_dump() for i in model.interfaces] == [
        {"name": "dum91", "mpls_forwarding": True}, {"name": "dum92", "mpls_forwarding": False},
    ]
    neighbors = {n.address: n for n in model.neighbors}
    interface = neighbors["dum91"].interface
    assert interface is not None and interface.source_interface == "dum92"
    assert neighbors["192.0.2.1"].local_as.model_dump() == {
        "asn": "65010", "no_prepend": True, "no_prepend_replace_as": False,
    }
    # discard is multi: a list, also when the device returns one value as a string.
    assert neighbors["192.0.2.1"].path_attribute.model_dump() == {
        "configured": True, "discard": [10, 20], "treat_as_withdraw": 30,
    }
    assert neighbors["192.0.2.2"].path_attribute.model_dump() == {
        "configured": True, "discard": [10], "treat_as_withdraw": None,
    }
    assert model.peer_groups[0].path_attribute.model_dump() == {
        "configured": True, "discard": [11], "treat_as_withdraw": 31,
    }
    families = {af.afi: af for af in model.address_families}
    assert families["ipv6-unicast"].networks[0].path_limit == 7
    assert families["ipv4-flowspec"].local_install is True
    assert families["ipv4-flowspec"].local_install_interfaces == ["dum91", "dum92"]
    evpn = families["l2vpn-evpn"]
    assert evpn.evpn_flags == ["advertise-all-vni"]
    assert evpn.evpn.model_dump() == {
        "advertise_pip": "192.0.2.91",
        "advertise": True,
        "advertise_ipv4": True,
        "advertise_ipv4_unicast": True,
        "advertise_ipv4_unicast_route_map": "RM4",
        "advertise_ipv6": True,
        "advertise_ipv6_unicast": True,
        "advertise_ipv6_unicast_route_map": None,
        "default_originate": True,
        "default_originate_ipv4": True,
        "default_originate_ipv6": True,
        "rd": "65010:1",
        "route_target": True,
        "route_target_both": ["65010:1", "65010:2"],
        "route_target_import": ["65010:3"],
        "route_target_export": ["65010:4"],
        "flooding": True,
        "flooding_disable": False,
        "flooding_head_end_replication": True,
        "mac_vrf": True,
        "mac_vrf_soo": "65010:9",
        "ead_es_frag": True,
        "ead_es_frag_evi_limit": 500,
        "ead_es_route_target": True,
        "ead_es_route_target_export": ["65010:5", "65010:6"],
        "vnis": [
            {
                "vni": "100", "advertise_default_gw": True, "advertise_svi_ip": True, "rd": "65010:100",
                "route_target": True, "route_target_both": ["65010:100"],
                "route_target_import": ["65010:101", "65010:102"], "route_target_export": [],
            },
            {
                "vni": "200", "advertise_default_gw": False, "advertise_svi_ip": False, "rd": None,
                "route_target": False, "route_target_both": [], "route_target_import": [],
                "route_target_export": [],
            },
        ],
    }


def test_bare_containers_read_as_present_and_can_be_deleted():
    """Deleting the last leaf leaves the plain node; key membership reports it."""
    bare = {
        "advertise": {"ipv4": {}, "ipv6": None},
        "default-originate": {},
        "route-target": {},
        "flooding": None,
        "mac-vrf": {},
        "ead-es-frag": {},
        "ead-es-route-target": {},
        "vni": {"100": {"route-target": {}}},
    }
    tree = {"protocols": {"bgp": {
        "neighbor": {"192.0.2.3": {"path-attribute": {}}, "192.0.2.4": {}},
        "address-family": {"l2vpn-evpn": bare, "ipv6-flowspec": {"local-install": {}}, "ipv4-flowspec": {}},
    }}}
    model = BgpConfig(**get_bgp_mapper("1.5").parse_config(tree))
    neighbors = {n.address: n for n in model.neighbors}
    assert neighbors["192.0.2.3"].path_attribute.model_dump() == {
        "configured": True, "discard": [], "treat_as_withdraw": None,
    }
    assert neighbors["192.0.2.4"].path_attribute.configured is False
    families = {af.afi: af for af in model.address_families}
    assert families["ipv6-flowspec"].local_install is True
    assert families["ipv6-flowspec"].local_install_interfaces == []
    assert families["ipv4-flowspec"].local_install is False
    evpn = families["l2vpn-evpn"].evpn
    for name in ("advertise", "advertise_ipv4", "advertise_ipv6", "default_originate", "route_target",
                 "flooding", "mac_vrf", "ead_es_frag", "ead_es_route_target"):
        assert getattr(evpn, name) is True, name
    for name in ("advertise_ipv4_unicast", "advertise_ipv6_unicast", "default_originate_ipv4",
                 "flooding_disable", "flooding_head_end_replication"):
        assert getattr(evpn, name) is False, name
    assert (evpn.advertise_pip, evpn.rd, evpn.mac_vrf_soo, evpn.ead_es_frag_evi_limit) == (None, None, None, None)
    assert evpn.route_target_both == evpn.ead_es_route_target_export == []
    assert evpn.vnis[0].route_target is True and evpn.vnis[0].route_target_both == []

    builder = BgpBatchBuilder("1.5")
    builder.delete_neighbor_path_attribute("192.0.2.3")
    builder.delete_af_local_install("ipv6-flowspec")
    builder.delete_af_l2vpn_evpn_advertise_ipv4().delete_af_l2vpn_evpn_advertise_ipv6()
    builder.delete_af_l2vpn_evpn_advertise().delete_af_l2vpn_evpn_default_originate()
    builder.delete_af_l2vpn_evpn_route_target().delete_af_l2vpn_evpn_flooding()
    builder.delete_af_l2vpn_evpn_mac_vrf().delete_af_l2vpn_evpn_ead_es_frag()
    builder.delete_af_l2vpn_evpn_ead_es_route_target().delete_af_l2vpn_evpn_vni_route_target("100")
    builder.delete_af_l2vpn_evpn()
    operations = builder.get_operations()
    assert {op["op"] for op in operations} == {"delete"}
    assert [op["path"][2:] for op in operations] == [
        ["neighbor", "192.0.2.3", "path-attribute"],
        ["address-family", "ipv6-flowspec", "local-install"],
        ["address-family", "l2vpn-evpn", "advertise", "ipv4"],
        ["address-family", "l2vpn-evpn", "advertise", "ipv6"],
        ["address-family", "l2vpn-evpn", "advertise"],
        ["address-family", "l2vpn-evpn", "default-originate"],
        ["address-family", "l2vpn-evpn", "route-target"],
        ["address-family", "l2vpn-evpn", "flooding"],
        ["address-family", "l2vpn-evpn", "mac-vrf"],
        ["address-family", "l2vpn-evpn", "ead-es-frag"],
        ["address-family", "l2vpn-evpn", "ead-es-route-target"],
        ["address-family", "l2vpn-evpn", "vni", "100", "route-target"],
        ["address-family", "l2vpn-evpn"],
    ]


def test_evpn_leaves_stay_empty_on_the_other_families():
    """``rd`` and ``route-target`` are VPN containers on a unicast family."""
    tree = {"protocols": {"bgp": {"address-family": {"ipv4-unicast": {
        "rd": {"vpn": {"export": "65010:1"}}, "route-target": {"vpn": {"both": "65010:1"}},
    }}}}}
    family = BgpConfig(**get_bgp_mapper("1.5").parse_config(tree)).address_families[0]
    assert family.evpn.model_dump() == BgpAddressFamilyEvpn().model_dump()
    assert family.vpn.rd_vpn_export == "65010:1"


# ---------------------------------------------------------------------------
# Value-leaf and multi deletes
# ---------------------------------------------------------------------------

def test_value_leaf_deletes_take_no_value_and_multi_deletes_name_one():
    builder = BgpBatchBuilder("1.4")
    builder.delete_af_l2vpn_evpn_advertise_pip().delete_af_l2vpn_evpn_rd()
    builder.delete_af_l2vpn_evpn_mac_vrf_soo().delete_af_l2vpn_evpn_ead_es_frag_evi_limit()
    builder.delete_af_l2vpn_evpn_advertise_ipv4_unicast_route_map()
    builder.delete_af_l2vpn_evpn_vni_rd("100")
    builder.delete_neighbor_path_attribute_treat_as_withdraw("192.0.2.1")
    builder.delete_neighbor_interface_source_interface("dum91")
    builder.delete_af_network_path_limit("ipv6-unicast", "2001:db8::/48")
    # multi: the named value goes, the others stay
    builder.delete_af_l2vpn_evpn_route_target_import("65010:3")
    builder.delete_af_l2vpn_evpn_ead_es_route_target_export("65010:5")
    builder.delete_af_l2vpn_evpn_vni_route_target_export("100", "65010:4")
    builder.delete_peer_group_path_attribute_discard("PG", "10")
    builder.delete_af_local_install_interface("ipv4-flowspec", "dum91")
    assert [" ".join(op["path"][2:]) for op in builder.get_operations()] == [
        "address-family l2vpn-evpn advertise-pip",
        "address-family l2vpn-evpn rd",
        "address-family l2vpn-evpn mac-vrf soo",
        "address-family l2vpn-evpn ead-es-frag evi-limit",
        "address-family l2vpn-evpn advertise ipv4 unicast route-map",
        "address-family l2vpn-evpn vni 100 rd",
        "neighbor 192.0.2.1 path-attribute treat-as-withdraw",
        "neighbor dum91 interface source-interface",
        "address-family ipv6-unicast network 2001:db8::/48 path-limit",
        "address-family l2vpn-evpn route-target import 65010:3",
        "address-family l2vpn-evpn ead-es-route-target export 65010:5",
        "address-family l2vpn-evpn vni 100 route-target export 65010:4",
        "peer-group PG path-attribute discard 10",
        "address-family ipv4-flowspec local-install interface dum91",
    ]


def test_every_new_op_has_a_one_line_docstring():
    """The /vyos/operations vocabulary reads the docstring."""
    older = {"set_neighbor_local_as_no_prepend_replace_as", "set_peer_group_local_as_no_prepend_replace_as"}
    checked = 0
    for name in sorted(set(dir(BgpBatchBuilder)) - older):
        if name.startswith(("set_", "delete_")) and any(part in name for part in (
            "l2vpn_evpn_vni", "l2vpn_evpn_advertise_ipv", "l2vpn_evpn_advertise_pip", "l2vpn_evpn_route_target",
            "l2vpn_evpn_flooding", "l2vpn_evpn_mac_vrf", "l2vpn_evpn_ead_es", "l2vpn_evpn_default_originate",
            "l2vpn_evpn_rd", "local_install", "path_limit", "local_as_no_prepend", "peer_group_path_attribute",
            "neighbor_interface_source_interface",
        )):
            doc = getattr(BgpBatchBuilder, name).__doc__
            assert doc and "\n" not in doc.strip(), name
            checked += 1
    assert checked > 70
