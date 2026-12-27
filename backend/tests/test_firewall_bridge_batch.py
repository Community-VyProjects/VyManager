"""Bridge batch deletes the leaf the screen named, and commits off the event loop."""

import pytest

from tests.bridge_firewall_stub import RULE, Service, batch, client_for


def _client(monkeypatch, version="1.5"):
    service = Service(version=version)
    client, _loop = client_for(monkeypatch, service)
    return client, service.executed


def test_delete_ttl_eq_deletes_the_leaf(monkeypatch):
    client, executed = _client(monkeypatch)
    resp = batch(client, [{"op": "delete_rule_ttl_eq"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert executed == [[{"op": "delete", "path": RULE + ["ttl", "eq"]}]]


def test_delete_limit_rate_does_not_delete_the_parent(monkeypatch):
    client, executed = _client(monkeypatch)
    resp = batch(client, [{"op": "delete_rule_limit_rate"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert executed == [[{"op": "delete", "path": RULE + ["limit", "rate"]}]]


def test_delete_fragment_deletes_the_presence_node(monkeypatch):
    client, executed = _client(monkeypatch)
    resp = batch(client, [{"op": "delete_rule_fragment_match_frag"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert executed == [[{"op": "delete", "path": RULE + ["fragment", "match-frag"]}]]


def test_delete_queue_works_on_1_4(monkeypatch):
    client, executed = _client(monkeypatch, version="1.4")
    resp = batch(client, [{"op": "delete_rule_queue"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert executed == [[{"op": "delete", "path": RULE + ["queue"]}]]


def test_v15_only_delete_is_400_on_1_4(monkeypatch):
    client, executed = _client(monkeypatch, version="1.4")
    resp = batch(client, [{"op": "delete_rule_ttl_eq"}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert executed == []


def test_rolling_version_accepts_a_1_5_delete(monkeypatch):
    client, executed = _client(monkeypatch, version="2026.09.23-0027-rolling")
    resp = batch(client, [{"op": "delete_rule_ttl_eq"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert executed == [[{"op": "delete", "path": RULE + ["ttl", "eq"]}]]


@pytest.mark.parametrize("op, value, tail", [
    ("delete_rule_dscp", "10", ["dscp", "10"]),
    ("delete_rule_state", "established", ["state", "established"]),
    ("delete_rule_queue_options", "bypass", ["queue-options", "bypass"]),
    ("delete_rule_packet_length_exclude", "100", ["packet-length-exclude", "100"]),
])
def test_multi_delete_requires_the_value(monkeypatch, op, value, tail):
    client, executed = _client(monkeypatch)
    missing = batch(client, [{"op": op}], rule_number=10)
    assert missing.status_code == 400, missing.text
    assert executed == []
    sent = batch(client, [{"op": op, "value": value}], rule_number=10)
    assert sent.status_code == 200, sent.text
    assert executed == [[{"op": "delete", "path": RULE + tail}]]


def test_value_leaf_delete_is_the_leaf(monkeypatch):
    client, executed = _client(monkeypatch)
    resp = batch(client, [{"op": "delete_rule_connection_status_nat"}], rule_number=10)
    assert resp.status_code == 200, resp.text
    assert executed == [[{"op": "delete", "path": RULE + ["connection-status", "nat"]}]]


def test_missing_value_is_400(monkeypatch):
    client, executed = _client(monkeypatch)
    resp = batch(client, [{"op": "set_rule_ttl_eq"}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert executed == []


def test_reorder_rejects_duplicate_numbers(monkeypatch):
    client, executed = _client(monkeypatch)
    rule = {"rule_number": 1, "action": "accept"}
    duplicate_old = client.post(
        "/vyos/firewall/bridge/reorder",
        json={
            "chain": "forward",
            "rules": [
                {"old_number": 1, "new_number": 2, "rule_data": rule},
                {"old_number": 1, "new_number": 3, "rule_data": rule},
            ],
        },
    )
    assert duplicate_old.status_code == 422, duplicate_old.text
    duplicate_new = client.post(
        "/vyos/firewall/bridge/reorder",
        json={
            "chain": "forward",
            "rules": [
                {"old_number": 1, "new_number": 2, "rule_data": rule},
                {"old_number": 3, "new_number": 2, "rule_data": rule},
            ],
        },
    )
    assert duplicate_new.status_code == 422, duplicate_new.text
    assert executed == []


def test_empty_batch_stays_500(monkeypatch):
    client, _executed = _client(monkeypatch)
    resp = batch(client, [])
    assert resp.status_code == 500, resp.text


@pytest.mark.parametrize("op", ["add_set", "get_capabilities", "no_such_op", "restore_rule", "_m", "_versioned_path"])
def test_dispatch_rejects_non_ops(monkeypatch, op):
    client, executed = _client(monkeypatch)
    resp = batch(client, [{"op": op}], rule_number=10)
    assert resp.status_code == 400, resp.text
    assert executed == []
