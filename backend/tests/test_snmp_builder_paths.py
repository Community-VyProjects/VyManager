"""Golden (method, args, expected_path) cases for SNMPBatchBuilder.

service snmp is the same on VyOS 1.4 (100.64.64.4) and 1.5 (100.64.64.5);
every row runs on both. The sets and value-leaf deletes were committed on
both labs.
"""

import inspect

import pytest

from vyos_builders.snmp.snmp_batch_builder import SNMPBatchBuilder

S = ["service", "snmp"]
LA = S + ["listen-address", "192.0.2.1"]
CO = S + ["community", "T-c"]
EXT = S + ["script-extensions", "extension-name", "t1"]
TT = S + ["trap-target", "192.0.2.5"]
V3 = S + ["v3"]
G = V3 + ["group", "Tg"]
U = V3 + ["user", "Tu"]
VW = V3 + ["view", "Tv", "oid", "1.3.6"]
VT = V3 + ["trap-target", "192.0.2.9"]

CASES = [
    ("delete_snmp", (), "delete", S),
    ("set_contact", ("noc",), "set", S + ["contact", "noc"]),
    ("delete_contact", (), "delete", S + ["contact"]),
    ("set_description", ("core",), "set", S + ["description", "core"]),
    ("delete_description", (), "delete", S + ["description"]),
    ("set_location", ("rack1",), "set", S + ["location", "rack1"]),
    ("delete_location", (), "delete", S + ["location"]),
    ("set_protocol", ("tcp",), "set", S + ["protocol", "tcp"]),
    ("delete_protocol", (), "delete", S + ["protocol"]),
    ("set_trap_source", ("192.0.2.1",), "set", S + ["trap-source", "192.0.2.1"]),
    ("delete_trap_source", (), "delete", S + ["trap-source"]),
    ("set_vrf", ("MGMT",), "set", S + ["vrf", "MGMT"]),
    ("delete_vrf", (), "delete", S + ["vrf"]),
    ("set_smux_peer", ("1.3.6.1",), "set", S + ["smux-peer", "1.3.6.1"]),
    ("delete_smux_peer", ("1.3.6.1",), "delete", S + ["smux-peer", "1.3.6.1"]),
    ("delete_all_smux_peers", (), "delete", S + ["smux-peer"]),
    ("set_oid_enable", ("ip-forward",), "set", S + ["oid-enable", "ip-forward"]),
    ("delete_oid_enable", ("ip-forward",), "delete", S + ["oid-enable", "ip-forward"]),
    ("delete_all_oid_enable", (), "delete", S + ["oid-enable"]),
    ("set_listen_address", ("192.0.2.1",), "set", LA),
    ("delete_listen_address", ("192.0.2.1",), "delete", LA),
    ("set_listen_address_port", ("192.0.2.1", "1161"), "set", LA + ["port", "1161"]),
    ("delete_listen_address_port", ("192.0.2.1",), "delete", LA + ["port"]),
    ("set_community", ("T-c",), "set", CO),
    ("delete_community", ("T-c",), "delete", CO),
    ("set_community_authorization", ("T-c", "rw"), "set", CO + ["authorization", "rw"]),
    ("delete_community_authorization", ("T-c",), "delete", CO + ["authorization"]),
    ("set_community_client", ("T-c", "192.0.2.5"), "set", CO + ["client", "192.0.2.5"]),
    ("delete_community_client", ("T-c", "192.0.2.5"), "delete", CO + ["client", "192.0.2.5"]),
    ("delete_all_community_clients", ("T-c",), "delete", CO + ["client"]),
    ("set_community_network", ("T-c", "192.0.2.0/24"), "set", CO + ["network", "192.0.2.0/24"]),
    ("delete_community_network", ("T-c", "192.0.2.0/24"), "delete", CO + ["network", "192.0.2.0/24"]),
    ("delete_all_community_networks", ("T-c",), "delete", CO + ["network"]),
    ("delete_mib", (), "delete", S + ["mib"]),
    ("set_mib_interface", ("eth",), "set", S + ["mib", "interface", "eth"]),
    ("delete_mib_interface", ("eth",), "delete", S + ["mib", "interface", "eth"]),
    ("delete_all_mib_interfaces", (), "delete", S + ["mib", "interface"]),
    ("set_mib_interface_max", ("5",), "set", S + ["mib", "interface-max", "5"]),
    ("delete_mib_interface_max", (), "delete", S + ["mib", "interface-max"]),
    ("delete_script_extensions", (), "delete", S + ["script-extensions"]),
    ("set_script_extension", ("t1",), "set", EXT),
    ("delete_script_extension", ("t1",), "delete", EXT),
    ("set_script_extension_script", ("t1", "disk.sh"), "set", EXT + ["script", "disk.sh"]),
    ("delete_script_extension_script", ("t1",), "delete", EXT + ["script"]),
    ("set_trap_target", ("192.0.2.5",), "set", TT),
    ("delete_trap_target", ("192.0.2.5",), "delete", TT),
    ("set_trap_target_community", ("192.0.2.5", "T-c1"), "set", TT + ["community", "T-c1"]),
    ("delete_trap_target_community", ("192.0.2.5",), "delete", TT + ["community"]),
    ("set_trap_target_port", ("192.0.2.5", "1162"), "set", TT + ["port", "1162"]),
    ("delete_trap_target_port", ("192.0.2.5",), "delete", TT + ["port"]),
    ("delete_v3", (), "delete", V3),
    ("set_v3_engineid", ("0123456789ab",), "set", V3 + ["engineid", "0123456789ab"]),
    ("delete_v3_engineid", (), "delete", V3 + ["engineid"]),
    ("set_v3_group", ("Tg",), "set", G),
    ("delete_v3_group", ("Tg",), "delete", G),
    ("set_v3_group_mode", ("Tg", "rw"), "set", G + ["mode", "rw"]),
    ("delete_v3_group_mode", ("Tg",), "delete", G + ["mode"]),
    ("set_v3_group_seclevel", ("Tg", "priv"), "set", G + ["seclevel", "priv"]),
    ("delete_v3_group_seclevel", ("Tg",), "delete", G + ["seclevel"]),
    ("set_v3_group_view", ("Tg", "Tv"), "set", G + ["view", "Tv"]),
    ("delete_v3_group_view", ("Tg",), "delete", G + ["view"]),
    ("set_v3_user", ("Tu",), "set", U),
    ("delete_v3_user", ("Tu",), "delete", U),
    ("set_v3_user_group", ("Tu", "Tg"), "set", U + ["group", "Tg"]),
    ("delete_v3_user_group", ("Tu",), "delete", U + ["group"]),
    ("set_v3_user_mode", ("Tu", "rw"), "set", U + ["mode", "rw"]),
    ("delete_v3_user_mode", ("Tu",), "delete", U + ["mode"]),
    ("set_v3_user_auth_type", ("Tu", "sha"), "set", U + ["auth", "type", "sha"]),
    ("delete_v3_user_auth_type", ("Tu",), "delete", U + ["auth", "type"]),
    ("set_v3_user_auth_plaintext_password", ("Tu", "Secret123"), "set", U + ["auth", "plaintext-password", "Secret123"]),
    ("delete_v3_user_auth_plaintext_password", ("Tu",), "delete", U + ["auth", "plaintext-password"]),
    ("set_v3_user_auth_encrypted_password", ("Tu", "00112233"), "set", U + ["auth", "encrypted-password", "00112233"]),
    ("delete_v3_user_auth_encrypted_password", ("Tu",), "delete", U + ["auth", "encrypted-password"]),
    ("set_v3_user_privacy_type", ("Tu", "aes"), "set", U + ["privacy", "type", "aes"]),
    ("delete_v3_user_privacy_type", ("Tu",), "delete", U + ["privacy", "type"]),
    ("set_v3_user_privacy_plaintext_password", ("Tu", "Secret123"), "set", U + ["privacy", "plaintext-password", "Secret123"]),
    ("delete_v3_user_privacy_plaintext_password", ("Tu",), "delete", U + ["privacy", "plaintext-password"]),
    ("set_v3_user_privacy_encrypted_password", ("Tu", "00112233"), "set", U + ["privacy", "encrypted-password", "00112233"]),
    ("delete_v3_user_privacy_encrypted_password", ("Tu",), "delete", U + ["privacy", "encrypted-password"]),
    ("set_v3_view", ("Tv",), "set", V3 + ["view", "Tv"]),
    ("delete_v3_view", ("Tv",), "delete", V3 + ["view", "Tv"]),
    ("set_v3_view_oid", ("Tv", "1.3.6"), "set", VW),
    ("delete_v3_view_oid", ("Tv", "1.3.6"), "delete", VW),
    ("set_v3_view_oid_mask", ("Tv", "1.3.6", "ff.ff"), "set", VW + ["mask", "ff.ff"]),
    ("delete_v3_view_oid_mask", ("Tv", "1.3.6"), "delete", VW + ["mask"]),
    ("set_v3_view_oid_exclude", ("Tv", "1.3.6", "1.3.6.1"), "set", VW + ["exclude", "1.3.6.1"]),
    ("delete_v3_view_oid_exclude", ("Tv", "1.3.6", "1.3.6.1"), "delete", VW + ["exclude", "1.3.6.1"]),
    ("delete_all_v3_view_oid_excludes", ("Tv", "1.3.6"), "delete", VW + ["exclude"]),
    ("set_v3_trap_target", ("192.0.2.9",), "set", VT),
    ("delete_v3_trap_target", ("192.0.2.9",), "delete", VT),
    ("set_v3_trap_target_port", ("192.0.2.9", "1162"), "set", VT + ["port", "1162"]),
    ("delete_v3_trap_target_port", ("192.0.2.9",), "delete", VT + ["port"]),
    ("set_v3_trap_target_protocol", ("192.0.2.9", "tcp"), "set", VT + ["protocol", "tcp"]),
    ("delete_v3_trap_target_protocol", ("192.0.2.9",), "delete", VT + ["protocol"]),
    ("set_v3_trap_target_type", ("192.0.2.9", "trap"), "set", VT + ["type", "trap"]),
    ("delete_v3_trap_target_type", ("192.0.2.9",), "delete", VT + ["type"]),
    ("set_v3_trap_target_user", ("192.0.2.9", "Tu"), "set", VT + ["user", "Tu"]),
    ("delete_v3_trap_target_user", ("192.0.2.9",), "delete", VT + ["user"]),
    ("set_v3_trap_target_auth_type", ("192.0.2.9", "sha"), "set", VT + ["auth", "type", "sha"]),
    ("delete_v3_trap_target_auth_type", ("192.0.2.9",), "delete", VT + ["auth", "type"]),
    ("set_v3_trap_target_auth_plaintext_password", ("192.0.2.9", "Secret123"), "set", VT + ["auth", "plaintext-password", "Secret123"]),
    ("delete_v3_trap_target_auth_plaintext_password", ("192.0.2.9",), "delete", VT + ["auth", "plaintext-password"]),
    ("set_v3_trap_target_auth_encrypted_password", ("192.0.2.9", "00112233"), "set", VT + ["auth", "encrypted-password", "00112233"]),
    ("delete_v3_trap_target_auth_encrypted_password", ("192.0.2.9",), "delete", VT + ["auth", "encrypted-password"]),
    ("set_v3_trap_target_privacy_type", ("192.0.2.9", "aes"), "set", VT + ["privacy", "type", "aes"]),
    ("delete_v3_trap_target_privacy_type", ("192.0.2.9",), "delete", VT + ["privacy", "type"]),
    ("set_v3_trap_target_privacy_plaintext_password", ("192.0.2.9", "Secret123"), "set", VT + ["privacy", "plaintext-password", "Secret123"]),
    ("delete_v3_trap_target_privacy_plaintext_password", ("192.0.2.9",), "delete", VT + ["privacy", "plaintext-password"]),
    ("set_v3_trap_target_privacy_encrypted_password", ("192.0.2.9", "00112233"), "set", VT + ["privacy", "encrypted-password", "00112233"]),
    ("delete_v3_trap_target_privacy_encrypted_password", ("192.0.2.9",), "delete", VT + ["privacy", "encrypted-password"]),
]


@pytest.mark.parametrize("method, args, op, expected_path", CASES, ids=[case[0] for case in CASES])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_builder_paths(method, args, op, expected_path, version):
    builder = SNMPBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


def test_every_builder_op_has_a_case():
    ops = {
        name
        for name, _ in inspect.getmembers(SNMPBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in CASES}
    assert len(CASES) == len({case[0] for case in CASES})


@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_capabilities_have_no_version_info(version):
    caps = SNMPBatchBuilder(version=version).get_capabilities()
    assert "version_info" not in caps
    assert all(flag["supported"] is True for flag in caps["features"].values())


def test_capability_values_and_ranges_match_the_lab():
    caps = SNMPBatchBuilder(version="1.4").get_capabilities()
    assert caps["ranges"] == {
        "listen_port": {"min": 1, "max": 65535},
        "trap_port": {"min": 1, "max": 65535},
        "v3_trap_port": {"min": 1, "max": 65535},
        "mib_interface_max": {"min": 1, "max": 4294967295},
    }
    features = caps["features"]
    assert features["protocol"]["values"] == ["udp", "tcp"]
    assert features["protocol"]["default"] == "udp"
    assert features["oid_enable"]["values"][0] == "ip-forward"
    assert features["community"]["authorization_values"] == ["ro", "rw"]
    assert features["community"]["name_max_length"] == 100
    assert features["mib"]["interface_prefixes"][:2] == ["br", "bond"]
    assert features["snmp"]["text_max_length"] == 255
    v3 = features["v3"]
    assert v3["auth_types"] == ["md5", "sha"]
    assert v3["default_auth_type"] == "md5"
    assert v3["privacy_types"] == ["des", "aes"]
    assert v3["default_privacy_type"] == "des"
    assert v3["mode_values"] == ["ro", "rw"]
    assert v3["default_mode"] == "ro"
    assert v3["seclevel_values"] == ["noauth", "auth", "priv"]
    assert v3["default_seclevel"] == "auth"
    assert v3["trap_type_values"] == ["inform", "trap"]
    assert v3["default_trap_type"] == "inform"
    assert v3["trap_protocol_values"] == ["udp", "tcp"]
    assert v3["password_min_length"] == 8


REFUSED_NAMES = [
    (S + ["community"], "community name must be", ("", "pub lic", "a.b", "a\n", "a" * 101)),
    (S + ["script-extensions", "extension-name"], "extension name may only", ("", "Disk", "a/b", "a\n")),
    (V3 + ["group"], "v3 group name must not", ("", "a,b")),
    (V3 + ["user"], "v3 user name must not", ("", "T-u", "a(b", "a)b", "a|b", "a,b")),
    (V3 + ["view"], "v3 view name must not", ("", "T-v", "a(b", "a)b", "a|b", "a,b")),
]


@pytest.mark.parametrize("node, refusal, names", REFUSED_NAMES, ids=[row[0][-1] for row in REFUSED_NAMES])
def test_every_op_refuses_a_name_outside_its_tag_regex(node, refusal, names):
    ops = [(method, args) for method, args, _op, path in CASES if path[: len(node)] == node and len(path) > len(node)]
    assert ops
    for method, args in ops:
        for name in names:
            builder = SNMPBatchBuilder(version="1.4")
            with pytest.raises(ValueError, match=refusal):
                getattr(builder, method)(name, *args[1:])
            assert builder.get_operations() == []
