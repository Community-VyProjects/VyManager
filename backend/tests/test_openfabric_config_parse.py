"""OpenFabric config read: every leaf through parse_config into the router models.

Passwords are masked; ``enabled`` is key membership of ``protocols openfabric``.
"""

import pytest

from routers.openfabric.openfabric import OpenfabricConfig
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.openfabric import OpenfabricMapper
from vyos_mappers.openfabric.config_parse import MASKED_SECRET

SAMPLE = {
    "protocols": {
        "openfabric": {
            "net": "49.0001.1921.6800.1001.00",
            "domain": {
                "fab2": {
                    "domain-password": {"plaintext-password": "plain-secret"},
                    "interface": {"eth2": {"address-family": {"ipv6": {}}}},
                },
                "fab1": {
                    "domain-password": {"md5": "md5-secret"},
                    "fabric-tier": "3",
                    "log-adjacency-changes": {},
                    "purge-originator": {},
                    "set-overload-bit": {},
                    "lsp-gen-interval": "10",
                    "lsp-refresh-interval": "900",
                    "max-lsp-lifetime": "1200",
                    "spf-interval": "5",
                    "interface": {
                        "eth1": {
                            "address-family": {"ipv4": {}, "ipv6": {}},
                            "csnp-interval": "10",
                            "hello-interval": "3",
                            "hello-multiplier": "10",
                            "psnp-interval": "2",
                            "metric": "100",
                            "passive": {},
                            "password": {"md5": "if-md5-secret"},
                        },
                        "dum0": {
                            "address-family": {"ipv4": {}},
                            "password": {"plaintext-password": "if-plain-secret"},
                        },
                    },
                },
            },
        }
    }
}


def _parse(tree, version="1.5"):
    mapper = CommandMapperRegistry.get_mapper("openfabric", version)
    assert isinstance(mapper, OpenfabricMapper)
    return OpenfabricConfig(**mapper.parse_config(tree))


def test_every_leaf_reaches_the_router_model():
    parsed = _parse(SAMPLE).model_dump()
    assert parsed == {
        "enabled": True,
        "net": "49.0001.1921.6800.1001.00",
        "domains": [
            {
                "name": "fab1",
                "fabric_tier": 3,
                "log_adjacency_changes": True,
                "purge_originator": True,
                "set_overload_bit": True,
                "lsp_gen_interval": 10,
                "lsp_refresh_interval": 900,
                "max_lsp_lifetime": 1200,
                "spf_interval": 5,
                "domain_password_type": "md5",
                "domain_password_value": MASKED_SECRET,
                "interfaces": [
                    {
                        "name": "dum0",
                        "address_family_ipv4": True,
                        "address_family_ipv6": False,
                        "csnp_interval": None,
                        "hello_interval": None,
                        "hello_multiplier": None,
                        "psnp_interval": None,
                        "metric": None,
                        "passive": False,
                        "password_type": "plaintext",
                        "password_value": MASKED_SECRET,
                    },
                    {
                        "name": "eth1",
                        "address_family_ipv4": True,
                        "address_family_ipv6": True,
                        "csnp_interval": 10,
                        "hello_interval": 3,
                        "hello_multiplier": 10,
                        "psnp_interval": 2,
                        "metric": 100,
                        "passive": True,
                        "password_type": "md5",
                        "password_value": MASKED_SECRET,
                    },
                ],
            },
            {
                "name": "fab2",
                "fabric_tier": None,
                "log_adjacency_changes": False,
                "purge_originator": False,
                "set_overload_bit": False,
                "lsp_gen_interval": None,
                "lsp_refresh_interval": None,
                "max_lsp_lifetime": None,
                "spf_interval": None,
                "domain_password_type": "plaintext",
                "domain_password_value": MASKED_SECRET,
                "interfaces": [
                    {
                        "name": "eth2",
                        "address_family_ipv4": False,
                        "address_family_ipv6": True,
                        "csnp_interval": None,
                        "hello_interval": None,
                        "hello_multiplier": None,
                        "psnp_interval": None,
                        "metric": None,
                        "passive": False,
                        "password_type": None,
                        "password_value": None,
                    },
                ],
            },
        ],
    }


def test_passwords_never_leave_the_parse():
    text = repr(_parse(SAMPLE).model_dump())
    for secret in ("md5-secret", "plain-secret", "if-md5-secret", "if-plain-secret"):
        assert secret not in text
    assert MASKED_SECRET == "***"


@pytest.mark.parametrize("tree", [{}, {"protocols": {}}, {"protocols": None}, {"protocols": {"isis": {}}}])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_unconfigured_has_the_same_shape(tree, version):
    assert _parse(tree, version).model_dump() == {"enabled": False, "net": None, "domains": []}


def test_bare_node_is_enabled():
    assert _parse({"protocols": {"openfabric": {}}}).model_dump() == {
        "enabled": True,
        "net": None,
        "domains": [],
    }


def test_bare_domain_and_interface_parse_with_defaults():
    parsed = _parse({"protocols": {"openfabric": {"domain": {"d": {"interface": {"eth0": {}}}}}}})
    domain = parsed.domains[0]
    assert domain.name == "d"
    assert domain.domain_password_type is None
    assert domain.domain_password_value is None
    assert [i.name for i in domain.interfaces] == ["eth0"]
    assert domain.interfaces[0].address_family_ipv4 is False
