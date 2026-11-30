"""Whether a staged operation still means what its author saw."""

import json

import pytest

from config_candidate.conflicts import CHANGED, CREATED, REMOVED, ObservationMismatch, find_conflict, observe
from config_candidate.tree import PathError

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
}
DUM = ["interfaces", "dummy", "dum0"]


def SET(*path):
    return {"op": "set", "path": list(path)}


def DELETE(*path):
    return {"op": "delete", "path": list(path)}


def dummy(tree):
    return {"interfaces": {"dummy": {"dum0": tree}}}


def conflict(base, live, operation):
    # Through JSON, the way a stored observation comes back.
    observed = json.loads(json.dumps(observe(base, KINDS, operation)))
    return find_conflict(live, KINDS, operation, observed)


def test_an_observation_is_plain_json():
    observed = observe(dummy({"description": "a"}), KINDS, SET(*DUM, "description", "b"))

    assert observed == {
        "node": [*DUM, "description"],
        "objects": [{"path": DUM, "present": True}],
        "value": "a",
    }
    assert json.loads(json.dumps(observed)) == observed


def test_nothing_changed_is_no_conflict():
    base = dummy({"description": "a", "address": ["192.0.2.1/32"]})

    for operation in (
        SET(*DUM, "description", "b"),
        DELETE(*DUM, "description"),
        SET(*DUM, "address", "192.0.2.2/32"),
        DELETE(*DUM, "address"),
        SET(*DUM, "disable"),
        SET(*DUM),
        DELETE(*DUM),
        SET(*DUM, "vif", "10", "mtu", "1400"),
    ):
        assert conflict(base, base, operation) is None


@pytest.mark.parametrize(
    "operation",
    [SET(*DUM, "description", "mine"), DELETE(*DUM, "description"), DELETE(*DUM, "description", "a")],
)
def test_the_same_leaf_changed_underneath(operation):
    found = conflict(dummy({"description": "a"}), dummy({"description": "theirs"}), operation)

    assert found == {"path": [*DUM, "description"], "reason": CHANGED, "base": "a", "current": "theirs"}


def test_a_leaf_set_by_someone_else_since_is_a_conflict():
    found = conflict(dummy({}), dummy({"description": "theirs"}), SET(*DUM, "description", "mine"))

    assert found == {"path": [*DUM, "description"], "reason": CHANGED, "base": None, "current": "theirs"}


def test_a_leaf_deleted_by_someone_else_since_is_a_conflict_for_a_set():
    found = conflict(dummy({"description": "a"}), dummy({}), SET(*DUM, "description", "mine"))

    assert found == {"path": [*DUM, "description"], "reason": CHANGED, "base": "a", "current": None}


@pytest.mark.parametrize(
    "base,live,operation",
    [
        (dummy({"description": "a"}), dummy({"description": "mine"}), SET(*DUM, "description", "mine")),
        (dummy({"description": "a"}), dummy({}), DELETE(*DUM, "description")),
        (dummy({}), dummy({"disable": {}}), SET(*DUM, "disable")),
        (dummy({"disable": {}}), dummy({}), DELETE(*DUM, "disable")),
        (dummy({"description": "a"}), {"interfaces": {}}, DELETE(*DUM)),
    ],
)
def test_the_same_change_made_by_someone_else_is_no_conflict(base, live, operation):
    assert base != live
    assert conflict(base, live, operation) is None


def test_setting_a_valueless_leaf_that_someone_deleted_since_is_a_conflict():
    found = conflict(dummy({"disable": {}}), dummy({}), SET(*DUM, "disable"))

    assert found == {"path": [*DUM, "disable"], "reason": CHANGED, "base": {}, "current": None}


def test_deleting_a_plain_node_conflicts_with_a_leaf_changed_inside_it():
    found = conflict(
        dummy({"ip": {"source-validation": "strict"}}),
        dummy({"ip": {"source-validation": "loose"}}),
        DELETE(*DUM, "ip"),
    )

    assert found == {
        "path": [*DUM, "ip"],
        "reason": CHANGED,
        "base": {"source-validation": "strict"},
        "current": {"source-validation": "loose"},
    }


@pytest.mark.parametrize(
    "base,live,operation",
    [
        (
            dummy({"address": ["192.0.2.1/32", "192.0.2.2/32"]}),
            dummy({"address": ["192.0.2.1/32"]}),
            DELETE(*DUM, "address"),
        ),
        (dummy({"ip": {"source-validation": "strict"}}), dummy({"ip": {}}), DELETE(*DUM, "ip")),
        (dummy({"vif": {"10": {}, "20": {}}}), dummy({"vif": {"10": {}}}), DELETE(*DUM, "vif")),
        (dummy({"description": "a", "disable": {}}), dummy({"description": "a"}), DELETE(*DUM)),
        (
            dummy({"vif": {"10": {"mtu": "1400"}}, "address": ["192.0.2.1/32", "192.0.2.2/32"]}),
            dummy({"vif": {"10": {}}, "address": ["192.0.2.2/32"]}),
            DELETE(*DUM),
        ),
    ],
)
def test_a_delete_does_not_conflict_with_content_others_only_removed(base, live, operation):
    assert conflict(base, live, operation) is None


def test_a_delete_conflicts_when_a_nested_leaf_changed_although_others_were_removed():
    base = dummy({"description": "a", "vif": {"10": {"mtu": "1400"}}})
    live = dummy({"vif": {"10": {"mtu": "1500"}}})

    assert conflict(base, live, DELETE(*DUM))["reason"] == CHANGED


def test_a_different_leaf_of_the_same_object_is_no_conflict():
    base = dummy({"description": "a", "ip": {"source-validation": "strict"}})
    live = dummy({"description": "theirs", "ip": {"source-validation": "strict"}, "disable": {}})

    assert conflict(base, live, SET(*DUM, "ip", "source-validation", "loose")) is None
    assert conflict(base, live, SET(*DUM, "address", "192.0.2.1/32")) is None


@pytest.mark.parametrize(
    "operation",
    [SET(*DUM, "address", "192.0.2.3/32"), DELETE(*DUM, "address", "192.0.2.1/32")],
)
def test_one_value_of_a_multi_leaf_never_conflicts(operation):
    base = dummy({"address": ["192.0.2.1/32"]})

    assert conflict(base, dummy({"address": ["192.0.2.1/32", "192.0.2.2/32"]}), operation) is None
    assert conflict(base, dummy({"address": ["192.0.2.2/32"]}), operation) is None
    assert conflict(base, dummy({}), operation) is None


def test_deleting_a_whole_multi_leaf_conflicts_with_a_value_added_since():
    found = conflict(
        dummy({"address": ["192.0.2.1/32"]}),
        dummy({"address": ["192.0.2.1/32", "192.0.2.2/32"]}),
        DELETE(*DUM, "address"),
    )

    assert found == {
        "path": [*DUM, "address"],
        "reason": CHANGED,
        "base": ["192.0.2.1/32"],
        "current": ["192.0.2.1/32", "192.0.2.2/32"],
    }


@pytest.mark.parametrize(
    "operation",
    [SET(*DUM, "description", "mine"), SET(*DUM, "address", "192.0.2.1/32"), SET(*DUM, "vif", "10", "mtu", "1400"), SET(*DUM)],
)
def test_the_object_being_edited_was_deleted(operation):
    found = conflict(dummy({"description": "a"}), {"interfaces": {}}, operation)

    assert found == {"path": DUM, "reason": REMOVED, "base": None, "current": None}


@pytest.mark.parametrize(
    "operation",
    [DELETE(*DUM, "description"), DELETE(*DUM, "address", "192.0.2.1/32"), DELETE(*DUM, "vif", "10"), DELETE(*DUM)],
)
def test_deleting_inside_an_object_that_is_already_gone_is_no_conflict(operation):
    base = dummy({"description": "a", "address": ["192.0.2.1/32"], "vif": {"10": {}}})

    assert conflict(base, {"interfaces": {}}, operation) is None


@pytest.mark.parametrize(
    "operation",
    [SET(*DUM), SET(*DUM, "description", "mine"), SET(*DUM, "address", "192.0.2.1/32"), DELETE(*DUM)],
)
def test_the_object_was_created_by_someone_else_since(operation):
    found = conflict({}, dummy({"description": "theirs"}), operation)

    assert found == {"path": DUM, "reason": CREATED, "base": None, "current": None}


def test_the_outermost_object_that_changed_is_named():
    vif = [*DUM, "vif", "10"]

    assert conflict(dummy({"vif": {"10": {}}}), {"interfaces": {}}, SET(*vif, "mtu", "1400")) == {
        "path": DUM,
        "reason": REMOVED,
        "base": None,
        "current": None,
    }
    assert conflict(dummy({"vif": {"10": {}}}), dummy({}), SET(*vif, "mtu", "1400")) == {
        "path": vif,
        "reason": REMOVED,
        "base": None,
        "current": None,
    }
    assert conflict(dummy({}), dummy({"vif": {"10": {}}}), SET(*vif, "mtu", "1400")) == {
        "path": vif,
        "reason": CREATED,
        "base": None,
        "current": None,
    }


def test_deleting_an_object_conflicts_with_an_edit_inside_it():
    found = conflict(dummy({"description": "a"}), dummy({"description": "a", "disable": {}}), DELETE(*DUM))

    assert found == {
        "path": DUM,
        "reason": CHANGED,
        "base": {"description": "a"},
        "current": {"description": "a", "disable": {}},
    }


def test_creating_a_plain_node_does_not_depend_on_what_it_holds():
    base = dummy({"ip": {"source-validation": "strict"}})

    assert conflict(base, dummy({"ip": {"source-validation": "loose"}}), SET(*DUM, "ip")) is None
    assert conflict(base, dummy({}), SET(*DUM, "ip")) is None


def test_deleting_every_value_of_a_tag_node_conflicts_with_a_value_added_since():
    found = conflict(dummy({"vif": {"10": {}}}), dummy({"vif": {"10": {}, "20": {}}}), DELETE(*DUM, "vif"))

    assert found == {
        "path": [*DUM, "vif"],
        "reason": CHANGED,
        "base": {"10": {}},
        "current": {"10": {}, "20": {}},
    }


@pytest.mark.parametrize(
    "operation",
    [
        SET(*DUM, "no-such-leaf", "1"),
        SET("no-such-node"),
        {"op": "comment", "path": DUM},
        SET(),
        SET("interfaces", "dummy"),
        SET(*DUM, "description"),
        SET(*DUM, "address"),
    ],
)
def test_an_invalid_operation_cannot_be_observed(operation):
    with pytest.raises(PathError):
        observe({}, KINDS, operation)
    with pytest.raises(PathError):
        find_conflict({}, KINDS, operation, {"node": [], "objects": []})


def test_an_observation_taken_for_another_operation_is_refused():
    base = dummy({"description": "a"})
    live = dummy({"description": "theirs"})
    observed = observe(base, KINDS, SET(*DUM, "address", "192.0.2.1/32"))

    with pytest.raises(ObservationMismatch):
        find_conflict(live, KINDS, SET(*DUM, "description", "mine"), observed)


def test_an_observation_for_another_object_is_refused():
    observed = observe(dummy({}), KINDS, SET("interfaces", "dummy", "dum1", "description", "x"))

    with pytest.raises(ObservationMismatch):
        find_conflict(dummy({}), KINDS, SET(*DUM, "description", "x"), observed)


def test_an_observation_with_more_objects_than_the_operation_is_refused():
    operation = SET(*DUM, "description", "x")
    observed = observe(dummy({}), KINDS, operation)
    observed["objects"].append({"path": [*DUM, "vif", "10"], "present": True})

    with pytest.raises(ObservationMismatch):
        find_conflict(dummy({}), KINDS, operation, observed)


def test_an_observation_taken_under_another_kinds_tree_is_refused():
    # A leaf that is single on one train and multi on the other.
    multi_address = {"_": "N", "interfaces": {"_": "N", "dummy": {"_": "T", "address": {"_": "Lm"}}}}
    single_address = {"_": "N", "interfaces": {"_": "N", "dummy": {"_": "T", "address": {"_": "L"}}}}
    operation = SET(*DUM, "address", "192.0.2.1/32")
    observed = observe(dummy({}), multi_address, operation)

    with pytest.raises(ObservationMismatch):
        find_conflict(dummy({}), single_address, operation, observed)


def test_an_observation_for_another_leaf_of_the_same_object_is_refused():
    observed = observe(dummy({}), KINDS, SET(*DUM, "description", "x"))

    with pytest.raises(ObservationMismatch):
        find_conflict(dummy({}), KINDS, SET(*DUM, "ip", "source-validation", "strict"), observed)


@pytest.mark.parametrize(
    "observed",
    [
        {},
        {"node": [*DUM, "description"], "value": None},
        {"node": [*DUM, "description"], "objects": [{"path": DUM}], "value": None},
        {"node": [*DUM, "description"], "objects": [{"path": DUM, "present": "yes"}], "value": None},
        {"node": [*DUM, "description"], "objects": None, "value": None},
        None,
    ],
)
def test_a_malformed_observation_is_refused(observed):
    with pytest.raises(ObservationMismatch):
        find_conflict(dummy({}), KINDS, SET(*DUM, "description", "x"), observed)


@pytest.mark.parametrize(
    "live,operation,node,current",
    [
        (dummy({"description": "theirs"}), DELETE(*DUM, "description"), "description", "theirs"),
        (dummy({"disable": {}}), DELETE(*DUM, "disable"), "disable", {}),
        (dummy({"ip": {}}), DELETE(*DUM, "ip"), "ip", {}),
        (dummy({"address": ["192.0.2.1/32"]}), DELETE(*DUM, "address"), "address", ["192.0.2.1/32"]),
    ],
)
def test_deleting_something_that_was_absent_and_has_been_set_since_is_a_conflict(live, operation, node, current):
    found = conflict(dummy({}), live, operation)

    assert found == {"path": [*DUM, node], "reason": CHANGED, "base": None, "current": current}
