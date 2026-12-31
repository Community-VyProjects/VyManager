"""NDP proxy GET /config parse lives on the shared mapper class."""

import inspect
from pathlib import Path

import pytest

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.ndp_proxy import NdpProxyMapper


def _mapper(version: str) -> NdpProxyMapper:
    mapper = CommandMapperRegistry.get_mapper("ndp_proxy", version)
    assert isinstance(mapper, NdpProxyMapper)
    return mapper


def _tree():
    return {
        "service": {
            "ndp-proxy": {
                "route-refresh": "45000",
                "interface": {
                    "eth1": None,
                    "eth0": {
                        "disable": {},
                        "enable-router-bit": {},
                        "timeout": "800",
                        "ttl": "20000",
                        "prefix": {
                            "2001:db8::/64": {
                                "disable": {},
                                "mode": "interface",
                                "interface": "eth2",
                            },
                            "2001:db8:1::/64": None,
                        },
                    },
                },
            }
        }
    }


def test_registry_returns_the_shared_class():
    for version in ("1.4", "1.5", "2026.09.23-0027-rolling"):
        mapper = _mapper(version)
        assert type(mapper) is NdpProxyMapper
        assert mapper.version == version
    assert "parse_config" in vars(NdpProxyMapper)
    assert "__init__" not in vars(NdpProxyMapper)


def test_no_version_package():
    package = Path(inspect.getfile(NdpProxyMapper)).parent / "ndp_proxy_versions"
    for name in ("__init__.py", "v1_4.py", "v1_5.py"):
        assert not (package / name).exists(), name


def test_route_refresh_and_prefixes_keep_router_coercion():
    parsed = _mapper("1.5").parse_config(_tree())
    assert parsed["configured"] is True
    assert parsed["route_refresh"] == 45000
    assert [iface["name"] for iface in parsed["interfaces"]] == ["eth1", "eth0"]
    empty = parsed["interfaces"][0]
    assert empty["disabled"] is False
    assert empty["timeout"] is None
    assert empty["prefixes"] == []
    eth0 = parsed["interfaces"][1]
    assert eth0["disabled"] is True
    assert eth0["enable_router_bit"] is True
    assert eth0["timeout"] == 800
    assert eth0["ttl"] == 20000
    assert eth0["prefixes"] == [
        {
            "prefix": "2001:db8::/64",
            "disabled": True,
            "mode": "interface",
            "interface": "eth2",
        },
        {
            "prefix": "2001:db8:1::/64",
            "disabled": False,
            "mode": None,
            "interface": None,
        },
    ]
    assert _mapper("1.4").parse_config(_tree()) == parsed


def test_invalid_route_refresh_is_not_swallowed():
    with pytest.raises(ValueError):
        _mapper("1.5").parse_config({"service": {"ndp-proxy": {"route-refresh": "nope"}}})


def test_empty_tree():
    absent = {"configured": False, "route_refresh": None, "interfaces": []}
    bare = {"configured": True, "route_refresh": None, "interfaces": []}
    assert _mapper("1.4").parse_config({}) == absent
    assert _mapper("1.5").parse_config({"service": {}}) == absent
    # Deleting the last interface leaves a bare `service ndp-proxy` on both
    # labs; it parses as {} and still counts as configured.
    assert _mapper("1.5").parse_config({"service": {"ndp-proxy": {}}}) == bare


def test_bare_root_survives_the_response_model():
    from routers.ndp_proxy.ndp_proxy import NdpProxyConfig

    parsed = _mapper("1.4").parse_config({"service": {"ndp-proxy": {}}})
    assert NdpProxyConfig(**parsed).model_dump() == {
        "configured": True,
        "route_refresh": None,
        "interfaces": [],
    }
    parsed = _mapper("1.4").parse_config({"service": {}})
    assert NdpProxyConfig(**parsed).model_dump()["configured"] is False


def test_full_tree_survives_the_response_model():
    from routers.ndp_proxy.ndp_proxy import NdpProxyConfig

    parsed = _mapper("1.5").parse_config(_tree())
    assert NdpProxyConfig(**parsed).model_dump() == parsed
