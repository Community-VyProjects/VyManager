"""VRF static, failover, DHCP, and DHCPv6 ops reuse the global builders."""

from pathlib import Path

import pytest

from batch_dispatch import call_comma_batch_op
from vyos_builders.dhcp_server.dhcp_server_batch_builder import DHCPServerBatchBuilder
from vyos_builders.failover.failover_batch_builder import FailoverBatchBuilder
from vyos_builders.static_routes.static_routes_batch_builder import StaticRoutesBatchBuilder
from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder


def test_feature_mixins_are_not_a_second_builder_tree():
    names = {cls.__name__ for cls in VrfBatchBuilder.__mro__}
    assert "VrfStaticMixin" not in names
    assert "VrfFailoverMixin" not in names
    assert "VrfDhcpMixin" not in names
    assert "VrfDhcpv6Mixin" not in names


def test_legacy_op_names_still_resolve():
    from vyos_builders.vrf.legacy_ops import LEGACY_OPS

    builder = VrfBatchBuilder("1.5")
    missing = [name for name in sorted(LEGACY_OPS) if not hasattr(builder, name)]
    assert missing == []
    for gone in (
        "set_vrf_dhcp_subnet_lease_max",
        "set_vrf_dhcp_subnet_lease_min",
        "set_vrf_dhcp_dynamic_dns_update_enable",
        "set_vrf_dhcpv6_subnet_vendor_option_cisco_bootfile",
        # `vrf name <vrf> service dhcpv6-server` on 1.5 has none of these leaves.
        *(
            f"{verb}_vrf_dhcpv6_{leaf}"
            for verb in ("set", "delete")
            for leaf in (
                "subnet_description",
                "subnet_static_mapping_description",
                "subnet_static_mapping_identifier_duid",
            )
        ),
        "set_vrf_dhcpv6_global_parameters",
        *(
            f"{verb}_vrf_dhcp_{leaf}"
            for verb in ("set", "delete")
            for leaf in ("dynamic_dns_update_dns_server", "dynamic_dns_update_domain_name", "global_parameters")
        ),
    ):
        with pytest.raises(AttributeError):
            getattr(builder, gone)


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_direct_feature_ops_resolve_on_global_builder(version):
    from vyos_builders.vrf.feature_modes import DIRECT
    from vyos_builders.vrf.vrf_protocol import FEATURE_BUILDERS, _alias

    missing = []
    for key in sorted(DIRECT):
        proto, verb, suffix = key.split(":")
        inner = FEATURE_BUILDERS[proto](version)
        if not hasattr(inner, f"{verb}_{_alias(proto, suffix)}"):
            missing.append(key)
    assert missing == []


def test_static_route_calls_global_builder(monkeypatch):
    called = {}
    real = StaticRoutesBatchBuilder.set_ipv4_route

    def spy(self, destination):
        called["dest"] = destination
        return real(self, destination)

    monkeypatch.setattr(StaticRoutesBatchBuilder, "set_ipv4_route", spy)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_static_route("blue", "10.0.0.0/24")
    assert called == {"dest": "10.0.0.0/24"}
    assert builder.get_operations() == [
        {
            "op": "set",
            "path": ["vrf", "name", "blue", "protocols", "static", "route", "10.0.0.0/24"],
        }
    ]


def test_failover_route_calls_global_builder(monkeypatch):
    called = {}
    real = FailoverBatchBuilder.set_route

    def spy(self, destination):
        called["dest"] = destination
        return real(self, destination)

    monkeypatch.setattr(FailoverBatchBuilder, "set_route", spy)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_failover_route("blue", "10.1.0.0/24")
    assert called == {"dest": "10.1.0.0/24"}
    global_ops = FailoverBatchBuilder("1.5").set_route("10.1.0.0/24").get_operations()
    assert builder.get_operations() == [
        {"op": op["op"], "path": ["vrf", "name", "blue"] + op["path"]} for op in global_ops
    ]


def test_failover_1_5_only_ops_run_the_global_gate_under_the_vrf_prefix():
    """dhcp-interface and target vrf go through the global builder's allowlist gate."""
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_failover_route_dhcp_interface("blue", "10.1.0.0/24,eth2")
    builder.set_vrf_failover_route_next_hop_check_target_vrf(
        "blue", "10.1.0.0/24,192.0.2.1,203.0.113.5,red"
    )
    route = ["vrf", "name", "blue", "protocols", "failover", "route", "10.1.0.0/24"]
    assert [op["path"] for op in builder.get_operations()] == [
        route + ["dhcp-interface", "eth2"],
        route + ["next-hop", "192.0.2.1", "check", "target", "203.0.113.5", "vrf", "red"],
    ]


def test_dhcp_disable_calls_global_builder(monkeypatch):
    called = {}
    real = DHCPServerBatchBuilder.set_global_disable

    def spy(self):
        called["ran"] = True
        return real(self)

    monkeypatch.setattr(DHCPServerBatchBuilder, "set_global_disable", spy)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_dhcp_disable("blue")
    assert called == {"ran": True}
    assert builder.get_operations() == [
        {"op": "set", "path": ["vrf", "name", "blue", "service", "dhcp-server", "disable"]}
    ]


def test_queued_ops_are_the_global_builder_output(monkeypatch):
    def spy(self, destination):
        self._operations.append({"op": "set", "path": ["MARK", destination]})
        return self

    monkeypatch.setattr(StaticRoutesBatchBuilder, "set_ipv4_route", spy)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_static_route("blue", "10.0.0.0/24")
    assert builder.get_operations() == [
        {"op": "set", "path": ["MARK", "10.0.0.0/24"]}
    ]


def test_prefix_comes_from_path_prefix_mapper(monkeypatch):
    from vyos_mappers.path_prefix import PathPrefixMapper

    class Bare(PathPrefixMapper):
        def __getattr__(self, name):
            return getattr(self._inner, name)

    monkeypatch.setattr("vyos_builders.vrf.vrf_protocol.PathPrefixMapper", Bare)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_static_route("blue", "10.0.0.0/24")
    assert builder.get_operations() == [
        {"op": "set", "path": ["protocols", "static", "route", "10.0.0.0/24"]}
    ]
    builder.set_vrf_static_route_next_hop_bfd_multi_hop_source(
        "blue", "10.0.0.0/24,192.0.2.1,192.0.2.2"
    )
    builder.set_vrf_static_route_next_hop_segments(
        "blue", "10.0.0.0/24,192.0.2.1,fc00::1"
    )
    paths = [op["path"] for op in builder.get_operations()]
    assert all(path[:3] != ["vrf", "name", "blue"] for path in paths)
    assert paths[1][-2:] == ["source-address", "192.0.2.2"]
    assert paths[2][-1] == "fc00::1"


def test_dhcp_and_failover_reject_on_1_4():
    builder = VrfBatchBuilder("1.4")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_vrf_dhcp_disable("blue")
    with pytest.raises(ValueError, match="not supported on this device"):
        builder.set_vrf_failover_route("blue", "10.0.0.0/24")


def test_static_bfd_source_follows_version():
    old = VrfBatchBuilder("1.4")
    old.set_vrf_static_route_next_hop_bfd_multi_hop_source(
        "blue", "10.0.0.0/24,192.0.2.1,192.0.2.2"
    )
    assert old.get_operations()[-1]["path"][:3] == ["vrf", "name", "blue"]
    assert old.get_operations()[-1]["path"][-2:] == ["source", "192.0.2.2"]
    new = VrfBatchBuilder("1.5")
    new.set_vrf_static_route_next_hop_bfd_multi_hop_source(
        "blue", "10.0.0.0/24,192.0.2.1,192.0.2.2"
    )
    assert new.get_operations()[-1]["path"][-2:] == ["source-address", "192.0.2.2"]


def test_static_root_set_is_not_an_op():
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(AttributeError):
        builder.set_vrf_static("blue")
    builder.delete_vrf_static("blue")
    assert builder.get_operations() == [
        {"op": "delete", "path": ["vrf", "name", "blue", "protocols", "static"]}
    ]


def test_ipv4_segments_set_is_rejected_on_1_4():
    builder = VrfBatchBuilder("1.4")
    with pytest.raises(ValueError, match="route segments is not supported"):
        builder.set_vrf_static_route_next_hop_segments("blue", "10.0.0.0/24,192.0.2.1,1")
    assert builder.get_operations() == []


def test_short_value_is_rejected():
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(ValueError, match="expects"):
        builder.set_vrf_static_route_next_hop("blue", "10.0.0.0/24")
    assert builder.get_operations() == []


def test_ui_schema_feature_ops_resolve():
    import re

    root = Path(__file__).resolve().parents[2] / "frontend" / "src"
    sources = [
        p.read_text()
        for p in list((root / "components" / "vrf").rglob("*.ts"))
        + list((root / "components" / "vrf").rglob("*.tsx"))
        + [root / "lib" / "api" / "vrf.ts"]
        # VRF static routes emit `${verb}_vrf_static_${node}...` from the shared module.
        + [root / "lib" / "api" / "static-routes-save-ops.ts"]
    ]
    # An op written with its verb ("delete_vrf_static") must resolve as is;
    # a verbless name is a leaf the screen both sets and deletes.
    exact = set()
    ops = set()
    for text in sources:
        exact.update(re.findall(r"(?:set|delete)_vrf_(?:static|failover|dhcpv6|dhcp)[a-z0-9_]*", text))
        ops.update(re.findall(r"(?<!set_)(?<!delete_)vrf_(?:static|failover|dhcpv6|dhcp)[a-z0-9_]*", text))
    # FailoverRouteModal builds `vrf_failover_route_${kind}` plus these leaves.
    for kind in ("next_hop", "dhcp_interface"):
        ops.add(f"vrf_failover_route_{kind}")
        for leaf in (
            "interface",
            "metric",
            "onlink",
            "check_type",
            "check_policy",
            "check_port",
            "check_timeout",
            "check_target",
            "check_target_interface",
            "check_target_vrf",
        ):
            ops.add(f"vrf_failover_route_{kind}_{leaf}")
    builder = VrfBatchBuilder("1.5")
    missing = []
    for op in sorted(exact):
        try:
            getattr(builder, op)
        except AttributeError:
            missing.append(op)
    for op in sorted(ops):
        if op.endswith("_"):
            continue
        for verb in ("set_", "delete_"):
            try:
                getattr(builder, verb + op)
            except AttributeError:
                missing.append(verb + op)
    assert missing == []
    assert any(op.startswith("vrf_dhcp_") for op in ops)
    assert any(op.startswith("vrf_static_") for op in ops)


def test_1_5_dhcp_paths_match_the_global_tree():
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_dhcp_shared_network_ntp_server("blue", "NET,192.0.2.1")
    builder.set_vrf_dhcp_subnet_lease_default("blue", "NET,10.0.0.0/24,3600")
    builder.set_vrf_dhcpv6_subnet_vendor_option_cisco_tftp_server("blue", "NET,2001:db8::/64,2001:db8::1")
    paths = [op["path"] for op in builder.get_operations()]
    assert paths[0][-3:] == ["option", "ntp-server", "192.0.2.1"]
    assert paths[1][-2:] == ["lease", "3600"]
    assert "default" not in paths[1]
    assert paths[2][-5:] == ["option", "vendor-option", "cisco", "tftp-server", "2001:db8::1"]


def _schema_fields(text: str):
    """Yield {op, args, path} from schema literals and the option map."""
    import re

    for block in re.finditer(r"\{[^{}]*op:\s*\"([^\"]+)\"[^{}]*\}", text):
        body = block.group(0)
        args = re.findall(r"args:\s*\[([^\]]*)\]", body)
        path = re.findall(r"path:\s*\[([^\]]*)\]", body)
        if not path or not re.search(r"\"", path[0]):
            continue
        if args and re.search(r"(?:^|,)\s*[A-Za-z]\w*\s*(?:,|$)", args[0]):
            continue  # the body of a map: its values are expanded below
        yield {
            "op": block.group(1),
            "args": re.findall(r"\"([^\"]+)\"", args[0]) if args else [],
            "path": re.findall(r"\"([^\"]+)\"", path[0]),
            # A toggle has no value.
            "cleared_whole": not re.search(r'type:\s*"toggle"', body),
        }
    options = re.search(r"function optionFields[\s\S]*?path:\s*\[([^\]]*)\]", text)
    names = re.search(r"const VALUE_OPTIONS = \[([\s\S]*?)\];", text)
    if options and names:
        template = options.group(1)
        for call in re.finditer(r"optionFields\(\"([^\"]+)\"\)", text):
            for opt in re.findall(r"\"([^\"]+)\"", names.group(1)):
                path = []
                for part in template.split(","):
                    part = part.strip()
                    if part in ("opt", "name"):
                        path.append(opt)
                    elif part.startswith('"') and part.endswith('"'):
                        path.append(part[1:-1])
                yield {"op": call.group(1), "args": [opt], "path": path}


def test_ui_schema_round_trip_uses_the_1_5_nodes():
    """A schema field's own path is the tail of the op it emits."""
    root = Path(__file__).resolve().parents[2] / "frontend" / "src" / "components" / "vrf" / "schema"
    fields = list(_schema_fields((root / "dhcpEntities.ts").read_text()))
    fields += list(_schema_fields((root / "schemas.ts").read_text()))
    wanted = {
        "vrf_dhcp_subnet_lease_default": ("LAN,10.0.0.0/24", "3600"),
        "vrf_dhcp_subnet_option": ("LAN,10.0.0.0/24", "192.0.2.1"),
    }
    seen = set()
    builder = VrfBatchBuilder("1.5")
    for field in fields:
        if field["op"] not in wanted:
            continue
        if field["op"] == "vrf_dhcp_subnet_option" and field["args"] != ["default-router"]:
            continue
        context, sample = wanted[field["op"]]
        packed = ",".join(part for part in (context, *field["args"], sample) if part != "")
        getattr(builder, "set_" + field["op"])("blue", packed)
        emitted = builder.get_operations()[-1]["path"]
        assert emitted[-len(field["path"]) - 1 : -1] == field["path"], field
        assert emitted[-1] == sample
        seen.add(field["op"])
    assert seen == set(wanted)
    with pytest.raises(ValueError, match="^dynamic-dns-update field must be one of: send-updates, "):
        builder.set_vrf_dhcp_shared_network_ddns_field("blue", "NET,not-a-field,1")
    with pytest.raises(ValueError, match="^option must be one of: default-router, "):
        builder.delete_vrf_dhcp_subnet_option("blue", "LAN,10.0.0.0/24,not-a-node")


def test_every_dhcp_value_field_of_the_vrf_tab_can_be_cleared():
    """The editor clears a field with the ids alone: the delete removes the set's leaf, whatever its value."""
    root = Path(__file__).resolve().parents[2] / "frontend" / "src" / "components" / "vrf" / "schema"

    def run(op, parts):
        builder = VrfBatchBuilder("1.5")
        try:
            call_comma_batch_op(builder, op, ",".join(parts))
        except ValueError:
            return None
        return [entry["path"] for entry in builder.get_operations()]

    checked = set()
    for name, ids in (
        ("schemas.ts", []),
        ("dhcpEntities.ts", ["LAN", "10.9.0.0/24", "X1"]),
        ("dhcpv6Entities.ts", ["LAN", "2001:db8::/64", "2001:db8:1::"]),
    ):
        for field in _schema_fields((root / name).read_text()):
            op, args = field["op"], field["args"]
            if not op.startswith("vrf_dhcp") or not field.get("cleared_whole", True):
                continue
            prefixes = [["blue", *ids[:depth]] for depth in range(len(ids) + 1)] + [["blue", *ids[:2], "X1"]]
            # The shortest that fits: too few ids are refused, and one too many ends up in the value.
            fits = next(
                ((p, path) for p in prefixes for v in ("1", "64", "00:11:22:33:44:55")
                 if (path := run(f"set_{op}", [*p, *args, v]))),
                None,
            )
            assert fits, f"no sample fits set_{op} {args}"
            prefix, [path] = fits
            assert run(f"delete_{op}", [*prefix, *args]) == [path[:-1]], (op, args)
            checked.add((op, *args))
    assert len(checked) > 100


@pytest.mark.parametrize(
    "op, container",
    [
        ("delete_vrf_dhcpv6_subnet_prefix_delegation", ["prefix-delegation"]),
        ("delete_vrf_dhcpv6_subnet_vendor_option", ["option", "vendor-option"]),
    ],
)
def test_the_last_entry_of_a_subnet_container_goes_with_it(op, container):
    """The commit refuses the empty container the last entry's own delete leaves."""
    builder = VrfBatchBuilder("1.5")
    call_comma_batch_op(builder, op, "blue,LAN,2001:db8::/64")
    subnet = ["shared-network-name", "LAN", "subnet", "2001:db8::/64"]
    assert builder.get_operations() == [
        {"op": "delete", "path": ["vrf", "name", "blue", "service", "dhcpv6-server", *subnet, *container]}
    ]


DDNS = ["vrf", "name", "blue", "service", "dhcp-server", "dynamic-dns-update"]
SERVER = ["forward-domain", "example.com", "dns-server", "1"]


@pytest.mark.parametrize(
    "op, value, path",
    [
        ("delete_vrf_dhcp_dynamic_dns_update", "", []),
        ("set_vrf_dhcp_ddns_send_updates", ",enable", ["send-updates", "enable"]),
        ("delete_vrf_dhcp_ddns_send_updates", "", ["send-updates"]),
        ("set_vrf_dhcp_ddns_scalar", ",ttl-percent,50", ["ttl-percent", "50"]),
        # The last argument keeps its commas.
        ("set_vrf_dhcp_ddns_scalar", ",hostname-char-set,[,|]", ["hostname-char-set", "[,|]"]),
        ("delete_vrf_dhcp_ddns_scalar", ",ttl-percent", ["ttl-percent"]),
        ("set_vrf_dhcp_ddns_tsig_key", ",K1", ["tsig-key", "K1"]),
        ("delete_vrf_dhcp_ddns_tsig_key", ",K1", ["tsig-key", "K1"]),
        ("set_vrf_dhcp_ddns_tsig_key_algorithm", ",K1,sha256", ["tsig-key", "K1", "algorithm", "sha256"]),
        ("set_vrf_dhcp_ddns_tsig_key_secret", ",K1,c2VjcmV0", ["tsig-key", "K1", "secret", "c2VjcmV0"]),
        ("set_vrf_dhcp_ddns_domain", ",forward-domain,example.com", SERVER[:2]),
        ("delete_vrf_dhcp_ddns_domain", ",reverse-domain,2.0.192.in-addr.arpa", ["reverse-domain", "2.0.192.in-addr.arpa"]),
        ("set_vrf_dhcp_ddns_domain_key_name", ",forward-domain,example.com,K1", [*SERVER[:2], "key-name", "K1"]),
        ("delete_vrf_dhcp_ddns_domain_key_name", ",forward-domain,example.com", [*SERVER[:2], "key-name"]),
        ("set_vrf_dhcp_ddns_domain_dns_server_address", ",forward-domain,example.com,1,192.0.2.53", [*SERVER, "address", "192.0.2.53"]),
        ("set_vrf_dhcp_ddns_domain_dns_server_port", ",forward-domain,example.com,1,53", [*SERVER, "port", "53"]),
        ("delete_vrf_dhcp_ddns_domain_dns_server_port", ",forward-domain,example.com,1", [*SERVER, "port"]),
        ("delete_vrf_dhcp_ddns_domain_dns_server", ",forward-domain,example.com,1", SERVER),
    ],
)
def test_every_op_of_the_ddns_dialog_builds_below_the_vrf(op, value, path):
    builder = VrfBatchBuilder("1.5")
    call_comma_batch_op(builder, op, f"blue{value}")
    assert builder.get_operations() == [{"op": op.split("_")[0], "path": [*DDNS, *path]}]


def test_the_ddns_leaves_of_a_vrf_have_one_op_name():
    builder = VrfBatchBuilder("1.5")
    for op in ("set_vrf_dhcp_ddns_field", "delete_vrf_dhcp_ddns_field"):
        with pytest.raises(AttributeError):
            getattr(builder, op)


def test_ddns_server_address_delete_takes_a_domain_list_only():
    builder = VrfBatchBuilder("1.5")
    op = "delete_vrf_dhcp_ddns_domain_dns_server_address"
    with pytest.raises(ValueError, match="dynamic-dns-update domain list"):
        call_comma_batch_op(builder, op, "blue,forward,example.com,1")
    assert builder.get_operations() == []
    call_comma_batch_op(builder, op, "blue,forward-domain,example.com,1")
    assert builder.get_operations()[0]["path"][3:] == [
        "service", "dhcp-server", "dynamic-dns-update", "forward-domain", "example.com", "dns-server", "1", "address",
    ]


def test_dhcpv6_global_name_server_uses_the_global_builder():
    builder = VrfBatchBuilder("1.5")
    leaf = ["vrf", "name", "blue", "service", "dhcpv6-server", "global-parameters", "name-server", "2001:db8::1"]
    for verb in ("set", "delete"):
        call_comma_batch_op(builder, f"{verb}_vrf_dhcpv6_global_name_server", "blue,2001:db8::1")
    assert builder.get_operations() == [{"op": "set", "path": leaf}, {"op": "delete", "path": leaf}]


def test_short_value_is_rejected_on_every_path():
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(ValueError, match="expects"):
        builder.set_vrf_static_route_next_hop_segments("blue", "10.0.0.0/24")
    with pytest.raises(ValueError, match="expects"):
        builder.set_vrf_dhcp_ddns_scalar("blue", "ttl-percent")
    assert builder.get_operations() == []


def test_dhcpv6_lease_time_uses_the_global_builder(monkeypatch):
    from vyos_builders.dhcpv6_server.dhcpv6_server_batch_builder import DHCPv6ServerBatchBuilder

    called = {}
    real = DHCPv6ServerBatchBuilder.set_subnet_lease_default

    def spy(self, name, subnet, value):
        called["args"] = (name, subnet, value)
        return real(self, name, subnet, value)

    monkeypatch.setattr(DHCPv6ServerBatchBuilder, "set_subnet_lease_default", spy)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_dhcpv6_subnet_lease_time_default("blue", "LAN,2001:db8::/64,3600")
    assert called == {"args": ("LAN", "2001:db8::/64", "3600")}
    assert builder.get_operations()[-1]["path"][-3:] == ["lease-time", "default", "3600"]


def test_ipv4_segments_delete_is_rejected_on_1_4():
    builder = VrfBatchBuilder("1.4")
    for op, value in (
        ("delete_vrf_static_route_next_hop_segments", "10.0.0.0/24,192.0.2.1"),
        ("delete_vrf_static_route_interface_segments", "10.0.0.0/24,eth0"),
        ("set_vrf_static_route_interface_segments", "10.0.0.0/24,eth0,1"),
    ):
        with pytest.raises(ValueError, match="route segments is not supported"):
            getattr(builder, op)("blue", value)
    assert builder.get_operations() == []


def test_bfd_source_delete_follows_version():
    old = VrfBatchBuilder("1.4")
    old.delete_vrf_static_route_next_hop_bfd_multi_hop_source("blue", "10.0.0.0/24,192.0.2.1,192.0.2.9")
    assert old.get_operations()[-1]["path"][-2:] == ["source", "192.0.2.9"]
    new = VrfBatchBuilder("1.5")
    new.delete_vrf_static_route_next_hop_bfd_multi_hop_source("blue", "10.0.0.0/24,192.0.2.1,192.0.2.9")
    assert new.get_operations()[-1]["path"][-2:] == ["source-address", "192.0.2.9"]


def test_route6_bfd_source_follows_version():
    old = VrfBatchBuilder("1.4")
    old.set_vrf_static_route6_next_hop_bfd_multi_hop_source(
        "blue", "2001:db8::/64,2001:db8::1,2001:db8::2"
    )
    assert old.get_operations()[-1]["path"] == [
        "vrf", "name", "blue", "protocols", "static", "route6", "2001:db8::/64",
        "next-hop", "2001:db8::1", "bfd", "multi-hop", "source", "2001:db8::2",
    ]
    old.delete_vrf_static_route6_next_hop_bfd_multi_hop_source(
        "blue", "2001:db8::/64,2001:db8::1,2001:db8::2"
    )
    assert old.get_operations()[-1]["path"][-2:] == ["source", "2001:db8::2"]
    new = VrfBatchBuilder("1.5")
    new.set_vrf_static_route6_next_hop_bfd_multi_hop_source(
        "blue", "2001:db8::/64,2001:db8::1,2001:db8::2"
    )
    assert new.get_operations()[-1]["path"][-2:] == ["source-address", "2001:db8::2"]
    new.delete_vrf_static_route6_next_hop_bfd_multi_hop_source(
        "blue", "2001:db8::/64,2001:db8::1,2001:db8::2"
    )
    assert new.get_operations()[-1]["path"][-2:] == ["source-address", "2001:db8::2"]


def test_dhcpv6_static_mapping_uses_the_global_builder(monkeypatch):
    from vyos_builders.dhcpv6_server.dhcpv6_server_batch_builder import DHCPv6ServerBatchBuilder

    called = {}
    real = DHCPv6ServerBatchBuilder.set_static_mapping

    def spy(self, name, subnet, mapping):
        called["args"] = (name, subnet, mapping)
        return real(self, name, subnet, mapping)

    monkeypatch.setattr(DHCPv6ServerBatchBuilder, "set_static_mapping", spy)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_dhcpv6_subnet_static_mapping("blue", "LAN,2001:db8::/64,host1")
    assert called == {"args": ("LAN", "2001:db8::/64", "host1")}
    assert builder.get_operations() == [{
        "op": "set",
        "path": [
            "vrf", "name", "blue", "service", "dhcpv6-server",
            "shared-network-name", "LAN", "subnet", "2001:db8::/64",
            "static-mapping", "host1",
        ],
    }]
    deleted = VrfBatchBuilder("1.5")
    deleted.delete_vrf_dhcpv6_subnet_static_mapping("blue", "LAN,2001:db8::/64,host1")
    assert deleted.get_operations() == [{
        "op": "delete",
        "path": [
            "vrf", "name", "blue", "service", "dhcpv6-server",
            "shared-network-name", "LAN", "subnet", "2001:db8::/64",
            "static-mapping", "host1",
        ],
    }]


def test_dhcpv6_prefix_comes_from_the_mapper_wrapper(monkeypatch):
    from vyos_mappers.path_prefix import PathPrefixMapper

    class Bare(PathPrefixMapper):
        def __getattr__(self, name):
            return getattr(self._inner, name)

    monkeypatch.setattr("vyos_builders.vrf.vrf_protocol.PathPrefixMapper", Bare)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_dhcpv6_subnet_static_mapping("blue", "LAN,2001:db8::/64,host1")
    assert builder.get_operations() == [{
        "op": "set",
        "path": [
            "service", "dhcpv6-server", "shared-network-name", "LAN",
            "subnet", "2001:db8::/64", "static-mapping", "host1",
        ],
    }]


def test_dhcpv6_subnet_option_ops_run_the_global_builder(monkeypatch):
    """`subnet_option_<leaf>` resolves to the global `subnet_<leaf>` op and its version gate."""
    from vyos_builders.dhcpv6_server.dhcpv6_server_batch_builder import DHCPv6ServerBatchBuilder

    called = {}
    real = DHCPv6ServerBatchBuilder.set_subnet_name_server

    def spy(self, name, subnet, ns):
        called["args"] = (name, subnet, ns)
        return real(self, name, subnet, ns)

    monkeypatch.setattr(DHCPv6ServerBatchBuilder, "set_subnet_name_server", spy)
    builder = VrfBatchBuilder("1.5")
    builder.set_vrf_dhcpv6_subnet_option_name_server("blue", "LAN,2001:db8::/64,2001:db8::53")
    builder.delete_vrf_dhcpv6_subnet_option_nis_domain("blue", "LAN,2001:db8::/64")
    sub = ["vrf", "name", "blue", "service", "dhcpv6-server", "shared-network-name", "LAN", "subnet", "2001:db8::/64"]
    assert called == {"args": ("LAN", "2001:db8::/64", "2001:db8::53")}
    assert builder.get_operations() == [
        {"op": "set", "path": sub + ["option", "name-server", "2001:db8::53"]},
        {"op": "delete", "path": sub + ["option", "nis-domain"]},
    ]


def test_dhcpv6_leaf_deletes_use_the_global_delete_ops():
    """Value-leaf deletes take the names only; no dummy value reaches the global set."""
    builder = VrfBatchBuilder("1.5")
    builder.delete_vrf_dhcpv6_shared_network_interface("blue", "LAN")
    builder.delete_vrf_dhcpv6_subnet_interface("blue", "LAN,2001:db8::/64")
    builder.delete_vrf_dhcpv6_subnet_pd_prefix_delegated_length("blue", "LAN,2001:db8::/64,2001:db8:10::")
    builder.delete_vrf_dhcpv6_subnet_range_start("blue", "LAN,2001:db8::/64,r1")
    builder.delete_vrf_dhcpv6_subnet_pd_prefix_excluded_prefix_length("blue", "LAN,2001:db8::/64,2001:db8:10::")
    builder.delete_vrf_dhcpv6_subnet_pd_prefix_excluded_prefix("blue", "LAN,2001:db8::/64,2001:db8:10::")
    builder.delete_vrf_dhcpv6_subnet_range_stop("blue", "LAN,2001:db8::/64,r1")
    builder.delete_vrf_dhcpv6_subnet_range_prefix("blue", "LAN,2001:db8::/64,r1")
    net = ["vrf", "name", "blue", "service", "dhcpv6-server", "shared-network-name", "LAN"]
    sub = net + ["subnet", "2001:db8::/64"]
    assert [op["path"] for op in builder.get_operations()] == [
        net + ["interface"],
        sub + ["interface"],
        sub + ["prefix-delegation", "prefix", "2001:db8:10::", "delegated-length"],
        sub + ["range", "r1", "start"],
        sub + ["prefix-delegation", "prefix", "2001:db8:10::", "excluded-prefix-length"],
        sub + ["prefix-delegation", "prefix", "2001:db8:10::", "excluded-prefix"],
        sub + ["range", "r1", "stop"],
        sub + ["range", "r1", "prefix"],
    ]


def test_short_drop_value_is_rejected():
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(ValueError, match="expects"):
        builder.delete_vrf_static_route_interface_vrf("blue", "10.0.0.0/24")
    assert builder.get_operations() == []


def test_global_static_helpers_are_not_vrf_ops():
    builder = VrfBatchBuilder("1.5")
    with pytest.raises(AttributeError):
        builder.set_vrf_static_arp_interface("blue", "eth0")

