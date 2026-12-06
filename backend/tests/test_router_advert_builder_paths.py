"""Router advertisement builder paths, version gates and capabilities.

Lab-checked on VyOS 1.4.3 and 1.5 rolling: every row below commits on the
version lists it is in. ``captive-portal`` and prefix ``base-interface`` exist
only on 1.5; ``name-server-lifetime 0`` commits on 1.5 and fails validation on
1.4. Deleting ``interval max`` and ``interval min`` leaves a bare ``interval``,
and deleting the last interface leaves a bare ``service router-advert``.
"""

import inspect
from pathlib import Path

import pytest

from vyos_builders.router_advert.router_advert_batch_builder import RouterAdvertBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.router_advert import RouterAdvertMapper
from vyos_mappers.router_advert.router_advert_versions import (
    RouterAdvertMapperV1_5,
    get_router_advert_mapper,
)

IF = "eth1"
P = "2001:db8:1::/64"
N64 = "64:ff9b::/96"
RT = "2001:db8:2::/64"
RA = ["service", "router-advert"]
RA_IF = RA + ["interface", IF]

BOTH_CASES = [
    ("delete_router_advert", (), "delete", RA),
    ("set_interface", (IF,), "set", RA_IF),
    ("delete_interface", (IF,), "delete", RA_IF),
    ("set_interface_auto_ignore", (IF, "2001:db8:9::/64"), "set", RA_IF + ["auto-ignore", "2001:db8:9::/64"]),
    ("delete_interface_auto_ignore", (IF, "2001:db8:9::/64"), "delete", RA_IF + ["auto-ignore", "2001:db8:9::/64"]),
    ("set_interface_default_lifetime", (IF, "1800"), "set", RA_IF + ["default-lifetime", "1800"]),
    ("delete_interface_default_lifetime", (IF,), "delete", RA_IF + ["default-lifetime"]),
    ("set_interface_default_preference", (IF, "high"), "set", RA_IF + ["default-preference", "high"]),
    ("delete_interface_default_preference", (IF,), "delete", RA_IF + ["default-preference"]),
    ("set_interface_dnssl", (IF, "example.com"), "set", RA_IF + ["dnssl", "example.com"]),
    ("delete_interface_dnssl", (IF, "example.com"), "delete", RA_IF + ["dnssl", "example.com"]),
    ("set_interface_hop_limit", (IF, "64"), "set", RA_IF + ["hop-limit", "64"]),
    ("delete_interface_hop_limit", (IF,), "delete", RA_IF + ["hop-limit"]),
    ("delete_interface_interval", (IF,), "delete", RA_IF + ["interval"]),
    ("set_interface_interval_max", (IF, "600"), "set", RA_IF + ["interval", "max", "600"]),
    ("delete_interface_interval_max", (IF,), "delete", RA_IF + ["interval", "max"]),
    ("set_interface_interval_min", (IF, "200"), "set", RA_IF + ["interval", "min", "200"]),
    ("delete_interface_interval_min", (IF,), "delete", RA_IF + ["interval", "min"]),
    ("set_interface_link_mtu", (IF, "1500"), "set", RA_IF + ["link-mtu", "1500"]),
    ("delete_interface_link_mtu", (IF,), "delete", RA_IF + ["link-mtu"]),
    ("set_interface_managed_flag", (IF,), "set", RA_IF + ["managed-flag"]),
    ("delete_interface_managed_flag", (IF,), "delete", RA_IF + ["managed-flag"]),
    ("set_interface_name_server", (IF, "2001:db8::53"), "set", RA_IF + ["name-server", "2001:db8::53"]),
    ("delete_interface_name_server", (IF, "2001:db8::53"), "delete", RA_IF + ["name-server", "2001:db8::53"]),
    ("set_interface_name_server_lifetime", (IF, "1200"), "set", RA_IF + ["name-server-lifetime", "1200"]),
    ("delete_interface_name_server_lifetime", (IF,), "delete", RA_IF + ["name-server-lifetime"]),
    ("set_interface_no_send_advert", (IF,), "set", RA_IF + ["no-send-advert"]),
    ("delete_interface_no_send_advert", (IF,), "delete", RA_IF + ["no-send-advert"]),
    ("set_interface_no_send_interval", (IF,), "set", RA_IF + ["no-send-interval"]),
    ("delete_interface_no_send_interval", (IF,), "delete", RA_IF + ["no-send-interval"]),
    ("set_interface_other_config_flag", (IF,), "set", RA_IF + ["other-config-flag"]),
    ("delete_interface_other_config_flag", (IF,), "delete", RA_IF + ["other-config-flag"]),
    ("set_interface_reachable_time", (IF, "1000"), "set", RA_IF + ["reachable-time", "1000"]),
    ("delete_interface_reachable_time", (IF,), "delete", RA_IF + ["reachable-time"]),
    ("set_interface_retrans_timer", (IF, "1000"), "set", RA_IF + ["retrans-timer", "1000"]),
    ("delete_interface_retrans_timer", (IF,), "delete", RA_IF + ["retrans-timer"]),
    ("set_interface_source_address", (IF, "2001:db8:9::1"), "set", RA_IF + ["source-address", "2001:db8:9::1"]),
    ("delete_interface_source_address", (IF, "2001:db8:9::1"), "delete", RA_IF + ["source-address", "2001:db8:9::1"]),
    ("set_prefix", (IF, P), "set", RA_IF + ["prefix", P]),
    ("delete_prefix", (IF, P), "delete", RA_IF + ["prefix", P]),
    ("set_prefix_decrement_lifetime", (IF, P), "set", RA_IF + ["prefix", P, "decrement-lifetime"]),
    ("delete_prefix_decrement_lifetime", (IF, P), "delete", RA_IF + ["prefix", P, "decrement-lifetime"]),
    ("set_prefix_deprecate_prefix", (IF, P), "set", RA_IF + ["prefix", P, "deprecate-prefix"]),
    ("delete_prefix_deprecate_prefix", (IF, P), "delete", RA_IF + ["prefix", P, "deprecate-prefix"]),
    ("set_prefix_no_autonomous_flag", (IF, P), "set", RA_IF + ["prefix", P, "no-autonomous-flag"]),
    ("delete_prefix_no_autonomous_flag", (IF, P), "delete", RA_IF + ["prefix", P, "no-autonomous-flag"]),
    ("set_prefix_no_on_link_flag", (IF, P), "set", RA_IF + ["prefix", P, "no-on-link-flag"]),
    ("delete_prefix_no_on_link_flag", (IF, P), "delete", RA_IF + ["prefix", P, "no-on-link-flag"]),
    ("set_prefix_preferred_lifetime", (IF, P, "1800"), "set", RA_IF + ["prefix", P, "preferred-lifetime", "1800"]),
    ("delete_prefix_preferred_lifetime", (IF, P), "delete", RA_IF + ["prefix", P, "preferred-lifetime"]),
    ("set_prefix_valid_lifetime", (IF, P, "infinity"), "set", RA_IF + ["prefix", P, "valid-lifetime", "infinity"]),
    ("delete_prefix_valid_lifetime", (IF, P), "delete", RA_IF + ["prefix", P, "valid-lifetime"]),
    ("set_nat64prefix", (IF, N64), "set", RA_IF + ["nat64prefix", N64]),
    ("delete_nat64prefix", (IF, N64), "delete", RA_IF + ["nat64prefix", N64]),
    ("set_nat64prefix_valid_lifetime", (IF, N64, "1800"), "set", RA_IF + ["nat64prefix", N64, "valid-lifetime", "1800"]),
    ("delete_nat64prefix_valid_lifetime", (IF, N64), "delete", RA_IF + ["nat64prefix", N64, "valid-lifetime"]),
    ("set_route", (IF, RT), "set", RA_IF + ["route", RT]),
    ("delete_route", (IF, RT), "delete", RA_IF + ["route", RT]),
    ("set_route_no_remove_route", (IF, RT), "set", RA_IF + ["route", RT, "no-remove-route"]),
    ("delete_route_no_remove_route", (IF, RT), "delete", RA_IF + ["route", RT, "no-remove-route"]),
    ("set_route_preference", (IF, RT, "low"), "set", RA_IF + ["route", RT, "route-preference", "low"]),
    ("delete_route_preference", (IF, RT), "delete", RA_IF + ["route", RT, "route-preference"]),
    ("set_route_valid_lifetime", (IF, RT, "1800"), "set", RA_IF + ["route", RT, "valid-lifetime", "1800"]),
    ("delete_route_valid_lifetime", (IF, RT), "delete", RA_IF + ["route", RT, "valid-lifetime"]),
]

V15_CASES = [
    ("set_interface_captive_portal", (IF, "https://portal.example/api"), "set",
     RA_IF + ["captive-portal", "https://portal.example/api"]),
    ("delete_interface_captive_portal", (IF,), "delete", RA_IF + ["captive-portal"]),
    ("set_prefix_base_interface", (IF, "::/64", "eth0"), "set", RA_IF + ["prefix", "::/64", "base-interface", "eth0"]),
    ("delete_prefix_base_interface", (IF, "::/64"), "delete", RA_IF + ["prefix", "::/64", "base-interface"]),
]

ROLLING = "2026.09.23-0027-rolling"


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


def _builder_ops():
    return {
        name
        for name, _ in inspect.getmembers(RouterAdvertBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }


def test_every_builder_op_has_a_row():
    rows = {case[0] for case in BOTH_CASES + V15_CASES}
    assert _builder_ops() == rows


def test_every_op_binds_the_interface_first_except_the_service_delete():
    """The router binds the group interface to the first parameter, and the
    group prefix, nat64prefix and route by name. A later parameter with one of
    those names would steal the group's value."""
    builder = RouterAdvertBatchBuilder(version="1.5")
    for name in sorted(_builder_ops() - {"delete_router_advert"}):
        params = list(inspect.signature(getattr(builder, name)).parameters)
        assert params[0] == "interface", name
        assert 1 <= len(params) <= 3, name
        if len(params) == 3:
            assert params[1] in ("prefix", "nat64prefix", "route"), name
    assert list(inspect.signature(builder.delete_router_advert).parameters) == []


@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected", BOTH_CASES)
def test_shared_paths(version, method, args, op, expected):
    builder = RouterAdvertBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected)]


@pytest.mark.parametrize("version", ["1.5", ROLLING])
@pytest.mark.parametrize("method, args, op, expected", V15_CASES)
def test_v15_paths(version, method, args, op, expected):
    builder = RouterAdvertBatchBuilder(version=version)
    getattr(builder, method)(*args)
    assert _ops(builder) == [(op, expected)]


@pytest.mark.parametrize("method, args, op, expected", V15_CASES)
def test_v15_paths_raise_on_1_4(method, args, op, expected):
    builder = RouterAdvertBatchBuilder(version="1.4")
    with pytest.raises(ValueError, match="^router-advert .* is not supported on this device$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_factory_returns_the_shared_class_on_1_4_and_the_subclass_otherwise():
    assert type(get_router_advert_mapper("1.4")) is RouterAdvertMapper
    assert type(get_router_advert_mapper("1.5")) is RouterAdvertMapperV1_5
    assert type(get_router_advert_mapper(ROLLING)) is RouterAdvertMapperV1_5
    assert type(CommandMapperRegistry.get_mapper("router_advert", "1.4")) is RouterAdvertMapper


def test_versions_package_has_no_1_4_file_and_shared_class_has_no_1_5_paths():
    package = Path(__file__).resolve().parents[1] / "vyos_mappers/router_advert/router_advert_versions"
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_5.py"]
    for method in ("get_interface_captive_portal", "get_prefix_base_interface"):
        assert not hasattr(RouterAdvertMapper, method)
        assert callable(getattr(RouterAdvertMapperV1_5, method))
    assert "__init__" not in RouterAdvertMapper.__dict__


def test_shared_mapper_has_no_version_string_check():
    for cls in (RouterAdvertMapper, RouterAdvertMapperV1_5, RouterAdvertBatchBuilder):
        source = inspect.getsource(cls)
        assert "self.version " not in source and "self.version)" not in source, cls
        assert '"1.4"' not in source and '"1.5"' not in source, cls


@pytest.mark.parametrize("version, expected", [("1.4", False), ("1.5", True), (ROLLING, True)])
def test_capabilities_flags_follow_the_mapper(version, expected):
    caps = RouterAdvertBatchBuilder(version=version).get_capabilities()
    assert caps["features"] == {"captive_portal": expected, "prefix_base_interface": expected}
    assert "version_info" not in caps


def test_capabilities_flags_read_the_allowlist(monkeypatch):
    monkeypatch.delattr(RouterAdvertMapperV1_5, "get_interface_captive_portal")
    caps = RouterAdvertBatchBuilder(version="1.5").get_capabilities()
    assert caps["features"] == {"captive_portal": False, "prefix_base_interface": True}
    with pytest.raises(ValueError, match="captive-portal is not supported"):
        RouterAdvertBatchBuilder(version="1.5").set_interface_captive_portal(IF, "x")


def test_capabilities_values_ranges_and_defaults():
    caps14 = RouterAdvertBatchBuilder(version="1.4").get_capabilities()
    caps15 = RouterAdvertBatchBuilder(version="1.5").get_capabilities()
    for caps in (caps14, caps15):
        assert caps["values"] == {
            "preferences": ["low", "medium", "high"],
            "lifetime_keywords": ["infinity"],
            "nat64_prefix_lengths": [32, 40, 48, 56, 64, 96],
            "max_name_servers": 3,
        }
        assert caps["ranges"]["default_lifetime"] == {"min": 4, "max": 9000}
        assert caps["ranges"]["interval_max"] == {"min": 4, "max": 1800}
        assert caps["ranges"]["interval_min"] == {"min": 3, "max": 1350}
        assert caps["ranges"]["nat64prefix_valid_lifetime"] == {"min": 4, "max": 65528}
        # Both labs' validators accept 0 for prefix and route valid-lifetime.
        assert caps["ranges"]["prefix_valid_lifetime"] == {"min": 0, "max": 4294967295}
        assert caps["ranges"]["route_valid_lifetime"] == {"min": 0, "max": 4294967295}
        assert caps["defaults"]["interval_max"] == "600"
        assert caps["defaults"]["prefix_valid_lifetime"] == "2592000"
        assert caps["defaults"]["prefix_preferred_lifetime"] == "14400"
    assert caps14["ranges"]["name_server_lifetime"] == {"min": 1, "max": 7200}
    assert caps15["ranges"]["name_server_lifetime"] == {"min": 0, "max": 7200}
