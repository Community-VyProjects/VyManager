"""Load-balancing paths the lab rejects must not be emitted.

1.4 rejects http-compression, server check port, listen-address accept-proxy,
and wildcard-domain. wildcard-domain is a presence node, not a valued child.
The LLDP version gates are tested in test_lldp_builder_paths.py.
"""

import pytest

from vyos_builders.load_balancing import LoadBalancingBatchBuilder
from vyos_mappers.load_balancing.load_balancing_versions import get_load_balancing_mapper


def _ops(builder):
    return [(item["op"], item["path"]) for item in builder.get_operations()]


@pytest.mark.parametrize(
    "method, args",
    [
        ("set_rp_service_http_compression_algorithm", ("svc", "gzip")),
        ("delete_rp_service_http_compression", ("svc",)),
        ("delete_rp_service_http_compression_algorithm", ("svc",)),
        ("set_rp_service_http_compression_mime_type", ("svc", "text/html")),
        ("set_rp_backend_server_check_port", ("bk", "s1", "8080")),
        ("delete_rp_backend_server_check_port", ("bk", "s1")),
        ("set_rp_service_listen_address_accept_proxy", ("svc", "192.0.2.1")),
        ("delete_rp_service_listen_address_accept_proxy", ("svc", "192.0.2.1")),
        ("set_rp_backend_rule_wildcard_domain", ("bk", "10")),
        ("delete_rp_backend_rule_wildcard_domain", ("bk", "10")),
        ("set_rp_service_rule_wildcard_domain", ("svc", "10")),
        ("delete_rp_service_rule_wildcard_domain", ("svc", "10")),
    ],
)
def test_load_balancing_missing_nodes_rejected_on_1_4(method, args):
    builder = LoadBalancingBatchBuilder(version="1.4")
    with pytest.raises(ValueError):
        getattr(builder, method)(*args)


def test_wildcard_domain_is_a_presence_path_on_1_5():
    backend = LoadBalancingBatchBuilder(version="1.5")
    backend.set_rp_backend_rule_wildcard_domain("bk", "10")
    assert _ops(backend) == [(
        "set",
        ["load-balancing", "haproxy", "backend", "bk", "rule", "10", "wildcard-domain"],
    )]

    service = LoadBalancingBatchBuilder(version="1.5")
    service.set_rp_service_rule_wildcard_domain("svc", "10")
    assert _ops(service) == [(
        "set",
        ["load-balancing", "haproxy", "service", "svc", "rule", "10", "wildcard-domain"],
    )]


def test_load_balancing_15_paths_still_emit():
    builder = LoadBalancingBatchBuilder(version="1.5")
    builder.set_rp_service_http_compression_algorithm("svc", "gzip")
    builder.set_rp_backend_server_check_port("bk", "s1", "8080")
    builder.set_rp_service_listen_address_accept_proxy("svc", "192.0.2.1")
    assert _ops(builder) == [
        ("set", ["load-balancing", "haproxy", "service", "svc", "http-compression", "algorithm", "gzip"]),
        ("set", ["load-balancing", "haproxy", "backend", "bk", "server", "s1", "check", "port", "8080"]),
        ("set", ["load-balancing", "haproxy", "service", "svc", "listen-address", "192.0.2.1", "accept-proxy"]),
    ]


def test_load_balancing_capabilities_follow_the_mapper():
    caps_14 = LoadBalancingBatchBuilder(version="1.4").get_capabilities()["features"]
    caps_15 = LoadBalancingBatchBuilder(version="1.5").get_capabilities()["features"]
    for key in (
        "http_compression",
        "server_check_port",
        "listen_address_accept_proxy",
        "backend_rule_wildcard_domain",
        "wan_rule_groups",
    ):
        assert caps_14[key]["supported"] is False
        assert caps_15[key]["supported"] is True


def test_parse_wildcard_domain_as_presence():
    mapper = get_load_balancing_mapper("2026.09.23-rolling")
    parsed = mapper.parse_config({
        "load-balancing": {
            "haproxy": {
                "backend": {
                    "bk": {"rule": {"10": {"domain-name": "example.com", "wildcard-domain": {}}}},
                },
                "service": {
                    "svc": {"rule": {"10": {"domain-name": "example.com"}}},
                },
            },
        },
    })
    backend_rule = parsed["reverse_proxy"]["backends"][0]["rules"][0]
    service_rule = parsed["reverse_proxy"]["services"][0]["rules"][0]
    assert backend_rule["wildcard_domain"] is True
    assert service_rule["wildcard_domain"] is False
