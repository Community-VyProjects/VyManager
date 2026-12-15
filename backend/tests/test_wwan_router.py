"""WWAN router: registry config parse, builder capabilities, shared batch dispatch.

GET /config returns ``mapper.parse_config(full_config)`` through the response
models (the ethernet interface-level shape without ``mac``, plus apn,
connect-on-demand and a masked authentication); GET /capabilities is the
builder's; POST /batch runs builder ops through ``run_interface_batch``
(colon-split values, the lab name regex, 400 for missing or short values,
unknown ops and version-gated ops, and no commit when any op is refused).
"""

import ast
import re
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from routers.interfaces.sub_interface_models import (
    DHCPOptionsConfig,
    DHCPv6OptionsConfig,
    IPConfig,
    IPv6Config,
    MirrorConfig,
    SubInterfaceConfig,
)
from routers.interfaces.wwan import (
    WWAN_NAME_PATTERN,
    WwanAuthentication,
    WwanInterfaceConfig,
    WwanInterfacesConfigResponse,
)
from vyos_builders.interfaces.wwan import WwanInterfaceBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces import ethernet_config_parse, pppoe_config_parse, wwan_config_parse
from vyos_mappers.interfaces import wwan as mapper_module
from vyos_mappers.interfaces.ethernet import EthernetInterfaceMapper
from vyos_mappers.interfaces.wwan import WwanInterfaceMapper

MODULE = "routers.interfaces.wwan"
BACKEND = Path(__file__).resolve().parents[1]
ROUTER = BACKEND / "routers/interfaces/wwan.py"
MAPPER = BACKEND / "vyos_mappers/interfaces/wwan.py"
PARSE = BACKEND / "vyos_mappers/interfaces/wwan_config_parse.py"
ROLLING = "2026.09.23-0027-rolling"
BASE = ["interfaces", "wwan", "wwan1"]
URL = "/vyos/wwan"
UNSUPPORTED = "Operation is not supported on this VyOS version: "
SECRET = "s3cret-Pa55:word"

# Every key a row has: the ethernet interface-level set without mac, plus the own leaves.
ROW_KEYS = {
    "name", "type", "addresses", "description", "mtu", "vrf", "disable", "disable_link_detect", "redirect",
    "mirror", "dhcp_options", "dhcpv6_options", "ip", "ipv6", "apn", "connect_on_demand", "authentication",
}


def _full():
    """Every leaf of the lab tree, in device JSON shape."""
    return {
        "address": ["192.0.2.1/24", "2001:db8:5::/64"],
        "description": "uplink",
        "mtu": "1430",
        "vrf": "red",
        "disable": {},
        "disable-link-detect": {},
        "redirect": "eth3",
        "mirror": {"ingress": "eth1", "egress": "eth2"},
        "dhcp-options": {
            "client-id": "client1",
            "default-route-distance": "10",
            "host-name": "host1",
            "mtu": {},
            "no-default-route": {},
            "reject": "192.0.2.9",
            "user-class": "class1",
            "vendor-class-id": "vendor1",
        },
        "dhcpv6-options": {
            "duid": "00:01",
            "no-release": {},
            "no-request-dns": {},
            "no-request-domain-name": {},
            "parameters-only": {},
            "rapid-commit": {},
            "temporary": {},
            "pd": {"0": {"length": "56", "interface": {"eth1": {"address": "1", "sla-id": "2"}}}, "7": {}},
        },
        "ip": {
            "adjust-mss": "clamp-mss-to-pmtu",
            "arp-cache-timeout": "300",
            "disable-arp-filter": {},
            "disable-forwarding": {},
            "enable-arp-accept": {},
            "enable-arp-announce": {},
            "enable-arp-ignore": {},
            "enable-directed-broadcast": {},
            "enable-proxy-arp": {},
            "proxy-arp-pvlan": {},
            "source-validation": "strict",
        },
        "ipv6": {
            "accept-dad": "2",
            "address": {
                "autoconf": {},
                "eui64": ["2001:db8:1::/64", "2001:db8:2::/64"],
                "interface-identifier": "::1:2",
                "no-default-link-local": {},
            },
            "adjust-mss": "1400",
            "base-reachable-time": "30",
            "disable-forwarding": {},
            "dup-addr-detect-transmits": "1",
            "source-validation": "loose",
        },
        "apn": "internet",
        "connect-on-demand": {},
        "authentication": {"username": "user1", "password": SECRET},
    }


FULL_ROW = {
    "name": "wwan1",
    "type": "wwan",
    "addresses": ["192.0.2.1/24", "2001:db8:5::/64"],
    "description": "uplink",
    "mtu": "1430",
    "vrf": "red",
    "disable": True,
    "disable_link_detect": True,
    "redirect": "eth3",
    "mirror": {"configured": True, "ingress": "eth1", "egress": "eth2"},
    "dhcp_options": {
        "client_id": "client1",
        "default_route_distance": "10",
        "host_name": "host1",
        "mtu": True,
        "no_default_route": True,
        "reject": ["192.0.2.9"],
        "user_class": "class1",
        "vendor_class_id": "vendor1",
    },
    "dhcpv6_options": {
        "duid": "00:01",
        "no_release": True,
        "no_request_dns": True,
        "no_request_domain_name": True,
        "parameters_only": True,
        "rapid_commit": True,
        "temporary": True,
        "pd": [
            {"id": "0", "length": "56", "interfaces": [{"name": "eth1", "address": "1", "sla_id": "2"}]},
            # A bare `pd <id>` (it commits on the lab).
            {"id": "7", "length": None, "interfaces": []},
        ],
    },
    "ip": {
        "adjust_mss": "clamp-mss-to-pmtu",
        "arp_cache_timeout": "300",
        "disable_arp_filter": True,
        "disable_forwarding": True,
        "enable_arp_accept": True,
        "enable_arp_announce": True,
        "enable_arp_ignore": True,
        "enable_directed_broadcast": True,
        "enable_proxy_arp": True,
        "proxy_arp_pvlan": True,
        "source_validation": "strict",
    },
    "ipv6": {
        "accept_dad": "2",
        "address_autoconf": True,
        "address_eui64": ["2001:db8:1::/64", "2001:db8:2::/64"],
        "address_interface_identifier": "::1:2",
        "address_no_default_link_local": True,
        "adjust_mss": "1400",
        "base_reachable_time": "30",
        "disable_forwarding": True,
        "dup_addr_detect_transmits": "1",
        "source_validation": "loose",
    },
    "apn": "internet",
    "connect_on_demand": True,
    "authentication": {"username": "user1", "password": "***"},
}

# What a row holds when the interface has nothing but its apn.
EMPTY_SECTIONS = {
    "addresses": [],
    "description": None,
    "mtu": None,
    "vrf": None,
    "disable": False,
    "disable_link_detect": False,
    "redirect": None,
    "mirror": {"configured": False, "ingress": None, "egress": None},
    "dhcp_options": {
        "client_id": None, "default_route_distance": None, "host_name": None, "mtu": False,
        "no_default_route": False, "reject": [], "user_class": None, "vendor_class_id": None,
    },
    "dhcpv6_options": {
        "duid": None, "no_release": False, "no_request_dns": False, "no_request_domain_name": False,
        "parameters_only": False, "rapid_commit": False, "temporary": False, "pd": [],
    },
    "ip": {
        "adjust_mss": None, "arp_cache_timeout": None, "disable_arp_filter": False, "disable_forwarding": False,
        "enable_arp_accept": False, "enable_arp_announce": False, "enable_arp_ignore": False,
        "enable_directed_broadcast": False, "enable_proxy_arp": False, "proxy_arp_pvlan": False,
        "source_validation": None,
    },
    "ipv6": {
        "accept_dad": None, "address_autoconf": False, "address_eui64": [], "address_interface_identifier": None,
        "address_no_default_link_local": False, "adjust_mss": None, "base_reachable_time": None,
        "disable_forwarding": False, "dup_addr_detect_transmits": None, "source_validation": None,
    },
    "connect_on_demand": False,
    "authentication": None,
}

# Bare containers: the node exists and holds nothing (what deleting the last leaf leaves behind).
BARE = {"apn": "internet", "dhcp-options": {}, "dhcpv6-options": {}, "mirror": {}, "ip": {}, "ipv6": {"address": {}}}


def _tree():
    return {
        "interfaces": {
            "wwan": {
                "wwan1": _full(),
                "wwan2": dict(BARE),
                "wwan3": {"apn": "internet", "address": "dhcp", "authentication": {"username": "user1"}},
            },
            # A neighbour type the walk must not read.
            "ethernet": {"eth1": {"description": "physical"}},
        },
    }


def _mapper(version):
    return cast(WwanInterfaceMapper, CommandMapperRegistry.get_mapper("interface_wwan", version))


@pytest.fixture
def commit():
    return {"status": 200, "error": None}


def _client(monkeypatch, commit, version, tree=None, session_error=None):
    executed, refreshes = [], []

    class Service:
        def get_version(self):
            return version

        def get_full_config(self, refresh=False):
            refreshes.append(refresh)
            return tree if tree is not None else {}

        def execute_batch(self, batch):
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            if commit.get("raise"):
                raise commit["raise"]
            executed.append([(item["op"], item["path"]) for item in batch.get_operations()])
            return SimpleNamespace(status=commit["status"], result=None, error=commit["error"])

    async def allow(_request, _feature):
        return None

    def session(_request):
        if session_error:
            raise session_error
        return Service()

    monkeypatch.setattr(f"{MODULE}.require_read_permission", allow)
    monkeypatch.setattr(f"{MODULE}.require_write_permission", allow)
    monkeypatch.setattr(f"{MODULE}.get_session_vyos_service", session)
    from routers.interfaces.wwan import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app), executed, refreshes


def _batch(client, *ops, interface="wwan1"):
    return client.post(f"{URL}/batch", json={
        "interface": interface,
        "operations": [{"op": op, "value": value} if value is not None else {"op": op} for op, value in ops],
    })


# ==================== GET /config ====================


@pytest.mark.parametrize("version", ["1.4.3", ROLLING])
def test_get_config_returns_every_leaf_through_the_response_model(monkeypatch, commit, version):
    client, _, refreshes = _client(monkeypatch, commit, version, _tree())
    response = client.get(f"{URL}/config?refresh=true")
    assert response.status_code == 200
    body = response.json()
    assert body == _mapper(version).parse_config(_tree())
    assert set(body) == {"interfaces", "total"}
    assert body["total"] == 3
    assert [row["name"] for row in body["interfaces"]] == ["wwan1", "wwan2", "wwan3"]
    assert body["interfaces"][0] == FULL_ROW
    assert refreshes == [True]


def test_stored_password_never_leaves_the_backend(monkeypatch, commit):
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert SECRET not in response.text
    wwan1, wwan2, wwan3 = response.json()["interfaces"]
    assert wwan1["authentication"] == {"username": "user1", "password": "***"}
    # No authentication node: the section is None, not an empty object.
    assert wwan2["authentication"] is None
    # A username without a password: no mask.
    assert wwan3["authentication"] == {"username": "user1", "password": None}
    assert SECRET not in repr(_mapper(ROLLING).parse_config(_tree()))


def test_mask_is_the_one_shared_constant():
    assert wwan_config_parse.MASKED_SECRET is ethernet_config_parse.MASKED_SECRET
    assert wwan_config_parse.MASKED_SECRET == pppoe_config_parse.MASKED_SECRET == "***"
    assert "MASKED_SECRET =" not in PARSE.read_text()
    assert '"***"' not in PARSE.read_text()


def test_bare_containers_are_read_by_key_membership(monkeypatch, commit):
    client, _, _ = _client(monkeypatch, commit, "1.4.3", _tree())
    _, wwan2, wwan3 = client.get(f"{URL}/config").json()["interfaces"]
    # A bare `mirror {}` still exists; the screen deletes that node by this flag.
    assert wwan2["mirror"] == {"configured": True, "ingress": None, "egress": None}
    assert wwan2 == {
        "name": "wwan2", "type": "wwan", "apn": "internet", **EMPTY_SECTIONS,
        "mirror": {"configured": True, "ingress": None, "egress": None},
    }
    assert wwan3 == {
        "name": "wwan3", "type": "wwan", "apn": "internet", **EMPTY_SECTIONS,
        "addresses": ["dhcp"], "authentication": {"username": "user1", "password": None},
    }


def test_flags_are_bools_and_multi_leaves_are_lists():
    wwan1, wwan2, wwan3 = _mapper("1.4.3").parse_config(_tree())["interfaces"]
    for key in ("disable", "disable_link_detect", "connect_on_demand"):
        assert wwan1[key] is True and wwan2[key] is False, key
    assert wwan1["dhcp_options"]["mtu"] is True and wwan2["dhcp_options"]["mtu"] is False
    assert wwan1["dhcp_options"]["no_default_route"] is True
    # One value of a multi: leaf comes back from the device as a string.
    assert wwan1["dhcp_options"]["reject"] == ["192.0.2.9"]
    assert wwan3["addresses"] == ["dhcp"]
    assert wwan1["ipv6"]["address_eui64"] == ["2001:db8:1::/64", "2001:db8:2::/64"]


def test_row_keys_are_the_ethernet_interface_level_without_mac():
    for row in _mapper(ROLLING).parse_config(_tree())["interfaces"]:
        assert set(row) == ROW_KEYS, row["name"]
    assert set(WwanInterfaceConfig.model_fields) == ROW_KEYS
    assert "mac" not in WwanInterfaceConfig.model_fields
    assert not issubclass(WwanInterfaceConfig, SubInterfaceConfig)
    assert set(SubInterfaceConfig.model_fields) - {"mac"} == ROW_KEYS - {
        "name", "type", "apn", "connect_on_demand", "authentication",
    }
    assert set(WwanAuthentication.model_fields) == {"username", "password"}
    assert set(WwanInterfacesConfigResponse.model_fields) == {"interfaces", "total"}
    # A stray leaf of another type under the interface is not read into the row.
    stray = {"interfaces": {"wwan": {"wwan1": {"apn": "internet", "mac": "00:53:00:00:00:01", "vif": {"10": {}}}}}}
    (row,) = _mapper(ROLLING).parse_config(stray)["interfaces"]
    assert set(row) == ROW_KEYS


def test_shared_sections_use_the_shared_response_models():
    fields = WwanInterfaceConfig.model_fields
    for key, model in (
        ("mirror", MirrorConfig), ("dhcp_options", DHCPOptionsConfig), ("dhcpv6_options", DHCPv6OptionsConfig),
        ("ip", IPConfig), ("ipv6", IPv6Config),
    ):
        assert fields[key].annotation is model, key


def test_parse_shape_is_the_ethernet_shape_for_shared_leaves():
    """Field-for-field: the screen reuses the ethernet form types."""
    ethernet_mapper = cast(EthernetInterfaceMapper, CommandMapperRegistry.get_mapper("interface_ethernet", ROLLING))
    for name in ("wwan1", "wwan2", "wwan3"):
        config = _tree()["interfaces"]["wwan"][name]
        (own,) = _mapper(ROLLING).parse_config({"interfaces": {"wwan": {name: config}}})["interfaces"]
        (ethernet,) = ethernet_mapper.parse_config({"interfaces": {"ethernet": {name: config}}})["interfaces"]
        for key in ROW_KEYS - {"name", "type", "apn", "connect_on_demand", "authentication"}:
            assert own[key] == ethernet[key], (name, key)


def test_parse_imports_the_ethernet_walk_helpers():
    source = PARSE.read_text()
    for helper in ("config_list", "config_section", "config_value", "parse_dhcp_options", "parse_dhcpv6_options",
                   "parse_ip", "parse_ipv6", "parse_mirror"):
        assert getattr(wwan_config_parse, helper) is getattr(ethernet_config_parse, helper), helper
    assert "by_vrf" not in source and "by_type" not in source
    functions = {node.name for node in ast.walk(ast.parse(source)) if isinstance(node, ast.FunctionDef)}
    assert functions == {"_parse_authentication", "_interface", "parse_config"}


@pytest.mark.parametrize("full_config", [{}, {"interfaces": {}}, {"interfaces": {"wwan": {}}}, {"interfaces": {"wwan": "x"}}])
def test_parse_config_without_interfaces(full_config):
    assert _mapper("1.4.3").parse_config(full_config) == {"interfaces": [], "total": 0}


def test_get_config_goes_through_the_registry_mapper(monkeypatch, commit):
    """A hand walk in the handler would not see this parse."""
    marker = {"interfaces": [{"name": "wwan9", "type": "wwan"}], "total": 1}
    monkeypatch.setattr(WwanInterfaceMapper, "parse_config", lambda self, full_config: marker)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    body = client.get(f"{URL}/config").json()
    assert body["total"] == 1 and [row["name"] for row in body["interfaces"]] == ["wwan9"]


def test_get_config_parse_failure_is_500(monkeypatch, commit):
    def boom(self, full_config):
        raise RuntimeError("boom")

    monkeypatch.setattr(WwanInterfaceMapper, "parse_config", boom)
    client, _, _ = _client(monkeypatch, commit, ROLLING, _tree())
    response = client.get(f"{URL}/config")
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}


# ==================== GET /capabilities ====================


@pytest.mark.parametrize("version,supported", [("1.4.3", False), (ROLLING, True)])
def test_capabilities_route_is_the_builder(monkeypatch, commit, version, supported):
    client, _, _ = _client(monkeypatch, commit, version)
    response = client.get(f"{URL}/capabilities")
    assert response.status_code == 200
    body = response.json()
    assert body == WwanInterfaceBatchBuilder(version).get_capabilities()
    assert {key: value["supported"] for key, value in body["features"].items()} == {
        "address_ipv6_network": supported,
        "dhcpv6_no_request_dns": supported,
        "dhcpv6_no_request_domain_name": supported,
        "ipv6_interface_identifier": supported,
    }
    assert body["ranges"]["mtu"] == {"min": 68, "max": 1500}
    assert body["defaults"]["mtu"] == "1430"
    assert body["limits"] == {"authentication_username": 128, "authentication_password": 512 if supported else 128}
    assert "version_info" not in body


# ==================== POST /batch ====================


def test_batch_splits_values_onto_builder_paths(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(
        client,
        ("set_apn", "internet"),
        ("set_authentication_username", "user1"),
        ("set_authentication_password", "a:b:c"),
        ("set_connect_on_demand", None),
        ("set_interface_description", "uplink: primary"),
        ("set_interface_address", "2001:db8::1/64"),
        ("delete_interface_address", "dhcp"),
        ("set_interface_mtu", "1430"),
        ("delete_interface_mtu", None),
        ("set_interface_vrf", "red"),
        ("set_interface_disable", None),
        ("set_disable_link_detect", None),
        ("set_redirect", "eth3"),
        ("set_mirror_ingress", "eth1"),
        ("delete_mirror", None),
        ("set_dhcp_options_client_id", "00:53:00"),
        ("set_dhcp_options_mtu", None),
        ("set_dhcp_options_reject", "192.0.2.0/24"),
        ("set_dhcpv6_options_pd", "0"),
        ("set_dhcpv6_options_pd_length", "0:56"),
        ("set_dhcpv6_options_pd_interface", "0:eth1"),
        ("set_dhcpv6_options_pd_interface_address", "0:eth1:1"),
        ("set_dhcpv6_options_pd_interface_sla_id", "0:eth1:2"),
        ("delete_dhcpv6_options_pd_interface_sla_id", "0:eth1"),
        ("delete_dhcpv6_options_pd_interface", "0:eth1"),
        ("delete_dhcpv6_options_pd", "0"),
        ("set_ip_adjust_mss", "clamp-mss-to-pmtu"),
        ("set_ipv6_address_eui64", "2001:db8:1::/64"),
        ("delete_ipv6_address", None),
        ("delete_ipv6", None),
        ("delete_ip", None),
        ("delete_dhcp_options", None),
        ("delete_dhcpv6_options", None),
        ("delete_authentication", None),
        ("delete_apn", None),
    )
    assert response.status_code == 200
    assert response.json() == {"success": True, "data": None, "error": None}
    pd = BASE + ["dhcpv6-options", "pd", "0"]
    assert executed == [[
        ("set", BASE + ["apn", "internet"]),
        ("set", BASE + ["authentication", "username", "user1"]),
        ("set", BASE + ["authentication", "password", "a:b:c"]),
        ("set", BASE + ["connect-on-demand"]),
        ("set", BASE + ["description", "uplink: primary"]),
        ("set", BASE + ["address", "2001:db8::1/64"]),
        ("delete", BASE + ["address", "dhcp"]),
        ("set", BASE + ["mtu", "1430"]),
        ("delete", BASE + ["mtu"]),
        ("set", BASE + ["vrf", "red"]),
        ("set", BASE + ["disable"]),
        ("set", BASE + ["disable-link-detect"]),
        ("set", BASE + ["redirect", "eth3"]),
        ("set", BASE + ["mirror", "ingress", "eth1"]),
        ("delete", BASE + ["mirror"]),
        ("set", BASE + ["dhcp-options", "client-id", "00:53:00"]),
        ("set", BASE + ["dhcp-options", "mtu"]),
        ("set", BASE + ["dhcp-options", "reject", "192.0.2.0/24"]),
        ("set", pd),
        ("set", pd + ["length", "56"]),
        ("set", pd + ["interface", "eth1"]),
        ("set", pd + ["interface", "eth1", "address", "1"]),
        ("set", pd + ["interface", "eth1", "sla-id", "2"]),
        ("delete", pd + ["interface", "eth1", "sla-id"]),
        ("delete", pd + ["interface", "eth1"]),
        ("delete", pd),
        ("set", BASE + ["ip", "adjust-mss", "clamp-mss-to-pmtu"]),
        ("set", BASE + ["ipv6", "address", "eui64", "2001:db8:1::/64"]),
        ("delete", BASE + ["ipv6", "address"]),
        ("delete", BASE + ["ipv6"]),
        ("delete", BASE + ["ip"]),
        ("delete", BASE + ["dhcp-options"]),
        ("delete", BASE + ["dhcpv6-options"]),
        ("delete", BASE + ["authentication"]),
        ("delete", BASE + ["apn"]),
    ]]


@pytest.mark.parametrize(
    "op,value,detail",
    [
        ("set_interface_mtu", None, "Operation 'set_interface_mtu' requires a value"),
        ("set_interface_mtu", "", "Operation 'set_interface_mtu' requires a value"),
        ("set_apn", None, "Operation 'set_apn' requires a value"),
        ("set_apn", "", "Operation 'set_apn' requires a value"),
        ("set_authentication_username", "", "Operation 'set_authentication_username' requires a value"),
        ("set_authentication_password", None, "Operation 'set_authentication_password' requires a value"),
        ("delete_interface_address", None, "Operation 'delete_interface_address' requires a value"),
        ("set_dhcpv6_options_pd", "", "Operation 'set_dhcpv6_options_pd' requires a value"),
        ("set_dhcpv6_options_pd_length", "0", "Operation 'set_dhcpv6_options_pd_length' requires value in 'param1:param2' format"),
        ("set_dhcpv6_options_pd_length", "0:", "Operation 'set_dhcpv6_options_pd_length' requires value in 'param1:param2' format"),
        ("set_dhcpv6_options_pd_interface_sla_id", "0:eth1",
         "Operation 'set_dhcpv6_options_pd_interface_sla_id' requires value in 'param1:param2:param3' format"),
        ("set_nope", "1", "Unknown operation: set_nope"),
        # A bare interface node: the device refuses one without apn.
        ("set_interface", None, "Unknown operation: set_interface"),
        # Ops the beta builder had and the ethernet op names replaced.
        ("set_description", "uplink", "Unknown operation: set_description"),
        ("set_address", "192.0.2.1/24", "Unknown operation: set_address"),
        ("delete_address_all", None, "Unknown operation: delete_address_all"),
        ("set_mtu", "1430", "Unknown operation: set_mtu"),
        ("set_vrf", "red", "Unknown operation: set_vrf"),
        ("set_disable", None, "Unknown operation: set_disable"),
        ("set_auth_username", "user1", "Unknown operation: set_auth_username"),
        ("set_auth_password", "pw", "Unknown operation: set_auth_password"),
        ("set_dhcp_mtu", "1400", "Unknown operation: set_dhcp_mtu"),
        ("set_dhcp_client_id", "c1", "Unknown operation: set_dhcp_client_id"),
        ("set_dhcpv6_duid", "00:01", "Unknown operation: set_dhcpv6_duid"),
        ("set_dhcpv6_pd_instance", "0", "Unknown operation: set_dhcpv6_pd_instance"),
        ("delete_dhcpv6_pd_all", None, "Unknown operation: delete_dhcpv6_pd_all"),
        ("delete_ipv6_address_eui64_all", None, "Unknown operation: delete_ipv6_address_eui64_all"),
        # Leaves the wwan tree does not have on either lab.
        ("set_interface_mac", "00:53:00:00:00:01", "Unknown operation: set_interface_mac"),
        ("set_vif", "100", "Unknown operation: set_vif"),
        ("set_source_interface", "eth1", "Unknown operation: set_source_interface"),
        ("set_interface_speed", "1000", "Unknown operation: set_interface_speed"),
        ("_mapper", None, "Invalid operation: _mapper"),
        ("_versioned_path", "x", "Invalid operation: _versioned_path"),
        ("get_capabilities", None, "Invalid operation: get_capabilities"),
    ],
)
def test_batch_rejects_bad_ops_without_commit(monkeypatch, commit, op, value, detail):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    assert executed == []


@pytest.mark.parametrize(
    "op,value,node",
    [
        ("set_dhcpv6_options_no_request_dns", None, "dhcpv6-options no-request-dns"),
        ("delete_dhcpv6_options_no_request_dns", None, "dhcpv6-options no-request-dns"),
        ("set_dhcpv6_options_no_request_domain_name", None, "dhcpv6-options no-request-domain-name"),
        ("delete_dhcpv6_options_no_request_domain_name", None, "dhcpv6-options no-request-domain-name"),
        ("set_ipv6_address_interface_identifier", "::1:2", "ipv6 address interface-identifier"),
        ("delete_ipv6_address_interface_identifier", None, "ipv6 address interface-identifier"),
    ],
)
def test_v15_only_ops_are_400_on_14_without_commit(monkeypatch, commit, op, value, node):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"), (op, value))
    assert response.status_code == 400
    assert response.json()["detail"] == f"{UNSUPPORTED}wwan {node} is not supported on this device"
    assert executed == []


def test_v15_only_ops_commit_on_rolling(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(
        client,
        ("set_dhcpv6_options_no_request_dns", None),
        ("delete_dhcpv6_options_no_request_domain_name", None),
        ("set_ipv6_address_interface_identifier", "::1:2"),
        ("delete_ipv6_address_interface_identifier", None),
    )
    assert response.status_code == 200
    assert executed == [[
        ("set", BASE + ["dhcpv6-options", "no-request-dns"]),
        ("delete", BASE + ["dhcpv6-options", "no-request-domain-name"]),
        ("set", BASE + ["ipv6", "address", "interface-identifier", "::1:2"]),
        ("delete", BASE + ["ipv6", "address", "interface-identifier"]),
    ]]


def test_failed_commit_is_success_false(monkeypatch, commit):
    commit.update(status=400, error='No APN configured for "wwan1"!')
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 200
    assert response.json() == {"success": False, "data": None, "error": 'No APN configured for "wwan1"!'}


def test_empty_batch_stays_500(monkeypatch, commit):
    client, executed, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client)
    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert executed == []


def test_commit_exception_is_500(monkeypatch, commit):
    commit.update({"raise": RuntimeError("device unreachable")})
    client, _, _ = _client(monkeypatch, commit, "1.4.3")
    response = _batch(client, ("set_interface_description", "uplink"))
    assert response.status_code == 500
    assert response.json()["detail"] == "Internal server error"


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", f"{URL}/capabilities", None),
        ("get", f"{URL}/config", None),
        ("post", f"{URL}/batch", {"interface": "wwan1", "operations": [{"op": "delete_interface"}]}),
    ],
)
def test_no_session_400_passes_through(monkeypatch, commit, method, path, body):
    error = HTTPException(status_code=400, detail="No active VyOS session")
    client, executed, _ = _client(monkeypatch, commit, "1.4.3", session_error=error)
    response = client.request(method.upper(), path, json=body)
    assert response.status_code == 400
    assert response.json()["detail"] == "No active VyOS session"
    assert executed == []


def test_router_builds_no_paths_and_has_no_op_ladder():
    source = ROUTER.read_text()
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef):
            for inner in ast.walk(node):
                assert not isinstance(inner, (ast.Import, ast.ImportFrom)), node.name
        if isinstance(node, ast.Try):
            caught = [ast.unparse(handler.type) if handler.type else "" for handler in node.handlers]
            assert caught[0] == "HTTPException", caught
    assert "op_type ==" not in source
    assert "full_config.get(" not in source
    assert "wwan_versions" not in source
    assert "parse_interfaces_of_type" not in source
    assert "| Operation |" not in source and "set_auth_username" not in source
    assert 'CommandMapperRegistry.get_mapper("interface_wwan"' in source
    assert "WwanInterfacesConfigResponse(**mapper.parse_config(full_config))" in source
    assert "name_pattern=WWAN_NAME_PATTERN" in source
    assert "WwanInterfaceBatchBuilder(version=service.get_version())" in source
    assert "create_wwan_batch" not in source
    assert "FeatureGroup.WWAN" in source
    assert "await run_in_threadpool(service.get_full_config, refresh)" in source


def test_name_pattern_is_the_lab_tag_regex_defined_once():
    assert WWAN_NAME_PATTERN == r"wwan[0-9]+"
    assert WWAN_NAME_PATTERN is mapper_module.WWAN_NAME_PATTERN
    assert re.fullmatch(WWAN_NAME_PATTERN, "wwan0")
    assert "wwan[" not in ROUTER.read_text()
    assert MAPPER.read_text().count('r"wwan[0-9]+"') == 1


@pytest.mark.parametrize("name", ["", " ", "wwan1a", "eth0", "wwan1\n", "wwan", "wwanX", "wwan1.100", "WWAN1", "wwan1;x", " wwan1"])
def test_batch_rejects_a_name_the_lab_regex_refuses(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid interface name"
    assert executed == []


@pytest.mark.parametrize("name", ["wwan0", "wwan1", "wwan98", "wwan00"])
def test_batch_accepts_every_lab_name_form(monkeypatch, commit, name):
    client, executed, _ = _client(monkeypatch, commit, ROLLING)
    response = _batch(client, ("delete_interface", None), interface=name)
    assert response.status_code == 200
    assert executed == [[("delete", ["interfaces", "wwan", name])]]
