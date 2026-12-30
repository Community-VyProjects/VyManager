"""WireGuard builder: every op's lab path, the 1.5-only allowlist, value checks
and capabilities read from the mapper.

Lab templates (``interfaces wireguard``): VyOS 1.4.3 at 100.64.64.4 and
2026.09 rolling at 100.64.64.5 have the same leaves except ``max-dns-retry``
(u32 1-15) and ``peer <name> host-name``, which exist only on 1.5. 1.4 verify
requires at least one peer; 1.5 commits an interface without one.
"""

import ast
import inspect
from pathlib import Path

import pytest

from tests.value_check_rows import check_padded_leaf_is_refused, number_refusal
from vyos_builders.wireguard import WireGuardBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.wireguard.wireguard import WireGuardMapper
from vyos_mappers.wireguard.wireguard_versions import get_wireguard_mapper
from vyos_mappers.wireguard.wireguard_versions.v1_5 import WireGuardMapperV1_5

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent
ROUTER = BACKEND / "routers" / "wireguard" / "wireguard.py"
FACTORY = BACKEND / "vyos_mappers" / "wireguard" / "wireguard_versions" / "__init__.py"
PEER_MODAL = REPO / "frontend/src/components/vpn/PeerModal.tsx"

WG = ["interfaces", "wireguard", "wg0"]
PEER = WG + ["peer", "phone"]
KEY = "MhOQQw6DYRPAgoQ3m1vCq27EsyXi1/m0W/rfa9jAYEU="

# (op, args, expected op kind, expected path) on both labs.
COMMON_CASES = [
    ("create_interface", (), "set", WG),
    ("delete_interface", (), "delete", WG),
    ("set_interface_address", ("10.0.0.1/24",), "set", WG + ["address", "10.0.0.1/24"]),
    ("delete_interface_address", ("10.0.0.1/24",), "delete", WG + ["address", "10.0.0.1/24"]),
    ("set_interface_description", ("office",), "set", WG + ["description", "office"]),
    ("delete_interface_description", (), "delete", WG + ["description"]),
    ("set_interface_port", ("51820",), "set", WG + ["port", "51820"]),
    ("delete_interface_port", (), "delete", WG + ["port"]),
    ("set_interface_private_key", (KEY,), "set", WG + ["private-key", KEY]),
    ("delete_interface_private_key", (), "delete", WG + ["private-key"]),
    ("set_interface_mtu", ("1420",), "set", WG + ["mtu", "1420"]),
    ("delete_interface_mtu", (), "delete", WG + ["mtu"]),
    ("set_interface_fwmark", ("0",), "set", WG + ["fwmark", "0"]),
    ("delete_interface_fwmark", (), "delete", WG + ["fwmark"]),
    ("set_interface_mss_clamping", ("clamp-mss-to-pmtu",), "set", WG + ["ip", "adjust-mss", "clamp-mss-to-pmtu"]),
    ("delete_interface_mss_clamping", (), "delete", WG + ["ip", "adjust-mss"]),
    ("set_interface_per_client_thread", (), "set", WG + ["per-client-thread"]),
    ("delete_interface_per_client_thread", (), "delete", WG + ["per-client-thread"]),
    ("set_interface_disable", (), "set", WG + ["disable"]),
    ("delete_interface_disable", (), "delete", WG + ["disable"]),
    ("set_interface_vrf", ("TVRF91",), "set", WG + ["vrf", "TVRF91"]),
    ("delete_interface_vrf", (), "delete", WG + ["vrf"]),
    ("set_interface_redirect", ("dum91",), "set", WG + ["redirect", "dum91"]),
    ("delete_interface_redirect", (), "delete", WG + ["redirect"]),
    ("delete_interface_mirror", (), "delete", WG + ["mirror"]),
    ("set_interface_mirror_ingress", ("dum91",), "set", WG + ["mirror", "ingress", "dum91"]),
    ("delete_interface_mirror_ingress", (), "delete", WG + ["mirror", "ingress"]),
    ("set_interface_mirror_egress", ("dum92",), "set", WG + ["mirror", "egress", "dum92"]),
    ("delete_interface_mirror_egress", (), "delete", WG + ["mirror", "egress"]),
    ("set_interface_ip_arp_cache_timeout", ("30",), "set", WG + ["ip", "arp-cache-timeout", "30"]),
    ("delete_interface_ip_arp_cache_timeout", (), "delete", WG + ["ip", "arp-cache-timeout"]),
    ("set_interface_ip_disable_arp_filter", (), "set", WG + ["ip", "disable-arp-filter"]),
    ("delete_interface_ip_disable_arp_filter", (), "delete", WG + ["ip", "disable-arp-filter"]),
    ("set_interface_ip_disable_forwarding", (), "set", WG + ["ip", "disable-forwarding"]),
    ("delete_interface_ip_disable_forwarding", (), "delete", WG + ["ip", "disable-forwarding"]),
    ("set_interface_ip_enable_arp_accept", (), "set", WG + ["ip", "enable-arp-accept"]),
    ("delete_interface_ip_enable_arp_accept", (), "delete", WG + ["ip", "enable-arp-accept"]),
    ("set_interface_ip_enable_arp_announce", (), "set", WG + ["ip", "enable-arp-announce"]),
    ("delete_interface_ip_enable_arp_announce", (), "delete", WG + ["ip", "enable-arp-announce"]),
    ("set_interface_ip_enable_arp_ignore", (), "set", WG + ["ip", "enable-arp-ignore"]),
    ("delete_interface_ip_enable_arp_ignore", (), "delete", WG + ["ip", "enable-arp-ignore"]),
    ("set_interface_ip_enable_directed_broadcast", (), "set", WG + ["ip", "enable-directed-broadcast"]),
    ("delete_interface_ip_enable_directed_broadcast", (), "delete", WG + ["ip", "enable-directed-broadcast"]),
    ("set_interface_ip_enable_proxy_arp", (), "set", WG + ["ip", "enable-proxy-arp"]),
    ("delete_interface_ip_enable_proxy_arp", (), "delete", WG + ["ip", "enable-proxy-arp"]),
    ("set_interface_ip_proxy_arp_pvlan", (), "set", WG + ["ip", "proxy-arp-pvlan"]),
    ("delete_interface_ip_proxy_arp_pvlan", (), "delete", WG + ["ip", "proxy-arp-pvlan"]),
    ("set_interface_ip_source_validation", ("loose",), "set", WG + ["ip", "source-validation", "loose"]),
    ("delete_interface_ip_source_validation", (), "delete", WG + ["ip", "source-validation"]),
    ("set_interface_ipv6_accept_dad", ("2",), "set", WG + ["ipv6", "accept-dad", "2"]),
    ("delete_interface_ipv6_accept_dad", (), "delete", WG + ["ipv6", "accept-dad"]),
    ("set_interface_ipv6_address_autoconf", (), "set", WG + ["ipv6", "address", "autoconf"]),
    ("delete_interface_ipv6_address_autoconf", (), "delete", WG + ["ipv6", "address", "autoconf"]),
    ("set_interface_ipv6_address_eui64", ("2001:db8:91::/64",), "set",
     WG + ["ipv6", "address", "eui64", "2001:db8:91::/64"]),
    ("delete_interface_ipv6_address_eui64", ("2001:db8:91::/64",), "delete",
     WG + ["ipv6", "address", "eui64", "2001:db8:91::/64"]),
    ("set_interface_ipv6_address_no_default_link_local", (), "set",
     WG + ["ipv6", "address", "no-default-link-local"]),
    ("delete_interface_ipv6_address_no_default_link_local", (), "delete",
     WG + ["ipv6", "address", "no-default-link-local"]),
    ("set_interface_ipv6_adjust_mss", ("1400",), "set", WG + ["ipv6", "adjust-mss", "1400"]),
    ("delete_interface_ipv6_adjust_mss", (), "delete", WG + ["ipv6", "adjust-mss"]),
    ("set_interface_ipv6_base_reachable_time", ("30",), "set", WG + ["ipv6", "base-reachable-time", "30"]),
    ("delete_interface_ipv6_base_reachable_time", (), "delete", WG + ["ipv6", "base-reachable-time"]),
    ("set_interface_ipv6_disable_forwarding", (), "set", WG + ["ipv6", "disable-forwarding"]),
    ("delete_interface_ipv6_disable_forwarding", (), "delete", WG + ["ipv6", "disable-forwarding"]),
    ("set_interface_ipv6_dup_addr_detect_transmits", ("0",), "set", WG + ["ipv6", "dup-addr-detect-transmits", "0"]),
    ("delete_interface_ipv6_dup_addr_detect_transmits", (), "delete", WG + ["ipv6", "dup-addr-detect-transmits"]),
    ("set_interface_ipv6_source_validation", ("strict",), "set", WG + ["ipv6", "source-validation", "strict"]),
    ("delete_interface_ipv6_source_validation", (), "delete", WG + ["ipv6", "source-validation"]),
    ("create_peer", ("phone",), "set", PEER),
    ("delete_peer", ("phone",), "delete", PEER),
    ("set_peer_public_key", ("phone", KEY), "set", PEER + ["public-key", KEY]),
    ("delete_peer_public_key", ("phone",), "delete", PEER + ["public-key"]),
    ("set_peer_preshared_key", ("phone", KEY), "set", PEER + ["preshared-key", KEY]),
    ("delete_peer_preshared_key", ("phone",), "delete", PEER + ["preshared-key"]),
    ("set_peer_allowed_ips", ("phone", "10.0.0.2/32"), "set", PEER + ["allowed-ips", "10.0.0.2/32"]),
    ("delete_peer_allowed_ips", ("phone", "10.0.0.2/32"), "delete", PEER + ["allowed-ips", "10.0.0.2/32"]),
    ("delete_all_peer_allowed_ips", ("phone",), "delete", PEER + ["allowed-ips"]),
    ("set_peer_address", ("phone", "192.0.2.10"), "set", PEER + ["address", "192.0.2.10"]),
    ("delete_peer_address", ("phone",), "delete", PEER + ["address"]),
    ("set_peer_port", ("phone", "51998"), "set", PEER + ["port", "51998"]),
    ("delete_peer_port", ("phone",), "delete", PEER + ["port"]),
    ("set_peer_persistent_keepalive", ("phone", "25"), "set", PEER + ["persistent-keepalive", "25"]),
    ("delete_peer_persistent_keepalive", ("phone",), "delete", PEER + ["persistent-keepalive"]),
    ("set_peer_description", ("phone", "mobile"), "set", PEER + ["description", "mobile"]),
    ("delete_peer_description", ("phone",), "delete", PEER + ["description"]),
    ("set_peer_disable", ("phone",), "set", PEER + ["disable"]),
    ("delete_peer_disable", ("phone",), "delete", PEER + ["disable"]),
]

# Ops whose leaf exists only on 1.5.
V15_CASES = [
    ("set_interface_max_dns_retry", ("5",), "set", WG + ["max-dns-retry", "5"]),
    ("delete_interface_max_dns_retry", (), "delete", WG + ["max-dns-retry"]),
    ("set_peer_host_name", ("phone", "vpn.example.com"), "set", PEER + ["host-name", "vpn.example.com"]),
    ("delete_peer_host_name", ("phone",), "delete", PEER + ["host-name"]),
]

V14 = ["1.4", "1.4.3"]
V15 = ["1.5", "2026.09.23-0027-rolling"]


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


def _builder_ops():
    builder = WireGuardBatchBuilder(version="1.5")
    return {
        name
        for name, _member in inspect.getmembers(builder, inspect.ismethod)
        if name.startswith(("set_", "delete_", "create_"))
    }


def test_every_builder_op_has_a_case():
    covered = {case[0] for case in COMMON_CASES + V15_CASES}
    assert _builder_ops() == covered


@pytest.mark.parametrize("version", V14 + V15)
@pytest.mark.parametrize("op,args,kind,path", COMMON_CASES, ids=[c[0] for c in COMMON_CASES])
def test_common_op_path(version, op, args, kind, path):
    builder = WireGuardBatchBuilder(version=version)
    getattr(builder, op)("wg0", *args)
    assert _ops(builder) == [(kind, path)]


@pytest.mark.parametrize("version", V15)
@pytest.mark.parametrize("op,args,kind,path", V15_CASES, ids=[c[0] for c in V15_CASES])
def test_v15_op_path(version, op, args, kind, path):
    builder = WireGuardBatchBuilder(version=version)
    getattr(builder, op)("wg0", *args)
    assert _ops(builder) == [(kind, path)]


@pytest.mark.parametrize("version", V14)
@pytest.mark.parametrize("op,args,_kind,_path", V15_CASES, ids=[c[0] for c in V15_CASES])
def test_v15_op_rejected_on_14(version, op, args, _kind, _path):
    builder = WireGuardBatchBuilder(version=version)
    with pytest.raises(ValueError, match="not supported on this device"):
        getattr(builder, op)("wg0", *args)
    assert builder.get_operations() == []


# ========================================================================
# Factory and allowlist
# ========================================================================


def test_factory_returns_shared_class_on_14_and_subclass_on_15():
    for version in V14:
        assert type(get_wireguard_mapper(version)) is WireGuardMapper
    for version in V15:
        assert isinstance(get_wireguard_mapper(version), WireGuardMapperV1_5)
    assert "__getattr__" not in FACTORY.read_text()


def test_v14_mapper_has_no_versioned_paths():
    mapper = get_wireguard_mapper("1.4")
    assert mapper.versioned_nodes() == frozenset()
    for methods in WireGuardMapper._VERSIONED_NODES.values():
        for method in methods:
            assert not hasattr(mapper, method), method


def test_v15_mapper_has_every_versioned_node():
    mapper = get_wireguard_mapper("1.5")
    assert mapper.versioned_nodes() == frozenset({"peer host-name", "max-dns-retry"})


@pytest.mark.parametrize("node,missing", [
    (node, method)
    for node, methods in WireGuardMapper._VERSIONED_NODES.items()
    for method in methods
])
def test_a_missing_path_method_drops_the_node(monkeypatch, node, missing):
    """Every path method under a node counts, the delete included."""
    monkeypatch.delattr(WireGuardMapperV1_5, missing)
    mapper = get_wireguard_mapper("1.5")
    assert node not in mapper.versioned_nodes()
    with pytest.raises(ValueError, match="not supported on this device"):
        mapper.require_node(node)
    caps = WireGuardBatchBuilder(version="1.5").get_capabilities()
    flag = {"peer host-name": "peer_host_name", "max-dns-retry": "max_dns_retry"}[node]
    assert caps["features"][flag]["supported"] is False


# ========================================================================
# Value checks (lab validators)
# ========================================================================


@pytest.mark.parametrize("op,args,detail", [
    ("set_interface_port", ("0",), "Port must be a number from 1 to 65535"),
    ("set_interface_port", ("65536",), "Port must be a number from 1 to 65535"),
    ("set_interface_port", ("٣",), "Port must be a number from 1 to 65535"),
    ("set_interface_mtu", ("67",), "MTU must be a number from 68 to 16000"),
    ("set_interface_mtu", ("16001",), "MTU must be a number from 68 to 16000"),
    ("set_interface_fwmark", ("4294967296",), "Firewall mark must be a number from 0 to 4294967295"),
    ("set_interface_fwmark", ("-1",), "Firewall mark must be a number from 0 to 4294967295"),
    ("set_interface_mss_clamping", ("535",), "Adjust MSS must be a number from 536 to 65534"),
    ("set_interface_mss_clamping", ("65535",), "Adjust MSS must be a number from 536 to 65534"),
    ("set_interface_mss_clamping", ("clamp",), "Adjust MSS must be a number from 536 to 65534"),
    ("set_interface_ipv6_adjust_mss", ("65535",), "Adjust MSS must be a number from 536 to 65534"),
    ("set_interface_ip_arp_cache_timeout", ("0",), "ARP cache timeout must be a number from 1 to 86400"),
    ("set_interface_ip_arp_cache_timeout", ("86401",), "ARP cache timeout must be a number from 1 to 86400"),
    ("set_interface_ipv6_base_reachable_time", ("0",), "Base reachable time must be a number from 1 to 86400"),
    ("set_interface_ipv6_dup_addr_detect_transmits", ("-1",), "DAD transmits must be a number from 0 to 2147483647"),
    ("set_interface_ipv6_dup_addr_detect_transmits", ("2147483648",), "DAD transmits must be a number from 0 to 2147483647"),
    ("set_interface_ip_source_validation", ("on",), "Source validation must be one of: strict, loose, disable"),
    ("set_interface_ipv6_source_validation", ("Strict",), "Source validation must be one of: strict, loose, disable"),
    ("set_interface_ipv6_accept_dad", ("3",), "Accept DAD must be one of: 0, 1, 2"),
    ("set_interface_private_key", ("short",), "Private key must be Base64 of 32 bytes"),
    ("set_interface_private_key", ("QUFB",), "Private key must be Base64 of 32 bytes"),
    ("set_interface_description", ("x" * 256,), "description must be one line of at most 255 bytes"),
    ("set_interface_description", ("a\nb",), "description must be one line of at most 255 bytes"),
    ("create_peer", ("a b",), "Peer name must be 1-100 characters without spaces"),
    ("create_peer", ("x" * 101,), "Peer name must be 1-100 characters without spaces"),
    ("set_peer_public_key", ("phone", "not-a-key"), "Public key must be Base64 of 32 bytes"),
    ("set_peer_preshared_key", ("phone", KEY + "AA"), "Preshared key must be Base64 of 32 bytes"),
    ("set_peer_port", ("phone", "0"), "Peer port must be a number from 1 to 65535"),
    ("set_peer_persistent_keepalive", ("phone", "65536"), "Persistent keepalive must be a number from 1 to 65535"),
    ("set_peer_description", ("phone", "x" * 256), "description must be one line of at most 255 bytes"),
])
def test_value_checks_follow_the_lab_validators(op, args, detail):
    builder = WireGuardBatchBuilder(version="1.5")
    with pytest.raises(ValueError) as err:
        getattr(builder, op)("wg0", *args)
    assert str(err.value) == detail
    assert builder.get_operations() == []


@pytest.mark.parametrize("value", ["0", "16", "x"])
def test_max_dns_retry_range(value):
    builder = WireGuardBatchBuilder(version="1.5")
    with pytest.raises(ValueError):
        builder.set_interface_max_dns_retry("wg0", value)


@pytest.mark.parametrize("value", ["536", "65534", "1452"])
def test_adjust_mss_takes_a_number(value):
    builder = WireGuardBatchBuilder(version="1.4")
    builder.set_interface_mss_clamping("wg0", value)
    assert _ops(builder) == [("set", WG + ["ip", "adjust-mss", value])]


# ========================================================================
# Capabilities
# ========================================================================


@pytest.mark.parametrize("version", V14)
def test_v14_capabilities(version):
    caps = WireGuardBatchBuilder(version=version).get_capabilities()
    assert caps["features"]["peer_host_name"]["supported"] is False
    assert caps["features"]["max_dns_retry"]["supported"] is False
    assert caps["features"]["peer_required_on_create"]["supported"] is True
    assert "max_dns_retry" not in caps["ranges"]
    assert caps["features"]["address_ipv6_network"]["supported"] is False
    assert caps["values"]["adjust_mss_keywords"] == ["clamp-mss-to-pmtu"]
    assert caps["ranges"]["adjust_mss"] == {"min": 536, "max": 65534}
    assert caps["values"]["source_validation"] == ["strict", "loose", "disable"]
    assert caps["values"]["accept_dad"] == ["0", "1", "2"]
    assert caps["ranges"]["mtu"] == {"min": 68, "max": 16000}
    assert caps["ranges"]["arp_cache_timeout"] == {"min": 1, "max": 86400}
    assert caps["ranges"]["base_reachable_time"] == {"min": 1, "max": 86400}
    assert caps["ranges"]["dup_addr_detect_transmits"] == {"min": 0, "max": 2147483647}
    assert caps["limits"] == {"description_max": 255, "peer_name_max": 100, "key_bytes": 32}


@pytest.mark.parametrize("version", V15)
def test_v15_capabilities(version):
    caps = WireGuardBatchBuilder(version=version).get_capabilities()
    assert caps["features"]["peer_host_name"]["supported"] is True
    assert caps["features"]["max_dns_retry"]["supported"] is True
    assert caps["features"]["peer_required_on_create"]["supported"] is False
    assert caps["features"]["address_ipv6_network"]["supported"] is True
    assert caps["ranges"]["max_dns_retry"] == {"min": 1, "max": 15}


def test_capabilities_read_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore these."""
    monkeypatch.setattr(WireGuardMapper, "versioned_nodes", lambda self: frozenset())
    monkeypatch.setattr(WireGuardMapperV1_5, "requires_peer", lambda self: True)
    monkeypatch.setattr(WireGuardMapper, "adjust_mss_keywords", lambda self: ["x"])
    monkeypatch.setattr(WireGuardMapperV1_5, "ranges", lambda self: {"mtu": {"min": 7, "max": 9}})
    monkeypatch.setattr(WireGuardMapperV1_5, "address_allows_ipv6_network", lambda self: False)
    caps = WireGuardBatchBuilder(version="1.5").get_capabilities()
    assert caps["features"]["address_ipv6_network"]["supported"] is False
    assert caps["features"]["peer_host_name"]["supported"] is False
    assert caps["features"]["max_dns_retry"]["supported"] is False
    assert caps["features"]["peer_required_on_create"]["supported"] is True
    assert caps["values"]["adjust_mss_keywords"] == ["x"]
    assert caps["ranges"] == {"mtu": {"min": 7, "max": 9}}
    builder = WireGuardBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_peer_host_name("wg0", "phone", "vpn.example.com")
    assert builder.get_operations() == []


def test_builder_reads_the_registered_mapper(monkeypatch):
    class Tagged(WireGuardMapper):
        def get_interface_path(self, interface):
            return ["tagged", interface]

    monkeypatch.setitem(CommandMapperRegistry._features, "wireguard", Tagged)
    builder = WireGuardBatchBuilder(version="1.5")
    builder.create_interface("wg0")
    assert _ops(builder) == [("set", ["tagged", "wg0"])]


def test_peer_modal_gates_host_name_on_capability():
    assert "hostNameSupported" in PEER_MODAL.read_text()


# ========================================================================
# Router shape
# ========================================================================


def _handler_names(exc):
    names = set()
    etype = exc.type
    if isinstance(etype, ast.Name):
        names.add(etype.id)
    elif isinstance(etype, ast.Tuple):
        names.update(e.id for e in etype.elts if isinstance(e, ast.Name))
    return names


def test_router_has_one_batch_route():
    tree = ast.parse(ROUTER.read_text())
    posts = [
        dec.args[0].value
        for node in ast.walk(tree)
        if isinstance(node, ast.AsyncFunctionDef)
        for dec in node.decorator_list
        if isinstance(dec, ast.Call)
        and getattr(dec.func, "attr", None) == "post"
        and isinstance(dec.args[0], ast.Constant)
    ]
    assert [path for path in posts if isinstance(path, str) and path.endswith("batch")] == ["/batch"]


def test_value_error_is_caught_only_around_the_op_loop():
    tree = ast.parse(ROUTER.read_text())
    handler = next(
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.AsyncFunctionDef) and node.name == "wireguard_batch"
    )
    value_error_tries = []
    for node in ast.walk(handler):
        if not isinstance(node, ast.Try):
            continue
        for exc in node.handlers:
            if isinstance(exc, ast.ExceptHandler) and "ValueError" in _handler_names(exc):
                value_error_tries.append(node)
    assert value_error_tries, "wireguard_batch must catch ValueError"
    for try_node in value_error_tries:
        for call in ast.walk(try_node):
            if not isinstance(call, ast.Call):
                continue
            func = call.func
            called = getattr(func, "attr", None) or getattr(func, "id", None)
            assert called != "execute_batch", "ValueError handler must not wrap execute_batch"


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_interface_port", ("wg0", "051820"), "51820", number_refusal("Port", 1, 65535)),
    ("set_interface_max_dns_retry", ("wg0", "03"), "3", number_refusal("Max DNS retry", 1, 15)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: WireGuardBatchBuilder(version="1.5"), method, args, plain, refusal)
