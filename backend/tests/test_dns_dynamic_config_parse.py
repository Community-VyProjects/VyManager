"""DNS dynamic GET /config parse lives on the mapper (issues #966, #1855)."""

from vyos_mappers.dns_dynamic import DNSDynamicMapper
from vyos_mappers.dns_dynamic.dns_dynamic_versions import get_dns_dynamic_mapper
from routers.dns_dynamic.dns_dynamic import DNSDynamicConfig


def _tree():
    return {
        "service": {
            "dns": {
                "dynamic": {
                    "interval": "300",
                    "vrf": "default",
                    "name": {
                        "zeta": None,
                        "bare": {"address": {"web": {}}},
                        "nullweb": {"address": {"web": None}},
                        "beta": {"host-name": ["z.example", "m.example"], "ttl": "0"},
                        "alpha": {
                            "protocol": "dyndns2",
                            "server": "members.dyndns.org",
                            "username": "user",
                            "password": "s3cret,with comma",
                            "host-name": {"b.example": {}, "a.example": {}},
                            "ip-version": "both",
                            "address": {
                                "interface": "lo",
                                "web": {
                                    "url": "https://checkip.example",
                                    "skip": "Current IP",
                                },
                            },
                            "description": "home",
                            "ttl": "120",
                            "key": "/config/auth/ddns.key",
                            "expiry-time": "3000",
                            "wait-time": "120",
                            "zone": "example.com",
                        },
                    },
                }
            }
        }
    }


def _empty(configured):
    return {"configured": configured, "interval": None, "vrf": None, "entries": []}


def test_parse_config_is_on_the_shared_class():
    assert "parse_config" in DNSDynamicMapper.__dict__
    assert get_dns_dynamic_mapper("1.4").version == "1.4"
    assert get_dns_dynamic_mapper("1.5").version == "1.5"


def test_entries_intervals_and_address():
    parsed = get_dns_dynamic_mapper("1.5").parse_config(_tree())
    assert type(parsed) is dict
    assert parsed["configured"] is True
    assert parsed["interval"] == 300
    assert parsed["vrf"] == "default"
    assert [entry["name"] for entry in parsed["entries"]] == ["alpha", "bare", "beta", "nullweb", "zeta"]
    alpha = parsed["entries"][0]
    assert alpha == {
        "name": "alpha",
        "protocol": "dyndns2",
        "server": "members.dyndns.org",
        "username": "user",
        "password": "***",
        "hostnames": ["a.example", "b.example"],
        "ip_version": "both",
        "address": {
            "interface": "lo",
            "web": True,
            "web_url": "https://checkip.example",
            "web_skip": "Current IP",
        },
        "description": "home",
        "ttl": 120,
        "key": "/config/auth/ddns.key",
        "expiry_time": 3000,
        "wait_time": 120,
        "zone": "example.com",
    }
    beta = parsed["entries"][2]
    assert beta["hostnames"] == ["m.example", "z.example"]
    assert beta["ttl"] == 0
    assert beta["password"] is None
    assert beta["address"]["interface"] is None
    zeta = parsed["entries"][4]
    assert zeta["password"] is None
    assert zeta["hostnames"] == []
    assert zeta["address"] == {"interface": None, "web": False, "web_url": None, "web_skip": None}
    assert beta["address"]["web"] is False
    for bare in (parsed["entries"][1], parsed["entries"][3]):
        assert bare["address"] == {"interface": None, "web": True, "web_url": None, "web_skip": None}
    assert get_dns_dynamic_mapper("1.4").parse_config(_tree()) == parsed


def test_password_is_never_returned():
    parsed = get_dns_dynamic_mapper("1.4").parse_config(_tree())
    assert "s3cret" not in repr(parsed)


def test_non_integer_leaves_parse_as_unset():
    tree = {"service": {"dns": {"dynamic": {"interval": "x", "name": {"a": {"expiry-time": "nope"}}}}}}
    parsed = get_dns_dynamic_mapper("1.4").parse_config(tree)
    assert parsed["interval"] is None
    assert parsed["entries"][0]["expiry_time"] is None


def test_unconfigured_returns_the_same_shape():
    for tree in ({}, {"service": {}}, {"service": {"dns": {}}}, {"service": {"dns": {"forwarding": {}}}}):
        assert get_dns_dynamic_mapper("1.4").parse_config(tree) == _empty(False)
        assert get_dns_dynamic_mapper("1.5").parse_config(tree) == _empty(False)


def test_bare_root_is_configured():
    """Deleting the last name, interval and vrf leaves `service dns dynamic` on both labs."""
    for bare in ({}, None):
        tree = {"service": {"dns": {"dynamic": bare}}}
        assert get_dns_dynamic_mapper("1.4").parse_config(tree) == _empty(True)
        assert get_dns_dynamic_mapper("1.5").parse_config(tree) == _empty(True)


def test_full_sample_through_the_router_models():
    for version in ("1.4", "1.5"):
        parsed = get_dns_dynamic_mapper(version).parse_config(_tree())
        model = DNSDynamicConfig(**parsed)
        assert model.model_dump() == parsed
    assert DNSDynamicConfig(**get_dns_dynamic_mapper("1.4").parse_config({})).model_dump() == _empty(False)


def test_bare_web_entry_through_the_router_models():
    """A bare `address web` (ddclient's default lookup) is web=True with no URL."""
    for bare in ({}, None):
        tree = {"service": {"dns": {"dynamic": {"name": {"t": {"address": {"web": bare}}}}}}}
        model = DNSDynamicConfig(**get_dns_dynamic_mapper("1.5").parse_config(tree))
        address = model.entries[0].address
        assert address.web is True
        assert address.web_url is None
        assert address.web_skip is None
        assert address.interface is None
