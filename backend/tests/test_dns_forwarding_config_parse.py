"""DNS forwarding GET /config parse lives on the shared mapper.

Every leaf of both labs is in the sample tree and goes through the router
response models, so a parse/lab shape mismatch (a multi leaf typed as one
string) fails here.
"""

from routers.dns_forwarding.dns_forwarding import DNSForwardingConfig
from vyos_mappers.dns_forwarding.dns_forwarding_versions import get_dns_forwarding_mapper


def _mapper(version="1.5"):
    return get_dns_forwarding_mapper(version)


def _tree():
    return {
        "service": {
            "dns": {
                "forwarding": {
                    "listen-address": ["192.0.2.1", "10.0.0.1"],
                    "allow-from": ["10.0.0.0/8", "192.168.0.0/16"],
                    "name-server": {"1.1.1.1": {"port": "53"}, "8.8.8.8": {}},
                    "port": "53",
                    "cache-size": "10000",
                    "dnssec": "off",
                    "system": {},
                    "negative-ttl": "nope",
                    "timeout": "1500",
                    "dhcp": "eth0",
                    "ignore-hosts-file": {},
                    "no-serve-rfc1918": {},
                    "source-address": ["192.0.2.1"],
                    "serve-stale-extension": "5",
                    "dns64-prefix": "64:ff9b::/96",
                    "exclude-throttle-address": ["192.0.2.0/24"],
                    "minimum-ttl-override": "10",
                    "nothing-below-nxdomain": "yes",
                    "recursion-exclude-address": ["10.0.0.0/8", "!10.1.0.0/16"],
                    "ttl-percent": "10",
                    "domain": {
                        "example.com": {
                            "name-server": {"9.9.9.9": {"port": "5353"}},
                            "addnta": {},
                            "recursion-desired": {},
                        }
                    },
                    "authoritative-domain": {
                        "example.org": {
                            "disable": {},
                            "records": {
                                "a": {
                                    "www": {
                                        "address": ["192.0.2.11", "192.0.2.10"],
                                        "ttl": "300",
                                        "disable": {},
                                    },
                                    "one": {"address": "192.0.2.20"},
                                },
                                "aaaa": {"www": {"address": ["2001:db8::10"], "ttl": "60"}},
                                "cname": {"ftp": {"target": "www.example.org", "ttl": "60"}},
                                "mx": {
                                    "@": {
                                        "server": {
                                            "mail.example.org": {"priority": "10"},
                                            "backup.example.org": {},
                                        },
                                        "ttl": "3600",
                                    }
                                },
                                "txt": {"t1": {"value": ["v=a,b", "second"], "ttl": "60"}},
                                "ns": {"sub": {"target": ["ns1.example.org", "ns2.example.org"]}},
                                "ptr": {"10": {"target": "www.example.org"}},
                                "naptr": {
                                    "sip": {
                                        "rule": {
                                            "10": {
                                                "order": "100",
                                                "preference": "10",
                                                "lookup-a": {},
                                                "lookup-srv": {},
                                                "protocol-specific": {},
                                                "resolve-uri": {},
                                                "regexp": "!^.*$!sip:a@example.org!",
                                                "replacement": "sip.example.org",
                                                "service": "SIP+D2U",
                                            }
                                        },
                                        "ttl": "60",
                                    }
                                },
                                "spf": {"@": {"value": "v=spf1 -all", "ttl": "60"}},
                                "srv": {
                                    "_sip._tcp": {
                                        "entry": {
                                            "1": {
                                                "hostname": "sip.example.org",
                                                "port": "5060",
                                                "priority": "1",
                                                "weight": "5",
                                            }
                                        },
                                        "ttl": "60",
                                    }
                                },
                            },
                        },
                        "empty.example": {},
                    },
                    "zone-cache": {
                        "example.net": {
                            "source": {"axfr": "192.0.2.53"},
                            "options": {
                                "dnssec": "validate",
                                "max-zone-size": "1024",
                                "refresh": {"interval": "60", "on-reload": {}},
                                "retry-interval": "30",
                                "timeout": "10",
                                "zonemd": "ignore",
                            },
                        },
                        "url.example": {"source": {"url": "https://x.example/z?a=1,2"}},
                    },
                    "options": {
                        "ecs-add-for": ["0.0.0.0/0"],
                        "ecs-ipv4-bits": "24",
                        "edns-subnet-allow-list": "example.com",
                    },
                }
            }
        }
    }


def test_unconfigured_returns_the_same_shape():
    parsed = _mapper().parse_config({})
    model = DNSForwardingConfig(**parsed).model_dump()
    assert parsed == model
    assert parsed["configured"] is False
    assert parsed["listen_addresses"] == []
    assert parsed["recursion_exclude_addresses"] == []
    assert parsed["ttl_percent"] is None
    assert parsed["ecs_options"] == {
        "ecs_add_for": [], "ecs_ipv4_bits": None, "edns_subnet_allow_list": [],
    }
    configured = _mapper().parse_config(_tree())
    assert set(parsed) == set(configured)


def test_bare_forwarding_node_is_configured():
    parsed = _mapper("1.4").parse_config({"service": {"dns": {"forwarding": {}}}})
    assert parsed["configured"] is True
    assert parsed["authoritative_domains"] == []


def test_every_leaf_reaches_the_response_model():
    body = DNSForwardingConfig(**_mapper().parse_config(_tree())).model_dump()
    assert body["configured"] is True
    assert body["listen_addresses"] == ["10.0.0.1", "192.0.2.1"]
    assert body["allow_from"] == ["10.0.0.0/8", "192.168.0.0/16"]
    assert body["name_servers"] == [{"ip": "1.1.1.1", "port": 53}, {"ip": "8.8.8.8", "port": None}]
    assert body["port"] == 53
    assert body["cache_size"] == 10000
    assert body["dnssec"] == "off"
    assert body["system"] is True
    assert body["negative_ttl"] is None
    assert body["timeout"] == 1500
    assert body["dhcp_interfaces"] == ["eth0"]
    assert body["ignore_hosts_file"] is True
    assert body["no_serve_rfc1918"] is True
    assert body["source_addresses"] == ["192.0.2.1"]
    assert body["serve_stale_extension"] == 5
    assert body["dns64_prefix"] == "64:ff9b::/96"
    assert body["exclude_throttle_addresses"] == ["192.0.2.0/24"]
    assert body["minimum_ttl_override"] == 10
    assert body["nothing_below_nxdomain"] == "yes"
    assert body["recursion_exclude_addresses"] == ["!10.1.0.0/16", "10.0.0.0/8"]
    assert body["ttl_percent"] == 10
    assert body["domain_forwarders"] == [{
        "domain": "example.com",
        "name_servers": [{"ip": "9.9.9.9", "port": 5353}],
        "addnta": True,
        "recursion_desired": True,
    }]

    empty, domain = body["authoritative_domains"]
    assert empty == {
        "domain": "empty.example",
        "disabled": False,
        "records": {k: [] for k in ("a", "aaaa", "cname", "mx", "txt", "ns", "ptr", "naptr", "spf", "srv")},
    }
    assert domain["disabled"] is True
    rec = domain["records"]
    assert rec["a"] == [
        {"hostname": "one", "addresses": ["192.0.2.20"], "ttl": None, "disabled": False},
        {"hostname": "www", "addresses": ["192.0.2.10", "192.0.2.11"], "ttl": 300, "disabled": True},
    ]
    assert rec["aaaa"] == [{"hostname": "www", "addresses": ["2001:db8::10"], "ttl": 60, "disabled": False}]
    assert rec["cname"] == [{"hostname": "ftp", "target": "www.example.org", "ttl": 60, "disabled": False}]
    assert rec["mx"] == [{
        "hostname": "@",
        "servers": [
            {"server": "backup.example.org", "priority": None},
            {"server": "mail.example.org", "priority": 10},
        ],
        "ttl": 3600,
        "disabled": False,
    }]
    assert rec["txt"] == [{"hostname": "t1", "values": ["second", "v=a,b"], "ttl": 60, "disabled": False}]
    assert rec["ns"] == [{
        "hostname": "sub", "targets": ["ns1.example.org", "ns2.example.org"], "ttl": None, "disabled": False,
    }]
    assert rec["ptr"] == [{"hostname": "10", "target": "www.example.org", "ttl": None, "disabled": False}]
    assert rec["naptr"] == [{
        "hostname": "sip",
        "rules": [{
            "rule": "10",
            "order": 100,
            "preference": 10,
            "lookup_a": True,
            "lookup_srv": True,
            "protocol_specific": True,
            "resolve_uri": True,
            "regexp": "!^.*$!sip:a@example.org!",
            "replacement": "sip.example.org",
            "service": "SIP+D2U",
        }],
        "ttl": 60,
        "disabled": False,
    }]
    assert rec["spf"] == [{"hostname": "@", "value": "v=spf1 -all", "ttl": 60, "disabled": False}]
    assert rec["srv"] == [{
        "hostname": "_sip._tcp",
        "entries": [{"entry": "1", "hostname": "sip.example.org", "port": 5060, "priority": 1, "weight": 5}],
        "ttl": 60,
        "disabled": False,
    }]

    assert body["zone_caches"] == [
        {
            "zone": "example.net",
            "source_url": None,
            "source_axfr": "192.0.2.53",
            "options": {
                "dnssec": "validate",
                "max_zone_size": 1024,
                "refresh_interval": 60,
                "refresh_on_reload": True,
                "retry_interval": 30,
                "timeout": 10,
                "zonemd": "ignore",
            },
        },
        {
            "zone": "url.example",
            "source_url": "https://x.example/z?a=1,2",
            "source_axfr": None,
            "options": {
                "dnssec": None,
                "max_zone_size": None,
                "refresh_interval": None,
                "refresh_on_reload": False,
                "retry_interval": None,
                "timeout": None,
                "zonemd": None,
            },
        },
    ]
    assert body["ecs_options"] == {
        "ecs_add_for": ["0.0.0.0/0"],
        "ecs_ipv4_bits": 24,
        "edns_subnet_allow_list": ["example.com"],
    }


def test_parse_lives_on_the_shared_class_for_both_versions():
    assert _mapper("1.4").parse_config(_tree()) == _mapper("1.5").parse_config(_tree())
