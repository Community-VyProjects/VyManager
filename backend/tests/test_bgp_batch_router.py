"""BGP batch route: comma-split args, HTTP 400 on a missing value.

execute_batch runs through run_in_threadpool (locked in
test_batch_off_event_loop.py). These tests drive the handler end to end with a
stub service so the emitted ops and the 400 paths are checked.
"""

from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROUTER = "routers.bgp.bgp"
BASE = ["protocols", "bgp"]


@pytest.fixture
def commit():
    """Commit result the stub service returns; a test flips it with update()."""
    return {"status": 200, "error": None}


@pytest.fixture
def client(monkeypatch, commit):
    executed = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return "1.4"

        def execute_batch(self, batch):
            if batch.is_empty():
                raise ValueError("Cannot execute empty batch")
            executed.append(batch.get_operations())
            return SimpleNamespace(status=commit["status"], result="", error=commit["error"])

    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: Service())

    from routers.bgp.bgp import router

    app = FastAPI()
    app.include_router(router)
    return TestClient(app), executed


def _post(test_client, operations):
    return test_client.post("/vyos/bgp/batch", json={"operations": operations})


def test_batch_splits_values_onto_builder_args(client):
    test_client, executed = client
    resp = _post(test_client, [
        {"op": "set_parameters_log_neighbor_changes"},
        {"op": "set_system_as", "value": "65000"},
        {"op": "set_neighbor_remote_as", "value": "192.0.2.1,65100"},
        {"op": "set_af_redistribute_metric", "value": "ipv4-unicast,connected,10"},
    ])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "BGP configuration updated"}, "error": None}
    assert executed == [[
        {"op": "set", "path": BASE + ["parameters", "log-neighbor-changes"]},
        {"op": "set", "path": BASE + ["system-as", "65000"]},
        {"op": "set", "path": BASE + ["neighbor", "192.0.2.1", "remote-as", "65100"]},
        {"op": "set", "path": BASE + ["address-family", "ipv4-unicast", "redistribute", "connected", "metric", "10"]},
    ]]


def test_batch_keeps_a_comma_in_the_last_value(client):
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_neighbor_description", "value": "192.0.2.1,uplink, primary"}])
    assert resp.status_code == 200, resp.text
    assert executed == [[
        {"op": "set", "path": BASE + ["neighbor", "192.0.2.1", "description", "uplink, primary"]},
    ]]


@pytest.mark.parametrize("operation", [
    {"op": "set_system_as"},
    {"op": "set_system_as", "value": ""},
    {"op": "set_neighbor_remote_as"},
    {"op": "delete_neighbor", "value": ""},
])
def test_batch_missing_value_is_400(client, operation):
    test_client, executed = client
    resp = _post(test_client, [operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} requires a value"
    assert executed == []


@pytest.mark.parametrize("operation", [
    {"op": "set_parameters_log_neighbor_changes", "value": "true"},
    {"op": "delete_system_as", "value": "65000"},
    {"op": "delete_parameters_bestpath", "value": "med"},
    {"op": "delete_timers_holdtime", "value": "90"},
])
def test_batch_value_on_zero_arg_op_is_400(client, operation):
    """A value on a zero-arg op is 400, not the op run with the value dropped."""
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_system_as", "value": "65000"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {operation['op']} takes no value"
    assert executed == []


@pytest.mark.parametrize("value", ["192.0.2.1", "192.0.2.1,", ",65100"])
def test_batch_short_value_is_400(client, value):
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_neighbor_remote_as", "value": value}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_neighbor_remote_as requires 2 values"
    assert executed == []


@pytest.mark.parametrize("op, detail", [
    ("no_such_op", "Unknown operation: no_such_op"),
    ("_mapper", "Invalid operation: _mapper"),
    ("get_capabilities", "Invalid operation: get_capabilities"),
])
def test_batch_unknown_op_is_400(client, op, detail):
    test_client, executed = client
    resp = _post(test_client, [{"op": op, "value": "x"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert executed == []


def test_batch_missing_leaf_on_version_is_400(client):
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_parameters_as_notation", "value": "asdot"}])
    assert resp.status_code == 400, resp.text
    assert "not supported" in resp.json()["detail"]
    assert executed == []


@pytest.mark.parametrize("operation, detail", [
    ({"op": "set_neighbor_local_role", "value": "192.0.2.1,transit"},
     "local-role transit is not supported on this device"),
    ({"op": "set_peer_group_local_role_strict", "value": "PG91,transit"},
     "local-role transit is not supported on this device"),
    ({"op": "set_bmp_target_monitor", "value": "T1,ipv4-multicast,pre-policy"},
     "BMP monitor address-family ipv4-multicast is not supported on this device"),
    ({"op": "delete_bmp_target_monitor", "value": "T1,l2vpn-evpn,pre-policy"},
     "BMP monitor address-family l2vpn-evpn is not supported on this device"),
    ({"op": "set_af_l2vpn_evpn_vni", "value": "16777216"}, "vni must be a number from 1 to 16777215"),
    ({"op": "set_af_l2vpn_evpn_vni_rd", "value": "0,65010:1"}, "vni must be a number from 1 to 16777215"),
    ({"op": "set_af_l2vpn_evpn_ead_es_frag_evi_limit", "value": "1001"},
     "ead-es-frag evi-limit must be a number from 1 to 1000"),
    ({"op": "set_peer_group_path_attribute_discard", "value": "PG91,256"},
     "path-attribute discard must be a number from 1 to 255"),
    ({"op": "set_neighbor_path_attribute_treat_as_withdraw", "value": "192.0.2.1,0"},
     "path-attribute treat-as-withdraw must be a number from 1 to 255"),
    ({"op": "set_af_l2vpn_evpn_advertise_pip", "value": "192.0.2.091"}, "advertise-pip must be an IPv4 address"),
    ({"op": "set_af_l2vpn_evpn_rd", "value": "65010:1 65010:2"},
     "rd must not be empty or contain whitespace or control characters"),
    ({"op": "set_af_local_install_interface", "value": "ipv4-flowspec,dum 91"},
     "local-install interface must be an interface name"),
    ({"op": "set_neighbor_interface_source_interface", "value": "192.0.2.1,dum'92"},
     "interface source-interface must be an interface name"),
    ({"op": "set_neighbor_interface_source_interface", "value": "dum91,dum92"},
     "interface source-interface needs a neighbor that is an IP address"),
    ({"op": "set_srv6_locator", "value": "LOC 1"},
     "srv6 locator must not be empty or contain whitespace or control characters"),
    ({"op": "set_interface_mpls_forwarding", "value": "dum 91"}, "interface must be an interface name"),
    ({"op": "delete_interface", "value": "dum'91"}, "interface must be an interface name"),
    ({"op": "set_af_l2vpn_evpn_advertise_ipv4_unicast_route_map", "value": "RM 1"},
     "advertise ipv4 unicast route-map must not be empty or contain whitespace or control characters"),
    ({"op": "set_af_l2vpn_evpn_vni", "value": "0100"}, "vni must be a number from 1 to 16777215"),
    ({"op": "set_system_as", "value": "0"}, "system-as must be a number from 1 to 4294967294"),
    ({"op": "set_neighbor_remote_as", "value": "192.0.2.1,0"}, "remote-as must be a number from 1 to 4294967294"),
    ({"op": "set_af_network", "value": "ipv4-unicast,198.51.100.1/24"},
     "network must be an IPv4 prefix with no host bits set"),
    ({"op": "set_neighbor_update_source", "value": "192.0.2.1,dum 0"},
     "update-source must be an IP address or an interface name"),
    ({"op": "set_parameters_router_id", "value": "192.0.2.256"}, "parameters router-id must be an IPv4 address"),
    ({"op": "set_af_network_path_limit", "value": "ipv6-unicast,2001:db8::/48,256"},
     "network path-limit must be a number from 0 to 255"),
    ({"op": "set_af_network_path_limit", "value": "ipv4-unicast,198.51.100.0/24,5"},
     "network path-limit is not supported for address-family ipv4-unicast on this device"),
    ({"op": "set_listen_limit", "value": "5001"}, "listen limit must be a number from 1 to 5000"),
])
def test_batch_value_the_device_refuses_is_400(client, operation, detail):
    """A value check on the mapper answers 400 before anything is committed."""
    test_client, executed = client
    resp = _post(test_client, [{"op": "set_system_as", "value": "65000"}, operation])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == detail
    assert executed == []


def test_batch_new_ops_reach_the_device_paths(client):
    test_client, executed = client
    evpn = BASE + ["address-family", "l2vpn-evpn"]
    resp = _post(test_client, [
        {"op": "set_af_l2vpn_evpn_advertise_pip", "value": "192.0.2.91"},
        {"op": "set_af_l2vpn_evpn_vni_route_target_both", "value": "100,65010:1"},
        {"op": "set_af_l2vpn_evpn_advertise_ipv4_unicast"},
        {"op": "delete_af_l2vpn_evpn_advertise_pip"},
        {"op": "set_neighbor_local_as_no_prepend", "value": "192.0.2.1,65010"},
        {"op": "delete_neighbor_local_as_no_prepend_replace_as", "value": "192.0.2.1,65010"},
        {"op": "delete_peer_group_path_attribute_discard", "value": "PG91,10"},
        {"op": "set_neighbor_interface_source_interface", "value": "192.0.2.1,dum92"},
        {"op": "delete_af_l2vpn_evpn_vni", "value": "0100"},
        {"op": "set_af_l2vpn_evpn_vni_advertise_svi_ip", "value": "0100"},
        {"op": "delete_timers"},
        {"op": "delete_af_route_map", "value": "ipv4-unicast"},
        {"op": "delete_bmp_target_monitor_afi", "value": "T1,ipv6-unicast"},
    ])
    assert resp.status_code == 200, resp.text
    neighbor = BASE + ["neighbor", "192.0.2.1"]
    assert executed == [[
        {"op": "set", "path": evpn + ["advertise-pip", "192.0.2.91"]},
        {"op": "set", "path": evpn + ["vni", "100", "route-target", "both", "65010:1"]},
        {"op": "set", "path": evpn + ["advertise", "ipv4", "unicast"]},
        {"op": "delete", "path": evpn + ["advertise-pip"]},
        {"op": "set", "path": neighbor + ["local-as", "65010", "no-prepend"]},
        {"op": "delete", "path": neighbor + ["local-as", "65010", "no-prepend", "replace-as"]},
        {"op": "delete", "path": BASE + ["peer-group", "PG91", "path-attribute", "discard", "10"]},
        {"op": "set", "path": neighbor + ["interface", "source-interface", "dum92"]},
        {"op": "delete", "path": evpn + ["vni", "0100"]},
        {"op": "set", "path": evpn + ["vni", "0100", "advertise-svi-ip"]},
        {"op": "delete", "path": BASE + ["timers"]},
        {"op": "delete", "path": BASE + ["address-family", "ipv4-unicast", "route-map"]},
        {"op": "delete", "path": BASE + ["bmp", "target", "T1", "monitor", "ipv6-unicast"]},
    ]]


def test_batch_failed_commit_returns_error_without_data(client, commit):
    test_client, executed = client
    commit.update(status=400, error="Commit failed")
    resp = _post(test_client, [{"op": "set_parameters_log_neighbor_changes"}])
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}
    assert len(executed) == 1


def test_batch_empty_is_500(client):
    """execute_batch raises ValueError for an empty batch; that stays a 500."""
    test_client, executed = client
    resp = _post(test_client, [])
    assert resp.status_code == 500, resp.text
    assert resp.json()["detail"] == "Internal server error"
    assert executed == []


@pytest.mark.parametrize("method, path", [
    ("get", "/vyos/bgp/capabilities"),
    ("get", "/vyos/bgp/config"),
    ("post", "/vyos/bgp/batch"),
])
def test_session_lookup_http_error_is_not_a_500(monkeypatch, method, path):
    async def allow(*_args, **_kwargs):
        return None

    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active instance")

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", no_session)

    from routers.bgp.bgp import router

    app = FastAPI()
    app.include_router(router)
    test_client = TestClient(app)
    kwargs = {"json": {"operations": []}} if method == "post" else {}
    resp = getattr(test_client, method)(path, **kwargs)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active instance"


@pytest.mark.parametrize("method, path, kind", [
    ("get", "/vyos/bgp/capabilities", "read"),
    ("get", "/vyos/bgp/config", "read"),
    ("post", "/vyos/bgp/batch", "write"),
])
def test_routes_check_the_bgp_permission(monkeypatch, method, path, kind):
    from rbac_permissions import FeatureGroup

    seen = []

    def recorder(name):
        async def check(_request, feature):
            seen.append((name, feature))
            raise HTTPException(status_code=403, detail="Forbidden")
        return check

    monkeypatch.setattr(f"{ROUTER}.require_read_permission", recorder("read"))
    monkeypatch.setattr(f"{ROUTER}.require_write_permission", recorder("write"))

    from routers.bgp.bgp import router

    app = FastAPI()
    app.include_router(router)
    kwargs = {"json": {"operations": []}} if method == "post" else {}
    resp = getattr(TestClient(app), method)(path, **kwargs)
    assert resp.status_code == 403, resp.text
    assert seen == [(kind, FeatureGroup.BGP)]
