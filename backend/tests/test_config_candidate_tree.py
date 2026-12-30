"""Applying set/delete operations to a config tree the way the router does.

The rule tests use a small hand-written kinds tree. The fixture tests replay
batches recorded on both lab routers: the config before, the operations, and
the config the router showed after the commit.
"""

import json
from pathlib import Path

import pytest

from config_candidate.kinds import kinds_for
from config_candidate.tree import PathError, apply_operations, node_path, parse_operation, split_path, without_empty_tag_nodes

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "config_candidate"
LAB_VERSIONS = {"sagitta": "1.4.3", "rolling": "2026.09.23-0027-rolling"}

KINDS = {
    "_": "N",
    "interfaces": {
        "_": "N",
        "dummy": {
            "_": "T",
            "address": {"_": "Lm"},
            "description": {"_": "L"},
            "disable": {"_": "Lv"},
            "ip": {"_": "N", "source-validation": {"_": "L"}},
            "vif": {"_": "T", "mtu": {"_": "L"}},
        },
    },
    "system": {"_": "N", "host-name": {"_": "L"}},
}
DUM = ["interfaces", "dummy", "dum0"]


def SET(*path):
    return {"op": "set", "path": list(path)}


def DELETE(*path):
    return {"op": "delete", "path": list(path)}


def dummy(tree):
    return {"interfaces": {"dummy": {"dum0": tree}}}


def test_split_path_names_each_key_and_the_value():
    steps, value = split_path(KINDS, [*DUM, "vif", "10", "mtu", "1400"])

    assert [(step.role, step.name) for step in steps] == [
        ("node", "interfaces"),
        ("node", "dummy"),
        ("tag_value", "dum0"),
        ("node", "vif"),
        ("tag_value", "10"),
        ("leaf", "mtu"),
    ]
    assert value == "1400"


def test_node_path_drops_only_a_leaf_value():
    assert node_path(KINDS, [*DUM, "description", "two words"]) == [*DUM, "description"]
    assert node_path(KINDS, [*DUM, "disable"]) == [*DUM, "disable"]
    assert node_path(KINDS, DUM) == DUM
    assert node_path(KINDS, ["interfaces", "dummy"]) == ["interfaces", "dummy"]


@pytest.mark.parametrize(
    "path",
    [
        [],
        ["no-such-node"],
        [*DUM, "no-such-leaf", "1"],
        [*DUM, "description", "a", "b"],
        [*DUM, "disable", "yes"],
        ["_"],
        ["interfaces", "_"],
    ],
)
def test_split_path_rejects_a_path_outside_the_reference_tree(path):
    with pytest.raises(PathError):
        split_path(KINDS, path)


@pytest.mark.parametrize(
    "before,operation,after",
    [
        # set
        ({}, SET(*DUM), dummy({})),
        (dummy({"description": "a"}), SET(*DUM), dummy({"description": "a"})),
        ({}, SET(*DUM, "description", "a"), dummy({"description": "a"})),
        (dummy({"description": "a"}), SET(*DUM, "description", "b"), dummy({"description": "b"})),
        ({}, SET(*DUM, "address", "192.0.2.1/32"), dummy({"address": ["192.0.2.1/32"]})),
        (
            dummy({"address": ["192.0.2.1/32"]}),
            SET(*DUM, "address", "192.0.2.2/32"),
            dummy({"address": ["192.0.2.1/32", "192.0.2.2/32"]}),
        ),
        (dummy({"address": ["192.0.2.1/32"]}), SET(*DUM, "address", "192.0.2.1/32"), dummy({"address": ["192.0.2.1/32"]})),
        ({}, SET(*DUM, "disable"), dummy({"disable": {}})),
        ({}, SET(*DUM, "ip"), dummy({"ip": {}})),
        ({}, SET(*DUM, "ip", "source-validation", "strict"), dummy({"ip": {"source-validation": "strict"}})),
        ({}, SET(*DUM, "vif", "10", "mtu", "1400"), dummy({"vif": {"10": {"mtu": "1400"}}})),
        # set: a tag value is read by position, whatever it is called
        ({}, SET("interfaces", "dummy", "_", "description", "a"), {"interfaces": {"dummy": {"_": {"description": "a"}}}}),
        (
            {},
            SET("interfaces", "dummy", "address", "address", "192.0.2.1/32"),
            {"interfaces": {"dummy": {"address": {"address": ["192.0.2.1/32"]}}}},
        ),
        ({}, SET("interfaces", "dummy", "description"), {"interfaces": {"dummy": {"description": {}}}}),
        # set: a tree that does not have the shape the kinds say
        (dummy({"address": "192.0.2.1/32"}), SET(*DUM, "address", "192.0.2.2/32"), dummy({"address": ["192.0.2.1/32", "192.0.2.2/32"]})),
        (dummy({"ip": "oops"}), SET(*DUM, "ip", "source-validation", "strict"), dummy({"ip": {"source-validation": "strict"}})),
        (dummy({"ip": "oops"}), SET(*DUM, "ip"), dummy({"ip": {}})),
        # delete: a multi leaf stored as one string
        (dummy({"address": "192.0.2.1/32"}), DELETE(*DUM, "address", "192.0.2.1/32"), dummy({})),
        (dummy({"address": "192.0.2.1/32"}), DELETE(*DUM, "address", "192.0.2.9/32"), dummy({"address": "192.0.2.1/32"})),
        (
            {"interfaces": {"dummy": {"_": {"description": "a"}, "dum1": {}}}},
            DELETE("interfaces", "dummy", "_"),
            {"interfaces": {"dummy": {"dum1": {}}}},
        ),
        # delete: a leaf leaves its tag value or plain node behind as {}
        (dummy({"description": "a"}), DELETE(*DUM, "description"), dummy({})),
        (dummy({"description": "a"}), DELETE(*DUM, "description", "a"), dummy({})),
        (dummy({"description": "a"}), DELETE(*DUM, "description", "b"), dummy({"description": "a"})),
        (dummy({"disable": {}}), DELETE(*DUM, "disable"), dummy({})),
        (dummy({"ip": {"source-validation": "strict"}}), DELETE(*DUM, "ip", "source-validation"), dummy({"ip": {}})),
        (dummy({"ip": {"source-validation": "strict"}}), DELETE(*DUM, "ip"), dummy({})),
        # delete: multi values
        (
            dummy({"address": ["192.0.2.1/32", "192.0.2.2/32"]}),
            DELETE(*DUM, "address", "192.0.2.1/32"),
            dummy({"address": ["192.0.2.2/32"]}),
        ),
        (dummy({"address": ["192.0.2.1/32"]}), DELETE(*DUM, "address", "192.0.2.1/32"), dummy({})),
        (dummy({"address": ["192.0.2.1/32"]}), DELETE(*DUM, "address", "192.0.2.9/32"), dummy({"address": ["192.0.2.1/32"]})),
        (dummy({"address": ["192.0.2.1/32", "192.0.2.2/32"]}), DELETE(*DUM, "address"), dummy({})),
        # delete: a tag node goes with its last value, its parent stays
        (dummy({"description": "a"}), DELETE(*DUM), {"interfaces": {}}),
        (
            {"interfaces": {"dummy": {"dum0": {}, "dum1": {}}}},
            DELETE(*DUM),
            {"interfaces": {"dummy": {"dum1": {}}}},
        ),
        (dummy({"vif": {"10": {"mtu": "1400"}}}), DELETE(*DUM, "vif", "10"), dummy({})),
        (dummy({"vif": {"10": {}, "20": {}}}), DELETE(*DUM, "vif"), dummy({})),
        (dummy({}), DELETE("interfaces", "dummy"), {"interfaces": {}}),
        # delete of something that is not there
        ({}, DELETE(*DUM, "description"), {}),
        (dummy({"ip": "oops"}), DELETE(*DUM, "ip", "source-validation"), dummy({"ip": "oops"})),
        (dummy({"ip": ["source-validation"]}), DELETE(*DUM, "ip", "source-validation"), dummy({"ip": ["source-validation"]})),
        (dummy({}), DELETE(*DUM, "ip", "source-validation"), dummy({})),
        ({"system": {"host-name": "r1"}}, DELETE(*DUM), {"system": {"host-name": "r1"}}),
    ],
)
def test_one_operation(before, operation, after):
    assert apply_operations(before, KINDS, [operation]) == after


def test_operations_apply_in_order_and_leave_the_input_alone():
    before = dummy({"address": ["192.0.2.1/32"]})

    after = apply_operations(
        before,
        KINDS,
        [DELETE(*DUM), SET(*DUM, "description", "new"), SET(*DUM, "address", "192.0.2.2/32")],
    )

    assert after == dummy({"description": "new", "address": ["192.0.2.2/32"]})
    assert before == dummy({"address": ["192.0.2.1/32"]})


def test_path_parts_may_be_numbers():
    assert apply_operations({}, KINDS, [SET(*DUM, "vif", 10, "mtu", 1400)]) == dummy({"vif": {"10": {"mtu": "1400"}}})


@pytest.mark.parametrize(
    "operation",
    [
        SET("interfaces", "dummy"),
        SET(*DUM, "description"),
        SET(*DUM, "address"),
        SET(*DUM, "vif"),
        SET("_"),
        SET(*DUM, "_", "1"),
        SET(*DUM, "no-such-leaf", "1"),
        {"op": "comment", "path": DUM},
    ],
)
def test_an_operation_the_router_rejects_is_rejected(operation):
    with pytest.raises(PathError):
        apply_operations({}, KINDS, [operation])


def test_the_operation_is_checked_before_its_path():
    with pytest.raises(PathError, match="not a valid operation"):
        parse_operation(KINDS, {"op": "comment", "path": []})


def test_parse_operation_returns_the_op_the_keys_and_the_value():
    op, steps, value = parse_operation(KINDS, DELETE(*DUM, "address", "192.0.2.1/32"))

    assert (op, [step.name for step in steps], value) == ("delete", [*DUM, "address"], "192.0.2.1/32")


def test_applying_operations_leaves_the_shared_kinds_tree_alone():
    kinds = kinds_for(LAB_VERSIONS["rolling"])
    before = json.dumps(kinds, sort_keys=True)

    apply_operations({}, kinds, [SET(*DUM, "address", "192.0.2.1/32"), DELETE(*DUM), SET(*DUM, "disable")])

    assert json.dumps(kinds, sort_keys=True) == before


def lab_cases():
    for train in sorted(LAB_VERSIONS):
        fixture = json.loads((FIXTURES / f"lab-{train}.json").read_text())
        for index, case in enumerate(fixture["cases"]):
            yield pytest.param(train, fixture["scopes"], case, id=f"{train}-{index}")


def recorded_objects(config, scopes):
    """Only the objects the recording run owned, at their real paths.

    The recorder stored the lab config through this same cut, so the lab's
    other objects (and their secrets) stay out of the fixture. A container
    left empty above those objects is cut too; the rule tests cover it.
    """
    kept = {}
    for scope in scopes:
        node = config
        for part in scope["base"]:
            node = node.get(part) if isinstance(node, dict) else None
        if not isinstance(node, dict):
            continue
        for name in scope["names"]:
            if name in node:
                current = kept
                for part in scope["base"]:
                    current = current.setdefault(part, {})
                current[name] = node[name]
    return kept


def test_both_labs_have_recorded_batches():
    trains = [param.values[0] for param in lab_cases()]

    assert trains.count("sagitta") >= 30
    assert trains.count("rolling") >= 30


@pytest.mark.parametrize("train,scopes,case", lab_cases())
def test_the_result_matches_what_the_lab_router_committed(train, scopes, case):
    kinds = kinds_for(LAB_VERSIONS[train])

    result = apply_operations(case["before"], kinds, case["ops"])

    assert recorded_objects(result, scopes) == case["after"]


def test_a_tag_node_without_a_value_is_left_out_and_nothing_else_is():
    config = {
        "interfaces": {"dummy": {"dum0": {"vif": {}, "disable": {}, "ip": {}}, "dum1": {}}},
        "system": {}, "unknown": {"dummy": {}},
    }
    before = json.dumps(config)

    assert without_empty_tag_nodes(config, KINDS) == {
        "interfaces": {"dummy": {"dum0": {"disable": {}, "ip": {}}, "dum1": {}}},
        "system": {}, "unknown": {"dummy": {}},
    }
    assert without_empty_tag_nodes({"interfaces": {"dummy": {}}}, KINDS) == {"interfaces": {}}
    assert json.dumps(config) == before


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_a_tag_node_without_a_value_is_told_by_the_routers_own_tree(version):
    config = {"firewall": {"ipv4": {"name": {"FOO": {"rule": {}}}}}, "service": {"ssh": {}, "lldp": {"interface": {}}}}

    assert without_empty_tag_nodes(config, kinds_for(version)) == {
        "firewall": {"ipv4": {"name": {"FOO": {}}}}, "service": {"ssh": {}, "lldp": {}},
    }
