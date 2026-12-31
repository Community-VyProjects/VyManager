"""Bridge firewall routes: batch binding, HTTP 400s, commits, reorder, config read-model."""

import pytest
from fastapi import HTTPException

from routers.firewall.bridge import BridgeChain, BridgeConfigResponse, BridgeRule
from tests.bridge_firewall_stub import BASE, RULE, Service, batch, client_for
from vyos_builders.firewall.bridge_batch_builder import RULE_FIELD_OPS, BridgeFirewallBatchBuilder
from vyos_mappers.firewall.bridge_versions import get_bridge_firewall_mapper

V14 = "1.4.3"
V15 = "2026.09.23-0027-rolling"


def _client(monkeypatch, version=V15, **kwargs):
    service = Service(version=version, **kwargs)
    client, loop_threads = client_for(monkeypatch, service)
    return client, service, loop_threads


# ---------------------------------------------------------------------------
# /batch
# ---------------------------------------------------------------------------


def test_rule_op_binds_chain_and_rule_number(monkeypatch):
    client, service, loop_threads = _client(monkeypatch)
    resp = batch(client, [{"op": "set_rule"}, {"op": "set_rule_action", "value": "accept"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "Bridge firewall updated"}, "error": None}
    assert service.executed == [[
        {"op": "set", "path": RULE},
        {"op": "set", "path": RULE + ["action", "accept"]},
    ]]
    assert service.device_threads and not set(service.device_threads) & loop_threads


def test_named_chain_ops_use_the_chain_ops(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [
        {"op": "set_chain"},
        {"op": "set_chain_default_action", "value": "jump"},
        {"op": "set_chain_default_jump_target", "value": "OTHER"},
        {"op": "set_chain_description", "value": "named chain"},
    ], chain="MYCHAIN")
    assert resp.status_code == 200, resp.text
    named = ["firewall", "bridge", "name", "MYCHAIN"]
    assert service.executed == [[
        {"op": "set", "path": named},
        {"op": "set", "path": named + ["default-action", "jump"]},
        {"op": "set", "path": named + ["default-jump-target", "OTHER"]},
        {"op": "set", "path": named + ["description", "named chain"]},
    ]]


def test_chain_op_with_a_rule_number_is_400(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": "set_chain_description", "value": "d"}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_chain_description takes no rule_number"
    assert service.executed == []


def test_rule_op_without_a_rule_number_is_400(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": "set_rule_action", "value": "accept"}])
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_rule_action requires rule_number"
    assert service.executed == []


@pytest.mark.parametrize("value", [None, "", "   "])
def test_missing_or_empty_value_is_400(monkeypatch, value):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": "set_rule_source_mac", "value": value}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_rule_source_mac requires a value"
    assert service.executed == []


def test_presence_op_with_a_value_is_400(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": "set_rule_disable", "value": "x"}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert service.executed == []


def test_group_op_reaches_the_builder_path(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [
        {"op": "set_rule_source_group", "value": "ipv4-address-group|T-G4"},
        {"op": "delete_rule_destination_group", "value": "mac-group"},
    ], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert service.executed == [[
        {"op": "set", "path": RULE + ["source", "group", "ipv4-address-group", "T-G4"]},
        {"op": "delete", "path": RULE + ["destination", "group", "mac-group"]},
    ]]


def test_container_deletes_replace_the_last_child(monkeypatch):
    """1.5 rejects an empty container, so the screen sends the node delete."""
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [
        {"op": "delete_rule_tcp_flags_not"},
        {"op": "delete_rule_tcp_flag", "value": "syn"},
        {"op": "delete_rule_source_groups"},
        {"op": "delete_rule_inbound_interface"},
        {"op": "set_rule_outbound_interface_name", "value": "eth2"},
        {"op": "delete_rule_connection_status"},
    ], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert service.executed == [[
        {"op": "delete", "path": RULE + ["tcp", "flags", "not"]},
        {"op": "delete", "path": RULE + ["tcp", "flags", "syn"]},
        {"op": "delete", "path": RULE + ["source", "group"]},
        {"op": "delete", "path": RULE + ["inbound-interface"]},
        {"op": "set", "path": RULE + ["outbound-interface", "name", "eth2"]},
        {"op": "delete", "path": RULE + ["connection-status"]},
    ]]


@pytest.mark.parametrize("op, value", [("delete_rule_tcp_flags", "syn"), ("delete_rule_inbound_interface", "eth1")])
def test_node_delete_with_a_value_is_400(monkeypatch, op, value):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": op, "value": value}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Operation {op} takes no value"
    assert service.executed == []


@pytest.mark.parametrize("value", ["ipv4-address-group", "ipv4-address-group|", "|T-G4"])
def test_short_group_value_is_400(monkeypatch, value):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": "set_rule_source_group", "value": value}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Operation set_rule_source_group requires 2 values"
    assert service.executed == []


def test_bad_group_type_is_400(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": "set_rule_source_group", "value": "address-group|G"}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Bridge firewall group type address-group is not supported on this device"
    assert service.executed == []


@pytest.mark.parametrize("op", ["no_such_op", "set_custom_chain", "set_rule_source_group_mac"])
def test_unknown_op_is_400(monkeypatch, op):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": op, "value": "x"}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Unknown operation: {op}"
    assert service.executed == []


@pytest.mark.parametrize("op", ["restore_rule", "_group_path", "add_set"])
def test_internal_method_is_400(monkeypatch, op):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": op}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Invalid operation: {op}"
    assert service.executed == []


def test_v15_only_op_on_1_4_is_400_and_never_commits(monkeypatch):
    client, service, _loop = _client(monkeypatch, version=V14)
    resp = batch(client, [{"op": "set_rule"}, {"op": "set_rule_state", "value": "established"}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Bridge firewall rule state is not supported on this device"
    assert service.executed == []
    assert service.device_threads == []


@pytest.mark.parametrize("chain, op, value, node", [
    ("prerouting", "set_rule_state", "established", "state"),
    ("input", "set_rule_set_dscp", "10", "set"),
    ("MYCHAIN", "set_rule_set_mark", "5", "set"),
    ("output", "set_rule_inbound_interface_name", "eth1", "inbound-interface"),
])
def test_chain_excluded_op_on_1_5_is_400(monkeypatch, chain, op, value, node):
    client, service, _loop = _client(monkeypatch)
    resp = batch(client, [{"op": op, "value": value}], chain=chain, rule_number=10)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == f"Bridge firewall {chain} chain has no rule {node} on this device"
    assert service.executed == []


def test_1_4_missing_nodes_and_chains_are_400(monkeypatch):
    client, service, _loop = _client(monkeypatch, version=V14)
    for body in (
        {"chain": "forward", "rule_number": "10",
         "operations": [{"op": "set_rule"}, {"op": "set_rule_description", "value": "d"}]},
        {"chain": "input", "rule_number": "10",
         "operations": [{"op": "set_rule"}, {"op": "set_rule_action", "value": "accept"}]},
        {"chain": "prerouting", "operations": [{"op": "delete_chain"}]},
    ):
        response = client.post(f"{BASE}/batch", json=body)
        assert response.status_code == 400, response.text
        assert "not supported on this device" in response.json()["detail"]
    assert service.executed == []


def test_failed_commit_has_no_data(monkeypatch):
    client, service, _loop = _client(monkeypatch, status=400, error="Commit failed")
    resp = batch(client, [{"op": "set_rule"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}


@pytest.mark.parametrize("path, body", [
    ("batch", {"chain": "forward", "rule_number": "10", "operations": [{"op": "set_rule"}]}),
    ("reorder", {"chain": "forward", "rules": [
        {"old_number": 10, "new_number": 20, "rule_data": {"rule_number": "10", "action": "accept"}},
    ]}),
])
def test_status_200_with_an_error_is_a_failure(monkeypatch, path, body):
    client, _service, _loop = _client(monkeypatch, status=200, error="Commit failed")
    resp = client.post(f"{BASE}/{path}", json=body)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": False, "data": None, "error": "Commit failed"}


def test_empty_batch_is_500(monkeypatch):
    client, _service, _loop = _client(monkeypatch)
    resp = batch(client, [])
    assert resp.status_code == 500, resp.text


@pytest.mark.parametrize("method, path, body", [
    ("get", f"{BASE}/capabilities", None),
    ("get", f"{BASE}/config", None),
    ("post", f"{BASE}/batch", {"chain": "forward", "operations": [{"op": "set_chain"}]}),
    ("post", f"{BASE}/reorder", {"chain": "forward", "rules": [
        {"old_number": 10, "new_number": 20, "rule_data": {"rule_number": "10", "action": "accept"}},
    ]}),
])
def test_session_400_keeps_its_detail(monkeypatch, method, path, body):
    client, _service, _loop = _client(monkeypatch)

    def no_session(_req):
        raise HTTPException(status_code=400, detail="No active VyOS session")

    monkeypatch.setattr("routers.firewall.bridge.get_session_vyos_service", no_session)
    resp = client.request(method, path, json=body)
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "No active VyOS session"


def test_capabilities_route_returns_the_chain_table(monkeypatch):
    client, _service, _loop = _client(monkeypatch)
    resp = client.get(f"{BASE}/capabilities")
    assert resp.status_code == 200, resp.text
    caps = resp.json()
    assert caps["chain_excluded_rule_nodes"]["prerouting"] == [
        "connection-mark", "connection-status", "outbound-interface", "set connection-mark", "state",
    ]
    assert not [k for k in caps["features"] if "ipsec" in k]
    assert "matching_criteria" not in caps


def test_interfaces_route_is_gone(monkeypatch):
    """The screen reads the shared /vyos/show/all-interfaces catalog."""
    client, service, _loop = _client(monkeypatch)
    resp = client.get(f"{BASE}/interfaces")
    assert resp.status_code in (404, 405), resp.text
    assert service.device_threads == []


# ---------------------------------------------------------------------------
# /reorder
# ---------------------------------------------------------------------------


def test_restore_rule_covers_every_rule_field():
    """A BridgeRule field missing here would be dropped silently on reorder."""
    fields = [field for field, _op, _kind in RULE_FIELD_OPS]
    assert len(fields) == len(set(fields))
    assert set(fields) == set(BridgeRule.model_fields) - {"rule_number"}
    builder = BridgeFirewallBatchBuilder(version="1.5")
    for _field, op, kind in RULE_FIELD_OPS:
        assert callable(getattr(builder, op)), op
        assert kind in ("value", "list", "flag") or kind.split(":", 1)[1] in builder._m().group_types()
    assert "restore_rule" in BridgeFirewallBatchBuilder._INTERNAL_BUILDER_METHODS


def test_reorder_emits_the_exact_ops(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    rule = {
        "rule_number": "10",
        "action": "accept",
        "description": "web",
        "disabled": True,
        "source_mac": "00:11:22:33:44:55",
        "source_group_ipv4_address": "T-G4",
        "destination_group_mac": "T-MAC",
        "inbound_interface": "eth1",
        "outbound_interface_group": "OUT-G",
        "tcp_flags": ["syn", "ack"],
        "tcp_flags_not": ["rst"],
        "state": ["established", "related"],
        "connection_status_nat": "destination",
        "last_used": True,
        "dscp": ["10"],
        "packet_length_exclude": ["100", "200-300"],
        "queue_options": ["bypass", "fanout"],
        "ipsec_match_ipsec_in": False,
    }
    resp = client.post(f"{BASE}/reorder", json={
        "chain": "forward",
        "rules": [{"old_number": 10, "new_number": 20, "rule_data": rule}],
    })
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"success": True, "data": {"message": "Rules reordered"}, "error": None}
    new = ["firewall", "bridge", "forward", "filter", "rule", "20"]
    assert service.executed == [[
        {"op": "delete", "path": RULE},
        {"op": "set", "path": new},
        {"op": "set", "path": new + ["action", "accept"]},
        {"op": "set", "path": new + ["description", "web"]},
        {"op": "set", "path": new + ["disable"]},
        {"op": "set", "path": new + ["source", "mac-address", "00:11:22:33:44:55"]},
        {"op": "set", "path": new + ["source", "group", "ipv4-address-group", "T-G4"]},
        {"op": "set", "path": new + ["destination", "group", "mac-group", "T-MAC"]},
        {"op": "set", "path": new + ["inbound-interface", "name", "eth1"]},
        {"op": "set", "path": new + ["outbound-interface", "group", "OUT-G"]},
        {"op": "set", "path": new + ["tcp", "flags", "syn"]},
        {"op": "set", "path": new + ["tcp", "flags", "ack"]},
        {"op": "set", "path": new + ["tcp", "flags", "not", "rst"]},
        {"op": "set", "path": new + ["connection-status", "nat", "destination"]},
        {"op": "set", "path": new + ["state", "established"]},
        {"op": "set", "path": new + ["state", "related"]},
        {"op": "set", "path": new + ["last-used"]},
        {"op": "set", "path": new + ["dscp", "10"]},
        {"op": "set", "path": new + ["packet-length-exclude", "100"]},
        {"op": "set", "path": new + ["packet-length-exclude", "200-300"]},
        {"op": "set", "path": new + ["queue-options", "bypass"]},
        {"op": "set", "path": new + ["queue-options", "fanout"]},
    ]]


def test_reorder_with_no_rules_is_422_and_never_commits(monkeypatch):
    client, service, _loop = _client(monkeypatch)
    resp = client.post(f"{BASE}/reorder", json={"chain": "forward", "rules": []})
    assert resp.status_code == 422, resp.text
    assert service.executed == []


def test_reorder_on_1_4_rejects_a_1_5_field(monkeypatch):
    client, service, _loop = _client(monkeypatch, version=V14)
    for field, value in (("ethernet_type", "ipv4"), ("vlan_ethernet_type", "ipv4"), ("state", ["new"])):
        resp = client.post(f"{BASE}/reorder", json={
            "chain": "forward",
            "rules": [{"old_number": 10, "new_number": 20, "rule_data": {"rule_number": "10", field: value}}],
        })
        assert resp.status_code == 400, resp.text
        assert "not supported on this device" in resp.json()["detail"]
    assert service.executed == []


def test_reorder_on_1_4_keeps_shared_fields(monkeypatch):
    client, service, _loop = _client(monkeypatch, version=V14)
    resp = client.post(f"{BASE}/reorder", json={
        "chain": "forward",
        "rules": [{"old_number": 10, "new_number": 20, "rule_data": {
            "rule_number": "10", "action": "queue", "queue": "0", "queue_options": ["bypass"], "log": True,
        }}],
    })
    assert resp.status_code == 200, resp.text
    new = ["firewall", "bridge", "forward", "filter", "rule", "20"]
    assert service.executed == [[
        {"op": "delete", "path": RULE},
        {"op": "set", "path": new},
        {"op": "set", "path": new + ["action", "queue"]},
        {"op": "set", "path": new + ["log"]},
        {"op": "set", "path": new + ["queue", "0"]},
        {"op": "set", "path": new + ["queue-options", "bypass"]},
    ]]


# ---------------------------------------------------------------------------
# /config and parse_config
# ---------------------------------------------------------------------------

FULL_RULE = {
    "action": "jump",
    "description": "full",
    "disable": {},
    "log": {},
    "source": {
        "mac-address": "00:11:22:33:44:55",
        "address": "10.0.0.1",
        "address-mask": "255.255.255.0",
        "mac-address-mask": "ff:ff:ff:00:00:00",
        "port": "80",
        "group": {
            "ipv4-address-group": "S-A4", "ipv4-network-group": "S-N4",
            "ipv6-address-group": "S-A6", "ipv6-network-group": "S-N6",
            "mac-group": "S-MAC", "port-group": "S-PORT",
        },
    },
    "destination": {
        "mac-address": "66:77:88:99:aa:bb",
        "address": "10.0.0.2",
        "address-mask": "255.255.0.0",
        "mac-address-mask": "ff:ff:00:00:00:00",
        "port": "443",
        "group": {
            "ipv4-address-group": "D-A4", "ipv4-network-group": "D-N4",
            "ipv6-address-group": "D-A6", "ipv6-network-group": "D-N6",
            "mac-group": "D-MAC", "port-group": "D-PORT",
        },
    },
    "vlan": {"id": "10", "priority": "3", "ethernet-type": "ipv4"},
    "inbound-interface": {"name": "eth1", "group": "IN-G"},
    "outbound-interface": {"name": "eth2", "group": "OUT-G"},
    "protocol": "tcp",
    "ethernet-type": "ipv4",
    "icmp": {"type": "8", "code": "0", "type-name": "echo-request"},
    "icmpv6": {"type": "128", "code": "0", "type-name": "echo-request"},
    "tcp": {"flags": {"syn": {}, "ack": {}, "not": {"rst": {}, "fin": {}}}, "mss": "600"},
    "limit": {"rate": "5/minute", "burst": "5"},
    "time": {
        "startdate": "2026-01-01", "stopdate": "2026-12-31",
        "starttime": "08:00:00", "stoptime": "17:00:00", "weekdays": "Monday",
    },
    "mark": "5",
    "connection-mark": ["1", "2"],
    "connection-status": {"nat": "destination"},
    "state": ["established", "related"],
    "last-used": {},
    "dscp": ["10", "12"],
    "dscp-exclude": ["20", "22"],
    "ttl": {"eq": "64", "gt": "1", "lt": "128"},
    "hop-limit": {"eq": "64", "gt": "1", "lt": "128"},
    "packet-type": "broadcast",
    "packet-length": ["100", "200"],
    "packet-length-exclude": ["300", "400"],
    "fragment": {"match-frag": {}, "match-non-frag": {}},
    "ipsec": {"match-ipsec-in": {}, "match-ipsec-out": {}, "match-none-in": {}, "match-none-out": {}},
    "log-options": {"level": "info", "group": "1", "queue-threshold": "10", "snapshot-length": "64"},
    "jump-target": "OTHER",
    "queue": "0",
    "queue-options": ["bypass", "fanout"],
    "set": {
        "dscp": "10", "mark": "5", "connection-mark": "6",
        "ttl": "64", "hop-limit": "64", "tcp-mss": "600",
    },
}

SINGLE_MULTI_RULE = {
    "action": "accept",
    "connection-mark": "1",
    "state": "new",
    "dscp": "10",
    "dscp-exclude": "20",
    "packet-length": "100",
    "packet-length-exclude": "300",
    "queue-options": "bypass",
}


def _expected_full(tcp_flags, tcp_flags_not):
    side = {}
    for prefix, tree in (("source", FULL_RULE["source"]), ("destination", FULL_RULE["destination"])):
        group = tree["group"]
        side.update({
            f"{prefix}_mac": tree["mac-address"],
            f"{prefix}_address": tree["address"],
            f"{prefix}_address_mask": tree["address-mask"],
            f"{prefix}_mac_mask": tree["mac-address-mask"],
            f"{prefix}_port": tree["port"],
            f"{prefix}_group_ipv4_address": group["ipv4-address-group"],
            f"{prefix}_group_ipv4_network": group["ipv4-network-group"],
            f"{prefix}_group_ipv6_address": group["ipv6-address-group"],
            f"{prefix}_group_ipv6_network": group["ipv6-network-group"],
            f"{prefix}_group_mac": group["mac-group"],
            f"{prefix}_group_port": group["port-group"],
        })
    return {
        "rule_number": "10", "action": "jump", "description": "full", "disabled": True, "log": True,
        **side,
        "vlan_id": "10", "vlan_priority": "3", "vlan_ethernet_type": "ipv4",
        "inbound_interface": "eth1", "inbound_interface_group": "IN-G",
        "outbound_interface": "eth2", "outbound_interface_group": "OUT-G",
        "protocol": "tcp", "ethernet_type": "ipv4",
        "icmp_type": "8", "icmp_code": "0", "icmp_type_name": "echo-request",
        "icmpv6_type": "128", "icmpv6_code": "0", "icmpv6_type_name": "echo-request",
        "tcp_flags": tcp_flags, "tcp_flags_not": tcp_flags_not, "tcp_mss": "600",
        "limit_rate": "5/minute", "limit_burst": "5",
        "time_startdate": "2026-01-01", "time_stopdate": "2026-12-31",
        "time_starttime": "08:00:00", "time_stoptime": "17:00:00", "time_weekdays": "Monday",
        "mark": "5", "connection_mark": ["1", "2"], "connection_status_nat": "destination",
        "state": ["established", "related"], "last_used": True,
        "dscp": ["10", "12"], "dscp_exclude": ["20", "22"],
        "ttl_eq": "64", "ttl_gt": "1", "ttl_lt": "128",
        "hop_limit_eq": "64", "hop_limit_gt": "1", "hop_limit_lt": "128",
        "packet_type": "broadcast", "packet_length": ["100", "200"], "packet_length_exclude": ["300", "400"],
        "fragment_match_frag": True, "fragment_match_non_frag": True,
        "ipsec_match_ipsec_in": True, "ipsec_match_ipsec_out": True,
        "ipsec_match_none_in": True, "ipsec_match_none_out": True,
        "log_options_level": "info", "log_options_group": "1",
        "log_options_queue_threshold": "10", "log_options_snapshot_length": "64",
        "jump_target": "OTHER", "queue": "0", "queue_options": ["bypass", "fanout"],
        "set_dscp": "10", "set_mark": "5", "set_connection_mark": "6",
        "set_ttl": "64", "set_hop_limit": "64", "set_tcp_mss": "600",
    }


def _tree():
    return {
        "firewall": {
            "bridge": {
                "forward": {"filter": {
                    "default-action": "drop",
                    "default-log": {},
                    "description": "edge",
                    "rule": {"10": FULL_RULE, "20": SINGLE_MULTI_RULE},
                }},
                "name": {"CUSTOM": {
                    "default-action": "jump",
                    "default-jump-target": "OTHER",
                    "description": "named",
                    "rule": {},
                }},
            }
        },
        "vrf": {"name": {"RED": {"table": "100"}, "BLUE": {"table": "101"}}},
    }


@pytest.mark.parametrize("version, tcp_flags, tcp_flags_not", [
    # Flag names come from the mapper; 1.4 has no tcp node.
    (V14, [], []),
    (V15, ["syn", "ack"], ["fin", "rst"]),
])
def test_full_tree_parses_into_the_response_model(version, tcp_flags, tcp_flags_not):
    parsed = get_bridge_firewall_mapper(version).parse_config(_tree())
    response = BridgeConfigResponse(
        chains=[BridgeChain(**row) for row in parsed["chains"]],
        custom_chains=[BridgeChain(**row) for row in parsed["custom_chains"]],
        total_rules=parsed["total_rules"],
        vrf_names=parsed["vrf_names"],
    )
    assert set(parsed) == set(BridgeConfigResponse.model_fields)
    assert response.vrf_names == ["BLUE", "RED"]
    assert response.total_rules == 2
    chain = response.chains[0]
    assert (chain.name, chain.default_action, chain.default_jump_target, chain.default_log, chain.description) == (
        "forward", "drop", None, True, "edge",
    )
    assert chain.rules[0].model_dump() == _expected_full(tcp_flags, tcp_flags_not)
    assert set(_expected_full(tcp_flags, tcp_flags_not)) == set(BridgeRule.model_fields)
    single = chain.rules[1].model_dump()
    assert single["rule_number"] == "20"
    for field, value in (
        ("connection_mark", ["1"]), ("state", ["new"]), ("dscp", ["10"]), ("dscp_exclude", ["20"]),
        ("packet_length", ["100"]), ("packet_length_exclude", ["300"]), ("queue_options", ["bypass"]),
        ("tcp_flags", []), ("tcp_flags_not", []),
    ):
        assert single[field] == value, field
    for field in ("disabled", "log", "last_used", "fragment_match_frag", "ipsec_match_none_out"):
        assert single[field] is False, field
    custom = response.custom_chains[0]
    assert (custom.name, custom.default_action, custom.default_jump_target, custom.default_log) == (
        "CUSTOM", "jump", "OTHER", False,
    )
    # Parse returns exactly the model's fields.
    assert set(parsed["chains"][0]["rules"][0]) == set(BridgeRule.model_fields)
    assert set(parsed["chains"][0]) == set(BridgeChain.model_fields)


def test_config_route_reads_the_mapper_chain_list(monkeypatch):
    tree = {"firewall": {"bridge": {
        chain: {"filter": {"rule": {"10": {"action": "accept"}}}}
        for chain in ("forward", "input", "output", "prerouting")
    }}}
    for version, expected in ((V14, ["forward"]), (V15, ["forward", "input", "output", "prerouting"])):
        client, service, loop_threads = _client(monkeypatch, version=version, config=tree)
        response = client.get(f"{BASE}/config")
        assert response.status_code == 200, response.text
        assert [c["name"] for c in response.json()["chains"]] == expected
        assert service.device_threads and not set(service.device_threads) & loop_threads


@pytest.mark.parametrize("version", [V14, V15])
@pytest.mark.parametrize("config, vrf_names", [
    ({}, []),
    ({"vrf": {"name": {"MGMT": {"table": "200"}}}}, ["MGMT"]),
    ({"vrf": {"bind-to-all": {}}}, []),
])
def test_unconfigured_bridge_still_returns_vrf_names(monkeypatch, version, config, vrf_names):
    """No ``firewall bridge`` tree: empty chains, but the VRF pick list still loads."""
    assert get_bridge_firewall_mapper(version).parse_config(config) == {
        "chains": [], "custom_chains": [], "total_rules": 0, "vrf_names": vrf_names,
    }
    client, _service, _loop = _client(monkeypatch, version=version, config=config)
    response = client.get(f"{BASE}/config")
    assert response.status_code == 200, response.text
    assert response.json() == {"chains": [], "custom_chains": [], "total_rules": 0, "vrf_names": vrf_names}
