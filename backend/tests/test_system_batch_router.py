"""System batch route: item_name plus comma-split values, HTTP 400 on a bad op or value.

execute_batch and get_full_config run through run_in_threadpool (locked in
test_batch_off_event_loop.py). These tests drive the handlers end to end with
a stub service, so the emitted ops, the 400 paths, the refused-commit reply
(issue #1616) and the HTTPException passthrough are checked.
"""

import pytest
from fastapi import HTTPException

from tests.system_router_client import SystemService, system_client


@pytest.fixture
def service():
    """A 1.5 device; a test refuses its commit by setting ``status`` and ``error``."""
    return SystemService(version="1.5")


@pytest.fixture
def client(monkeypatch, service):
    return system_client(monkeypatch, service)


def _batch(client, item_name, *operations):
    return client.post(
        "/vyos/system/batch",
        json={"item_name": item_name, "operations": [{"op": op, "value": value} for op, value in operations]},
    )


def test_one_request_carries_several_global_leaves(client, service):
    response = _batch(
        client,
        "_",
        ("set_hostname", "edge1"),
        ("add_name_server", "192.0.2.53"),
        ("set_proxy_url", "http://proxy.example.net"),
        ("set_proxy_port", "3128"),
        ("set_ip_disable_forwarding", None),
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"success": True, "data": {"message": "System configuration updated"}, "error": None}
    assert service.batches == [
        [
            {"op": "set", "path": ["system", "host-name", "edge1"]},
            {"op": "set", "path": ["system", "name-server", "192.0.2.53"]},
            {"op": "set", "path": ["system", "proxy", "url", "http://proxy.example.net"]},
            {"op": "set", "path": ["system", "proxy", "port", "3128"]},
            {"op": "set", "path": ["system", "ip", "disable-forwarding"]},
        ]
    ]


def test_the_value_is_split_on_commas_onto_the_parameters(client, service):
    response = _batch(
        client,
        "alice",
        ("set_user_public_key_type", "laptop,ssh-ed25519"),
        ("set_user_public_key", "laptop,AAAA,with,commas"),
        ("set_user_public_key_options", 'laptop,no-pty,from="192.0.2.1"'),
    )
    assert response.status_code == 200, response.text
    keys = ["system", "login", "user", "alice", "authentication", "public-keys", "laptop"]
    assert service.batches == [
        [
            {"op": "set", "path": keys + ["type", "ssh-ed25519"]},
            {"op": "set", "path": keys + ["key", "AAAA,with,commas"]},
            {"op": "set", "path": keys + ["options", "no-pty,from=&quot;192.0.2.1&quot;"]},
        ]
    ]


def test_a_conntrack_rule_op_takes_the_family_as_item(client, service):
    response = _batch(client, "ipv6", ("set_conntrack_timeout_custom_rule_tcp_state", "7,established,600"))
    assert response.status_code == 200, response.text
    assert service.batches == [
        [
            {
                "op": "set",
                "path": [
                    "system", "conntrack", "timeout", "custom", "ipv6", "rule", "7",
                    "protocol", "tcp", "established", "600",
                ],
            }
        ]
    ]  # fmt: skip


def test_a_conntrack_rule_number_is_sent_as_the_device_stores_it(client, service):
    """The rule number is a tag: ``007`` is its own node beside ``7``, so the op names it unchanged."""
    response = _batch(
        client, "ipv4", ("set_conntrack_ignore_rule_description", "007,stored"), ("delete_conntrack_ignore_rule", "007")
    )
    assert response.status_code == 200, response.text
    rule = ["system", "conntrack", "ignore", "ipv4", "rule", "007"]
    assert service.batches == [[{"op": "set", "path": rule + ["description", "stored"]}, {"op": "delete", "path": rule}]]


@pytest.mark.parametrize("value", [None, "", "   "])
def test_a_missing_or_empty_value_is_400(client, service, value):
    response = _batch(client, "_", ("set_hostname", value))
    assert response.status_code == 400
    assert response.json()["detail"] == "Operation set_hostname requires a value"
    assert service.batches == []


@pytest.mark.parametrize("value", ["all", "all,", ",info"])
def test_a_short_multi_part_value_is_400(client, service, value):
    response = _batch(client, "192.0.2.10", ("set_syslog_remote_facility", value))
    assert response.status_code == 400
    assert response.json()["detail"] == "Operation set_syslog_remote_facility requires 2 values"
    assert service.batches == []


def test_a_flag_op_rejects_a_value(client, service):
    response = _batch(client, "_", ("set_ip_disable_forwarding", "yes"))
    assert response.status_code == 400
    assert response.json()["detail"] == "Operation set_ip_disable_forwarding takes no value"
    assert service.batches == []


@pytest.mark.parametrize(
    "op, detail",
    [
        ("set_nothing", "Unknown operation: set_nothing"),
        ("add_set", "Invalid operation: add_set"),
        ("get_capabilities", "Invalid operation: get_capabilities"),
        ("_versioned_path", "Invalid operation: _versioned_path"),
    ],
)
def test_an_unknown_or_internal_op_is_400(client, service, op, detail):
    response = _batch(client, "_", (op, None))
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    assert service.batches == []


@pytest.mark.parametrize("item_name", ["", "  "])
def test_a_blank_item_name_is_422(client, service, item_name):
    response = _batch(client, item_name, ("set_hostname", "edge1"))
    assert response.status_code == 422
    assert service.batches == []


@pytest.mark.parametrize(
    "version, item, op, value, detail",
    [
        ("1.4", "_", "set_watchdog_timeout", "30", "system watchdog is not supported on this device"),
        ("1.5", "_", "set_conntrack_timeout_icmp", "30", "system conntrack timeout icmp is not supported on this device"),
        ("1.5", "_", "set_option_keyboard_layout", "be", "keyboard layout must be one of: "),
        ("1.4", "_", "set_lcd_model", "mtc-s16209x", "LCD model must be one of: "),
        ("1.5", "ip", "set_conntrack_ignore_rule", "10", "conntrack rule family must be one of: ipv4, ipv6"),
        # A set outside the lab range (the shared number check) is a 400 too, and so is a leading zero.
        ("1.5", "_", "set_option_reboot_on_upgrade_failure", "4", "reboot-on-upgrade-failure minutes must be a number from 5 to 30"),
        ("1.4", "_", "set_proxy_port", "70000", "proxy port must be a number from 1 to 65535"),
        ("1.4", "_", "set_proxy_port", "08080", "proxy port must be a number from 1 to 65535"),
        ("1.4", "_", "set_conntrack_timeout_icmp", "0", "conntrack icmp timeout must be a number from 1 to 21474836"),
        ("1.5", "_", "set_flow_accounting_netflow_engine_id", "01:2", "NetFlow engine-id must be a number from 0 to 255"),
        ("1.5", "_", "set_option_kernel_cpu_isolate", "01-3", "kernel CPU must be a number from 0 to 511"),
        ("1.5", "ipv4", "set_conntrack_ignore_rule", "0", "conntrack rule number must be a number from 1 to 999999"),
    ],
)
def test_a_mapper_value_error_is_400_and_nothing_is_sent(monkeypatch, version, item, op, value, detail):
    stub = SystemService(version=version)
    response = _batch(system_client(monkeypatch, stub), item, ("set_hostname", "edge1"), (op, value))
    assert response.status_code == 400
    # A list refusal names the lab values after the prefix; the refused value is not among them.
    if detail.endswith(": "):
        assert response.json()["detail"].startswith(detail)
        listed = response.json()["detail"].removeprefix(detail).split(", ")
        assert len(listed) > 1 and value not in listed
    else:
        assert response.json()["detail"] == detail
    assert stub.batches == []


def test_a_refused_commit_answers_success_false_and_no_data(client, service):
    service.status, service.error = 400, "Commit failed"
    response = _batch(client, "_", ("set_hostname", "edge1"))
    assert response.status_code == 200
    assert response.json() == {"success": False, "data": None, "error": "Commit failed"}


def test_an_empty_batch_stays_a_500(client, service):
    response = client.post("/vyos/system/batch", json={"item_name": "_", "operations": []})
    assert response.status_code == 500
    assert service.batches == []


ROUTES = [
    ("get", "/vyos/system/config/archive-files", {"params": {"archive_location": "sftp://b/cfg/"}}),
    (
        "get",
        "/vyos/system/config/archive-diff",
        {"params": {"archive_location": "sftp://b/cfg/", "filename": "config.boot.2026-11-27-0800"}},
    ),
    (
        "post",
        "/vyos/system/config/restore",
        {"json": {"archive_location": "sftp://b/cfg/", "filename": "config.boot.2026-11-27-0800"}},
    ),
    ("get", "/vyos/system/capabilities", {}),
    ("get", "/vyos/system/config", {}),
    ("post", "/vyos/system/batch", {"json": {"item_name": "_", "operations": [{"op": "set_hostname", "value": "r1"}]}}),
    ("post", "/vyos/system/conntrack/reorder", {"json": {"table": "ignore", "family": "ipv4", "order": [20, 10]}}),
    ("get", "/vyos/system/info", {}),
]


def test_every_route_is_in_the_passthrough_list():
    from routers.system.system import router

    listed = {path for _method, path, _kwargs in ROUTES}
    assert {getattr(route, "path") for route in router.routes} == listed


@pytest.mark.parametrize("method, path, kwargs", ROUTES, ids=[row[1] for row in ROUTES])
def test_an_http_exception_passes_through_every_route(monkeypatch, method, path, kwargs):
    def no_session(_request):
        raise HTTPException(status_code=400, detail="No active session")

    client = system_client(monkeypatch, None, session=no_session)
    response = getattr(client, method)(path, **kwargs)
    assert response.status_code == 400, response.text
    assert response.json()["detail"] == "No active session"
