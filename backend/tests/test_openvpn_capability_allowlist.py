"""OpenVPN version-only leaves: capabilities and builder ops read the mapper allowlist.

``encryption ncp-ciphers`` has a node.def only on 1.4; ``encryption
data-ciphers``, ``encryption data-ciphers-fallback``, ``ipv6 address
interface-identifier`` and ``ip-version`` only on 1.5 (lab trees of VyOS 1.4.3
and ``2026.09.23-0027-rolling``). Their path methods live on the version
subclasses; the shared class does not carry them.
"""

import pytest

from vyos_builders.interfaces.openvpn import OpenvpnInterfaceBuilderMixin
from vyos_mappers.interfaces.openvpn import OPENVPN_NAME_PATTERN, OpenvpnInterfaceMapper
from vyos_mappers.interfaces.openvpn_versions import get_openvpn_mapper
from vyos_mappers.interfaces.openvpn_versions.v1_4 import OpenvpnMapper_v1_4
from vyos_mappers.interfaces.openvpn_versions.v1_5 import OpenvpnMapper_v1_5

ROLLING = "2026.09.23-0027-rolling"
IFACE = "vtun0"
# node -> capability flag
V14_NODES = {"encryption ncp-ciphers": "encryption_ncp_ciphers"}
V15_NODES = {
    "encryption data-ciphers": "encryption_data_ciphers",
    "encryption data-ciphers-fallback": "encryption_data_ciphers_fallback",
    "ipv6 address interface-identifier": "ipv6_address_interface_identifier",
    "ip-version": "ip_version",
}
NODES = {**V14_NODES, **V15_NODES}
# node -> (builder op, args) for every op under it
OPS = {
    "encryption ncp-ciphers": [
        ("set_encryption_ncp_cipher", (IFACE, "aes256gcm")),
        ("delete_encryption_ncp_cipher", (IFACE, "aes256gcm")),
        ("delete_encryption_ncp_ciphers", (IFACE,)),
    ],
    "encryption data-ciphers": [
        ("set_encryption_data_cipher", (IFACE, "aes256gcm")),
        ("delete_encryption_data_cipher", (IFACE, "aes256gcm")),
        ("delete_encryption_data_ciphers", (IFACE,)),
    ],
    "encryption data-ciphers-fallback": [
        ("set_encryption_data_ciphers_fallback", (IFACE, "aes256")),
        ("delete_encryption_data_ciphers_fallback", (IFACE,)),
    ],
    "ipv6 address interface-identifier": [
        ("set_ipv6_address_interface_identifier", (IFACE, "::1")),
        ("delete_ipv6_address_interface_identifier", (IFACE,)),
    ],
    "ip-version": [("set_ip_version", (IFACE, "ipv6")), ("delete_ip_version", (IFACE,))],
}
OWNER = {node: OpenvpnMapper_v1_4 if node in V14_NODES else OpenvpnMapper_v1_5 for node in NODES}
OTHER = {node: OpenvpnMapper_v1_5 if node in V14_NODES else OpenvpnMapper_v1_4 for node in NODES}
PATH_METHODS = [method for methods in OpenvpnInterfaceMapper._VERSIONED_NODES.values() for method in methods]
SHARED_CIPHERS = ["none", "3des", "aes128", "aes128gcm", "aes192", "aes192gcm", "aes256", "aes256gcm"]


def _version(mapper_cls):
    return "1.4.3" if mapper_cls is OpenvpnMapper_v1_4 else ROLLING


def test_allowlist_names_every_gated_node():
    assert set(OpenvpnInterfaceMapper._VERSIONED_NODES) == set(NODES) == set(OPS)


def test_shared_class_has_no_version_only_path_and_no_stub():
    for method in PATH_METHODS:
        assert method not in vars(OpenvpnInterfaceMapper), method
    assert OpenvpnInterfaceMapper("1.4.3").versioned_interface_nodes() == frozenset()
    assert "__init__" not in vars(OpenvpnInterfaceMapper)
    assert OpenvpnInterfaceMapper.interface_type == "openvpn"
    for removed in (
        "parse_single_interface", "parse_interfaces_of_type",
        "get_ip_adjust_mss_clamp_mss_to_pmtu", "get_ipv6_adjust_mss_clamp_mss_to_pmtu",
    ):
        assert not hasattr(OpenvpnInterfaceMapper, removed), removed


def test_each_version_has_only_its_own_nodes():
    v14, v15 = get_openvpn_mapper("1.4.3"), get_openvpn_mapper(ROLLING)
    assert type(v14) is OpenvpnMapper_v1_4 and type(v15) is OpenvpnMapper_v1_5
    assert v14.versioned_interface_nodes() == frozenset(V14_NODES)
    assert v15.versioned_interface_nodes() == frozenset(V15_NODES)
    for node, methods in OpenvpnInterfaceMapper._VERSIONED_NODES.items():
        for method in methods:
            assert hasattr(v14, method) is (node in V14_NODES), method
            assert hasattr(v15, method) is (node in V15_NODES), method
    assert v14.get_encryption_ncp_cipher(IFACE, "des") == [
        "interfaces", "openvpn", IFACE, "encryption", "ncp-ciphers", "des",
    ]
    assert v15.get_ip_version(IFACE, "dual-stack") == ["interfaces", "openvpn", IFACE, "ip-version", "dual-stack"]


@pytest.mark.parametrize("version, v15", [("1.4", False), ("1.4.3", False), ("1.5", True), (ROLLING, True)])
def test_capability_flags_follow_the_allowlist(version, v15):
    caps = OpenvpnInterfaceBuilderMixin(version=version).get_capabilities()
    features = caps["features"]
    for flag in V14_NODES.values():
        assert features[flag]["supported"] is (not v15), flag
    for flag in V15_NODES.values():
        assert features[flag]["supported"] is v15, flag
    assert features["tls"]["supported"] is True
    assert all(set(feature) == {"supported", "description"} for feature in features.values())
    assert set(caps) == {"version", "features", "values", "defaults", "limits", "ranges"}
    assert "version_info" not in caps
    assert caps["version"] == version


@pytest.mark.parametrize("node", sorted(NODES))
def test_removing_one_path_method_turns_off_only_that_node(monkeypatch, node):
    """A handwritten version check in get_capabilities() or an op would ignore this."""
    owner = OWNER[node]
    monkeypatch.delattr(owner, OpenvpnInterfaceMapper._VERSIONED_NODES[node][-1])
    builder = OpenvpnInterfaceBuilderMixin(version=_version(owner))
    features = builder.get_capabilities()["features"]
    for other, flag in NODES.items():
        assert features[flag]["supported"] is (OWNER[other] is owner and other != node), flag
    for op, args in OPS[node]:
        with pytest.raises(ValueError, match=f"openvpn {node} is not supported on this device"):
            getattr(builder, op)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("node", sorted(NODES))
def test_adding_the_path_methods_turns_the_node_on_for_the_other_version(monkeypatch, node):
    owner, other = OWNER[node], OTHER[node]
    for method in OpenvpnInterfaceMapper._VERSIONED_NODES[node]:
        monkeypatch.setattr(other, method, getattr(owner, method), raising=False)
    builder = OpenvpnInterfaceBuilderMixin(version=_version(other))
    assert builder.get_capabilities()["features"][NODES[node]]["supported"] is True
    for op, args in OPS[node]:
        getattr(builder, op)(*args)
    assert len(builder.get_operations()) == len(OPS[node])


VALUE_METHODS = {
    "device_type": "device_type_values",
    "mode": "mode_values",
    "protocol": "protocol_values",
    "ip_version": "ip_version_values",
    "cipher": "cipher_values",
    "ncp_cipher": "ncp_cipher_values",
    "data_cipher": "data_cipher_values",
    "data_cipher_fallback": "data_cipher_fallback_values",
    "hash": "hash_values",
    "tls_role": "tls_role_values",
    "tls_version_min": "tls_version_min_values",
    "server_topology": "server_topology_values",
    "mfa_totp_challenge": "mfa_totp_challenge_values",
    "source_validation": "source_validation_values",
    "accept_dad": "accept_dad_values",
    "adjust_mss_keywords": "adjust_mss_keywords",
}


@pytest.mark.parametrize("mapper_cls", [OpenvpnMapper_v1_4, OpenvpnMapper_v1_5])
def test_values_ranges_defaults_and_limits_come_from_the_mapper(monkeypatch, mapper_cls):
    for key, method in VALUE_METHODS.items():
        monkeypatch.setattr(mapper_cls, method, lambda self, key=key: [f"x-{key}"], raising=False)
    monkeypatch.setattr(mapper_cls, "default_values", lambda self: {"protocol": "x"})
    monkeypatch.setattr(mapper_cls, "limits", lambda self: {"authentication_password": 7})
    monkeypatch.setattr(mapper_cls, "ranges", lambda self: {"local_port": {"min": 2, "max": 3}})
    caps = OpenvpnInterfaceBuilderMixin(version=_version(mapper_cls)).get_capabilities()
    assert caps["values"] == {key: [f"x-{key}"] for key in VALUE_METHODS}
    assert caps["defaults"] == {"protocol": "x"}
    assert caps["limits"] == {"authentication_password": 7}
    assert caps["ranges"] == {"local_port": {"min": 2, "max": 3}}


def test_lab_value_lists_per_version():
    v14 = OpenvpnInterfaceBuilderMixin("1.4.3").get_capabilities()["values"]
    v15 = OpenvpnInterfaceBuilderMixin(ROLLING).get_capabilities()["values"]
    # `encryption cipher`: 1.4 also takes des and the two blowfish ciphers.
    assert v14["cipher"] == [
        "none", "des", "3des", "bf128", "bf256", "aes128", "aes128gcm", "aes192", "aes192gcm", "aes256", "aes256gcm",
    ]
    assert v15["cipher"] == SHARED_CIPHERS == OpenvpnInterfaceMapper("x").cipher_values()
    assert v14["ncp_cipher"] == ["none", "des", *SHARED_CIPHERS[1:]] and v15["ncp_cipher"] == []
    assert v14["data_cipher"] == [] and v15["data_cipher"] == SHARED_CIPHERS
    assert v14["data_cipher_fallback"] == [] and v15["data_cipher_fallback"] == SHARED_CIPHERS
    assert v14["ip_version"] == [] and v15["ip_version"] == ["auto", "ipv4", "ipv6", "dual-stack"]
    assert v14["server_topology"] == ["net30", "point-to-point", "subnet"]
    assert v15["server_topology"] == ["subnet", "point-to-point", "net30"]
    for key in set(VALUE_METHODS) - {
        "cipher", "ncp_cipher", "data_cipher", "data_cipher_fallback", "ip_version", "server_topology",
    }:
        assert v14[key] == v15[key], key
    assert v15["device_type"] == ["tun", "tap"]
    assert v15["mode"] == ["site-to-site", "client", "server"]
    assert v15["protocol"] == ["udp", "tcp-passive", "tcp-active"]
    assert v15["hash"] == ["md5", "sha1", "sha256", "sha384", "sha512"]
    assert v15["tls_role"] == ["active", "passive"]
    assert v15["tls_version_min"] == ["1.0", "1.1", "1.2", "1.3"]
    assert v15["mfa_totp_challenge"] == ["disable", "enable"]
    assert v15["source_validation"] == ["strict", "loose", "disable"]
    assert v15["accept_dad"] == ["0", "1", "2"]
    assert v15["adjust_mss_keywords"] == ["clamp-mss-to-pmtu"]


def test_lab_defaults_limits_and_ranges_per_version():
    v14 = OpenvpnInterfaceBuilderMixin("1.4.3").get_capabilities()
    v15 = OpenvpnInterfaceBuilderMixin(ROLLING).get_capabilities()
    shared = {
        "device_type": "tun",
        "protocol": "udp",
        "keep_alive_interval": "10",
        "keep_alive_failure_count": "60",
        "server_mfa_totp_challenge": "enable",
        "server_mfa_totp_digits": "6",
        "server_mfa_totp_drift": "0",
        "server_mfa_totp_slop": "180",
        "server_mfa_totp_step": "30",
        "server_push_route_metric": "0",
        "ip_arp_cache_timeout": "30",
        "ipv6_accept_dad": "1",
        "ipv6_base_reachable_time": "30",
        "ipv6_dup_addr_detect_transmits": "1",
    }
    assert v14["defaults"] == {**shared, "server_topology": "net30"}
    assert v15["defaults"] == {**shared, "server_topology": "subnet", "ip_version": "auto"}
    assert v14["limits"] == {"authentication_username": 128, "authentication_password": 128}
    assert v15["limits"] == {"authentication_username": 128, "authentication_password": 512}
    assert v14["ranges"] == v15["ranges"] == {
        "local_port": {"min": 1, "max": 65535},
        "remote_port": {"min": 1, "max": 65535},
        "keep_alive_interval": {"min": 0, "max": 600},
        "keep_alive_failure_count": {"min": 0, "max": 1000},
        "server_max_connections": {"min": 1, "max": 4096},
        "server_mfa_totp_digits": {"min": 1, "max": 65535},
        "server_mfa_totp_drift": {"min": 1, "max": 65535},
        "server_mfa_totp_slop": {"min": 1, "max": 65535},
        "server_mfa_totp_step": {"min": 1, "max": 65535},
        "server_push_route_metric": {"min": 0, "max": 4294967295},
        "adjust_mss": {"min": 536, "max": 65535},
        "arp_cache_timeout": {"min": 1, "max": 86400},
        "base_reachable_time": {"min": 1, "max": 86400},
        "dup_addr_detect_transmits": {"min": 0, "max": 4294967295},
    }


def test_parse_reads_a_version_only_leaf_only_where_the_mapper_has_the_node():
    raw = {"interfaces": {"openvpn": {IFACE: {
        "ip-version": "ipv6",
        "encryption": {
            "cipher": "aes256", "ncp-ciphers": ["aes128", "aes256"], "data-ciphers": "aes256gcm",
            "data-ciphers-fallback": "aes256",
        },
        "ipv6": {"address": {"interface-identifier": "::1"}},
    }}}}
    v14 = get_openvpn_mapper("1.4.3").parse_config(raw)["interfaces"][0]
    v15 = get_openvpn_mapper(ROLLING).parse_config(raw)["interfaces"][0]
    assert v14["encryption"] == {
        "cipher": "aes256", "ncp_ciphers": ["aes128", "aes256"], "data_ciphers": [], "data_ciphers_fallback": None,
    }
    assert v15["encryption"] == {
        "cipher": "aes256", "ncp_ciphers": [], "data_ciphers": ["aes256gcm"], "data_ciphers_fallback": "aes256",
    }
    assert v14["ip_version"] is None and v15["ip_version"] == "ipv6"
    assert v14["ipv6"]["address_interface_identifier"] is None
    assert v15["ipv6"]["address_interface_identifier"] == "::1"


def test_name_pattern_is_the_lab_tag_regex():
    assert OPENVPN_NAME_PATTERN == r"vtun[0-9]+"


def test_client_config_generate_path_is_the_op_mode_path():
    mapper = get_openvpn_mapper(ROLLING)
    assert mapper.client_config_generate_path("vtun0", "T-ca", "T-cli") == [
        "openvpn", "client-config", "interface", "vtun0", "ca", "T-ca", "certificate", "T-cli",
    ]
    assert mapper.client_config_generate_path("vtun0", "T-ca", "T-cli", "T-key") == [
        "openvpn", "client-config", "interface", "vtun0", "ca", "T-ca", "certificate", "T-cli", "key", "T-key",
    ]
