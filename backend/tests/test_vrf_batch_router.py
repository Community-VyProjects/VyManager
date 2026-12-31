"""VRF batch route: value checks, version-gate 400s, failed commits, off-loop I/O.

Every VRF static route save goes through this handler (the VRF builder runs
the global static route ops under ``vrf name <vrf>``).
"""

import logging
import threading
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from tests.kept_separator_detail import kept_separator_detail

ROUTER = "routers.vrf.vrf"
VRF = ["vrf", "name", "T-V"]


@pytest.fixture
def commit():
    return {"status": 200, "error": None, "version": "1.4"}


@pytest.fixture
def client(monkeypatch, commit):
    executed = []
    loop_threads = set()
    device_threads = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return commit["version"]

        def get_full_config(self, refresh=False):
            device_threads.append(threading.current_thread())
            return {}

        def execute_batch(self, batch):
            device_threads.append(threading.current_thread())
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.vrf.vrf import router

    app = FastAPI()

    @app.middleware("http")
    async def record_loop(request, call_next):
        loop_threads.add(threading.current_thread())
        return await call_next(request)

    app.include_router(router)
    with TestClient(app) as test_client:
        yield SimpleNamespace(
            http=test_client, executed=executed, loop_threads=loop_threads, device_threads=device_threads
        )


def _post(c, operations):
    return c.http.post("/vyos/vrf/batch", json={"operations": operations})


def test_static_route_ops_reach_the_global_paths(client):
    resp = _post(client, [
        {"op": "set_vrf_static_route_next_hop_distance", "value": "T-V,198.51.100.0/24,192.0.2.1,10"},
        {"op": "set_vrf_static_route_description", "value": "T-V,198.51.100.0/24,T-desc,comma"},
        {"op": "delete_vrf_static", "value": "T-V"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "VRF configuration updated"}, "error": None}
    assert client.executed == [[
        {"op": "set", "path": VRF + [
            "protocols", "static", "route", "198.51.100.0/24", "next-hop", "192.0.2.1", "distance", "10",
        ]},
        {"op": "set", "path": VRF + ["protocols", "static", "route", "198.51.100.0/24", "description", "T-desc,comma"]},
        {"op": "delete", "path": VRF + ["protocols", "static"]},
    ]]


def test_device_calls_run_off_the_event_loop(client):
    assert client.http.get("/vyos/vrf/config").status_code == 200
    assert _post(client, [{"op": "set_vrf", "value": "T-V"}]).status_code == 200
    assert len(client.device_threads) == 2
    for thread in client.device_threads:
        assert thread not in client.loop_threads


@pytest.mark.parametrize("operation", [
    {"op": "set_vrf"},
    {"op": "set_vrf", "value": ""},
    {"op": "set_vrf_static_route_next_hop"},
])
def test_missing_value_is_400(client, operation):
    resp = _post(client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert client.executed == []


@pytest.mark.parametrize("value", ["T-V", "T-V,", ",x"])
def test_short_value_is_400(client, value):
    resp = _post(client, [{"op": "set_vrf_description", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_vrf_description requires 2 values"
    assert client.executed == []


def test_packed_value_with_wrong_arity_is_400(client):
    resp = _post(client, [{"op": "set_vrf_static_route_next_hop_distance", "value": "T-V,198.51.100.0/24"}])
    assert resp.status_code == 400, resp.text
    assert "comma-separated" in resp.json()["detail"]
    assert client.executed == []


@pytest.mark.parametrize("op, value, count, refusal", [
    ("delete_vrf_ospf_redistribute_metric", "T-V,bgp,10", 1, "redistribute bgp,10 is not supported on this device"),
    ("set_vrf_static_route_interface", "T-V,198.51.100.0/24,eth0,10", 2, "interface must be an interface name"),
    # A leaf the mapper alone builds.
    (
        "delete_vrf_dhcpv6_shared_network_option", "T-V,LAN,nis-domain,x", 2,
        "option must be one of: name-server, domain-search, captive-portal, capwap-controller, info-refresh-time, "
        "nis-domain, nis-server, nisplus-domain, nisplus-server, sip-server, sntp-server",
    ),
    # The list is refused, not the domain with the comma.
    (
        "set_vrf_dhcp_ddns_domain", "T-V,nope,example.com,x", None,
        "dynamic-dns-update nope is not supported on this device",
    ),
    (
        "set_vrf_dhcp_ddns_domain", "T-V,nope,,x", None,
        "dynamic-dns-update nope is not supported on this device",
    ),
    # An op of the VRF builder itself: the instance is one of its values.
    ("delete_vrf_ip_protocol_route_map", "T-V,bgp,10", 2, "vrf ip protocol bgp,10 is not supported on this device"),
    ("set_vrf_description", "T V,Hello, world", None,
     "vrf name must not be empty or contain whitespace or control characters"),
])
def test_extra_part_names_the_value_count(client, commit, op, value, count, refusal):
    commit["version"] = "1.5"
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == (kept_separator_detail(op, count, refusal) if count else refusal)
    assert client.executed == []


def test_unknown_op_is_400(client):
    resp = _post(client, [{"op": "no_such_op", "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Unknown operation: no_such_op"


@pytest.mark.parametrize("op, value", [
    ("set_vrf_ospfv3_area_type_stub_default_cost", "T-V,0,10"),
    ("set_vrf_ospfv3_area_type_nssa_default_cost", "T-V,0,10"),
    ("delete_vrf_ospfv3_area_type_stub_default_cost", "T-V,0"),
    ("set_vrf_ospfv3_area_range_cost", "T-V,0,2001:db8::/64,10"),
])
def test_ospfv3_leaf_no_lab_has_is_400(client, op, value):
    """``protocols ospfv3`` has no default-cost or range cost on either lab (#1669)."""
    resp = _post(client, [{"op": "set_vrf_ospfv3_area", "value": "T-V,0"}, {"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Unknown operation: {op}"
    assert client.executed == []


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_unresolvable_protocol_op_is_400(client, commit, version):
    """A packed protocol op whose value does not fit the global method raises
    ArityError in vrf_protocol; the client sent it, so it is a 400 naming the op."""
    commit["version"] = version
    resp = _post(client, [{"op": "set_vrf_ospf_area_type_stub_default_cost", "value": "T-V,0"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == (
        "Operation set_vrf_ospf_area_type_stub_default_cost expects 2 comma-separated value(s), got 1"
    )
    assert client.executed == []


@pytest.mark.parametrize("family", ["ip", "ipv6"])
@pytest.mark.parametrize("value", ["T-V,bgp", "T-V,bgp,", "T-V,,T-RM"])
def test_protocol_route_map_without_both_parts_is_400(client, family, value):
    resp = _post(client, [{"op": f"set_vrf_{family}_protocol_route_map", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation set_vrf_{family}_protocol_route_map requires 3 values"
    assert client.executed == []


@pytest.mark.parametrize("family", ["ip", "ipv6"])
def test_protocol_route_map_sets_the_path(client, family):
    resp = _post(client, [{"op": f"set_vrf_{family}_protocol_route_map", "value": "T-V,bgp,T-RM"}])
    assert resp.status_code == 200, resp.text
    [ops] = client.executed
    assert ops[0]["path"] == ["vrf", "name", "T-V", family, "protocol", "bgp", "route-map", "T-RM"]


# Lab ``allowed:`` lines of ``vrf name <vrf> ip|ipv6 protocol``.
PROTOCOLS = {
    "1.4": {
        "ip": ["any", "babel", "bgp", "connected", "eigrp", "isis", "kernel", "ospf", "rip", "static", "table"],
        "ipv6": ["any", "babel", "bgp", "connected", "isis", "kernel", "ospfv3", "ripng", "static", "table"],
    },
    "1.5": {
        "ip": ["any", "babel", "bgp", "eigrp", "isis", "ospf", "rip", "static"],
        "ipv6": ["any", "babel", "bgp", "isis", "ospfv3", "ripng", "static"],
    },
}


@pytest.mark.parametrize("version, lab", [("1.4", "1.4"), ("1.5", "1.5"), ("2026.09.23-0027-rolling", "1.5")])
def test_protocol_lists_come_from_the_mapper(version, lab):
    from vyos_builders.vrf.vrf_batch_builder import VrfBatchBuilder

    flag = VrfBatchBuilder(version).get_capabilities()["features"]["protocol_route_maps"]
    assert flag["ip_protocols"] == PROTOCOLS[lab]["ip"]
    assert flag["ipv6_protocols"] == PROTOCOLS[lab]["ipv6"]


@pytest.mark.parametrize("family", ["ip", "ipv6"])
@pytest.mark.parametrize("op, value", [
    ("set_vrf_{family}_protocol_route_map", "T-V,connected,T-RM"),
    ("delete_vrf_{family}_protocol_route_map", "T-V,kernel"),
])
def test_1_4_only_protocol_on_1_5_is_400(client, commit, family, op, value):
    commit["version"] = "1.5"
    resp = _post(client, [{"op": op.format(family=family), "value": value}])
    assert resp.status_code == 400, resp.text
    protocol = value.split(",")[1]
    assert resp.json()["detail"] == f"vrf {family} protocol {protocol} is not supported on this device"
    assert client.executed == []


@pytest.mark.parametrize("family", ["ip", "ipv6"])
def test_1_4_only_protocol_on_1_4_sets_and_deletes(client, family):
    resp = _post(client, [
        {"op": f"set_vrf_{family}_protocol_route_map", "value": "T-V,table,T-RM"},
        {"op": f"delete_vrf_{family}_protocol_route_map", "value": "T-V,kernel"},
    ])
    assert resp.status_code == 200, resp.text
    assert client.executed == [[
        {"op": "set", "path": VRF + [family, "protocol", "table", "route-map", "T-RM"]},
        {"op": "delete", "path": VRF + [family, "protocol", "kernel"]},
    ]]


def test_1_5_static_leaf_on_1_4_is_400(client):
    resp = _post(client, [
        {"op": "set_vrf", "value": "T-V"},
        {"op": "set_vrf_static_route_next_hop_segments", "value": "T-V,198.51.100.0/24,192.0.2.1,fc00::1"},
    ])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "protocols static route segments is not supported on this device"
    assert client.executed == []


@pytest.mark.parametrize("operation, node", [
    ({"op": "set_vrf_isis_interface_ti_lfa_level1", "value": "T-V,eth0"}, "interface fast-reroute"),
    ({"op": "delete_vrf_isis_sr_srv6_locator", "value": "T-V"}, "segment-routing srv6"),
    ({"op": "set_vrf_isis_te_export", "value": "T-V"}, "traffic-engineering export"),
    ({"op": "set_vrf_isis_redistribute_ipv4", "value": "T-V,nhrp,level-1"}, "redistribute nhrp"),
    ({"op": "set_vrf_isis_domain_password_md5", "value": "T-V,T-SECRET"}, "domain-password md5"),
])
def test_isis_leaf_1_4_cannot_commit_is_400(client, operation, node):
    resp = _post(client, [{"op": "set_vrf_isis_net", "value": "T-V,49.0001.1921.6800.1002.00"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"{node} is not supported on this device"
    assert client.executed == []


@pytest.mark.parametrize("operation", [
    {"op": "set_vrf_isis_ldp_sync", "value": "T-V"},
    {"op": "set_vrf_isis_ldp_sync_holddown", "value": "T-V,10"},
])
def test_isis_router_level_ldp_sync_is_400(client, operation):
    # FRR on both labs: "LDP-Sync only runs on Default VRF".
    resp = _post(client, [{"op": "set_vrf_isis_net", "value": "T-V,49.0001.1921.6800.1002.00"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "isis ldp-sync is not supported in a VRF"
    assert client.executed == []


@pytest.mark.parametrize("operation, detail", [
    ({"op": "set_vrf_ospf_ldp_sync", "value": "T-V"}, "ospf ldp-sync is not supported in a VRF"),
    ({"op": "set_vrf_ospf_interface_ldp_sync_holddown", "value": "T-V,eth0,10"}, "ospf ldp-sync is not supported in a VRF"),
    ({"op": "set_vrf_ospf_opaque_lsa", "value": "T-V"}, "ospf opaque-lsa is not supported in a VRF"),
    ({"op": "set_vrf_ospf_capability_opaque", "value": "T-V"}, "ospf opaque-lsa is not supported in a VRF"),
    ({"op": "set_vrf_ospf_mpls_te_enable", "value": "T-V"}, "ospf mpls-te is not supported in a VRF"),
    ({"op": "set_vrf_ospf_segment_routing_prefix", "value": "T-V,10.0.0.0/24,5"},
     "ospf segment-routing is not supported in a VRF"),
])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_ospf_default_vrf_only_set_is_400(client, commit, operation, detail, version):
    # Both labs fail these commits below a VRF ("... only supported in default VRF" on 1.5).
    commit["version"] = version
    resp = _post(client, [{"op": "set_vrf_ospf_router_id", "value": "T-V,192.0.2.1"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("op, value", [
    ("delete_vrf_isis_spf_delay_ietf", "T-V,init-delay"),
    ("delete_vrf_isis", "T-V,net"),
    ("set_vrf_isis_te_export", "T-V,extra"),
    ("delete_vrf_ospf", "T-V,area"),
    ("delete_vrf_static", "T-V,x"),
    ("delete_vrf_rpki_expire_interval", "T-V,x"),
    ("set_bind_to_all", "T-V"),
    ("delete_bind_to_all", "T-V"),
])
def test_value_on_a_valueless_op_is_400(client, commit, op, value):
    """The global routes refuse it too; dropping the value would widen the op."""
    commit["version"] = "1.5"
    resp = _post(client, [{"op": op, "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert client.executed == []


@pytest.mark.parametrize("operation, detail", [
    ({"op": "set_vrf_bgp_peer_group_solo", "value": "T-V,PG"}, "peer-group solo is not supported on this device"),
    ({"op": "delete_vrf_bgp_af_redistribute", "value": "T-V,ipv4-unicast,nhrp"},
     "redistribute nhrp is not supported on this device"),
    ({"op": "delete_vrf_bgp_af_redistribute_table", "value": "T-V,ipv6-unicast,10"},
     "redistribute table address-family ipv6-unicast is not supported on this device"),
])
def test_1_5_bgp_leaf_on_1_4_is_400(client, operation, detail):
    resp = _post(client, [{"op": "set_vrf_bgp_system_as", "value": "T-V,65001"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("operation, detail", [
    ({"op": "set_vrf_bgp_parameters_input_queue_limit", "value": "T-V,100"},
     "bgp input-queue-limit is not supported in a VRF"),
    ({"op": "delete_vrf_bgp_parameters_output_queue_limit", "value": "T-V"},
     "bgp output-queue-limit is not supported in a VRF"),
])
def test_global_bgp_leaf_the_vrf_tree_lacks_is_400(client, commit, operation, detail):
    """1.5 has the queue limits on the global tree only."""
    commit["version"] = "1.5"
    resp = _post(client, [{"op": "set_vrf_bgp_system_as", "value": "T-V,65001"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


@pytest.mark.parametrize("operation, detail", [
    ({"op": "set_vrf_ospf_redistribute", "value": "T-V,nhrp"}, "redistribute nhrp is not supported on this device"),
    ({"op": "delete_vrf_ospf_redistribute", "value": "T-V,nhrp"}, "redistribute nhrp is not supported on this device"),
    ({"op": "set_vrf_ospf_redistribute_metric", "value": "T-V,nhrp,10"},
     "redistribute nhrp is not supported on this device"),
    ({"op": "set_vrf_ospf_interface_authentication_null", "value": "T-V,eth0"},
     "interface authentication null is not supported on this device"),
    ({"op": "delete_vrf_ospf_area_virtual_link_authentication_null", "value": "T-V,0,192.0.2.1"},
     "virtual-link authentication null is not supported on this device"),
])
def test_1_5_ospf_leaf_on_1_4_is_400(client, operation, detail):
    resp = _post(client, [{"op": "set_vrf_ospf_router_id", "value": "T-V,192.0.2.1"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert client.executed == []


def test_failed_commit_reports_the_error(client, commit):
    commit.update(status=200, error="Commit failed: T-err")
    resp = _post(client, [{"op": "set_vrf", "value": "T-V"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed: T-err"}


def test_empty_batch_is_500(client):
    resp = _post(client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"


@pytest.mark.parametrize("method,path,body", [
    ("get", "/vyos/vrf/capabilities", None),
    ("get", "/vyos/vrf/config", None),
    ("post", "/vyos/vrf/batch", {"operations": []}),
])
def test_session_400_passes_through(client, monkeypatch, method, path, body):
    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active session")

    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)
    resp = getattr(client.http, method)(path, **({"json": body} if body is not None else {}))
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active session"


def test_builder_fault_is_a_logged_500(client, monkeypatch, caplog):
    """An AttributeError inside a VRF op is a server fault, not a client 400 that leaks its text."""
    def broken(*_args, **_kwargs):
        raise AttributeError("'NoneType' object has no attribute 'get'")

    monkeypatch.setattr("vyos_builders.vrf.vrf_batch_builder.run_vrf_protocol_op", broken)
    with caplog.at_level(logging.ERROR, logger=ROUTER):
        resp = _post(client, [{"op": "delete_vrf_static", "value": "T-V"}])
    assert resp.status_code == 500
    assert resp.json()["detail"] == "Internal server error"
    assert client.executed == []
    faults = [r for r in caplog.records if r.name == ROUTER and r.exc_info]
    assert len(faults) == 1
    assert isinstance(faults[0].exc_info[1], AttributeError)
