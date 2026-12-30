"""Load-balancing values: the lists and bounds the capabilities serve, and what a path method refuses.

A refusal below stands for a value both lab routers refuse at set, or commit
and HAProxy then does not start (``080``, ``!all`` and ``authpriv`` follow the
project's own rules for numbers, protocols and the served lists).
"""

import inspect

import pytest

from vyos_builders.load_balancing import LoadBalancingBatchBuilder

VERSIONS = ["1.4", "1.5"]


def _path(version, method, *args):
    builder = LoadBalancingBatchBuilder(version=version)
    getattr(builder, method)(*args)
    return builder.get_operations()[0]["path"]


@pytest.mark.parametrize("version", VERSIONS)
def test_values_both_versions_serve(version):
    values = LoadBalancingBatchBuilder(version=version).get_capabilities()["values"]
    assert values["proxy_modes"] == ["http", "tcp"]
    assert values["balance_algorithms"] == ["source-address", "round-robin", "least-connection"]
    assert values["http_check_methods"] == ["options", "head", "get", "post", "put"]
    assert values["ssl_matches"] == ["req-ssl-sni", "ssl-fc-sni", "ssl-fc-sni-end"]
    assert values["tls_versions"] == ["1.2", "1.3"]
    assert len(values["ssl_bind_ciphers"]) == 8
    assert values["wan_test_types"] == ["ping", "ttl", "user-defined"]
    assert values["wan_limit_periods"] == ["hour", "minute", "second"]
    assert values["wan_limit_thresholds"] == ["above", "below"]
    assert values["wan_protocols"][:2] == ["all", "tcp_udp"] and "ospf" in values["wan_protocols"]


@pytest.mark.parametrize("version", VERSIONS)
def test_values_haproxy_does_not_start_with_are_not_offered(version):
    values = LoadBalancingBatchBuilder(version=version).get_capabilities()["values"]
    assert values["health_checks"] == ["ldap", "mysql", "redis", "smtp"]
    assert not {"authpriv", "mark", "all"} & set(values["log_facilities"])
    assert "all" not in values["log_levels"]


def test_values_that_differ_by_version():
    old = LoadBalancingBatchBuilder(version="1.4").get_capabilities()
    new = LoadBalancingBatchBuilder(version="1.5").get_capabilities()
    assert old["values"]["compression_algorithms"] == []
    assert new["values"]["compression_algorithms"] == ["gzip", "deflate", "identity", "raw-deflate"]
    assert old["values"]["wan_port_protocols"] == ["tcp", "udp"]
    assert new["values"]["wan_port_protocols"] == ["tcp", "udp", "tcp_udp"]
    timeouts = {key: value for key, value in new["defaults"].items() if key not in old["defaults"]}
    assert timeouts == {
        "rp_timeout_check": "5",
        "rp_timeout_client": "50",
        "rp_timeout_connect": "10",
        "rp_timeout_server": "50",
        "rp_timeout_tunnel": "300",
    }


ACCEPTED = [
    ("set_rp_backend_http_check_uri", ("bk", "/h?a=1")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "max-age=1; includeSub")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "50%% off")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "%[src] %[int(1),add(2)]")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "%ci:%cp %{+Q}o %(n)ci-x")),
    ("set_rp_service_http_response_header", ("svc", "X-A", "a\\b")),
    ("create_rp_backend_server", ("bk", "web.1:a")),
    ("set_rp_backend_server_port", ("bk", "web.1", "80")),
    ("delete_rp_backend_server", ("bk", "s 9")),
    ("delete_rp_service_listen_address", ("svc", "fe80::1%eth0")),
    ("set_rp_backend_rule_url_path_exact", ("bk", "10", "/")),
    ("set_rp_backend_server_address", ("bk", "s1", "2001:db8::5")),
    ("set_rp_service_listen_address", ("svc", "::")),
    ("set_rp_service_description", ("svc", "\u6f22" * 85)),
    ("delete_rp_service_logging_facility", ("svc", "authpriv")),
    ("delete_rp_backend_rule", ("bk", "010")),
    ("set_wan_hook", ("", "/config/scripts/wlb up")),
    ("set_wan_interface_health_nexthop", ("eth0", "dhcp")),
    ("set_wan_interface_health_test_type", ("eth0", "0", "ttl")),
    ("set_wan_rule_inbound_interface", ("10", "any")),
    ("set_wan_rule_protocol", ("10", "253")),
    ("set_wan_rule_protocol", ("10", "!tcp")),
    ("set_wan_rule_source_address", ("10", "!192.0.2.0/24")),
    ("set_wan_rule_destination_address", ("10", "192.0.2.50-192.0.2.60")),
    ("set_wan_rule_destination_port", ("10", "!22,http,1001-1005")),
    ("set_wan_rule_limit_rate", ("10", "0")),
]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method, args", ACCEPTED)
def test_accepted(version, method, args):
    assert _path(version, method, *args)[-1] == args[-1]


REFUSED = [
    ("create_rp_backend", ("a b",)),
    ("create_rp_service", ("a.b",)),
    ("create_rp_backend_server", ("bk", "s 9")),
    ("create_rp_backend_server", ("bk", "a+b")),
    ("create_rp_backend_rule", ("bk", "10001")),
    ("create_rp_service_rule", ("svc", "0")),
    ("set_rp_backend_balance", ("bk", "least-conn")),
    ("set_rp_backend_mode", ("bk", "udp")),
    ("set_rp_backend_health_check", ("bk", "http")),
    ("set_rp_backend_health_check", ("bk", "pgsql")),
    ("set_rp_backend_http_check_method", ("bk", "GET")),
    ("set_rp_backend_http_check_uri", ("bk", "health")),
    ("set_rp_backend_http_check_uri", ("bk", "/a#b")),
    ("set_rp_backend_http_check_expect_status", ("bk", "404")),
    ("set_rp_backend_http_check_expect_string", ("bk", "all is ok")),
    ("set_rp_backend_http_check_expect_string", ("bk", "a#b")),
    ("set_rp_backend_http_response_header", ("bk", "X-1", "a")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "50%")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "50%off")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "/caf%C3%A9")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "%cix")),
    ("set_rp_service_http_response_header", ("svc", "X-A", "%[src")),
    ("set_rp_service_http_response_header", ("svc", "X-A", "%[]")),
    ("set_rp_service_http_response_header", ("svc", "X-A", "a\\")),
    ("set_rp_backend_http_check_expect_string", ("bk", "a\\")),
    ("set_rp_backend_http_check_uri", ("bk", "/a\\")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "a'b")),
    ("set_rp_backend_http_response_header", ("bk", "X-A", "a" * 257)),
    ("set_rp_backend_logging_facility_level", ("bk", "authpriv", "info")),
    ("set_rp_backend_logging_facility_level", ("bk", "local0", "all")),
    ("set_rp_backend_server_address", ("bk", "s1", "host.example")),
    ("set_rp_backend_server_port", ("bk", "s1", "080")),
    ("set_rp_backend_timeout_check", ("bk", "3601")),
    ("set_rp_backend_rule_set_redirect_location", ("bk", "10", "https://a.example/")),
    ("set_rp_global_max_connections", ("", "2000001")),
    ("set_rp_global_ssl_bind_cipher", ("", "ECDHE-RSA-AES128-GCM-SHA256")),
    ("set_rp_global_tls_version_min", ("", "1.1")),
    ("set_rp_vrf", ("", "eth0")),
    ("set_rp_service_description", ("svc", "\u6f22" * 86)),
    ("set_rp_service_listen_address", ("svc", "192.0.2.1%eth0")),
    ("set_rp_service_listen_address", ("svc", "fe80::1")),
    ("set_rp_service_listen_address", ("svc", "fe80::1%eth0")),
    ("set_rp_service_rule_ssl", ("svc", "10", "hello")),
    ("set_rp_service_rule_url_path_end", ("svc", "10", ".php")),
    ("set_rp_service_rule_url_path_exact", ("svc", "10", "/")),
    ("set_rp_service_tcp_request_inspect_delay", ("svc", "0")),
    ("create_wan_rule", ("10000",)),
    ("set_wan_hook", ("", "/config/a'b")),
    ("set_wan_interface_health_nexthop", ("eth0", "2001:db8::1")),
    ("set_wan_interface_health_failure_count", ("eth0", "11")),
    ("set_wan_interface_health_test_type", ("eth0", "1", "arp")),
    ("set_wan_interface_health_test_target", ("eth0", "1", "a.example")),
    ("set_wan_interface_health_test_resp_time", ("eth0", "1", "31")),
    ("set_wan_interface_health_test_ttl_limit", ("eth0", "1", "255")),
    ("set_wan_rule_protocol", ("10", "256")),
    ("set_wan_rule_protocol", ("10", "tcpp")),
    ("set_wan_rule_protocol", ("10", "!all")),
    ("set_wan_rule_source_address", ("10", "192.0.2.5/24")),
    ("set_wan_rule_source_address", ("10", "!")),
    ("set_wan_rule_source_port", ("10", "22,!80")),
    ("set_wan_rule_interface_weight", ("10", "eth0", "256")),
    ("set_wan_rule_limit_period", ("10", "day")),
    ("set_wan_rule_limit_threshold", ("10", "5")),
]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("method, args", REFUSED)
def test_refused_before_the_op_is_queued(version, method, args):
    builder = LoadBalancingBatchBuilder(version=version)
    with pytest.raises(ValueError):
        getattr(builder, method)(*args)
    assert builder.is_empty()


@pytest.mark.parametrize(
    "method, args",
    [
        ("set_rp_service_http_compression_algorithm", ("svc", "br")),
        ("set_rp_service_http_compression_mime_type", ("svc", "text")),
        ("set_rp_timeout_tunnel", ("", "86401")),
        ("set_rp_backend_server_check_port", ("bk", "s1", "0")),
        ("set_wan_rule_source_group_address", ("10", "!")),
        ("set_wan_rule_source_group_address", ("10", "!!G")),
    ],
)
def test_refused_on_the_1_5_leaves(method, args):
    builder = LoadBalancingBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="(must|may) "):
        getattr(builder, method)(*args)


def test_the_builder_writes_no_cli_leaf():
    """Every path comes whole from the mapper (#2411)."""
    source = inspect.getsource(LoadBalancingBatchBuilder)
    assert "_path() +" not in source and "_base() +" not in source and ") + [" not in source
