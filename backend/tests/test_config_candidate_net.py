"""What staged changes do, as opposed to what was sent (#1859): no-op operations, replaced ones, the review lines."""

import copy

import pytest

from config_candidate import kinds, masking, net, tree
from config_candidate.net import ChangeOps

KNOWN = kinds.kinds_of("rolling")
RULE = ["nat", "source", "rule", "10"]
LIVE = {
    "nat": {"source": {"rule": {
        "10": {
            "description": "old",
            "outbound-interface": {"name": "eth0"},
            "source": {"address": "10.0.0.0/24"},
            "translation": {"address": "masquerade"},
        },
        "20": {"description": "other"},
    }}},
    "system": {
        "host-name": "lab",
        "name-server": ["192.0.2.1", "192.0.2.2"],
        "login": {"user": {"bob": {"authentication": {"encrypted-password": "$6$old", "plaintext-password": ""}}}},
    },
    "interfaces": {"dummy": {"dum0": {"description": "d0"}, "dum1": {}}},
}


def SET(*path):
    return {"op": "set", "path": list(path)}


def DELETE(*path):
    return {"op": "delete", "path": list(path)}


def kept(before, *operations):
    return [operations[index] for index in net.without_no_ops(before, KNOWN, list(operations))]


# ---------------------------------------------------------------------------
# without_no_ops
# ---------------------------------------------------------------------------


def test_a_whole_rule_sent_again_with_only_its_description_changed_keeps_only_the_description():
    # What the NAT edit dialog sends: the rule, every field it has, a delete for every field it could have cleared.
    sent = [
        SET(*RULE),
        SET(*RULE, "description", "new"),
        DELETE(*RULE, "source", "group", "address-group"),
        DELETE(*RULE, "source", "group", "network-group"),
        DELETE(*RULE, "source", "address"),
        SET(*RULE, "source", "address", "10.0.0.0/24"),
        SET(*RULE, "outbound-interface", "name", "eth0"),
        SET(*RULE, "translation", "address", "masquerade"),
        DELETE(*RULE, "disable"),
        DELETE(*RULE, "log"),
    ]

    assert kept(LIVE, *sent) == [SET(*RULE, "description", "new")]


@pytest.mark.parametrize("operation", [
    SET("system", "host-name", "lab"),
    DELETE("system", "domain-name"),
    DELETE("system", "name-server", "192.0.2.9"),
    SET("system", "name-server", "192.0.2.2"),
    SET("interfaces", "dummy", "dum0"),
    SET(*RULE),
], ids=["same-value", "delete-absent-leaf", "delete-absent-value", "multi-value-there", "existing-object", "existing-rule"])
def test_an_operation_that_leaves_its_node_as_it_was_is_dropped(operation):
    assert kept(LIVE, operation) == []


@pytest.mark.parametrize("operation", [
    SET("system", "host-name", "edge"),
    DELETE("system", "host-name"),
    DELETE("system", "name-server", "192.0.2.1"),
    SET("system", "name-server", "192.0.2.9"),
    SET("interfaces", "dummy", "dum5"),
    SET("interfaces", "dummy", "dum0", "disable"),
    DELETE("interfaces", "dummy", "dum1"),
], ids=["new-value", "delete-leaf", "delete-value", "add-value", "new-object", "new-flag", "delete-object"])
def test_an_operation_that_changes_its_node_stays(operation):
    assert kept(LIVE, operation) == [operation]


def test_a_delete_and_a_set_of_the_same_value_together_change_nothing():
    assert kept(LIVE, DELETE("system", "host-name"), SET("system", "host-name", "lab")) == []
    assert kept(LIVE, DELETE("system", "name-server"), SET("system", "name-server", "192.0.2.1"), SET("system", "name-server", "192.0.2.2")) == []


def test_putting_the_values_of_a_multi_leaf_back_in_another_order_is_a_change():
    sent = [DELETE("system", "name-server"), SET("system", "name-server", "192.0.2.2"), SET("system", "name-server", "192.0.2.1")]

    assert kept(LIVE, *sent) == sent  # the router keeps them in the order they were set


def test_the_sets_after_a_delete_that_stays_are_kept_even_where_they_change_nothing():
    # The object is deleted and put back without its outbound interface: the sets that put
    # back what stays are needed although each leaf ends as it was.
    sent = [
        DELETE(*RULE),
        SET(*RULE, "description", "old"),
        SET(*RULE, "source", "address", "10.0.0.0/24"),
        SET(*RULE, "translation", "address", "masquerade"),
    ]

    assert kept(LIVE, *sent) == sent


def test_a_delete_of_an_object_put_back_whole_changes_nothing():
    sent = [DELETE("interfaces", "dummy", "dum0"), SET("interfaces", "dummy", "dum0", "description", "d0")]

    assert kept(LIVE, *sent) == []


def test_a_set_of_an_object_after_its_delete_stays_when_it_leaves_the_object_empty():
    sent = [DELETE("interfaces", "dummy", "dum0"), SET("interfaces", "dummy", "dum0")]

    assert kept(LIVE, *sent) == sent


def test_a_set_of_a_new_object_stays_with_its_leaves():
    sent = [SET("interfaces", "dummy", "dum7"), SET("interfaces", "dummy", "dum7", "description", "x")]

    assert kept(LIVE, *sent) == sent


def test_an_operation_that_does_not_fit_the_tree_is_refused():
    with pytest.raises(tree.PathError):
        net.without_no_ops(LIVE, KNOWN, [SET("system", "no-such-node", "x")])


def test_the_config_before_is_not_changed():
    before = copy.deepcopy(LIVE)

    net.without_no_ops(before, KNOWN, [DELETE("system"), SET("system", "host-name", "x")])

    assert before == LIVE


# ---------------------------------------------------------------------------
# superseded
# ---------------------------------------------------------------------------


def test_a_new_value_of_a_leaf_replaces_what_the_author_staged_for_that_leaf_before():
    earlier = [SET(*RULE, "description", "first"), SET("system", "host-name", "edge")]

    assert net.superseded(KNOWN, earlier, [SET(*RULE, "description", "second")]) == [0]


def test_a_set_of_a_leaf_also_replaces_an_earlier_delete_of_it_and_a_delete_replaces_an_earlier_set():
    earlier = [DELETE(*RULE, "description"), SET(*RULE, "description", "x"), DELETE(*RULE, "description", "x")]

    assert net.superseded(KNOWN, earlier, [SET(*RULE, "description", "y")]) == [0, 1, 2]
    assert net.superseded(KNOWN, earlier, [DELETE(*RULE, "description")]) == [0, 1, 2]


def test_a_flag_replaces_an_earlier_operation_on_the_flag():
    earlier = [DELETE("interfaces", "dummy", "dum0", "disable")]

    assert net.superseded(KNOWN, earlier, [SET("interfaces", "dummy", "dum0", "disable")]) == [0]


def test_a_delete_of_a_whole_multi_leaf_replaces_earlier_values_of_it():
    earlier = [SET("system", "name-server", "192.0.2.7"), SET("system", "name-server", "192.0.2.8")]

    assert net.superseded(KNOWN, earlier, [DELETE("system", "name-server")]) == [0, 1]


@pytest.mark.parametrize("new", [
    SET("system", "name-server", "192.0.2.9"),  # one value more: the earlier one stays
    DELETE("system", "name-server", "192.0.2.7"),  # one value less
    SET("interfaces", "dummy", "dum0"),  # a set of an object only creates it
], ids=["add-a-value", "delete-a-value", "set-an-object"])
def test_what_does_not_decide_a_whole_node_replaces_nothing(new):
    earlier = [SET("system", "name-server", "192.0.2.7"), SET("interfaces", "dummy", "dum0")]

    assert net.superseded(KNOWN, earlier, [new]) == []


def test_only_the_exact_node_is_replaced_not_what_is_above_or_below_it():
    earlier = [SET(*RULE, "description", "x"), SET(*RULE), DELETE(*RULE, "source")]

    # A delete of the whole rule makes the leaf below moot, but only the exact node is taken.
    assert net.superseded(KNOWN, earlier, [DELETE(*RULE)]) == [1]
    assert net.superseded(KNOWN, earlier, [SET(*RULE, "source", "address", "10.1.0.0/24")]) == []


def test_a_new_operation_that_does_not_fit_the_tree_is_refused():
    with pytest.raises(tree.PathError):
        net.superseded(KNOWN, [SET("system", "host-name", "x")], [SET("system", "no-such-node", "x")])


# ---------------------------------------------------------------------------
# candidate_view
# ---------------------------------------------------------------------------


def test_the_view_applies_the_changes_in_order_and_says_which_were_left_out():
    changes = [
        ChangeOps("a", [SET("system", "host-name", "one")], "rolling"),
        ChangeOps("unread", None, "rolling"),
        ChangeOps("old-release", [SET("system", "host-name", "nope")], "sagitta"),
        ChangeOps("unknown-path", [SET("system", "host-name", "nope"), SET("system", "no-such-node", "x")], "rolling"),
        ChangeOps("b", [SET("system", "host-name", "two")], "rolling"),
    ]
    live = copy.deepcopy(LIVE)

    view, applied, left_out = net.candidate_view(live, KNOWN, "rolling", changes)

    assert view["system"]["host-name"] == "two"
    assert (applied, left_out) == (["a", "b"], ["unread", "old-release", "unknown-path"])
    assert live == LIVE


# ---------------------------------------------------------------------------
# diff_lines
# ---------------------------------------------------------------------------


def lines_of(*operations, live=LIVE, change_id="c1"):
    changes = [ChangeOps(change_id, list(operations), "rolling")]
    view, _applied, _left_out = net.candidate_view(live, KNOWN, "rolling", changes)
    return [
        (line.depth, line.status, line.words, line.old_words, line.more, line.changes)
        for line in net.diff_lines(live, view, KNOWN, "rolling", changes)
    ]


def test_a_changed_description_is_one_changed_line_under_its_object_and_the_rest_is_counted():
    assert lines_of(SET(*RULE, "description", "new")) == [
        (0, "same", ["nat"], None, 0, []),
        (1, "same", ["source"], None, 0, []),
        (2, "same", ["rule", "10"], None, 0, []),
        (3, "changed", ["description", "new"], ["description", "old"], 0, ["c1"]),
        (3, "same", [], None, 3, []),  # outbound-interface, source, translation
        (2, "same", [], None, 1, []),  # rule 20
        (0, "same", [], None, 2, []),  # system, interfaces
    ]


def test_an_added_object_shows_with_everything_in_it():
    assert lines_of(SET("interfaces", "dummy", "dum9", "address", "192.0.2.9/32"), SET("interfaces", "dummy", "dum9", "disable")) == [
        (0, "same", ["interfaces"], None, 0, []),
        (1, "added", ["dummy", "dum9"], None, 0, ["c1"]),
        (2, "added", ["address", "192.0.2.9/32"], None, 0, ["c1"]),
        (2, "added", ["disable"], None, 0, ["c1"]),
        (1, "same", [], None, 2, []),
        (0, "same", [], None, 2, []),
    ]


def test_a_removed_object_shows_with_everything_that_was_in_it():
    assert lines_of(DELETE(*RULE))[2:8] == [
        (2, "removed", ["rule", "10"], None, 0, ["c1"]),
        (3, "removed", ["description", "old"], None, 0, ["c1"]),
        (3, "removed", ["outbound-interface"], None, 0, ["c1"]),
        (4, "removed", ["name", "eth0"], None, 0, ["c1"]),
        (3, "removed", ["source"], None, 0, ["c1"]),
        (4, "removed", ["address", "10.0.0.0/24"], None, 0, ["c1"]),
    ]


def test_a_new_top_level_node_and_a_removed_one():
    live = {"system": {"host-name": "lab"}, "service": {"lldp": {}}}

    assert lines_of(DELETE("service"), SET("interfaces", "dummy", "dum1"), live=live) == [
        (0, "removed", ["service"], None, 0, ["c1"]),
        (1, "removed", ["lldp"], None, 0, ["c1"]),
        (0, "added", ["interfaces"], None, 0, ["c1"]),
        (1, "added", ["dummy", "dum1"], None, 0, ["c1"]),
        (0, "same", [], None, 1, []),
    ]


def test_values_of_a_multi_leaf_come_and_go_one_line_each():
    lines = lines_of(DELETE("system", "name-server", "192.0.2.1"), SET("system", "name-server", "192.0.2.9"))

    assert lines[1:4] == [
        (1, "removed", ["name-server", "192.0.2.1"], None, 0, ["c1"]),
        (1, "added", ["name-server", "192.0.2.9"], None, 0, ["c1"]),
        (1, "same", [], None, 1, []),  # 192.0.2.2 stays
    ]


def test_values_of_a_multi_leaf_in_a_new_order_go_and_come_back_from_the_first_that_moved():
    lines = lines_of(DELETE("system", "name-server"), SET("system", "name-server", "192.0.2.2"), SET("system", "name-server", "192.0.2.1"))

    assert lines[1:5] == [
        (1, "removed", ["name-server", "192.0.2.1"], None, 0, ["c1"]),
        (1, "removed", ["name-server", "192.0.2.2"], None, 0, ["c1"]),
        (1, "added", ["name-server", "192.0.2.2"], None, 0, ["c1"]),
        (1, "added", ["name-server", "192.0.2.1"], None, 0, ["c1"]),
    ]


def test_a_secret_is_masked_old_value_included():
    lines = lines_of(SET("system", "login", "user", "bob", "authentication", "encrypted-password", "$6$new"))

    changed = [line for line in lines if line[1] == "changed"]
    assert changed == [(4, "changed", ["encrypted-password", masking.MASK], ["encrypted-password", masking.MASK], 0, ["c1"])]
    assert "$6$" not in repr(lines)


def test_a_secret_object_name_is_masked_with_everything_under_it():
    live = {"service": {"snmp": {}}}

    lines = lines_of(SET("service", "snmp", "community", "public-secret", "authorization", "ro"), live=live)

    assert "public-secret" not in repr(lines)
    assert (2, "added", ["community", masking.MASK], None, 0, ["c1"]) in lines
    assert (3, "added", [masking.MASK, masking.MASK], None, 0, ["c1"]) in lines


def test_the_password_in_a_url_is_masked():
    live = {"system": {"config-management": {}}}

    lines = lines_of(SET("system", "config-management", "commit-archive", "location", "sftp://u:hunter2@host/dir"), live=live)

    assert "hunter2" not in repr(lines)


def test_a_node_where_a_leaf_was_goes_and_comes_whole():
    live = {"system": {"host-name": {"odd": {}}}}

    assert lines_of(SET("system", "host-name", "lab"), live=live) == [
        (0, "same", ["system"], None, 0, []),
        (1, "removed", ["host-name"], None, 0, ["c1"]),
        (1, "added", ["host-name", "lab"], None, 0, ["c1"]),
    ]


def test_each_line_names_only_the_changes_behind_it():
    alice = ChangeOps("alice", [SET(*RULE, "description", "new"), SET("interfaces", "dummy", "dum1")], "rolling")
    bob = ChangeOps("bob", [DELETE("interfaces", "dummy", "dum0")], "rolling")
    carol = ChangeOps("carol", [SET("interfaces", "dummy", "dum8", "description", "c")], "rolling")
    changes = [alice, bob, carol]
    view, _applied, _left_out = net.candidate_view(LIVE, KNOWN, "rolling", changes)

    named = {
        " ".join(line.words): line.changes
        for line in net.diff_lines(LIVE, view, KNOWN, "rolling", changes) if line.status != "same"
    }

    assert named == {
        "description new": ["alice"],
        "dummy dum0": ["bob"],  # the delete
        "description d0": ["bob"],  # taken along by the delete above it
        "dummy dum8": ["carol"],  # the object its set puts something in
        "description c": ["carol"],
    }  # alice's set of dum1 (already there) touches no line


def test_a_change_left_out_of_the_view_names_no_line():
    changes = [ChangeOps("c1", [SET("system", "host-name", "x")], "rolling"), ChangeOps("old", [SET("system", "host-name", "x")], "sagitta")]
    view, _applied, _left_out = net.candidate_view(LIVE, KNOWN, "rolling", changes)

    (changed,) = [line for line in net.diff_lines(LIVE, view, KNOWN, "rolling", changes) if line.status != "same"]

    assert changed.changes == ["c1"]


def test_nothing_pending_is_nothing_to_show():
    assert net.diff_lines(LIVE, copy.deepcopy(LIVE), KNOWN, "rolling", []) == [
        net.DiffLine(depth=0, status="same", words=[], node=(), more=3),
    ]
