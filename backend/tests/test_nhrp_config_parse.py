"""NHRP GET /config parse lives on the mapper and feeds the router model.

A full tree per lab (every leaf of that version) goes through ``NhrpConfig``,
so a parse/lab shape mismatch fails here. Leaf names come from the mapper's
class constants and the version-only nodes from its allowlist.
"""

import pytest

from routers.nhrp.nhrp import NhrpConfig
from vyos_mappers.nhrp.nhrp_versions import get_nhrp_mapper

ROLLING = "2026.09.23-0027-rolling"


def _tree_1_4():
    """Every leaf of the 1.4 lab."""
    return {"protocols": {"nhrp": {"tunnel": {
        "tun1": {
            "cisco-authentication": "secret14",
            "holding-time": "600",
            "map": {
                "10.0.0.2": {"nbma-address": "192.0.2.2"},
                "10.0.0.1": {"nbma-address": "192.0.2.1", "cisco": {}, "register": {}},
            },
            "dynamic-map": {
                "10.1.0.0/24": {"nbma-domain-name": "hub.example.com"},
                "10.0.9.0/24": {},
            },
            "multicast": "nhs",
            "non-caching": {},
            "redirect": {},
            "shortcut": {},
            "shortcut-destination": {},
            "shortcut-target": {
                "10.2.0.0/24": {"holding-time": "300"},
                "10.1.9.0/24": {},
            },
        },
        "tun0": {},
    }}}}


def _tree_1_5():
    """Every leaf of the 1.5 lab."""
    return {"protocols": {"nhrp": {"tunnel": {
        "tun1": {
            "authentication": "secret15",
            "holdtime": "700",
            "map": {"tunnel-ip": {
                "10.0.0.2": {"nbma": "local"},
                "10.0.0.1": {"nbma": "192.0.2.1"},
            }},
            "mtu": "1400",
            "multicast": ["dynamic", "192.0.2.9"],
            "network-id": "1",
            "nhs": {"tunnel-ip": {
                "dynamic": {"nbma": "192.0.2.5"},
                "10.0.0.3": {"nbma": ["192.0.2.4", "192.0.2.3"]},
            }},
            "redirect": {},
            "registration-no-unique": {},
            "shortcut": {},
        },
        "tun0": {},
    }}}}


EMPTY_TUNNEL = {
    "name": "tun0",
    "authentication": None,
    "holding_time": None,
    "maps": [],
    "dynamic_maps": [],
    "nhs_entries": [],
    "multicast": [],
    "mtu": None,
    "network_id": None,
    "redirect": False,
    "registration_no_unique": False,
    "shortcut": False,
    "non_caching": False,
    "shortcut_destination": False,
    "shortcut_targets": [],
}


def _response(version, tree):
    """What the router returns: the parse through the response model."""
    return NhrpConfig(**get_nhrp_mapper(version).parse_config(tree)).model_dump(by_alias=True)


@pytest.mark.parametrize("version", ["1.4", "1.4.3", "1.5", ROLLING])
@pytest.mark.parametrize("tree", [{}, {"protocols": {}}, {"protocols": {"bfd": {}}}, {"protocols": None}])
def test_unconfigured_tree(version, tree):
    assert get_nhrp_mapper(version).parse_config(tree) == {"configured": False, "tunnels": []}
    assert _response(version, tree) == {"configured": False, "tunnels": []}


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("nhrp", [{}, None, {"tunnel": {}}, {"other": {}}])
def test_present_node_without_tunnels_is_configured(version, nhrp):
    """`protocols nhrp {}` parses as {} but the node exists, so it is configured."""
    assert _response(version, {"protocols": {"nhrp": nhrp}}) == {
        "configured": True, "tunnels": [],
    }


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_full_1_4_tree(version):
    assert _response(version, _tree_1_4()) == {
        "configured": True,
        "tunnels": [
            EMPTY_TUNNEL,
            {
                "name": "tun1",
                "authentication": "***",
                "holding_time": "600",
                "maps": [
                    {"tunnel_ip": "10.0.0.1", "nbma_address": "192.0.2.1", "cisco": True, "register": True},
                    {"tunnel_ip": "10.0.0.2", "nbma_address": "192.0.2.2", "cisco": False, "register": False},
                ],
                "dynamic_maps": [
                    {"network": "10.0.9.0/24", "nbma_domain_name": None},
                    {"network": "10.1.0.0/24", "nbma_domain_name": "hub.example.com"},
                ],
                "nhs_entries": [],
                "multicast": ["nhs"],
                "mtu": None,
                "network_id": None,
                "redirect": True,
                "registration_no_unique": False,
                "shortcut": True,
                "non_caching": True,
                "shortcut_destination": True,
                "shortcut_targets": [
                    {"target": "10.1.9.0/24", "holding_time": None},
                    {"target": "10.2.0.0/24", "holding_time": "300"},
                ],
            },
        ],
    }


@pytest.mark.parametrize("version", ["1.5", ROLLING])
def test_full_1_5_tree(version):
    assert _response(version, _tree_1_5()) == {
        "configured": True,
        "tunnels": [
            EMPTY_TUNNEL,
            {
                "name": "tun1",
                "authentication": "***",
                "holding_time": "700",
                "maps": [
                    {"tunnel_ip": "10.0.0.1", "nbma_address": "192.0.2.1", "cisco": False, "register": False},
                    {"tunnel_ip": "10.0.0.2", "nbma_address": "local", "cisco": False, "register": False},
                ],
                "dynamic_maps": [],
                "nhs_entries": [
                    {"tunnel_ip": "10.0.0.3", "nbma_addresses": ["192.0.2.3", "192.0.2.4"]},
                    {"tunnel_ip": "dynamic", "nbma_addresses": ["192.0.2.5"]},
                ],
                "multicast": ["dynamic", "192.0.2.9"],
                "mtu": "1400",
                "network_id": "1",
                "redirect": True,
                "registration_no_unique": True,
                "shortcut": True,
                "non_caching": False,
                "shortcut_destination": False,
                "shortcut_targets": [],
            },
        ],
    }


def test_a_leaf_of_the_other_version_is_not_read():
    """1.4 keys in a 1.5 tree are ignored; so are the 1.5-only leaves in a 1.4 tree.

    The reverse half leaves ``maps`` out: 1.4 reads ``map tunnel-ip`` as a map
    named ``tunnel-ip``.
    """
    (_, tun1) = _response("1.5", _tree_1_4())["tunnels"]
    assert tun1["authentication"] is None
    assert tun1["holding_time"] is None
    assert tun1["maps"] == []
    assert tun1["dynamic_maps"] == []
    assert tun1["shortcut_targets"] == []
    assert tun1["non_caching"] is False
    assert tun1["shortcut_destination"] is False
    (_, tun1) = _response("1.4", _tree_1_5())["tunnels"]
    assert tun1["authentication"] is None
    assert tun1["holding_time"] is None
    assert tun1["nhs_entries"] == []
    assert tun1["mtu"] is None
    assert tun1["network_id"] is None
    assert tun1["registration_no_unique"] is False


@pytest.mark.parametrize("version, flagged", [("1.4", True), ("1.4.3", True), ("1.5", False), (ROLLING, False)])
def test_map_flags_are_read_only_where_the_mapper_has_them(version, flagged):
    """``cisco`` and ``register`` under a map are 1.4 leaves; on 1.5 the same keys are not read."""
    mapper = get_nhrp_mapper(version)
    entry: dict = {mapper.MAP_NBMA_KEY: "192.0.2.1", "cisco": {}, "register": {}}
    maps: dict = {"10.0.0.1": entry}
    for key in reversed(mapper.MAP_PATH[1:]):
        maps = {key: maps}
    tree = {"protocols": {"nhrp": {"tunnel": {"tun0": {mapper.MAP_PATH[0]: maps}}}}}
    assert _response(version, tree)["tunnels"][0]["maps"] == [
        {"tunnel_ip": "10.0.0.1", "nbma_address": "192.0.2.1", "cisco": flagged, "register": flagged},
    ]


@pytest.mark.parametrize("version, tree, secret", [
    ("1.4", _tree_1_4(), "secret14"),
    ("1.5", _tree_1_5(), "secret15"),
])
def test_pass_phrase_never_leaves_the_backend(version, tree, secret):
    assert secret not in repr(get_nhrp_mapper(version).parse_config(tree))
    assert secret not in repr(_response(version, tree))


@pytest.mark.parametrize("version, key", [("1.4", "cisco-authentication"), ("1.5", "authentication")])
def test_pass_phrase_is_masked_when_set_and_none_when_unset(version, key):
    def tunnel(cfg):
        tree = {"protocols": {"nhrp": {"tunnel": {"tun0": cfg}}}}
        return _response(version, tree)["tunnels"][0]

    assert tunnel({key: "s3cr,t"})["authentication"] == "***"
    assert tunnel({})["authentication"] is None
    assert tunnel({"redirect": {}})["authentication"] is None


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_configured_follows_the_root_key_not_the_tunnels(version):
    """1.4 leaves a bare `protocols nhrp` behind when its last tunnel is deleted."""
    def root(protocols):
        body = _response(version, {"protocols": protocols})
        return body["configured"], len(body["tunnels"])

    assert root({}) == (False, 0)
    assert root({"static": {}}) == (False, 0)
    assert root({"nhrp": {}}) == (True, 0)
    assert root({"nhrp": None}) == (True, 0)
    assert root({"nhrp": {"tunnel": {}}}) == (True, 0)
    assert root({"nhrp": {"tunnel": {"tun0": {}}}}) == (True, 1)
    assert root({"nhrp": {"tunnel": {"tun0": None}}}) == (True, 1)


def test_multi_leaves_in_every_wire_form():
    """A multi leaf arrives as one string, a list, or a dict keyed by value."""
    def tunnel(multicast, nbma):
        tree = {"protocols": {"nhrp": {"tunnel": {"tun0": {
            "multicast": multicast,
            "nhs": {"tunnel-ip": {"10.0.0.3": {"nbma": nbma}}},
        }}}}}
        return _response("1.5", tree)["tunnels"][0]

    for multicast, nbma in [
        ("dynamic", "192.0.2.3"),
        (["dynamic"], ["192.0.2.3"]),
        ({"dynamic": {}}, {"192.0.2.3": {}}),
    ]:
        parsed = tunnel(multicast, nbma)
        assert parsed["multicast"] == ["dynamic"]
        assert parsed["nhs_entries"] == [{"tunnel_ip": "10.0.0.3", "nbma_addresses": ["192.0.2.3"]}]


def test_bare_entries_parse_as_empty():
    tree = {"protocols": {"nhrp": {"tunnel": {"tun0": {
        "map": {"tunnel-ip": {"10.0.0.1": None}},
        "nhs": {"tunnel-ip": {"10.0.0.3": {}}},
    }, "tun1": None}}}}
    tun0, tun1 = _response("1.5", tree)["tunnels"]
    assert tun0["maps"] == [
        {"tunnel_ip": "10.0.0.1", "nbma_address": None, "cisco": False, "register": False},
    ]
    assert tun0["nhs_entries"] == [{"tunnel_ip": "10.0.0.3", "nbma_addresses": []}]
    assert tun1 == {**EMPTY_TUNNEL, "name": "tun1"}
    tree = {"protocols": {"nhrp": {"tunnel": {"tun0": {"map": {}, "nhs": {}}}}}}
    assert _response("1.5", tree)["tunnels"] == [EMPTY_TUNNEL]
