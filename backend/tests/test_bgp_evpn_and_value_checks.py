"""BGP l2vpn-evpn leaves, value checks, ranges and the read model (issue #1919).

The value lists and bounds are the lab node.def ``allowed:`` / ``val_help``
lines, the same on 1.4 and 1.5 and below ``vrf name <v> protocols bgp``.
"""

import pytest

from routers.bgp.bgp import BgpAddressFamilyEvpn, BgpConfig
from tests.value_check_rows import BAD_BFD_PROFILE_NAMES, BFD_PROFILE_REFUSAL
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

#: (path method, args before the number, range key, CLI leaf the 400 names, lowest, highest)
NUMERIC = [
    ("get_af_l2vpn_evpn_vni", (), "vni", "vni", 1, 16777215),
    ("get_af_l2vpn_evpn_ead_es_frag_evi_limit", (), "evi_limit", "ead-es-frag evi-limit", 1, 1000),
    ("get_neighbor_path_attribute_discard", ("192.0.2.1",), "path_attribute", "path-attribute discard", 1, 255),
    ("get_neighbor_path_attribute_treat_as_withdraw", ("192.0.2.1",), "path_attribute", "path-attribute treat-as-withdraw", 1, 255),
    ("get_peer_group_path_attribute_discard", ("PG",), "path_attribute", "path-attribute discard", 1, 255),
    ("get_peer_group_path_attribute_treat_as_withdraw", ("PG",), "path_attribute", "path-attribute treat-as-withdraw", 1, 255),
    ("get_af_network_path_limit", ("ipv6-unicast", "2001:db8::/48"), "network_path_limit", "network path-limit", 0, 255),
    ("get_listen_limit", (), "listen_limit", "listen limit", 1, 5000),
    ("get_parameters_tcp_keepalive_idle", (), "tcp_keepalive_idle", "parameters tcp-keepalive idle", 1, 65535),
    ("get_parameters_tcp_keepalive_interval", (), "tcp_keepalive_interval", "parameters tcp-keepalive interval", 1, 65535),
    ("get_parameters_tcp_keepalive_probes", (), "tcp_keepalive_probes", "parameters tcp-keepalive probes", 1, 30),
    ("get_parameters_graceful_restart_stalepath_time", (), "graceful_restart_stalepath_time", "parameters graceful-restart stalepath-time", 1, 3600),
    ("get_parameters_dampening_half_life", (), "dampening_half_life", "parameters dampening half-life", 1, 45),
    ("get_parameters_dampening_max_suppress_time", (), "dampening_max_suppress_time", "parameters dampening max-suppress-time", 1, 255),
    ("get_parameters_dampening_re_use", (), "dampening_re_use", "parameters dampening re-use", 1, 20000),
    ("get_parameters_dampening_start_suppress_time", (), "dampening_start_suppress_time", "parameters dampening start-suppress-time", 1, 20000),
    ("get_parameters_confederation_identifier", (), "asn", "parameters confederation identifier", 1, 4294967294),
    ("get_parameters_confederation_peers", (), "asn", "parameters confederation peers", 1, 4294967294),
    ("get_parameters_minimum_holdtime", (), "minimum_holdtime", "parameters minimum-holdtime", 1, 65535),
    ("get_parameters_distance_prefix", ("198.51.100.0/24",), "distance", "parameters distance prefix distance", 1, 255),
    ("get_parameters_conditional_advertisement_timer", (), "conditional_advertisement_timer", "parameters conditional-advertisement timer", 5, 240),
    ("get_parameters_default_local_pref", (), "default_local_pref", "parameters default local-pref", 0, 4294967295),
    ("get_system_as", (), "asn", "system-as", 1, 4294967294),
    ("get_timers_keepalive", (), "timers_keepalive", "timers keepalive", 1, 65535),
    ("get_timers_holdtime", (), "timers_holdtime", "timers holdtime", 0, 65535),
    ("get_neighbor_timers_connect", ("192.0.2.1",), "timers_connect", "timers connect", 0, 65535),
    ("get_neighbor_advertisement_interval", ("192.0.2.1",), "advertisement_interval", "advertisement-interval", 0, 600),
    ("get_neighbor_ttl_security_hops", ("192.0.2.1",), "ttl_security_hops", "ttl-security hops", 1, 254),
    ("get_peer_group_ebgp_multihop", ("PG",), "ebgp_multihop", "ebgp-multihop", 1, 255),
    ("get_peer_group_port", ("PG",), "port", "port", 1, 65535),
    ("get_neighbor_af_allowas_in_number", ("192.0.2.1", "ipv4-unicast"), "allowas_in_number", "allowas-in number", 1, 10),
    ("get_neighbor_af_weight", ("192.0.2.1", "ipv4-unicast"), "weight", "weight", 1, 65535),
    ("get_peer_group_af_maximum_prefix_out", ("PG", "ipv4-unicast"), "maximum_prefix", "maximum-prefix-out", 1, 4294967295),
    ("get_peer_group_af_distribute_list_import", ("PG", "ipv4-unicast"), "distribute_list", "distribute-list import", 1, 65535),
    ("get_af_maximum_paths_ebgp", ("ipv4-unicast",), "maximum_paths", "maximum-paths ebgp", 1, 256),
    ("get_af_redistribute_metric", ("ipv4-unicast", "connected"), "redistribute_metric", "redistribute metric", 1, 4294967295),
    ("get_af_redistribute_table", ("ipv4-unicast",), "redistribute_table", "redistribute table", 1, 200),
    ("get_af_network_label", ("ipv4-vpn", "198.51.100.0/24"), "label", "network label", 0, 1048575),
    ("get_af_distance_local", ("ipv4-unicast",), "distance", "distance local", 1, 255),
    ("get_bmp_mirror_buffer_limit", (), "bmp_mirror_buffer_limit", "bmp mirror-buffer-limit", 0, 4294967294),
    ("get_bmp_target_min_retry", ("T1",), "bmp_min_retry", "bmp target min-retry", 100, 86400000),
    ("get_bmp_target_max_retry", ("T1",), "bmp_max_retry", "bmp target max-retry", 100, 4294967295),
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args, key, label, low, high", NUMERIC, ids=[row[0] for row in NUMERIC])
def test_numeric_leaf_is_held_to_its_lab_range(version, method, args, key, label, low, high):
    mapper = get_bgp_mapper(version)
    assert mapper.ranges()[key] == {"min": low, "max": high}
    for value in (str(low), str(high)):
        assert value in getattr(mapper, method)(*args, value)
    refused = [str(high + 1), "-1", "1.5", "", " 5", "5 ", "x", "１０", "+5", "0x10"]
    if low > 0:
        refused.append(str(low - 1))
    for value in refused:
        with pytest.raises(ValueError) as error:
            getattr(mapper, method)(*args, value)
        assert str(error.value) == f"{label} must be a number from {low} to {high}", value


def test_error_text_names_the_cli_leaf_not_the_range_key():
    """One range key serves several leaves; each 400 names its own."""
    mapper = get_bgp_mapper("1.5")
    for call, label in [
        (lambda: mapper.get_system_as("0"), "system-as"),
        (lambda: mapper.get_neighbor_local_as("192.0.2.1", "0"), "local-as"),
        (lambda: mapper.get_parameters_confederation_peers("0"), "parameters confederation peers"),
        (lambda: mapper.get_neighbor_timers_keepalive("192.0.2.1", "0"), "timers keepalive"),
        (lambda: mapper.get_listen_limit("0"), "listen limit"),
        (lambda: mapper.get_af_network_path_limit("ipv6-unicast", "2001:db8::/48", "256"), "network path-limit"),
        (lambda: mapper.get_af_sid_vpn_export("ipv4-unicast", "0"), "sid vpn export"),
        (lambda: mapper.get_sid_vpn_per_vrf_export("0"), "sid vpn per-vrf export"),
        (lambda: mapper.get_af_label_vpn_export("ipv4-unicast", "x"), "label vpn export"),
        (lambda: mapper.get_neighbor_af_allowas_in_number("192.0.2.1", "ipv4-unicast", "0"), "allowas-in number"),
        (lambda: mapper.get_peer_group_af_maximum_prefix_out("PG", "ipv4-unicast", "0"), "maximum-prefix-out"),
        (lambda: mapper.get_af_redistribute_table_metric("ipv4-unicast", "10", "0"), "redistribute table metric"),
        (lambda: mapper.get_af_redistribute_table_metric("ipv4-unicast", "0", "5"), "redistribute table"),
        (lambda: mapper.get_bmp_target_port("T1", "0"), "bmp target port"),
        (lambda: BgpBatchBuilder("1.5").set_neighbor_bfd_strict_hold_time("192.0.2.1", "0"), "bfd strict hold-time"),
    ]:
        with pytest.raises(ValueError, match=f"^{label} must be a number from "):
            call()


def test_a_new_vni_is_a_plain_number():
    """``0100`` and ``100`` would be two tag nodes for one VNI."""
    for version in ("1.4", "1.5"):
        with pytest.raises(ValueError, match="^vni must be a number from 1 to 16777215$"):
            BgpBatchBuilder(version).set_af_l2vpn_evpn_vni("0100")


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_stored_vni_keeps_its_spelling_in_every_other_op(version):
    """The CLI stores ``0100`` as its own tag; it must stay editable and deletable."""
    builder = BgpBatchBuilder(version)
    builder.delete_af_l2vpn_evpn_vni("0100")
    builder.set_af_l2vpn_evpn_vni_advertise_svi_ip("0100").delete_af_l2vpn_evpn_vni_advertise_default_gw("0100")
    builder.set_af_l2vpn_evpn_vni_rd("0100", "65010:1").delete_af_l2vpn_evpn_vni_rd("0100")
    builder.set_af_l2vpn_evpn_vni_route_target_both("0100", "65010:1")
    builder.delete_af_l2vpn_evpn_vni_route_target_import("0100", "65010:2")
    builder.set_af_l2vpn_evpn_vni_route_target_export("0100", "65010:3")
    builder.delete_af_l2vpn_evpn_vni_route_target("0100")
    vni = EVPN + ["vni", "0100"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("delete", vni),
        ("set", vni + ["advertise-svi-ip"]),
        ("delete", vni + ["advertise-default-gw"]),
        ("set", vni + ["rd", "65010:1"]),
        ("delete", vni + ["rd"]),
        ("set", vni + ["route-target", "both", "65010:1"]),
        ("delete", vni + ["route-target", "import", "65010:2"]),
        ("set", vni + ["route-target", "export", "65010:3"]),
        ("delete", vni + ["route-target"]),
    ]
    # Still a VNI: ASCII digits whose value is in the range, however many zeros lead it.
    for value in ("0", "000", "16777216", "016777216", "00016777216", "1x", "", " 100", "１００", "-1", "1.0"):
        with pytest.raises(ValueError, match="^vni must be a number from 1 to 16777215$"):
            BgpBatchBuilder(version).delete_af_l2vpn_evpn_vni(value)
    for stored in ("0016777215", "00016777215"):
        assert BgpBatchBuilder(version).delete_af_l2vpn_evpn_vni(stored).get_operations()[0]["path"] == EVPN + ["vni", stored]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_stored_redistribute_table_can_be_deleted(version):
    builder = BgpBatchBuilder(version).delete_af_redistribute_table("ipv4-unicast", "010")
    assert builder.get_operations()[0]["path"][-2:] == ["table", "010"]
    for value in ("0", "201", "x", ""):
        with pytest.raises(ValueError, match="^redistribute table must be a number from 1 to 200$"):
            BgpBatchBuilder(version).delete_af_redistribute_table("ipv4-unicast", value)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_stored_redistribute_table_takes_leaf_sets_in_its_spelling(version):
    """Lab, both versions: `redistribute table 010` is its own tag and takes route-map and metric."""
    route_map = BgpBatchBuilder(version).set_af_redistribute_table_route_map("ipv4-unicast", "010", "RM2")
    assert route_map.get_operations()[0]["path"][-4:] == ["table", "010", "route-map", "RM2"]
    metric = BgpBatchBuilder(version).set_af_redistribute_table_metric("ipv4-unicast", "010", "5")
    assert metric.get_operations()[0]["path"][-4:] == ["table", "010", "metric", "5"]
    for op in ("set_af_redistribute_table_route_map", "set_af_redistribute_table_metric"):
        for table in ("0", "201", "x", ""):
            with pytest.raises(ValueError, match="^redistribute table must be a number from 1 to 200$"):
                getattr(BgpBatchBuilder(version), op)("ipv4-unicast", table, "5")
    with pytest.raises(ValueError, match="^redistribute table must be a number from 1 to 200$"):
        BgpBatchBuilder(version).set_af_redistribute_table("ipv4-unicast", "010")


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("kind, owner", [("neighbor", "192.0.2.1"), ("peer_group", "PG")])
@pytest.mark.parametrize("direction", ["export", "import"])
def test_a_distribute_list_picks_an_access_list_in_its_stored_spelling(version, kind, owner, direction):
    """Lab, both versions: the leaf lists the `policy access-list` tags, and `010` is a tag beside `10`."""
    op = f"set_{kind}_af_distribute_list_{direction}"
    path = getattr(BgpBatchBuilder(version), op)(owner, "ipv4-unicast", "010").get_operations()[0]["path"]
    assert path[-3:] == ["distribute-list", direction, "010"]
    for value in ("0", "000", "65536", "065536", "x", "", " 10", "１０"):
        with pytest.raises(ValueError, match=f"^distribute-list {direction} must be a number from 1 to 65535$"):
            getattr(BgpBatchBuilder(version), op)(owner, "ipv4-unicast", value)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("kind, owner, base", [
    ("neighbor", "192.0.2.1", ["protocols", "bgp", "neighbor", "192.0.2.1"]),
    ("peer_group", "PG", ["protocols", "bgp", "peer-group", "PG"]),
])
def test_a_stored_local_as_keeps_its_spelling_below_the_tag(version, kind, owner, base):
    """The ops below the `local-as` tag name the stored one; only the op that creates it writes a number."""
    builder = BgpBatchBuilder(version)
    getattr(builder, f"set_{kind}_local_as_no_prepend")(owner, "065010")
    getattr(builder, f"set_{kind}_local_as_no_prepend_replace_as")(owner, "065010")
    getattr(builder, f"delete_{kind}_local_as_no_prepend_replace_as")(owner, "065010")
    getattr(builder, f"delete_{kind}_local_as_no_prepend")(owner, "065010")
    tag = base + ["local-as", "065010"]
    assert [(op["op"], op["path"]) for op in builder.get_operations()] == [
        ("set", tag + ["no-prepend"]),
        ("set", tag + ["no-prepend", "replace-as"]),
        ("delete", tag + ["no-prepend", "replace-as"]),
        ("delete", tag + ["no-prepend"]),
    ]
    with pytest.raises(ValueError, match="^local-as must be a number from 1 to 4294967294$"):
        getattr(BgpBatchBuilder(version), f"set_{kind}_local_as")(owner, "065010")


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("kind, owner", [("neighbor", "192.0.2.1"), ("peer_group", "PG")])
def test_a_stored_discard_value_can_be_deleted_and_is_not_written(version, kind, owner):
    deleted = getattr(BgpBatchBuilder(version), f"delete_{kind}_path_attribute_discard")(owner, "010")
    assert deleted.get_operations()[0]["path"][-3:] == ["path-attribute", "discard", "010"]
    with pytest.raises(ValueError, match="^path-attribute discard must be a number from 1 to 255$"):
        getattr(BgpBatchBuilder(version), f"set_{kind}_path_attribute_discard")(owner, "010")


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
            with pytest.raises(ValueError, match="^remote-as must be a number from 1 to 4294967294$"):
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
        ("set_parameters_input_queue_limit", (), "parameters input-queue-limit", 4294967295),
        ("set_parameters_output_queue_limit", (), "parameters output-queue-limit", 4294967295),
        ("set_parameters_update_delay_establish_wait", (), "parameters update-delay establish-wait", 3600),
        ("set_neighbor_bfd_strict_hold_time", ("192.0.2.1",), "bfd strict hold-time", 4294967295),
        ("set_peer_group_bfd_strict_hold_time", ("PG",), "bfd strict hold-time", 4294967295),
    ]:
        getattr(builder, method)(*args, str(high))
        with pytest.raises(ValueError, match=f"^{label} must be a number from 1 to {high}$"):
            getattr(builder, method)(*args, "0")
    builder.set_parameters_update_delay_max_delay("0")
    with pytest.raises(ValueError, match="^parameters update-delay max-delay must be a number from 0 to 3600$"):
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
    ("get_neighbor_interface_source_interface", ("192.0.2.1",), "interface source-interface"),
    ("get_neighbor_interface_source_interface", ("fe80::1",), "interface source-interface"),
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
        with pytest.raises(ValueError, match=r"^address-family \S+ local-install is not supported on this device$"):
            getattr(builder, name)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_route_map_vrf_import_is_an_ipv4_unicast_leaf(version):
    """Both labs have ``route-map vrf import`` under ipv4-unicast only."""
    builder = BgpBatchBuilder(version)
    builder.set_af_route_map_vrf_import("ipv4-unicast", "RM").delete_af_route_map_vrf_import("ipv4-unicast")
    builder.set_af_route_map_vpn_import("ipv6-unicast", "RM")
    for name, args in [("set_af_route_map_vrf_import", ("RM",)), ("delete_af_route_map_vrf_import", ())]:
        with pytest.raises(ValueError, match="address-family ipv6-unicast route-map vrf is not supported"):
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
            with pytest.raises(ValueError, match=r"^address-family \S+ network path-limit is not supported on this device$"):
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
        with pytest.raises(ValueError, match="^local-as must be a number from 1 to 4294967294$"):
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
            "192.0.2.9": {"interface": {"source-interface": "dum92"}},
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
    interface = neighbors["192.0.2.9"].interface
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
    builder.delete_neighbor_interface_source_interface("192.0.2.9")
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
        "neighbor 192.0.2.9 interface source-interface",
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


# ---------------------------------------------------------------------------
# Review round 1: source-interface neighbor, value sweep, container deletes
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("neighbor", ["dum91", "eth0.100", "PEER"])
def test_source_interface_needs_an_ip_neighbor(neighbor):
    """The lab refuses the leaf for a neighbor named by an interface."""
    for version in ("1.4", "1.5"):
        builder = BgpBatchBuilder(version)
        with pytest.raises(ValueError, match="^interface source-interface needs a neighbor that is an IP address$"):
            builder.set_neighbor_interface_source_interface(neighbor, "dum92")
        assert builder.get_operations() == []
        # The delete names what is stored.
        builder.delete_neighbor_interface_source_interface(neighbor)


WORD = "must not be empty or contain whitespace or control characters"
BFD_PROFILE = "bfd profile" + BFD_PROFILE_REFUSAL.removesuffix("$")

#: (path method, args before the value, good value, bad values, error text)
CHECKED_VALUES = [
    # names (one CLI word)
    ("get_srv6_locator", (), "LOC1", ["", "LOC 1", "LOC\n"], f"srv6 locator {WORD}"),
    ("get_af_l2vpn_evpn_advertise_ipv4_unicast_route_map", (), "RM", ["", "R M"],
     f"advertise ipv4 unicast route-map {WORD}"),
    ("get_af_l2vpn_evpn_advertise_ipv6_unicast_route_map", (), "RM", ["", "R M"],
     f"advertise ipv6 unicast route-map {WORD}"),
    ("get_neighbor_peer_group", ("192.0.2.1",), "PG", ["", "P G"], f"peer-group {WORD}"),
    ("get_neighbor_bfd_profile", ("192.0.2.1",), "FAST", list(BAD_BFD_PROFILE_NAMES), BFD_PROFILE),
    ("get_peer_group_bfd_profile", ("PG",), "a" * 32, list(BAD_BFD_PROFILE_NAMES), BFD_PROFILE),
    ("get_peer_group_af_route_map_import", ("PG", "ipv4-unicast"), "RM", ["R M"], f"route-map import {WORD}"),
    ("get_neighbor_af_prefix_list_export", ("192.0.2.1", "ipv4-unicast"), "PL", ["P L"], f"prefix-list export {WORD}"),
    ("get_neighbor_af_filter_list_import", ("192.0.2.1", "ipv4-unicast"), "AS", ["A S"], f"filter-list import {WORD}"),
    ("get_neighbor_af_unsuppress_map", ("192.0.2.1", "ipv4-unicast"), "RM", ["R M"], f"unsuppress-map {WORD}"),
    ("get_peer_group_af_conditionally_advertise_exist_map", ("PG", "ipv4-unicast"), "RM", ["R M"],
     f"conditionally-advertise exist-map {WORD}"),
    ("get_af_network_route_map", ("ipv4-unicast", "198.51.100.0/24"), "RM", ["R M"], f"network route-map {WORD}"),
    ("get_af_redistribute_route_map", ("ipv4-unicast", "connected"), "RM", ["R M"], f"redistribute route-map {WORD}"),
    ("get_af_import_vrf", ("ipv4-unicast",), "RED", ["R ED", ""], f"import vrf {WORD}"),
    ("get_af_rd_vpn_export", ("ipv4-unicast",), "65010:1", ["65010: 1"], f"rd vpn export {WORD}"),
    ("get_af_route_map_vrf_import", ("ipv4-unicast",), "RM", ["R M"], f"route-map vrf import {WORD}"),
    ("get_listen_range_peer_group", ("198.51.100.0/24",), "PG", ["P G"], f"listen range peer-group {WORD}"),
    ("get_af_route_target_vpn_both", ("ipv4-unicast",), "65010:1 65010:2", ["", "65010:1  65010:2", "65010:1\t2"],
     f"route-target vpn both {WORD}"),
    ("get_srv6_locator", (), "LOC1", ["LOC'1", 'LOC"1'], "srv6 locator must not contain a quote character"),
    # addresses
    ("get_parameters_router_id", (), "192.0.2.1", ["192.0.2.256", "192.0.2.01", "2001:db8::1", "x", ""],
     "parameters router-id must be an IPv4 address"),
    ("get_parameters_cluster_id", (), "192.0.2.1", ["192.0.2", "1"], "parameters cluster-id must be an IPv4 address"),
    ("get_af_nexthop_vpn_export", ("ipv4-unicast",), "192.0.2.7", ["192.0.2.7/32", "fe80::1%eth0", "x"],
     "nexthop vpn export must be an IPv4 or IPv6 address"),
    ("get_af_nexthop_vpn_export", ("ipv6-unicast",), "2001:db8::7", ["2001:db8::/64", "::ffff:192.0.2.1"],
     "nexthop vpn export must be an IPv4 or IPv6 address"),
    ("get_bmp_target_address", ("T1",), "2001:db8::9", ["host.example", "", "::ffff:192.0.2.1"],
     "bmp target address must be an IPv4 or IPv6 address"),
    ("get_neighbor_update_source", ("192.0.2.1",), "203.0.113.77", ["dum 0", "", "dum'0"],
     "update-source must be an IP address or an interface name"),
    ("get_peer_group_update_source", ("PG",), "dum0", ["dum,0"], "update-source must be an IP address or an interface name"),
    # secrets and text
    ("get_neighbor_password", ("192.0.2.1",), "s3 cret", ["", "a\nb", "a\x00b"],
     "password must not be empty or contain control characters"),
    ("get_peer_group_password", ("PG",), "s3cret", ["it's"], "password must not contain a quote character"),
    ("get_neighbor_description", ("192.0.2.1",), "uplink to AS65010", ["a\nb", "x" * 256],
     "description must be one line of at most 255 bytes"),
]


@pytest.mark.parametrize(
    "method, args, good, bad, message", CHECKED_VALUES, ids=[f"{row[0]}-{i}" for i, row in enumerate(CHECKED_VALUES)],
)
def test_client_values_are_checked_before_they_reach_a_path(method, args, good, bad, message):
    for version in ("1.4", "1.5"):
        mapper = get_bgp_mapper(version)
        assert getattr(mapper, method)(*args, good)[-1] == good
        for value in bad:
            with pytest.raises(ValueError) as error:
                getattr(mapper, method)(*args, value)
            assert str(error.value) == message, value


def test_tag_names_are_checked_on_every_path():
    mapper = get_bgp_mapper("1.5")
    for call, message in [
        (lambda: mapper.get_neighbor_shutdown("192.0.2.1 x"), f"neighbor {WORD}"),
        (lambda: mapper.get_neighbor_af_weight("a b", "ipv4-unicast", "5"), f"neighbor {WORD}"),
        (lambda: mapper.get_neighbor(""), f"neighbor {WORD}"),
        (lambda: mapper.get_peer_group_passive("P G"), f"peer-group {WORD}"),
        (lambda: mapper.get_peer_group_af_as_override("P'G", "ipv4-unicast"), "peer-group must not contain a quote character"),
        (lambda: mapper.get_bmp_target_mirror("T 1"), f"bmp target {WORD}"),
        (lambda: BgpBatchBuilder("1.5").set_bmp_target_source_interface("T1", "dum 0"),
         "bmp target source-interface must be an interface name"),
        (lambda: mapper.get_interface_mpls_forwarding("dum 91"), "interface must be an interface name"),
        (lambda: mapper.get_interface_delete("dum'91"), "interface must be an interface name"),
        (lambda: mapper.get_interface_mpls_delete(""), "interface must be an interface name"),
        (lambda: mapper.get_af_delete("ipv4-anycast"), "address-family ipv4-anycast is not supported on this device"),
        (lambda: mapper.get_neighbor_af("192.0.2.1", "x y"), "neighbor address-family x y is not supported on this device"),
        (lambda: mapper.get_peer_group_af("PG", "ipv4-multicast"),
         "peer-group address-family ipv4-multicast is not supported on this device"),
    ]:
        with pytest.raises(ValueError) as error:
            call()
        assert str(error.value) == message
    assert mapper.get_interface_mpls_forwarding("eth0.100")[-3:] == ["eth0.100", "mpls", "forwarding"]
    assert mapper.get_neighbor_shutdown("fe80::1")[-2:] == ["fe80::1", "shutdown"]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_prefix_tags_follow_the_family_on_sets_and_stay_a_word_on_deletes(version):
    mapper = get_bgp_mapper(version)
    v4 = "must be an IPv4 prefix with no host bits set"
    v6 = "must be an IPv6 prefix with no host bits set"
    for call, message in [
        (lambda: mapper.get_af_network("ipv4-unicast", "198.51.100.1/24"), f"network {v4}"),
        (lambda: mapper.get_af_network("ipv4-unicast", "198.51.100.0"), f"network {v4}"),
        (lambda: mapper.get_af_network("ipv4-unicast", "2001:db8::/32"), f"network {v4}"),
        (lambda: mapper.get_af_network_path_limit("ipv6-unicast", "10.0.0.0/8", "5"), f"network {v6}"),
        (lambda: mapper.get_af_network_rd("ipv4-vpn", "10.0.0.0/08", "1:1"), f"network {v4}"),
        (lambda: mapper.get_af_aggregate_address_summary_only("ipv6-unicast", "2001:db8::1/32"), f"aggregate-address {v6}"),
        (lambda: mapper.get_af_distance_prefix("ipv4-unicast", "x", "100"), f"distance prefix {v4}"),
        (lambda: mapper.get_parameters_distance_prefix("2001:db8::/32", "100"), f"parameters distance prefix {v4}"),
        (lambda: mapper.get_listen_range("198.51.100.7/24"), f"listen range {v4}"),
        (lambda: mapper.get_listen_range_peer_group("2001:db8::1/32", "PG"), f"listen range {v6}"),
        (lambda: mapper.get_af_network_delete("ipv4-unicast", "a b"), f"network {WORD}"),
        (lambda: mapper.get_listen_range_delete(""), f"listen range {WORD}"),
    ]:
        with pytest.raises(ValueError) as error:
            call()
        assert str(error.value) == message
    assert mapper.get_listen_range("2001:db8::/32")[-1] == "2001:db8::/32"
    assert mapper.get_af_network("ipv6-multicast", "2001:db8::/32")[-1] == "2001:db8::/32"
    # A delete names what is stored, whatever its spelling.
    assert mapper.get_af_network_delete("ipv4-unicast", "198.51.100.1/24")[-1] == "198.51.100.1/24"
    assert mapper.get_af_distance_prefix_delete("ipv4-unicast", "10.0.0.0/08")[-1] == "10.0.0.0/08"
    assert mapper.get_parameters_distance_prefix_delete("10.0.0.1/8")[-1] == "10.0.0.1/8"


#: (op, args, path below ``protocols bgp``)
CONTAINER_DELETES = [
    ("delete_parameters_bestpath_as_path", (), "parameters bestpath as-path"),
    ("delete_parameters_bestpath_peer_type", (), "parameters bestpath peer-type"),
    ("delete_af_redistribute_all", ("ipv4-unicast",), "address-family ipv4-unicast redistribute"),
    ("delete_af_redistribute_all", ("ipv6-unicast",), "address-family ipv6-unicast redistribute"),
    ("delete_sid_vpn", (), "sid vpn"),
    ("delete_sid_vpn_per_vrf", (), "sid vpn per-vrf"),
    ("delete_neighbor_af_capability_orf_prefix_list", ("192.0.2.1", "ipv4-unicast"),
     "neighbor 192.0.2.1 address-family ipv4-unicast capability orf prefix-list"),
    ("delete_peer_group_af_capability_orf_prefix_list", ("PG", "ipv6-unicast"),
     "peer-group PG address-family ipv6-unicast capability orf prefix-list"),
    ("delete_timers", (), "timers"),
    ("delete_parameters", (), "parameters"),
    ("delete_parameters_default", (), "parameters default"),
    ("delete_parameters_confederation", (), "parameters confederation"),
    ("delete_parameters_distance", (), "parameters distance"),
    ("delete_srv6", (), "srv6"),
    ("delete_bmp", (), "bmp"),
    ("delete_address_family", (), "address-family"),
    ("delete_af", ("ipv6-unicast",), "address-family ipv6-unicast"),
    ("delete_af_export", ("ipv4-unicast",), "address-family ipv4-unicast export"),
    ("delete_af_rd", ("ipv4-unicast",), "address-family ipv4-unicast rd"),
    ("delete_af_rd_vpn", ("ipv4-unicast",), "address-family ipv4-unicast rd vpn"),
    ("delete_af_nexthop", ("ipv6-unicast",), "address-family ipv6-unicast nexthop"),
    ("delete_af_nexthop_vpn", ("ipv6-unicast",), "address-family ipv6-unicast nexthop vpn"),
    ("delete_af_route_map", ("ipv4-unicast",), "address-family ipv4-unicast route-map"),
    ("delete_af_route_map_vpn", ("ipv6-unicast",), "address-family ipv6-unicast route-map vpn"),
    ("delete_af_route_map_vrf", ("ipv4-unicast",), "address-family ipv4-unicast route-map vrf"),
    ("delete_af_route_target", ("ipv4-unicast",), "address-family ipv4-unicast route-target"),
    ("delete_af_label", ("ipv4-unicast",), "address-family ipv4-unicast label"),
    ("delete_af_sid", ("ipv4-unicast",), "address-family ipv4-unicast sid"),
    ("delete_af_sid_vpn", ("ipv4-unicast",), "address-family ipv4-unicast sid vpn"),
    ("delete_neighbor_capability", ("192.0.2.1",), "neighbor 192.0.2.1 capability"),
    ("delete_peer_group_capability", ("PG",), "peer-group PG capability"),
    ("delete_neighbor_address_family", ("192.0.2.1",), "neighbor 192.0.2.1 address-family"),
    ("delete_peer_group_address_family", ("PG",), "peer-group PG address-family"),
    ("delete_neighbor_af_soft_reconfiguration", ("192.0.2.1", "ipv4-unicast"),
     "neighbor 192.0.2.1 address-family ipv4-unicast soft-reconfiguration"),
    ("delete_peer_group_af_soft_reconfiguration", ("PG", "l2vpn-evpn"),
     "peer-group PG address-family l2vpn-evpn soft-reconfiguration"),
    ("delete_neighbor_af_nexthop_local", ("192.0.2.1", "ipv6-unicast"),
     "neighbor 192.0.2.1 address-family ipv6-unicast nexthop-local"),
    ("delete_peer_group_af_nexthop_local", ("PG", "ipv6-vpn"), "peer-group PG address-family ipv6-vpn nexthop-local"),
    ("delete_neighbor_af_capability", ("192.0.2.1", "ipv4-unicast"),
     "neighbor 192.0.2.1 address-family ipv4-unicast capability"),
    ("delete_peer_group_af_capability", ("PG", "ipv6-unicast"), "peer-group PG address-family ipv6-unicast capability"),
    ("delete_bmp_target_monitor_afi", ("T1", "ipv4-unicast"), "bmp target T1 monitor ipv4-unicast"),
    ("delete_bmp_target_monitor_all", ("T1",), "bmp target T1 monitor"),
    ("delete_interface_mpls", ("dum91",), "interface dum91 mpls"),
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize(
    "name, args, path", CONTAINER_DELETES, ids=[f"{row[0]}-{i}" for i, row in enumerate(CONTAINER_DELETES)],
)
def test_container_deletes_build_the_plain_node(version, name, args, path):
    operations = getattr(BgpBatchBuilder(version), name)(*args).get_operations()
    assert operations == [{"op": "delete", "path": ["protocols", "bgp"] + path.split(" ")}]
    doc = getattr(BgpBatchBuilder, name).__doc__
    assert doc and "\n" not in doc.strip()
    vrf = VrfBatchBuilder(version)
    suffix = name[len("delete_"):]
    method = getattr(vrf, f"delete_vrf_bgp_{suffix}")
    method("RED", ",".join(args)) if args else method("RED")
    assert vrf.get_operations() == [
        {"op": "delete", "path": ["vrf", "name", "RED", "protocols", "bgp"] + path.split(" ")},
    ]


def test_update_delay_delete_is_a_1_5_node():
    assert BgpBatchBuilder("1.5").delete_parameters_update_delay().get_operations() == [
        {"op": "delete", "path": ["protocols", "bgp", "parameters", "update-delay"]},
    ]
    with pytest.raises(ValueError, match="^update-delay is not supported on this device$"):
        BgpBatchBuilder("1.4").delete_parameters_update_delay()
    assert not hasattr(get_bgp_mapper("1.4"), "get_parameters_update_delay_delete")


@pytest.mark.parametrize("name, args, message", [
    ("delete_af_rd", ("ipv4-multicast",), "address-family ipv4-multicast rd is not supported on this device"),
    ("delete_af_sid", ("ipv4-vpn",), "address-family ipv4-vpn sid is not supported on this device"),
    ("delete_af_label", ("l2vpn-evpn",), "address-family l2vpn-evpn label is not supported on this device"),
    ("delete_af_export", ("ipv4-flowspec",), "address-family ipv4-flowspec export is not supported on this device"),
    ("delete_af_route_target", ("ipv6-multicast",),
     "address-family ipv6-multicast route-target is not supported on this device"),
    ("delete_af_route_map_vrf", ("ipv6-unicast",),
     "address-family ipv6-unicast route-map vrf is not supported on this device"),
    ("delete_af_route_map", ("ipv4-vpn",), "address-family ipv4-vpn route-map is not supported on this device"),
    ("delete_af_redistribute_all", ("ipv4-multicast",),
     "redistribute address-family ipv4-multicast is not supported on this device"),
    ("delete_af_redistribute_all", ("l2vpn-evpn",),
     "redistribute address-family l2vpn-evpn is not supported on this device"),
    ("delete_af_redistribute_all", ("ipv4-anycast",),
     "redistribute address-family ipv4-anycast is not supported on this device"),
    ("delete_neighbor_af_capability_orf_prefix_list", ("192.0.2.1", "ipv4-vpn"),
     "neighbor address-family ipv4-vpn capability is not supported on this device"),
    ("delete_peer_group_af_capability_orf_prefix_list", ("PG", "ipv4-multicast"),
     "peer-group address-family ipv4-multicast capability is not supported on this device"),
    ("delete_neighbor_af_nexthop_local", ("192.0.2.1", "ipv4-unicast"),
     "neighbor address-family ipv4-unicast nexthop-local is not supported on this device"),
    ("delete_peer_group_af_capability", ("PG", "ipv4-vpn"),
     "peer-group address-family ipv4-vpn capability is not supported on this device"),
    ("delete_neighbor_af_soft_reconfiguration", ("192.0.2.1", "link-state"),
     "neighbor address-family link-state soft-reconfiguration is not supported on this device"),
    ("delete_bmp_target_monitor_afi", ("T1", "ipv4-multicast"),
     "BMP monitor address-family ipv4-multicast is not supported on this device"),
])
def test_container_deletes_follow_the_gates_of_their_leaves(name, args, message):
    for version in ("1.4", "1.5"):
        with pytest.raises(ValueError) as error:
            getattr(BgpBatchBuilder(version), name)(*args)
        assert str(error.value) == message


def test_path_attribute_capability_no_longer_names_discard():
    feature = BgpBatchBuilder("1.5").get_capabilities()["features"]["path_attribute"]
    assert feature == {"supported": True, "description": "Path attribute filtering (treat-as-withdraw)"}


# ---------------------------------------------------------------------------
# Pick lists: SRv6 locators and the router's own addresses
# ---------------------------------------------------------------------------

def _pick_tree():
    return {
        "protocols": {
            "bgp": {"system-as": "65010", "srv6": {"locator": "GONE"}},
            "segment-routing": {"srv6": {"locator": {"LOC2": {"prefix": "2001:db8:2::/48"}, "LOC1": {}}}},
        },
        "interfaces": {
            "ethernet": {
                "eth0": {
                    "address": ["192.0.2.1/24", "2001:db8::1/64", "dhcp"],
                    "vif": {"10": {"address": "198.51.100.1/24"}},
                    "vif-s": {"100": {"address": "203.0.113.1/24", "vif-c": {"7": {"address": ["2001:db8:7::1/64"]}}}},
                },
                "eth1": {"address": "dhcpv6"},
                "eth2": {},
            },
            "loopback": {"lo": {"address": ["192.0.2.255/32", "192.0.2.1/24"]}},
            "dummy": {"dum0": {"address": "10.0.0.1/32"}, "dum1": None},
            "wireguard": {"wg0": {"address": ["fe80::1/64", "not-an-address/24", "192.0.2.300/24"]}},
        },
    }


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_config_serves_the_locator_and_local_address_pick_lists(version):
    model = BgpConfig(**get_bgp_mapper(version).parse_config(_pick_tree()))
    # The configured locators, sorted; a stored value outside the list is still returned.
    assert model.srv6_locator_names == ["LOC1", "LOC2"]
    assert model.srv6_locator == "GONE"
    # Static addresses of every interface and VLAN, no prefix length, IPv4 first, no duplicates.
    assert model.local_addresses == [
        "10.0.0.1", "192.0.2.1", "192.0.2.255", "198.51.100.1", "203.0.113.1",
        "2001:db8::1", "2001:db8:7::1", "fe80::1",
    ]


@pytest.mark.parametrize("tree", [
    {}, {"protocols": {"bgp": {}}}, {"protocols": {"segment-routing": {}}, "interfaces": {}},
    {"protocols": {"segment-routing": {"srv6": {"locator": None}}}, "interfaces": {"ethernet": None}},
    {"protocols": {"bgp": None}, "interfaces": None},
])
def test_pick_lists_are_empty_without_their_trees(tree):
    model = BgpConfig(**get_bgp_mapper("1.5").parse_config(tree))
    assert model.srv6_locator_names == []
    assert model.local_addresses == []


def test_isis_and_bgp_read_the_locator_names_through_one_function():
    import vyos_mappers.bgp.config_parse as bgp_parse
    import vyos_mappers.isis.config_parse as isis_parse
    from vyos_mappers.isis.isis_versions import get_isis_mapper
    from vyos_mappers.segment_routing_names import srv6_locator_names

    assert bgp_parse.srv6_locator_names is srv6_locator_names
    assert isis_parse.srv6_locator_names is srv6_locator_names
    tree = _pick_tree()
    assert get_isis_mapper("1.5").parse_config(tree)["srv6_locator_names"] == ["LOC1", "LOC2"]
    assert srv6_locator_names(None) == [] and srv6_locator_names("x") == []
    assert srv6_locator_names({"segment-routing": {"srv6": {"locator": "LOC"}}}) == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_vrf_bgp_serves_the_same_pick_lists(version):
    from typing import cast

    from routers.vrf.vrf import VrfConfig
    from vyos_mappers import CommandMapperRegistry
    from vyos_mappers.vrf.vrf import VrfMapper

    tree = _pick_tree()
    tree["vrf"] = {"name": {"RED": {"table": "100", "protocols": {"bgp": {"system-as": "65020"}}}, "BLUE": {"table": "101"}}}
    parsed = cast(VrfMapper, CommandMapperRegistry.get_mapper("vrf", version)).parse_config(tree)
    instances = {row["name"]: row for row in VrfConfig(**parsed).model_dump()["instances"]}
    expected = BgpConfig(**get_bgp_mapper(version).parse_config(tree))
    for name in ("RED", "BLUE"):
        config = instances[name]["bgp"]["config"]
        assert config["srv6_locator_names"] == expected.srv6_locator_names == ["LOC1", "LOC2"]
        assert config["local_addresses"] == expected.local_addresses
    assert instances["RED"]["bgp"]["config"]["system_as"] == "65020"
    assert instances["BLUE"]["bgp"]["configured"] is False


def test_bestpath_nodes_are_deleted_apart_from_their_parent():
    """Lab: the bare as-path / peer-type node fails the commit; its own delete keeps the other bestpath leaves."""
    builder = BgpBatchBuilder("1.4")
    builder.delete_parameters_bestpath_as_path().delete_parameters_bestpath_peer_type()
    builder.delete_parameters_bestpath()
    bestpath = ["protocols", "bgp", "parameters", "bestpath"]
    assert [op["path"] for op in builder.get_operations()] == [
        bestpath + ["as-path"], bestpath + ["peer-type"], bestpath,
    ]


# ---------------------------------------------------------------------------
# Leaf deletes of a network, a redistribute source and an aggregate
# ---------------------------------------------------------------------------

#: (op, args, path below ``protocols bgp address-family``)
ROW_LEAF_DELETES = [
    ("delete_af_network_route_map", ("ipv4-unicast", "198.51.100.0/24"), "ipv4-unicast network 198.51.100.0/24 route-map"),
    ("delete_af_network_route_map", ("ipv6-multicast", "2001:db8::/32"), "ipv6-multicast network 2001:db8::/32 route-map"),
    ("delete_af_redistribute_metric", ("ipv4-unicast", "static"), "ipv4-unicast redistribute static metric"),
    ("delete_af_redistribute_route_map", ("ipv6-unicast", "ospfv3"), "ipv6-unicast redistribute ospfv3 route-map"),
    ("delete_af_redistribute_table_metric", ("ipv4-unicast", "100"), "ipv4-unicast redistribute table 100 metric"),
    ("delete_af_redistribute_table_route_map", ("ipv4-unicast", "010"), "ipv4-unicast redistribute table 010 route-map"),
    ("delete_af_aggregate_address_as_set", ("ipv4-unicast", "10.0.0.0/8"), "ipv4-unicast aggregate-address 10.0.0.0/8 as-set"),
    ("delete_af_aggregate_address_summary_only", ("ipv6-unicast", "2001:db8::/32"),
     "ipv6-unicast aggregate-address 2001:db8::/32 summary-only"),
    ("delete_af_aggregate_address_route_map", ("ipv4-multicast", "10.0.0.1/8"),
     "ipv4-multicast aggregate-address 10.0.0.1/8 route-map"),
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("name, args, path", ROW_LEAF_DELETES, ids=[f"{row[0]}-{i}" for i, row in enumerate(ROW_LEAF_DELETES)])
def test_row_leaf_deletes_keep_the_row(version, name, args, path):
    """The delete stops at the leaf, takes no value, and names the tag as it is stored."""
    expected = ["protocols", "bgp", "address-family"] + path.split(" ")
    assert getattr(BgpBatchBuilder(version), name)(*args).get_operations() == [{"op": "delete", "path": expected}]
    doc = getattr(BgpBatchBuilder, name).__doc__
    assert doc and "\n" not in doc.strip()
    vrf = VrfBatchBuilder(version)
    getattr(vrf, f"delete_vrf_bgp_{name[len('delete_'):]}")("RED", ",".join(args))
    assert vrf.get_operations() == [{"op": "delete", "path": ["vrf", "name", "RED"] + expected}]


@pytest.mark.parametrize("name, args, message", [
    ("delete_af_network_route_map", ("ipv4-vpn", "198.51.100.0/24"),
     "address-family ipv4-vpn network route-map is not supported on this device"),
    ("delete_af_network_route_map", ("ipv4-unicast", "a b"),
     "network must not be empty or contain whitespace or control characters"),
    ("delete_af_redistribute_metric", ("ipv4-unicast", "ospfv3"), "redistribute ospfv3 is not supported on this device"),
    ("delete_af_redistribute_route_map", ("ipv4-multicast", "connected"),
     "redistribute connected is not supported on this device"),
    ("delete_af_redistribute_table_metric", ("ipv4-multicast", "10"),
     "redistribute table address-family ipv4-multicast is not supported on this device"),
    ("delete_af_redistribute_table_route_map", ("ipv4-unicast", "201"),
     "redistribute table must be a number from 1 to 200"),
    ("delete_af_aggregate_address_as_set", ("ipv4-vpn", "10.0.0.0/8"),
     "address-family ipv4-vpn aggregate-address is not supported on this device"),
    ("delete_af_aggregate_address_route_map", ("ipv4-unicast", ""),
     "aggregate-address must not be empty or contain whitespace or control characters"),
])
def test_row_leaf_deletes_are_gated_like_their_sets(name, args, message):
    for version in ("1.4", "1.5"):
        with pytest.raises(ValueError) as error:
            getattr(BgpBatchBuilder(version), name)(*args)
        assert str(error.value) == message


def test_redistribute_table_leaf_deletes_follow_the_version_table_families():
    BgpBatchBuilder("1.5").delete_af_redistribute_table_metric("ipv6-unicast", "10")
    with pytest.raises(ValueError, match="^redistribute table address-family ipv6-unicast is not supported on this device$"):
        BgpBatchBuilder("1.4").delete_af_redistribute_table_metric("ipv6-unicast", "10")


def test_a_vpn_network_has_no_rd_or_label_leaf_delete():
    """Lab: the two leaves are required together and neither delete can commit."""
    assert not hasattr(BgpBatchBuilder, "delete_af_network_rd")
    assert not hasattr(BgpBatchBuilder, "delete_af_network_label")
