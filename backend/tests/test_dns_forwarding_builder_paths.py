"""Golden paths and version gates for DNSForwardingBatchBuilder.

Shared leaves (both labs) are in CASES and run on 1.4 and 1.5. The 1.5-only
nodes (zone-cache, minimum-ttl-override, nothing-below-nxdomain,
recursion-exclude-address, ttl-percent) are in CASES_15: they run on 1.5 and
raise ``ValueError`` on 1.4. Every path was checked against the lab node.def
lists of both labs.
"""

import inspect
import re
from pathlib import Path

import pytest

from routers.dns_forwarding.dns_forwarding import DNSForwardingConfig
from tests.value_check_rows import check_padded_leaf_is_refused, check_stored_number_reaches_the_path, number_refusal, padded_argument_rows, named
from vyos_builders.dns_forwarding.dns_forwarding_batch_builder import (
    DNSForwardingBatchBuilder,
)
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dns_forwarding import DNSForwardingMapper, dns_forwarding_versions
from vyos_mappers.dns_forwarding.dns_forwarding_versions import DNSForwardingMapperV1_5

BASE = ["service", "dns", "forwarding"]
DOMAIN = "example.com"
HOST = "www"
AUTH = BASE + ["authoritative-domain", DOMAIN]
REC = AUTH + ["records"]
ZONE = BASE + ["zone-cache", "example.net"]

CASES = [
    ("delete_forwarding", (), "delete", BASE),
    ("set_listen_address", ("192.0.2.1",), "set", BASE + ["listen-address", "192.0.2.1"]),
    ("delete_listen_address", ("192.0.2.1",), "delete", BASE + ["listen-address", "192.0.2.1"]),
    ("delete_listen_addresses", (), "delete", BASE + ["listen-address"]),
    ("set_allow_from", ("192.0.2.0/24",), "set", BASE + ["allow-from", "192.0.2.0/24"]),
    ("delete_allow_from", ("192.0.2.0/24",), "delete", BASE + ["allow-from", "192.0.2.0/24"]),
    ("delete_allow_from_all", (), "delete", BASE + ["allow-from"]),
    ("set_name_server", ("192.0.2.53",), "set", BASE + ["name-server", "192.0.2.53"]),
    ("set_name_server_port", ("192.0.2.53", "5353"), "set", BASE + ["name-server", "192.0.2.53", "port", "5353"]),
    ("delete_name_server_port", ("192.0.2.53",), "delete", BASE + ["name-server", "192.0.2.53", "port"]),
    ("delete_name_server", ("192.0.2.53",), "delete", BASE + ["name-server", "192.0.2.53"]),
    ("delete_name_servers", (), "delete", BASE + ["name-server"]),
    ("set_port", ("53",), "set", BASE + ["port", "53"]),
    ("delete_port", (), "delete", BASE + ["port"]),
    ("set_cache_size", ("10000",), "set", BASE + ["cache-size", "10000"]),
    ("delete_cache_size", (), "delete", BASE + ["cache-size"]),
    ("set_dnssec", ("process",), "set", BASE + ["dnssec", "process"]),
    ("delete_dnssec", (), "delete", BASE + ["dnssec"]),
    ("set_negative_ttl", ("3600",), "set", BASE + ["negative-ttl", "3600"]),
    ("delete_negative_ttl", (), "delete", BASE + ["negative-ttl"]),
    ("set_timeout", ("1500",), "set", BASE + ["timeout", "1500"]),
    ("delete_timeout", (), "delete", BASE + ["timeout"]),
    ("set_serve_stale_extension", ("0",), "set", BASE + ["serve-stale-extension", "0"]),
    ("delete_serve_stale_extension", (), "delete", BASE + ["serve-stale-extension"]),
    ("set_dns64_prefix", ("64:ff9b::/96",), "set", BASE + ["dns64-prefix", "64:ff9b::/96"]),
    ("delete_dns64_prefix", (), "delete", BASE + ["dns64-prefix"]),
    ("set_system", (), "set", BASE + ["system"]),
    ("delete_system", (), "delete", BASE + ["system"]),
    ("set_ignore_hosts_file", (), "set", BASE + ["ignore-hosts-file"]),
    ("delete_ignore_hosts_file", (), "delete", BASE + ["ignore-hosts-file"]),
    ("set_no_serve_rfc1918", (), "set", BASE + ["no-serve-rfc1918"]),
    ("delete_no_serve_rfc1918", (), "delete", BASE + ["no-serve-rfc1918"]),
    ("set_dhcp_interface", ("eth0",), "set", BASE + ["dhcp", "eth0"]),
    ("delete_dhcp_interface", ("eth0",), "delete", BASE + ["dhcp", "eth0"]),
    ("delete_dhcp_interfaces", (), "delete", BASE + ["dhcp"]),
    ("set_source_address", ("192.0.2.1",), "set", BASE + ["source-address", "192.0.2.1"]),
    ("delete_source_address", ("192.0.2.1",), "delete", BASE + ["source-address", "192.0.2.1"]),
    ("delete_source_addresses", (), "delete", BASE + ["source-address"]),
    ("set_exclude_throttle_address", ("192.0.2.0/24",), "set", BASE + ["exclude-throttle-address", "192.0.2.0/24"]),
    ("delete_exclude_throttle_address", ("192.0.2.0/24",), "delete", BASE + ["exclude-throttle-address", "192.0.2.0/24"]),
    ("delete_exclude_throttle_addresses", (), "delete", BASE + ["exclude-throttle-address"]),
    ("set_domain_name_server", (DOMAIN, "192.0.2.53"), "set", BASE + ["domain", DOMAIN, "name-server", "192.0.2.53"]),
    ("set_domain_name_server_port", (DOMAIN, "192.0.2.53", "5353"), "set", BASE + ["domain", DOMAIN, "name-server", "192.0.2.53", "port", "5353"]),
    ("delete_domain_name_server_port", (DOMAIN, "192.0.2.53"), "delete", BASE + ["domain", DOMAIN, "name-server", "192.0.2.53", "port"]),
    ("delete_domain_name_server", (DOMAIN, "192.0.2.53"), "delete", BASE + ["domain", DOMAIN, "name-server", "192.0.2.53"]),
    ("set_domain_addnta", (DOMAIN,), "set", BASE + ["domain", DOMAIN, "addnta"]),
    ("delete_domain_addnta", (DOMAIN,), "delete", BASE + ["domain", DOMAIN, "addnta"]),
    ("set_domain_recursion_desired", (DOMAIN,), "set", BASE + ["domain", DOMAIN, "recursion-desired"]),
    ("delete_domain_recursion_desired", (DOMAIN,), "delete", BASE + ["domain", DOMAIN, "recursion-desired"]),
    ("delete_domain", (DOMAIN,), "delete", BASE + ["domain", DOMAIN]),
    ("delete_domains", (), "delete", BASE + ["domain"]),
    ("set_authoritative_domain", (DOMAIN,), "set", AUTH),
    ("set_authoritative_domain_disable", (DOMAIN,), "set", AUTH + ["disable"]),
    ("delete_authoritative_domain_disable", (DOMAIN,), "delete", AUTH + ["disable"]),
    ("delete_authoritative_domain", (DOMAIN,), "delete", AUTH),
    ("delete_authoritative_domains", (), "delete", BASE + ["authoritative-domain"]),
    ("set_auth_a_address", (DOMAIN, HOST, "192.0.2.10"), "set", REC + ["a", HOST, "address", "192.0.2.10"]),
    ("delete_auth_a_address", (DOMAIN, HOST, "192.0.2.10"), "delete", REC + ["a", HOST, "address", "192.0.2.10"]),
    ("set_auth_a_ttl", (DOMAIN, HOST, "300"), "set", REC + ["a", HOST, "ttl", "300"]),
    ("delete_auth_a_ttl", (DOMAIN, HOST), "delete", REC + ["a", HOST, "ttl"]),
    ("set_auth_a_disable", (DOMAIN, HOST), "set", REC + ["a", HOST, "disable"]),
    ("delete_auth_a_disable", (DOMAIN, HOST), "delete", REC + ["a", HOST, "disable"]),
    ("delete_auth_a", (DOMAIN, HOST), "delete", REC + ["a", HOST]),
    ("set_auth_aaaa_address", (DOMAIN, HOST, "2001:db8::10"), "set", REC + ["aaaa", HOST, "address", "2001:db8::10"]),
    ("delete_auth_aaaa_address", (DOMAIN, HOST, "2001:db8::10"), "delete", REC + ["aaaa", HOST, "address", "2001:db8::10"]),
    ("set_auth_aaaa_ttl", (DOMAIN, HOST, "300"), "set", REC + ["aaaa", HOST, "ttl", "300"]),
    ("delete_auth_aaaa_ttl", (DOMAIN, HOST), "delete", REC + ["aaaa", HOST, "ttl"]),
    ("set_auth_aaaa_disable", (DOMAIN, HOST), "set", REC + ["aaaa", HOST, "disable"]),
    ("delete_auth_aaaa_disable", (DOMAIN, HOST), "delete", REC + ["aaaa", HOST, "disable"]),
    ("delete_auth_aaaa", (DOMAIN, HOST), "delete", REC + ["aaaa", HOST]),
    ("set_auth_cname_target", (DOMAIN, HOST, "www.example.com"), "set", REC + ["cname", HOST, "target", "www.example.com"]),
    ("set_auth_cname_ttl", (DOMAIN, HOST, "300"), "set", REC + ["cname", HOST, "ttl", "300"]),
    ("delete_auth_cname_ttl", (DOMAIN, HOST), "delete", REC + ["cname", HOST, "ttl"]),
    ("set_auth_cname_disable", (DOMAIN, HOST), "set", REC + ["cname", HOST, "disable"]),
    ("delete_auth_cname_disable", (DOMAIN, HOST), "delete", REC + ["cname", HOST, "disable"]),
    ("delete_auth_cname", (DOMAIN, HOST), "delete", REC + ["cname", HOST]),
    ("set_auth_mx_server", (DOMAIN, "@", "mail.example.com"), "set", REC + ["mx", "@", "server", "mail.example.com"]),
    ("set_auth_mx_server_priority", (DOMAIN, HOST, "mail.example.com", "10"), "set", REC + ["mx", HOST, "server", "mail.example.com", "priority", "10"]),
    ("delete_auth_mx_server_priority", (DOMAIN, HOST, "mail.example.com"), "delete", REC + ["mx", HOST, "server", "mail.example.com", "priority"]),
    ("delete_auth_mx_server", (DOMAIN, HOST, "mail.example.com"), "delete", REC + ["mx", HOST, "server", "mail.example.com"]),
    ("set_auth_mx_ttl", (DOMAIN, HOST, "300"), "set", REC + ["mx", HOST, "ttl", "300"]),
    ("delete_auth_mx_ttl", (DOMAIN, HOST), "delete", REC + ["mx", HOST, "ttl"]),
    ("set_auth_mx_disable", (DOMAIN, HOST), "set", REC + ["mx", HOST, "disable"]),
    ("delete_auth_mx_disable", (DOMAIN, HOST), "delete", REC + ["mx", HOST, "disable"]),
    ("delete_auth_mx", (DOMAIN, HOST), "delete", REC + ["mx", HOST]),
    ("set_auth_txt_value", (DOMAIN, HOST, "v=a,b"), "set", REC + ["txt", HOST, "value", "v=a,b"]),
    ("delete_auth_txt_value", (DOMAIN, HOST, "v=a,b"), "delete", REC + ["txt", HOST, "value", "v=a,b"]),
    ("set_auth_txt_ttl", (DOMAIN, HOST, "300"), "set", REC + ["txt", HOST, "ttl", "300"]),
    ("delete_auth_txt_ttl", (DOMAIN, HOST), "delete", REC + ["txt", HOST, "ttl"]),
    ("set_auth_txt_disable", (DOMAIN, HOST), "set", REC + ["txt", HOST, "disable"]),
    ("delete_auth_txt_disable", (DOMAIN, HOST), "delete", REC + ["txt", HOST, "disable"]),
    ("delete_auth_txt", (DOMAIN, HOST), "delete", REC + ["txt", HOST]),
    ("set_auth_ns_target", (DOMAIN, HOST, "ns1.example.com"), "set", REC + ["ns", HOST, "target", "ns1.example.com"]),
    ("delete_auth_ns_target", (DOMAIN, HOST, "ns1.example.com"), "delete", REC + ["ns", HOST, "target", "ns1.example.com"]),
    ("set_auth_ns_ttl", (DOMAIN, HOST, "300"), "set", REC + ["ns", HOST, "ttl", "300"]),
    ("delete_auth_ns_ttl", (DOMAIN, HOST), "delete", REC + ["ns", HOST, "ttl"]),
    ("set_auth_ns_disable", (DOMAIN, HOST), "set", REC + ["ns", HOST, "disable"]),
    ("delete_auth_ns_disable", (DOMAIN, HOST), "delete", REC + ["ns", HOST, "disable"]),
    ("delete_auth_ns", (DOMAIN, HOST), "delete", REC + ["ns", HOST]),
    ("set_auth_ptr_target", (DOMAIN, HOST, "host.example.com"), "set", REC + ["ptr", HOST, "target", "host.example.com"]),
    ("set_auth_ptr_ttl", (DOMAIN, HOST, "300"), "set", REC + ["ptr", HOST, "ttl", "300"]),
    ("delete_auth_ptr_ttl", (DOMAIN, HOST), "delete", REC + ["ptr", HOST, "ttl"]),
    ("set_auth_ptr_disable", (DOMAIN, HOST), "set", REC + ["ptr", HOST, "disable"]),
    ("delete_auth_ptr_disable", (DOMAIN, HOST), "delete", REC + ["ptr", HOST, "disable"]),
    ("delete_auth_ptr", (DOMAIN, HOST), "delete", REC + ["ptr", HOST]),
    ("set_auth_naptr_ttl", (DOMAIN, HOST, "300"), "set", REC + ["naptr", HOST, "ttl", "300"]),
    ("delete_auth_naptr_ttl", (DOMAIN, HOST), "delete", REC + ["naptr", HOST, "ttl"]),
    ("set_auth_naptr_disable", (DOMAIN, HOST), "set", REC + ["naptr", HOST, "disable"]),
    ("delete_auth_naptr_disable", (DOMAIN, HOST), "delete", REC + ["naptr", HOST, "disable"]),
    ("delete_auth_naptr", (DOMAIN, HOST), "delete", REC + ["naptr", HOST]),
    ("set_auth_naptr_rule", (DOMAIN, HOST, "10"), "set", REC + ["naptr", HOST, "rule", "10"]),
    ("delete_auth_naptr_rule", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10"]),
    ("set_auth_naptr_rule_order", (DOMAIN, HOST, "10", "100"), "set", REC + ["naptr", HOST, "rule", "10", "order", "100"]),
    ("delete_auth_naptr_rule_order", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "order"]),
    ("set_auth_naptr_rule_preference", (DOMAIN, HOST, "10", "0"), "set", REC + ["naptr", HOST, "rule", "10", "preference", "0"]),
    ("delete_auth_naptr_rule_preference", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "preference"]),
    ("set_auth_naptr_rule_regexp", (DOMAIN, HOST, "10", "!^.*$!sip:a,b@example.com!"), "set", REC + ["naptr", HOST, "rule", "10", "regexp", "!^.*$!sip:a,b@example.com!"]),
    ("delete_auth_naptr_rule_regexp", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "regexp"]),
    ("set_auth_naptr_rule_replacement", (DOMAIN, HOST, "10", "sip.example.com"), "set", REC + ["naptr", HOST, "rule", "10", "replacement", "sip.example.com"]),
    ("delete_auth_naptr_rule_replacement", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "replacement"]),
    ("set_auth_naptr_rule_service", (DOMAIN, HOST, "10", "SIP+D2U"), "set", REC + ["naptr", HOST, "rule", "10", "service", "SIP+D2U"]),
    ("delete_auth_naptr_rule_service", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "service"]),
    ("set_auth_naptr_rule_lookup_a", (DOMAIN, HOST, "10"), "set", REC + ["naptr", HOST, "rule", "10", "lookup-a"]),
    ("delete_auth_naptr_rule_lookup_a", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "lookup-a"]),
    ("set_auth_naptr_rule_lookup_srv", (DOMAIN, HOST, "10"), "set", REC + ["naptr", HOST, "rule", "10", "lookup-srv"]),
    ("delete_auth_naptr_rule_lookup_srv", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "lookup-srv"]),
    ("set_auth_naptr_rule_protocol_specific", (DOMAIN, HOST, "10"), "set", REC + ["naptr", HOST, "rule", "10", "protocol-specific"]),
    ("delete_auth_naptr_rule_protocol_specific", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "protocol-specific"]),
    ("set_auth_naptr_rule_resolve_uri", (DOMAIN, HOST, "10"), "set", REC + ["naptr", HOST, "rule", "10", "resolve-uri"]),
    ("delete_auth_naptr_rule_resolve_uri", (DOMAIN, HOST, "10"), "delete", REC + ["naptr", HOST, "rule", "10", "resolve-uri"]),
    ("set_auth_spf_value", (DOMAIN, HOST, "v=spf1 a,b -all"), "set", REC + ["spf", HOST, "value", "v=spf1 a,b -all"]),
    ("set_auth_spf_ttl", (DOMAIN, HOST, "300"), "set", REC + ["spf", HOST, "ttl", "300"]),
    ("delete_auth_spf_ttl", (DOMAIN, HOST), "delete", REC + ["spf", HOST, "ttl"]),
    ("set_auth_spf_disable", (DOMAIN, HOST), "set", REC + ["spf", HOST, "disable"]),
    ("delete_auth_spf_disable", (DOMAIN, HOST), "delete", REC + ["spf", HOST, "disable"]),
    ("delete_auth_spf", (DOMAIN, HOST), "delete", REC + ["spf", HOST]),
    ("set_auth_srv_ttl", (DOMAIN, HOST, "300"), "set", REC + ["srv", HOST, "ttl", "300"]),
    ("delete_auth_srv_ttl", (DOMAIN, HOST), "delete", REC + ["srv", HOST, "ttl"]),
    ("set_auth_srv_disable", (DOMAIN, HOST), "set", REC + ["srv", HOST, "disable"]),
    ("delete_auth_srv_disable", (DOMAIN, HOST), "delete", REC + ["srv", HOST, "disable"]),
    ("delete_auth_srv", (DOMAIN, HOST), "delete", REC + ["srv", HOST]),
    ("set_auth_srv_entry", (DOMAIN, HOST, "10"), "set", REC + ["srv", HOST, "entry", "10"]),
    ("delete_auth_srv_entry", (DOMAIN, HOST, "10"), "delete", REC + ["srv", HOST, "entry", "10"]),
    ("set_auth_srv_entry_hostname", (DOMAIN, HOST, "10", "sip.example.com"), "set", REC + ["srv", HOST, "entry", "10", "hostname", "sip.example.com"]),
    ("delete_auth_srv_entry_hostname", (DOMAIN, HOST, "10"), "delete", REC + ["srv", HOST, "entry", "10", "hostname"]),
    ("set_auth_srv_entry_port", (DOMAIN, HOST, "10", "5060"), "set", REC + ["srv", HOST, "entry", "10", "port", "5060"]),
    ("delete_auth_srv_entry_port", (DOMAIN, HOST, "10"), "delete", REC + ["srv", HOST, "entry", "10", "port"]),
    ("set_auth_srv_entry_priority", (DOMAIN, HOST, "10", "10"), "set", REC + ["srv", HOST, "entry", "10", "priority", "10"]),
    ("delete_auth_srv_entry_priority", (DOMAIN, HOST, "10"), "delete", REC + ["srv", HOST, "entry", "10", "priority"]),
    ("set_auth_srv_entry_weight", (DOMAIN, HOST, "10", "0"), "set", REC + ["srv", HOST, "entry", "10", "weight", "0"]),
    ("delete_auth_srv_entry_weight", (DOMAIN, HOST, "10"), "delete", REC + ["srv", HOST, "entry", "10", "weight"]),
    ("delete_options", (), "delete", BASE + ["options"]),
    ("set_options_ecs_add_for", ("!192.0.2.0/24",), "set", BASE + ["options", "ecs-add-for", "!192.0.2.0/24"]),
    ("delete_options_ecs_add_for", ("192.0.2.0/24",), "delete", BASE + ["options", "ecs-add-for", "192.0.2.0/24"]),
    ("delete_options_ecs_add_for_all", (), "delete", BASE + ["options", "ecs-add-for"]),
    ("set_options_ecs_ipv4_bits", ("24",), "set", BASE + ["options", "ecs-ipv4-bits", "24"]),
    ("delete_options_ecs_ipv4_bits", (), "delete", BASE + ["options", "ecs-ipv4-bits"]),
    ("set_options_edns_subnet_allow_list", ("example.com",), "set", BASE + ["options", "edns-subnet-allow-list", "example.com"]),
    ("delete_options_edns_subnet_allow_list", ("example.com",), "delete", BASE + ["options", "edns-subnet-allow-list", "example.com"]),
    ("delete_options_edns_subnet_allow_list_all", (), "delete", BASE + ["options", "edns-subnet-allow-list"]),
]

CASES_15 = [
    ("set_minimum_ttl_override", ("10",), "set", BASE + ["minimum-ttl-override", "10"]),
    ("delete_minimum_ttl_override", (), "delete", BASE + ["minimum-ttl-override"]),
    ("set_nothing_below_nxdomain", ("yes",), "set", BASE + ["nothing-below-nxdomain", "yes"]),
    ("delete_nothing_below_nxdomain", (), "delete", BASE + ["nothing-below-nxdomain"]),
    ("set_recursion_exclude_address", ("!10.1.0.0/16",), "set", BASE + ["recursion-exclude-address", "!10.1.0.0/16"]),
    ("delete_recursion_exclude_address", ("2001:db8::1",), "delete", BASE + ["recursion-exclude-address", "2001:db8::1"]),
    ("delete_recursion_exclude_addresses", (), "delete", BASE + ["recursion-exclude-address"]),
    ("set_ttl_percent", ("10",), "set", BASE + ["ttl-percent", "10"]),
    ("delete_ttl_percent", (), "delete", BASE + ["ttl-percent"]),
    ("set_zone_cache_url", ("example.net", "https://example.net/zone?a=1,2"), "set", ZONE + ["source", "url", "https://example.net/zone?a=1,2"]),
    ("delete_zone_cache_url", ("example.net",), "delete", ZONE + ["source", "url"]),
    ("set_zone_cache_axfr", ("example.net", "192.0.2.53"), "set", ZONE + ["source", "axfr", "192.0.2.53"]),
    ("delete_zone_cache_axfr", ("example.net",), "delete", ZONE + ["source", "axfr"]),
    ("set_zone_cache_dnssec", ("example.net", "require"), "set", ZONE + ["options", "dnssec", "require"]),
    ("delete_zone_cache_dnssec", ("example.net",), "delete", ZONE + ["options", "dnssec"]),
    ("set_zone_cache_max_zone_size", ("example.net", "10"), "set", ZONE + ["options", "max-zone-size", "10"]),
    ("delete_zone_cache_max_zone_size", ("example.net",), "delete", ZONE + ["options", "max-zone-size"]),
    ("set_zone_cache_refresh_interval", ("example.net", "3600"), "set", ZONE + ["options", "refresh", "interval", "3600"]),
    ("delete_zone_cache_refresh_interval", ("example.net",), "delete", ZONE + ["options", "refresh", "interval"]),
    ("set_zone_cache_refresh_on_reload", ("example.net",), "set", ZONE + ["options", "refresh", "on-reload"]),
    ("delete_zone_cache_refresh_on_reload", ("example.net",), "delete", ZONE + ["options", "refresh", "on-reload"]),
    ("set_zone_cache_retry_interval", ("example.net", "60"), "set", ZONE + ["options", "retry-interval", "60"]),
    ("delete_zone_cache_retry_interval", ("example.net",), "delete", ZONE + ["options", "retry-interval"]),
    ("set_zone_cache_timeout", ("example.net", "10"), "set", ZONE + ["options", "timeout", "10"]),
    ("delete_zone_cache_timeout", ("example.net",), "delete", ZONE + ["options", "timeout"]),
    ("set_zone_cache_zonemd", ("example.net", "ignore"), "set", ZONE + ["options", "zonemd", "ignore"]),
    ("delete_zone_cache_zonemd", ("example.net",), "delete", ZONE + ["options", "zonemd"]),
    ("delete_zone_cache", ("example.net",), "delete", ZONE),
    ("delete_zone_caches", (), "delete", BASE + ["zone-cache"]),
]

ROLLING = "2026.09.23-0027-rolling"


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5", ROLLING])
def test_dns_forwarding_builder_paths(method, args, op, expected_path, version):
    builder = DNSForwardingBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", CASES_15)
@pytest.mark.parametrize("version", ["1.5", ROLLING])
def test_dns_forwarding_builder_paths_15(method, args, op, expected_path, version):
    builder = DNSForwardingBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


@pytest.mark.parametrize("method, args, op, expected_path", CASES_15)
def test_dns_forwarding_1_5_nodes_raise_on_1_4(method, args, op, expected_path):
    builder = DNSForwardingBatchBuilder(version="1.4")
    node = expected_path[3]
    with pytest.raises(
        ValueError, match=f"^dns forwarding {re.escape(node)} is not supported on this device$"
    ):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


def test_every_builder_op_has_a_golden_row():
    ops = {
        name
        for name, _ in inspect.getmembers(DNSForwardingBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    rows = [case[0] for case in CASES + CASES_15]
    assert len(rows) == len(set(rows))
    assert ops == set(rows)


@pytest.mark.parametrize(
    "version, cls",
    [
        ("1.4", DNSForwardingMapper),
        ("1.4.3", DNSForwardingMapper),
        ("1.5", DNSForwardingMapperV1_5),
        (ROLLING, DNSForwardingMapperV1_5),
    ],
)
def test_factory_returns_the_class_for_the_device(version, cls):
    mapper = CommandMapperRegistry.get_mapper("dns_forwarding", version)
    assert type(mapper) is cls


def test_shared_class_has_no_1_5_paths():
    shared = DNSForwardingMapper("1.4")
    assert shared.versioned_nodes() == frozenset()
    assert shared.nothing_below_nxdomain_values() == []
    assert shared.zone_cache_dnssec_values() == []
    assert shared.zone_cache_zonemd_values() == []
    for methods in DNSForwardingMapper._VERSIONED_NODES.values():
        for method in methods:
            assert not hasattr(shared, method), method
            assert callable(getattr(DNSForwardingMapperV1_5, method)), method
    assert DNSForwardingMapperV1_5("1.5").versioned_nodes() == frozenset(
        DNSForwardingMapper._VERSIONED_NODES
    )


def test_no_1_4_version_file():
    package = Path(dns_forwarding_versions.__file__).parent
    assert not (package / "v1_4.py").exists()
    assert sorted(p.name for p in package.glob("*.py")) == ["__init__.py", "v1_5.py"]


def test_every_subclass_path_method_is_in_the_allowlist():
    own = {
        name
        for name, _ in inspect.getmembers(DNSForwardingMapperV1_5, inspect.isfunction)
        if name.startswith("get_") and name not in vars(DNSForwardingMapper)
    }
    allowlisted = {
        method for methods in DNSForwardingMapper._VERSIONED_NODES.values() for method in methods
    }
    assert own == allowlisted


def test_shared_mapper_has_no_version_init_or_merge_proxy():
    assert "__init__" not in vars(DNSForwardingMapper)
    assert "__init__" not in vars(DNSForwardingMapperV1_5)
    assert "__getattr__" not in vars(DNSForwardingMapper)
    assert not hasattr(DNSForwardingMapper, "supports_zone_cache")
    source = Path(dns_forwarding_versions.__file__).read_text()
    assert "MergedMapper" not in source


def test_capabilities_follow_the_device():
    v14 = DNSForwardingBatchBuilder(version="1.4").get_capabilities()
    v15 = DNSForwardingBatchBuilder(version="1.5").get_capabilities()
    assert "version_info" not in v14
    only_15 = {
        "zone_cache", "minimum_ttl_override", "nothing_below_nxdomain",
        "recursion_exclude_address", "ttl_percent",
    }
    # Leaves both labs have get no flag: only the 1.5-only nodes are reported.
    assert set(v14["features"]) == only_15
    assert set(v15["features"]) == only_15
    for name, feature in v14["features"].items():
        assert feature["supported"] is False, name
    for name, feature in v15["features"].items():
        assert feature["supported"] is True, name
    assert set(v15) == {"version", "features", "values", "ranges"}
    assert v14["values"] == {
        "dnssec": ["off", "process-no-validate", "process", "log-fail", "validate"],
        "nothing_below_nxdomain": [],
        "zone_cache_dnssec": [],
        "zone_cache_zonemd": [],
    }
    assert v15["values"] == {
        "dnssec": ["off", "process-no-validate", "process", "log-fail", "validate"],
        "nothing_below_nxdomain": ["no", "dnssec", "yes"],
        "zone_cache_dnssec": ["ignore", "validate", "require"],
        "zone_cache_zonemd": ["ignore", "validate", "require"],
    }


def test_capability_ranges_match_the_lab():
    shared = {
        "port": (1, 65535),
        "cache_size": (0, 2147483647),
        "negative_ttl": (0, 7200),
        "timeout": (10, 60000),
        "serve_stale_extension": (0, 65535),
        "name_server_port": (1, 65535),
        "ecs_ipv4_bits": (0, 32),
        "record_ttl": (0, 2147483647),
        "mx_priority": (1, 999),
        "naptr_rule": (0, 65535),
        "naptr_order": (0, 65535),
        "naptr_preference": (0, 65535),
        "srv_entry": (0, 65535),
        "srv_port": (0, 65535),
        "srv_priority": (0, 65535),
        "srv_weight": (0, 65535),
    }
    only_15 = {
        "minimum_ttl_override": (0, 2147483647),
        "ttl_percent": (0, 100),
        "zone_cache_max_zone_size": (0, 1024),
        "zone_cache_refresh_interval": (0, 31536000),
        "zone_cache_retry_interval": (1, 86400),
        "zone_cache_timeout": (1, 3600),
    }

    def flat(caps):
        return {k: (v["min"], v["max"]) for k, v in caps["ranges"].items()}

    assert flat(DNSForwardingBatchBuilder(version="1.4").get_capabilities()) == shared
    assert flat(DNSForwardingBatchBuilder(version="1.5").get_capabilities()) == {**shared, **only_15}


def test_capabilities_and_ops_follow_the_mapper_not_the_version(monkeypatch):
    # A 1.5 mapper missing one path method under a node no longer reports it.
    monkeypatch.delattr(DNSForwardingMapperV1_5, "get_zone_cache_zonemd_delete")
    builder = DNSForwardingBatchBuilder(version="1.5")
    caps = builder.get_capabilities()
    assert caps["features"]["zone_cache"]["supported"] is False
    assert caps["features"]["ttl_percent"]["supported"] is True
    with pytest.raises(ValueError, match="zone-cache is not supported"):
        builder.set_zone_cache_url("example.net", "https://example.net/zone")
    assert builder.get_operations() == []


def test_capabilities_on_1_4_follow_a_mapper_with_the_paths(monkeypatch):
    monkeypatch.setattr(
        "vyos_mappers.dns_forwarding.dns_forwarding_versions.DNSForwardingMapper",
        DNSForwardingMapperV1_5,
    )
    builder = DNSForwardingBatchBuilder(version="1.4")
    caps = builder.get_capabilities()
    assert caps["features"]["zone_cache"]["supported"] is True
    assert caps["values"]["nothing_below_nxdomain"] == ["no", "dnssec", "yes"]
    builder.set_ttl_percent("10")
    assert builder.get_operations()[0]["path"] == BASE + ["ttl-percent", "10"]


@pytest.mark.parametrize(
    "version, method, args, detail",
    [
        ("1.4", "set_port", ("0",), "Port must be a number from 1 to 65535"),
        ("1.4", "set_port", ("65536",), "Port must be a number from 1 to 65535"),
        ("1.4", "set_port", ("\uff15\uff13",), "Port must be a number from 1 to 65535"),
        ("1.4", "set_port", ("-1",), "Port must be a number from 1 to 65535"),
        ("1.4", "set_cache_size", ("1.5",), "Cache size must be a number from 0 to 2147483647"),
        ("1.4", "set_negative_ttl", ("7201",), "Negative TTL must be a number from 0 to 7200"),
        ("1.4", "set_timeout", ("9",), "Timeout must be a number from 10 to 60000"),
        ("1.4", "set_serve_stale_extension", ("65536",), "Serve-stale extension must be a number from 0 to 65535"),
        ("1.4", "set_name_server_port", ("192.0.2.53", "0"), "Name server port must be a number from 1 to 65535"),
        ("1.4", "set_domain_name_server_port", (DOMAIN, "192.0.2.53", "x"), "Name server port must be a number from 1 to 65535"),
        ("1.4", "set_options_ecs_ipv4_bits", ("33",), "ECS IPv4 bits must be a number from 0 to 32"),
        ("1.4", "set_dnssec", ("strict",), "DNSSEC mode must be one of: off, process-no-validate, process, log-fail, validate"),
        ("1.4", "set_auth_a_ttl", (DOMAIN, HOST, "2147483648"), "TTL must be a number from 0 to 2147483647"),
        ("1.4", "set_auth_mx_server_priority", (DOMAIN, HOST, "mx", "0"), "MX priority must be a number from 1 to 999"),
        ("1.4", "set_auth_naptr_rule", (DOMAIN, HOST, "65536"), "NAPTR rule must be a number from 0 to 65535"),
        ("1.4", "delete_auth_naptr_rule", (DOMAIN, HOST, "a"), "NAPTR rule must be a number from 0 to 65535"),
        ("1.4", "set_auth_naptr_rule_order", (DOMAIN, HOST, "1", "65536"), "NAPTR order must be a number from 0 to 65535"),
        ("1.4", "set_auth_naptr_rule_preference", (DOMAIN, HOST, "1", "-1"), "NAPTR preference must be a number from 0 to 65535"),
        ("1.4", "set_auth_srv_entry", (DOMAIN, HOST, "65536"), "SRV entry must be a number from 0 to 65535"),
        ("1.4", "set_auth_srv_entry_port", (DOMAIN, HOST, "1", "65536"), "SRV port must be a number from 0 to 65535"),
        ("1.4", "set_auth_srv_entry_priority", (DOMAIN, HOST, "1", "x"), "SRV priority must be a number from 0 to 65535"),
        ("1.4", "set_auth_srv_entry_weight", (DOMAIN, HOST, "1", "65536"), "SRV weight must be a number from 0 to 65535"),
        ("1.5", "set_minimum_ttl_override", ("2147483648",), "Minimum TTL override must be a number from 0 to 2147483647"),
        ("1.5", "set_ttl_percent", ("101",), "TTL percent must be a number from 0 to 100"),
        ("1.5", "set_nothing_below_nxdomain", ("maybe",), "nothing-below-nxdomain value must be one of: no, dnssec, yes"),
        ("1.5", "set_zone_cache_dnssec", ("example.net", "off"), "zone-cache DNSSEC mode must be one of: ignore, validate, require"),
        ("1.5", "set_zone_cache_zonemd", ("example.net", "off"), "zone-cache ZONEMD mode must be one of: ignore, validate, require"),
        ("1.5", "set_zone_cache_max_zone_size", ("example.net", "1025"), "Max zone size must be a number from 0 to 1024"),
        ("1.5", "set_zone_cache_refresh_interval", ("example.net", "31536001"), "Refresh interval must be a number from 0 to 31536000"),
        ("1.5", "set_zone_cache_retry_interval", ("example.net", "0"), "Retry interval must be a number from 1 to 86400"),
        ("1.5", "set_zone_cache_timeout", ("example.net", "3601"), "Zone cache timeout must be a number from 1 to 3600"),
    ],
)
def test_dns_forwarding_rejects_values_the_device_rejects(version, method, args, detail):
    builder = DNSForwardingBatchBuilder(version=version)
    with pytest.raises(ValueError, match=f"^{re.escape(detail)}$"):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize(
    "method, args",
    [
        ("set_port", ("1",)),
        ("set_port", ("65535",)),
        ("set_cache_size", ("0",)),
        ("set_timeout", ("10",)),
        ("set_auth_srv_entry_port", (DOMAIN, HOST, "0", "0")),
        ("set_auth_mx_server_priority", (DOMAIN, HOST, "mx", "999")),
    ],
)
def test_dns_forwarding_accepts_range_bounds(method, args):
    builder = DNSForwardingBatchBuilder(version="1.4")
    getattr(builder, method)(*args)
    assert len(builder.get_operations()) == 1


def test_record_type_allowlist():
    mapper = DNSForwardingMapper("1.4")
    with pytest.raises(ValueError, match="^record type must be one of: a, aaaa, cname, mx, naptr, ns, ptr, spf, srv, txt$"):
        mapper.get_auth_record_delete(DOMAIN, "caa", HOST)
    assert mapper.get_auth_record_delete(DOMAIN, "aaaa", HOST)[-2:] == ["aaaa", HOST]


def test_parse_reaches_the_router_model():
    mapper = CommandMapperRegistry.get_mapper("dns_forwarding", "1.5")
    assert isinstance(mapper, DNSForwardingMapper)
    tree = {"service": {"dns": {"forwarding": {"listen-address": "127.0.0.1", "ttl-percent": "10"}}}}
    parsed = DNSForwardingConfig(**mapper.parse_config(tree))
    assert parsed.configured is True
    assert parsed.listen_addresses == ["127.0.0.1"]
    assert parsed.ttl_percent == 10


@pytest.mark.parametrize("method, args, plain, refusal", [
    ("set_cache_size", ("0100",), "100", number_refusal("Cache size", 0, 2147483647)),
    ("set_port", ("053",), "53", number_refusal("Port", 1, 65535)),
    # The leaves only 1.5 has.
    ("set_minimum_ttl_override", ("010",), "10", number_refusal("Minimum TTL override", 0, 2147483647)),
    ("set_ttl_percent", ("010",), "10", number_refusal("TTL percent", 0, 100)),
    ("set_zone_cache_max_zone_size", ("example.net", "010"), "10", number_refusal("Max zone size", 0, 1024)),
    ("set_zone_cache_refresh_interval", ("example.net", "03600"), "3600", number_refusal("Refresh interval", 0, 31536000)),
    ("set_zone_cache_retry_interval", ("example.net", "060"), "60", number_refusal("Retry interval", 1, 86400)),
    ("set_zone_cache_timeout", ("example.net", "010"), "10", number_refusal("Zone cache timeout", 1, 3600)),
])
def test_a_padded_leaf_is_refused(method, args, plain, refusal):
    check_padded_leaf_is_refused(lambda: DNSForwardingBatchBuilder(version="1.5"), method, args, plain, refusal)


# A NAPTR rule and an SRV entry are tag nodes: every op below one names it as the device stores it.
STORED_ROWS = padded_argument_rows(DNSForwardingBatchBuilder, CASES, named("rule", "entry"), ("1.4", "1.5"))



@pytest.mark.parametrize(
    "version, method, args, stored", STORED_ROWS, ids=[f"{row[0]}-{row[1]}-{row[3]}" for row in STORED_ROWS]
)
def test_a_stored_number_reaches_the_path_unchanged(version, method, args, stored):
    check_stored_number_reaches_the_path(DNSForwardingBatchBuilder(version=version), method, args, stored)


def test_every_op_that_names_a_naptr_rule_or_an_srv_entry_is_in_the_stored_rows():
    assert {row[1] for row in STORED_ROWS} == {
        name
        for name, method in inspect.getmembers(DNSForwardingBatchBuilder, inspect.isfunction)
        if {"rule", "entry"} & set(inspect.signature(method).parameters)
    }
