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


def fold(live, *changes, new, mine=None):
    """``folds`` on these (id, operations) changes, all the author's own unless ``mine`` says otherwise."""
    held = [ChangeOps(change_id, list(operations), "rolling") for change_id, operations in changes]
    return net.folds(live, KNOWN, "rolling", held, set(mine if mine is not None else [c.id for c in held]), list(new))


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


def test_values_of_a_multi_leaf_sent_back_with_a_new_one_keep_only_the_new_one():
    sent = [SET("system", "name-server", "192.0.2.1"), SET("system", "name-server", "192.0.2.2"), SET("system", "name-server", "192.0.2.9")]

    assert kept(LIVE, *sent) == [SET("system", "name-server", "192.0.2.9")]


def test_a_delete_of_an_object_that_is_not_there_is_dropped_when_the_save_creates_it():
    sent = [DELETE("interfaces", "dummy", "dum9"), SET("interfaces", "dummy", "dum9", "description", "n")]

    assert kept(LIVE, *sent) == [SET("interfaces", "dummy", "dum9", "description", "n")]


def test_operations_whose_drop_would_change_the_result_are_put_back():
    # The set creates `service ssh`; the delete of its leaf leaves it there (SSH on).
    sent = [SET("service", "ssh", "port", "2222"), DELETE("service", "ssh", "port")]

    assert kept({"system": {"host-name": "lab"}}, *sent) == sent


def test_a_save_whose_dropped_operations_would_change_the_result_stays_whole():
    # Deleting a value and setting it again moves it to the end (the router keeps the order set).
    sent = [DELETE("system", "name-server", "192.0.2.1"), SET("system", "name-server", "192.0.2.1")]

    assert kept(LIVE, *sent) == sent


def test_only_the_operations_that_create_a_parent_are_put_back():
    unchanged = [SET("system", "name-server", "192.0.2.1"), SET("system", "host-name", "lab"), SET("interfaces", "dummy", "dum0", "description", "d0")]
    ssh = [SET("service", "ssh", "port", "2222"), DELETE("service", "ssh", "port")]

    assert kept(LIVE, *unchanged, *ssh) == ssh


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
# folds
# ---------------------------------------------------------------------------


def test_a_new_value_of_a_leaf_replaces_what_the_author_staged_for_that_leaf_before():
    earlier = [SET(*RULE, "description", "first"), SET("system", "host-name", "edge")]

    assert fold(LIVE, ("c1", earlier), new=[SET(*RULE, "description", "second")]) == {"c1": [0]}


def test_a_set_of_a_leaf_also_replaces_an_earlier_delete_of_it_and_a_delete_replaces_an_earlier_set():
    earlier = [DELETE(*RULE, "description"), SET(*RULE, "description", "x"), DELETE(*RULE, "description", "x")]

    assert fold(LIVE, ("c1", earlier), new=[SET(*RULE, "description", "y")]) == {"c1": [0, 1, 2]}
    assert fold(LIVE, ("c1", earlier), new=[DELETE(*RULE, "description")]) == {"c1": [0, 1, 2]}


def test_a_flag_replaces_an_earlier_operation_on_the_flag():
    earlier = [DELETE("interfaces", "dummy", "dum0", "disable")]

    assert fold(LIVE, ("c1", earlier), new=[SET("interfaces", "dummy", "dum0", "disable")]) == {"c1": [0]}


def test_a_delete_of_a_whole_multi_leaf_replaces_earlier_values_of_it():
    earlier = [SET("system", "name-server", "192.0.2.7"), SET("system", "name-server", "192.0.2.8")]

    assert fold(LIVE, ("c1", earlier), new=[DELETE("system", "name-server")]) == {"c1": [0, 1]}


@pytest.mark.parametrize("new", [
    SET("system", "name-server", "192.0.2.9"),  # one value more: the earlier one stays
    DELETE("system", "name-server", "192.0.2.7"),  # one value less
    SET("interfaces", "dummy", "dum0"),  # a set of an object only creates it
], ids=["add-a-value", "delete-a-value", "set-an-object"])
def test_what_does_not_decide_a_whole_node_replaces_nothing(new):
    earlier = [SET("system", "name-server", "192.0.2.7"), SET("interfaces", "dummy", "dum0")]

    assert fold(LIVE, ("c1", earlier), new=[new]) == {}


def test_only_the_exact_node_is_replaced_not_what_is_above_or_below_it():
    earlier = [SET(*RULE, "description", "x"), SET(*RULE), DELETE(*RULE, "source")]

    # A delete of the whole rule makes the leaf below moot, but only the exact node is taken.
    assert fold(LIVE, ("c1", earlier), new=[DELETE(*RULE)]) == {"c1": [1]}
    assert fold(LIVE, ("c1", earlier), new=[SET(*RULE, "source", "address", "10.1.0.0/24")]) == {}


def test_a_delete_folds_an_earlier_set_only_where_the_commit_still_gives_the_same_config():
    # The earlier set is what creates `service ssh` (SSH on): a later delete of the leaf leaves it.
    earlier = ("c1", [SET("service", "ssh", "loglevel", "verbose")])
    without_ssh = {"system": {"host-name": "lab"}}

    assert fold(without_ssh, earlier, new=[DELETE("service", "ssh", "loglevel")]) == {}
    assert fold({"service": {"ssh": {}}}, earlier, new=[DELETE("service", "ssh", "loglevel")]) == {"c1": [0]}
    # A set creates the parents itself.
    assert fold(without_ssh, earlier, new=[SET("service", "ssh", "loglevel", "info")]) == {"c1": [0]}


def test_a_parent_the_candidate_deleted_and_the_authors_set_put_back_stays():
    live = {"service": {"ssh": {"port": "22"}}}
    changes = (("bob", [DELETE("service", "ssh")]), ("c1", [SET("service", "ssh", "loglevel", "verbose")]))

    assert fold(live, *changes, new=[DELETE("service", "ssh", "loglevel")], mine=["c1"]) == {}


def test_a_delete_of_a_tag_value_beside_a_parent_keeps_the_set():
    # A delete of a value of a tag node above the set keeps the set: a conservative rule (dum0 keeps
    # `dummy` here, so folding would give the same commit).
    changes = (("bob", [DELETE("interfaces", "dummy", "dum1")]), ("c1", [SET("interfaces", "dummy", "dum0", "description", "x")]))

    assert fold(LIVE, *changes, new=[DELETE("interfaces", "dummy", "dum0", "description")], mine=["c1"]) == {}


def test_leaf_deletes_beside_the_node_in_the_new_save_do_not_keep_the_set():
    # What the NAT dialog sends when the description is cleared: a delete for every field it could clear.
    earlier = ("c1", [SET(*RULE, "description", "x")])
    new = [DELETE(*RULE, "description"), DELETE(*RULE, "disable"), DELETE(*RULE, "log")]

    assert fold(LIVE, earlier, new=new) == {"c1": [0]}


def test_only_the_authors_own_changes_are_cut():
    changes = (("bob", [SET("system", "host-name", "x")]), ("c1", [SET("system", "host-name", "y")]))

    assert fold(LIVE, *changes, new=[SET("system", "host-name", "z")], mine=["c1"]) == {"c1": [0]}


def test_an_earlier_set_that_creates_an_object_stays_while_one_beside_it_goes():
    # The description set is what creates dum9, which the new leaf delete leaves behind: it stays.
    earlier = ("c1", [SET("interfaces", "dummy", "dum9", "description", "x"), SET("system", "host-name", "y")])

    assert fold(LIVE, earlier, new=[DELETE("interfaces", "dummy", "dum9", "description"), DELETE("system", "host-name")]) == {
        "c1": [1],
    }


def test_an_earlier_operation_below_a_delete_of_its_own_change_stays():
    # Delete the rule and put part of it back: the sets restore it, a later save does not take them out.
    earlier = [DELETE(*RULE), SET(*RULE, "description", "old"), SET("system", "host-name", "edge")]

    assert fold(LIVE, ("c1", earlier), new=[SET(*RULE, "description", "new"), SET("system", "host-name", "x")]) == {"c1": [2]}


def test_a_new_operation_that_does_not_fit_the_tree_is_refused():
    with pytest.raises(tree.PathError):
        fold(LIVE, ("c1", [SET("system", "host-name", "x")]), new=[SET("system", "no-such-node", "x")])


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
    lines, _left_out = net.diff_lines(live, KNOWN, "rolling", changes)
    return [(line.depth, line.status, line.words, line.old_words, line.more, line.changes) for line in lines]


def named_lines(changes, live=LIVE):
    lines, _left_out = net.diff_lines(live, KNOWN, "rolling", changes)
    return {" ".join(line.words): line.changes for line in lines if line.status != "same"}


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
        (1, "same", [], None, 3, []),  # 192.0.2.2, host-name and login: one count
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

    assert named_lines([alice, bob, carol]) == {
        "description new": ["alice"],
        "dummy dum0": ["bob"],  # the delete
        "description d0": ["bob"],  # taken along by the delete above it
        "dummy dum8": ["carol"],  # the object its set puts something in
        "description c": ["carol"],
    }  # alice's set of dum1 (already there) touches no line


def test_a_change_left_out_of_the_view_names_no_line():
    changes = [
        ChangeOps("c1", [SET("system", "host-name", "x")], "rolling"),
        ChangeOps("old", [SET("system", "host-name", "x")], "sagitta"),
        # Left out for its other path: its host-name operation fits, but none of it is applied.
        ChangeOps("bad", [SET("system", "host-name", "x"), SET("system", "no-such-node", "y")], "rolling"),
    ]

    lines, left_out = net.diff_lines(LIVE, KNOWN, "rolling", changes)

    assert [line.changes for line in lines if line.status != "same"] == [["c1"]]
    assert left_out == ["old", "bad"]


def test_each_value_of_a_multi_leaf_names_only_the_change_with_that_value():
    alice = ChangeOps("alice", [SET("system", "name-server", "192.0.2.9")], "rolling")
    bob = ChangeOps("bob", [DELETE("system", "name-server", "192.0.2.1")], "rolling")

    assert named_lines([alice, bob]) == {"name-server 192.0.2.9": ["alice"], "name-server 192.0.2.1": ["bob"]}


def test_a_delete_of_a_whole_multi_leaf_names_every_value_it_takes():
    assert named_lines([ChangeOps("c1", [DELETE("system", "name-server")], "rolling")]) == {
        "name-server 192.0.2.1": ["c1"], "name-server 192.0.2.2": ["c1"],
    }


def test_a_set_below_what_another_change_deletes_is_not_named_on_what_was_removed():
    alice = ChangeOps("alice", [SET(*RULE, "description", "mine")], "rolling")
    bob = ChangeOps("bob", [DELETE(*RULE)], "rolling")

    named = named_lines([alice, bob])

    assert named["rule 10"] == ["bob"] and named["description old"] == ["bob"]
    assert all(changes == ["bob"] for changes in named.values())


def test_an_operation_a_later_change_overwrites_is_not_named():
    changes = [
        ChangeOps("c1", [SET("system", "domain-name", "x")], "rolling"),
        ChangeOps("c2", [DELETE("system", "domain-name")], "rolling"),
        ChangeOps("c3", [SET("system", "domain-name", "y")], "rolling"),
    ]

    assert named_lines(changes) == {"domain-name y": ["c3"]}


def test_a_delete_of_what_was_not_there_is_not_named_on_what_the_same_save_adds():
    sent = [DELETE("interfaces", "dummy", "dum9"), SET("interfaces", "dummy", "dum9", "description", "n")]

    assert named_lines([ChangeOps("c1", sent[:1], "rolling"), ChangeOps("c2", sent[1:], "rolling")]) == {
        "dummy dum9": ["c2"], "description n": ["c2"],
    }


def test_an_operation_a_later_delete_above_overwrites_is_not_named():
    alice = ChangeOps("alice", [SET(*RULE, "description", "mine")], "rolling")
    bob = ChangeOps("bob", [DELETE(*RULE)], "rolling")
    carol = ChangeOps("carol", [SET(*RULE, "description", "x")], "rolling")

    named = named_lines([alice, bob, carol])

    assert named["description x"] == ["bob", "carol"]  # bob's delete took the old one away


def test_an_overwritten_set_is_still_named_on_the_objects_it_created():
    live = {"system": {"host-name": "lab"}}
    changes = [
        ChangeOps("alice", [SET("service", "ssh", "port", "2222")], "rolling"),
        ChangeOps("bob", [DELETE("service", "ssh", "port")], "rolling"),
    ]

    assert named_lines(changes, live=live) == {"service": ["alice"], "ssh": ["alice"]}


def test_a_delete_inside_an_added_object_is_not_named_on_it():
    changes = [
        ChangeOps("c1", [SET("interfaces", "dummy", "dum9", "description", "a"), SET("interfaces", "dummy", "dum9", "mtu", "1400")], "rolling"),
        ChangeOps("c2", [DELETE("interfaces", "dummy", "dum9", "mtu")], "rolling"),
    ]

    assert named_lines(changes)["dummy dum9"] == ["c1"]


def test_values_added_to_a_new_multi_leaf_each_name_their_change():
    live = {"system": {"host-name": "lab"}}
    changes = [
        ChangeOps("c1", [SET("system", "name-server", "192.0.2.1")], "rolling"),
        ChangeOps("c2", [SET("system", "name-server", "192.0.2.2")], "rolling"),
    ]

    assert named_lines(changes, live=live) == {"name-server 192.0.2.1": ["c1"], "name-server 192.0.2.2": ["c2"]}


def test_a_value_that_only_moved_names_the_changes_that_moved_it():
    changes = [
        ChangeOps("c1", [DELETE("system", "name-server", "192.0.2.1")], "rolling"),
        ChangeOps("c2", [SET("system", "name-server", "192.0.2.1")], "rolling"),
        ChangeOps("c3", [SET("system", "name-server", "192.0.2.9")], "rolling"),  # only adds at the end
        ChangeOps("c4", [DELETE("system", "name-server", "192.0.2.7")], "rolling"),  # a value it never had
    ]

    named = named_lines(changes)

    assert named["name-server 192.0.2.2"] == ["c1", "c2"]
    assert named["name-server 192.0.2.9"] == ["c3"]
    assert all(changes for changes in named.values())


def test_an_operation_a_later_delete_above_took_over_is_named_only_above_that_delete():
    changes = [
        ChangeOps("alice", [SET("interfaces", "dummy", "dum9", "description", "a")], "rolling"),
        ChangeOps("bob", [DELETE("interfaces", "dummy", "dum9")], "rolling"),
        ChangeOps("carol", [SET("interfaces", "dummy", "dum9", "mtu", "1400")], "rolling"),
    ]

    assert named_lines(changes) == {"dummy dum9": ["carol"], "mtu 1400": ["carol"]}


def test_a_delete_above_is_not_named_on_what_a_later_set_adds():
    bob = ChangeOps("bob", [DELETE("interfaces", "dummy", "dum0")], "rolling")
    alice = ChangeOps("alice", [SET("interfaces", "dummy", "dum0", "mtu", "1400")], "rolling")

    assert named_lines([bob, alice]) == {"description d0": ["bob"], "mtu 1400": ["alice"]}


def test_a_tag_value_added_beside_one_that_is_there_is_masked():
    live = {"service": {"snmp": {"community": {"public-one": {"authorization": "ro"}}}}}

    lines = lines_of(SET("service", "snmp", "community", "public-two", "authorization", "ro"), live=live)

    assert "public-two" not in repr(lines) and "public-one" not in repr(lines)
    assert (2, "added", ["community", masking.MASK], None, 0, ["c1"]) in lines


def test_a_password_in_a_value_of_a_multi_leaf_is_masked():
    lines = lines_of(SET("system", "name-server", "sftp://u:hunter2@host/dir"))

    assert "hunter2" not in repr(lines)
    assert any(line[1] == "added" for line in lines)


def test_nothing_pending_is_nothing_to_show():
    assert net.diff_lines(LIVE, KNOWN, "rolling", []) == ([net.DiffLine(depth=0, status="same", words=[], node=(), more=3)], [])
