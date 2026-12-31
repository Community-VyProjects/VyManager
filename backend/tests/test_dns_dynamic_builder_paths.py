"""Golden (method, args, expected_path) cases for DNSDynamicBatchBuilder.

service dns dynamic has the same leaves on VyOS 1.4 (100.64.64.4) and 1.5
(100.64.64.5); every row runs on both. The protocol list and the password
length differ and come from the mapper.
"""

import inspect

import pytest

from vyos_builders.dns_dynamic.dns_dynamic_batch_builder import DNSDynamicBatchBuilder
from vyos_mappers.dns_dynamic import DNSDynamicMapper

BASE = ["service", "dns", "dynamic"]
NAME = BASE + ["name", "home"]

CASES = [
    ("delete_dynamic", (), "delete", BASE),
    ("set_interval", ("300",), "set", BASE + ["interval", "300"]),
    ("delete_interval", (), "delete", BASE + ["interval"]),
    ("set_vrf", ("default",), "set", BASE + ["vrf", "default"]),
    ("delete_vrf", (), "delete", BASE + ["vrf"]),
    ("delete_name", ("home",), "delete", NAME),
    ("set_name_protocol", ("home", "dyndns2"), "set", NAME + ["protocol", "dyndns2"]),
    ("delete_name_protocol", ("home",), "delete", NAME + ["protocol"]),
    ("set_name_server", ("home", "members.dyndns.org"), "set", NAME + ["server", "members.dyndns.org"]),
    ("delete_name_server", ("home",), "delete", NAME + ["server"]),
    ("set_name_username", ("home", "user"), "set", NAME + ["username", "user"]),
    ("delete_name_username", ("home",), "delete", NAME + ["username"]),
    ("set_name_password", ("home", "se cret,1"), "set", NAME + ["password", "se cret,1"]),
    ("delete_name_password", ("home",), "delete", NAME + ["password"]),
    ("set_name_hostname", ("home", "host.example.com"), "set", NAME + ["host-name", "host.example.com"]),
    ("delete_name_hostname", ("home", "host.example.com"), "delete", NAME + ["host-name", "host.example.com"]),
    ("delete_name_hostnames", ("home",), "delete", NAME + ["host-name"]),
    ("set_name_ip_version", ("home", "both"), "set", NAME + ["ip-version", "both"]),
    ("delete_name_ip_version", ("home",), "delete", NAME + ["ip-version"]),
    ("set_name_address_interface", ("home", "lo"), "set", NAME + ["address", "interface", "lo"]),
    ("delete_name_address_interface", ("home",), "delete", NAME + ["address", "interface"]),
    ("set_name_address_web", ("home",), "set", NAME + ["address", "web"]),
    ("delete_name_address_web", ("home",), "delete", NAME + ["address", "web"]),
    (
        "set_name_address_web_url",
        ("home", "https://checkip.example"),
        "set",
        NAME + ["address", "web", "url", "https://checkip.example"],
    ),
    ("delete_name_address_web_url", ("home",), "delete", NAME + ["address", "web", "url"]),
    (
        "set_name_address_web_skip",
        ("home", "Current IP Address:"),
        "set",
        NAME + ["address", "web", "skip", "Current IP Address:"],
    ),
    ("delete_name_address_web_skip", ("home",), "delete", NAME + ["address", "web", "skip"]),
    ("set_name_description", ("home", "home wan"), "set", NAME + ["description", "home wan"]),
    ("delete_name_description", ("home",), "delete", NAME + ["description"]),
    ("set_name_ttl", ("home", "300"), "set", NAME + ["ttl", "300"]),
    ("delete_name_ttl", ("home",), "delete", NAME + ["ttl"]),
    ("set_name_key", ("home", "/config/auth/ddns.key"), "set", NAME + ["key", "/config/auth/ddns.key"]),
    ("delete_name_key", ("home",), "delete", NAME + ["key"]),
    ("set_name_expiry_time", ("home", "3000"), "set", NAME + ["expiry-time", "3000"]),
    ("delete_name_expiry_time", ("home",), "delete", NAME + ["expiry-time"]),
    ("set_name_wait_time", ("home", "120"), "set", NAME + ["wait-time", "120"]),
    ("delete_name_wait_time", ("home",), "delete", NAME + ["wait-time"]),
    ("set_name_zone", ("home", "example.com"), "set", NAME + ["zone", "example.com"]),
    ("delete_name_zone", ("home",), "delete", NAME + ["zone"]),
]


@pytest.mark.parametrize("method, args, op, expected_path", CASES, ids=[case[0] for case in CASES])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_dns_dynamic_builder_paths(method, args, op, expected_path, version):
    builder = DNSDynamicBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(DNSDynamicBatchBuilder, predicate=inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in CASES}


def test_golden_args_match_the_builder_signatures():
    """Name ops take (name, value), value deletes (name), the per-value host-name delete both."""
    for method, args, _op, _path in CASES:
        params = list(inspect.signature(getattr(DNSDynamicBatchBuilder(version="1.4"), method)).parameters)
        assert len(params) == len(args), method
        if method.startswith(("set_name_", "delete_name")):
            assert params[0] == "name", method


NAME_OPS = [case for case in CASES if case[0].startswith(("set_name_", "delete_name"))]
BAD_NAMES = ["", " ", "home x", "home.x", "home,x", "ho'me", 'ho"me', "h\u00f4me", "home\n", "a/b", "a+b"]
GOOD_NAMES = ["a", "-", "_", "9", "a-b_C9"]


@pytest.mark.parametrize("method, args, _op, _path", NAME_OPS, ids=[case[0] for case in NAME_OPS])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_every_name_op_checks_the_tag_with_the_shared_check(method, args, _op, _path, version):
    """`service dns dynamic name <tag>`: lab regex [-_a-zA-Z0-9]+ on 1.4 and 1.5, set and delete alike."""
    for bad in BAD_NAMES:
        builder = DNSDynamicBatchBuilder(version=version)
        with pytest.raises(ValueError, match="^name may only contain letters, digits, hyphen and underscore$"):
            getattr(builder, method)(bad, *args[1:])
        assert builder.is_empty()
    for good in GOOD_NAMES:
        builder = DNSDynamicBatchBuilder(version=version)
        getattr(builder, method)(good, *args[1:])
        (operation,) = builder.get_operations()
        assert operation["path"][:5] == BASE + ["name", good]


def test_name_ops_are_the_ops_below_the_tag():
    assert len(NAME_OPS) == len(CASES) - 5
    assert all(path[:4] == BASE + ["name"] for _method, _args, _op, path in NAME_OPS)


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.5", "1.5-rolling-202501010000", "rolling"])
def test_capabilities_ranges(version):
    caps = DNSDynamicBatchBuilder(version=version).get_capabilities()
    assert caps["version"] == version
    assert "version_info" not in caps
    assert "features" not in caps
    assert caps["ranges"] == {
        "interval": {"min": 60, "max": 3600},
        "ttl": {"min": 0, "max": 2147483647},
        "expiry_time": {"min": 300, "max": 2160000},
        "wait_time": {"min": 60, "max": 86400},
    }
    assert caps["defaults"] == {"interval": 300}
    assert caps["values"]["ip_versions"] == ["ipv4", "ipv6", "both"]


def test_capabilities_ranges_and_defaults_come_from_the_mapper(monkeypatch):
    monkeypatch.setattr(DNSDynamicMapper, "ranges", lambda self: {"ttl": {"min": 7, "max": 9}})
    monkeypatch.setattr(DNSDynamicMapper, "defaults", lambda self: {"interval": 8})
    for version in ("1.4", "rolling"):
        caps = DNSDynamicBatchBuilder(version=version).get_capabilities()
        assert caps["ranges"] == {"ttl": {"min": 7, "max": 9}}
        assert caps["defaults"] == {"interval": 8}


def test_capabilities_values_follow_the_version():
    v14 = DNSDynamicBatchBuilder(version="1.4").get_capabilities()["values"]
    v15 = DNSDynamicBatchBuilder(version="1.5").get_capabilities()["values"]
    rolling = DNSDynamicBatchBuilder(version="rolling").get_capabilities()["values"]

    assert v14["password_max_length"] == 128
    assert v15["password_max_length"] == 512
    assert rolling == v15

    assert "woima" in v14["protocols"] and "googledomains" in v14["protocols"]
    assert "porkbun" not in v14["protocols"]
    assert "porkbun" in v15["protocols"]
    assert "woima" not in v15["protocols"]
    assert set(v15["protocols"]) - set(v14["protocols"]) == {"ddns.fm", "he.net", "inwx", "porkbun"}
    assert set(v14["protocols"]) - set(v15["protocols"]) == {"googledomains", "woima"}
    assert len(v14["protocols"]) == 35
    assert len(v15["protocols"]) == 37
    for values in (v14["protocols"], v15["protocols"]):
        assert "nsupdate" in values
        assert len(values) == len(set(values))
