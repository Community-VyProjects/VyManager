"""Policy list builders refuse what the lab validators refuse, and capabilities serve the same rules.

Lab facts (VyOS 1.4 and 1.5, probed with set and commit): extcommunity-list and
large-community-list names take ``[-_a-zA-Z0-9]+`` while as-path-list and
community-list names have no validator; a rule number is 1-65535; a description
is at most 255 bytes on one line; only the large-community-list ``regex`` has a
validator, and 1.5 widened it; a single or double quote is refused in every
value (name, description, regex) at set.
"""

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from vyos_builders.as_path_list.as_path_list_batch_builder import AsPathListBatchBuilder
from vyos_builders.community_list.community_list_batch_builder import CommunityListBatchBuilder
from vyos_builders.extcommunity_list.extcommunity_list_batch_builder import ExtCommunityListBatchBuilder
from vyos_builders.large_community_list.large_community_list_batch_builder import LargeCommunityListBatchBuilder
from vyos_builders.value_checks import PREFIX_LIST_NAME_PATTERN
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.large_community_list import LargeCommunityListMapper
from vyos_mappers.large_community_list.large_community_list_versions import LargeCommunityListMapper_v1_5
import vyos_mappers.policy_list as policy_list

ROUTER = "routers.policy_list.policy_list"
BUILDERS = {
    "as-path-list": AsPathListBatchBuilder,
    "community-list": CommunityListBatchBuilder,
    "extcommunity-list": ExtCommunityListBatchBuilder,
    "large-community-list": LargeCommunityListBatchBuilder,
}
KINDS = list(BUILDERS)
VERSIONS = ["1.4.3", "1.5-rolling-202512010007"]
REGEX = {
    "as-path-list": "64501 64502",
    "community-list": "65000:1",
    "extcommunity-list": "rt 65000:1",
    "large-community-list": "65000:1:1",
}


def _list_ops(kind):
    ident = policy_list.KIND_SPEC[kind]["ident"]
    return f"set_{ident}", f"delete_{ident}", f"set_{ident}_description", f"delete_{ident}_description"


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", ["extcommunity-list", "large-community-list"])
@pytest.mark.parametrize("name", ["T.x", "T x", "T/x", "é", "T\n"])
def test_a_name_outside_the_lab_tag_regex_is_refused_by_every_op(kind, version, name):
    builder = BUILDERS[kind](version)
    set_list, delete_list, set_description, delete_description = _list_ops(kind)
    calls = [
        (set_list, ()),
        (delete_list, ()),
        (set_description, ("d",)),
        (delete_description, ()),
        ("set_rule", ("10",)),
        ("delete_rule", ("10",)),
        ("set_rule_action", ("10", "permit")),
        ("set_rule_description", ("10", "d")),
        ("delete_rule_description", ("10",)),
        ("set_rule_regex", ("10", REGEX[kind])),
        ("delete_rule_regex", ("10",)),
    ]
    for op, args in calls:
        with pytest.raises(ValueError, match="name may only contain"):
            getattr(builder, op)(name, *args)
    assert builder.is_empty()


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", ["as-path-list", "community-list"])
@pytest.mark.parametrize("name", ["T.x/y", "-T", "é"])
def test_a_family_without_a_name_validator_takes_the_name(kind, version, name):
    builder = BUILDERS[kind](version)
    getattr(builder, _list_ops(kind)[0])(name)
    assert builder.get_operations() == [{"op": "set", "path": ["policy", kind, name]}]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", ["as-path-list", "community-list"])
@pytest.mark.parametrize("name", ["", "T x", "T\tx", "T\n", "T\x01x", "T\u00a0x"])
def test_a_family_without_a_name_validator_still_takes_one_word_only(kind, version, name):
    # Set takes `T x` on both labs; the commit then fails in the routing daemon.
    builder = BUILDERS[kind](version)
    set_list, delete_list, set_description, delete_description = _list_ops(kind)
    detail = f"^{kind} name must not be empty or contain whitespace or control characters$"
    calls = [
        (set_list, ()),
        (delete_list, ()),
        (set_description, ("d",)),
        (delete_description, ()),
        ("set_rule", ("10",)),
        ("delete_rule", ("10",)),
        ("set_rule_action", ("10", "permit")),
        ("set_rule_regex", ("10", "65000")),
    ]
    for method, args in calls:
        with pytest.raises(ValueError, match=detail):
            getattr(builder, method)(name, *args)
    assert builder.is_empty()


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", ["extcommunity-list", "large-community-list"])
def test_a_name_inside_the_lab_tag_regex_is_taken(kind, version):
    builder = BUILDERS[kind](version)
    getattr(builder, _list_ops(kind)[0])("T-x_1")
    assert builder.get_operations() == [{"op": "set", "path": ["policy", kind, "T-x_1"]}]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("rule", ["0", "65536", "-1", "1.5", "x", "", "１０"])
def test_a_rule_number_outside_the_lab_range_is_refused(kind, version, rule):
    builder = BUILDERS[kind](version)
    calls = [
        ("set_rule", ()),
        ("delete_rule", ()),
        ("set_rule_action", ("permit",)),
        ("set_rule_description", ("d",)),
        ("delete_rule_description", ()),
        ("set_rule_regex", (REGEX[kind],)),
        ("delete_rule_regex", ()),
    ]
    for op, args in calls:
        with pytest.raises(ValueError, match="rule must be a number from 1 to 65535"):
            getattr(builder, op)("L1", rule, *args)
    assert builder.is_empty()


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("rule", ["1", "65535", "010"])
def test_the_rule_range_bounds_are_taken(kind, version, rule):
    builder = BUILDERS[kind](version)
    builder.set_rule("L1", rule)
    assert builder.get_operations() == [{"op": "set", "path": ["policy", kind, "L1", "rule", rule]}]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("text", ["a" * 255, "中" * 85])
def test_a_description_of_255_bytes_is_taken(kind, version, text):
    builder = BUILDERS[kind](version)
    getattr(builder, _list_ops(kind)[2])("L1", text)
    builder.set_rule_description("L1", "10", text)
    assert [op["path"][-1] for op in builder.get_operations()] == [text, text]


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("text", ["a" * 256, "中" * 86, "a\nb", "a\rb"])
def test_a_description_the_lab_refuses_is_refused(kind, version, text):
    builder = BUILDERS[kind](version)
    with pytest.raises(ValueError, match="description must be one line of at most 255 bytes"):
        getattr(builder, _list_ops(kind)[2])("L1", text)
    with pytest.raises(ValueError, match="description must be one line of at most 255 bytes"):
        builder.set_rule_description("L1", "10", text)
    assert builder.is_empty()


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("action", ["accept", "Permit", "", "permit "])
def test_an_action_outside_the_lab_values_is_refused(kind, version, action):
    builder = BUILDERS[kind](version)
    with pytest.raises(ValueError, match="^action must be one of: permit, deny$"):
        builder.set_rule_action("L1", "10", action)
    assert builder.is_empty()


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", ["as-path-list", "community-list", "extcommunity-list"])
@pytest.mark.parametrize("regex", ["foo bar", "internet", "garbage", "[", "_65000:"])
def test_a_family_without_a_regex_validator_takes_any_text(kind, version, regex):
    builder = BUILDERS[kind](version)
    builder.set_rule_regex("L1", "10", regex)
    assert builder.get_operations()[0]["path"][-1] == regex


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("quote", ["'", '"'])
def test_a_quote_is_refused_in_every_value(kind, version, quote):
    builder = BUILDERS[kind](version)
    set_list, delete_list, set_description, _delete_description = _list_ops(kind)
    name = f"Z{quote}P"
    for op, args in [(set_list, ()), (delete_list, ()), ("set_rule", ("10",)), ("delete_rule", ("10",))]:
        with pytest.raises(ValueError, match="name m"):
            getattr(builder, op)(name, *args)
    with pytest.raises(ValueError, match="^description must not contain a quote character$"):
        getattr(builder, set_description)("L1", f"Bob{quote}s peers")
    with pytest.raises(ValueError, match="^description must not contain a quote character$"):
        builder.set_rule_description("L1", "10", f"a{quote}b")
    with pytest.raises(ValueError, match="regex"):
        builder.set_rule_regex("L1", "10", f"a{quote}b")
    assert builder.is_empty()


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", ["as-path-list", "community-list"])
@pytest.mark.parametrize("quote", ["'", '"'])
def test_a_quote_in_a_free_name_or_regex_names_the_quote(kind, version, quote):
    builder = BUILDERS[kind](version)
    with pytest.raises(ValueError, match=f"^{kind} name must not contain a quote character$"):
        builder.set_rule("Z" + quote + "P", "10")
    with pytest.raises(ValueError, match="^regex must not contain a quote character$"):
        builder.set_rule_regex("L1", "10", "a" + quote + "b")


# Each row: the value, what the 1.4 lab said, what the 1.5 lab said.
LARGE_REGEX = [
    ("65000:1:1", True, True),
    ("1.2.3.4:1:1", True, True),
    ("65000:.*:1", True, True),
    ("4294967296:1:1", True, True),
    ("65000:1", False, False),
    (".*", False, False),
    ("65000:a:1", False, False),
    ("_65000:1:1_", False, True),
    ("1:2:3:4", False, True),
    ("65000:1:1 65000:2:2", False, True),
    ("65000:(:1", True, False),
    # The 1.5 validator compiles the value: a repeat count or a nesting too large for it is refused.
    ("1:2:3{99999999999}", True, False),
    ("1:2:" + "(" * 3000 + ")" * 3000, True, False),
    ("1:2:3{" + "9" * 5000 + "}", True, False),
]


@pytest.mark.parametrize("regex, on_1_4, on_1_5", LARGE_REGEX, ids=[row[0][:24] for row in LARGE_REGEX])
def test_the_large_community_regex_follows_each_version_validator(regex, on_1_4, on_1_5):
    for version, taken in zip(VERSIONS, (on_1_4, on_1_5)):
        builder = LargeCommunityListBatchBuilder(version)
        if taken:
            builder.set_rule_regex("L1", "10", regex)
            assert builder.get_operations()[0]["path"][-1] == regex
        else:
            with pytest.raises(ValueError, match="regex is not a large-community-list pattern"):
                builder.set_rule_regex("L1", "10", regex)
            assert builder.is_empty()


def test_the_wider_large_community_validator_lives_on_the_1_5_subclass():
    old = CommandMapperRegistry.get_mapper("large_community_list", VERSIONS[0])
    new = CommandMapperRegistry.get_mapper("large_community_list", VERSIONS[1])
    assert type(old) is LargeCommunityListMapper
    assert type(new) is LargeCommunityListMapper_v1_5
    assert old.regex_format() == {
        "characters": "0123456789.+*?^$()[]{}|\\:-",
        "min_parts": 3,
        "max_parts": 3,
        "compiles": False,
    }
    assert new.regex_format() == {
        "characters": "0123456789.+*?^$()[]{}|\\:-_ ",
        "min_parts": 3,
        "max_parts": None,
        "compiles": True,
    }


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
def test_capabilities_serve_the_rules_the_builder_applies(kind, version):
    builder = BUILDERS[kind](version)
    mapper = CommandMapperRegistry.get_mapper(policy_list.KIND_SPEC[kind]["ident"], version)
    named = kind in ("extcommunity-list", "large-community-list")
    assert builder.get_capabilities() == {
        "version": version,
        "values": {"rule_actions": ["permit", "deny"]},
        "ranges": {"rule": {"min": 1, "max": 65535}},
        "description_max_length": 255,
        "name_pattern": PREFIX_LIST_NAME_PATTERN if named else None,
        "regex_format": mapper.regex_format() if kind == "large-community-list" else None,
    }


@pytest.mark.parametrize("kind", ["extcommunity-list", "large-community-list"])
def test_a_family_tag_regex_is_checked_by_the_shared_prefix_list_name(monkeypatch, kind):
    """The pattern capabilities serve is the shared prefix-list name regex, and the builder calls that check."""
    seen = []
    monkeypatch.setattr(
        "vyos_builders.policy_list.policy_list_batch_builder.prefix_list_name",
        lambda label, value: seen.append((label, value)) or value,
    )
    builder = BUILDERS[kind]("1.5")
    builder.delete_rule("L1", "10")
    assert seen == [(f"{kind} name", "L1")]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("kind", ["extcommunity-list", "large-community-list"])
def test_capabilities_serve_the_shared_prefix_list_name_pattern(kind, version):
    """One spelling: the text the shared check compiles is the text the screen gets."""
    builder = BUILDERS[kind](version)
    assert type(builder.mapper).name_pattern is PREFIX_LIST_NAME_PATTERN
    assert builder.get_capabilities()["name_pattern"] is PREFIX_LIST_NAME_PATTERN
    assert not hasattr(policy_list, "ALPHANUMERIC_NAME")


def test_capabilities_read_the_action_list_from_the_mapper(monkeypatch):
    builder = AsPathListBatchBuilder("1.5")
    monkeypatch.setattr(builder.mapper, "rule_action_values", lambda: ("permit",))
    assert builder.get_capabilities()["values"] == {"rule_actions": ["permit"]}
    with pytest.raises(ValueError, match="^action must be one of: permit$"):
        builder.set_rule_action("L1", "10", "deny")


class Service:
    def __init__(self, version):
        self.version = version
        self.executed = []

    def get_version(self):
        return self.version

    def execute_batch(self, batch):
        self.executed.append(batch.get_operations())
        return SimpleNamespace(status=200, result="", error=None)


def _client(monkeypatch, kind, service):
    async def allow(*_args, **_kwargs):
        return None

    monkeypatch.setattr(f"{ROUTER}.require_write_permission", allow)
    monkeypatch.setattr(f"{ROUTER}.get_session_vyos_service", lambda _req: service)

    from routers.policy_list.policy_list import build_router

    app = FastAPI()
    app.include_router(build_router(kind))
    return TestClient(app)


@pytest.mark.parametrize(
    "kind, version, name, bad, detail",
    [
        ("as-path-list", VERSIONS[0], "L1", {"op": "set_rule_description", "value": "a" * 256},
         "description must be one line of at most 255 bytes"),
        ("extcommunity-list", VERSIONS[1], "T.x", {"op": "set_rule_action", "value": "permit"},
         "extcommunity-list name may only contain letters, digits, hyphen and underscore"),
        ("large-community-list", VERSIONS[0], "L1", {"op": "set_rule_regex", "value": "1:2:3:4"},
         "regex is not a large-community-list pattern"),
        ("community-list", VERSIONS[1], "L1", {"op": "set_rule_action", "value": "accept"},
         "action must be one of: permit, deny"),
    ],
)
def test_batch_answers_400_with_the_builder_text_and_commits_nothing(monkeypatch, kind, version, name, bad, detail):
    service = Service(version)
    client = _client(monkeypatch, kind, service)

    response = client.post(
        f"/vyos/{kind}/batch",
        json={"name": name, "rule_number": 10, "operations": [{"op": "set_rule"}, bad]},
    )

    assert response.status_code == 400
    assert response.json() == {"detail": detail}
    assert service.executed == []


@pytest.mark.parametrize("kind", ["extcommunity-list", "large-community-list"])
def test_reorder_answers_400_for_a_name_the_builder_refuses(monkeypatch, kind):
    service = Service(VERSIONS[1])
    rule = {"action": "permit", "regex": REGEX[kind]}
    service.get_full_config = lambda refresh=False: {"policy": {kind: {"T.x": {"rule": {"10": rule, "20": rule}}}}}
    client = _client(monkeypatch, kind, service)

    response = client.post(f"/vyos/{kind}/reorder", json={"name": "T.x", "rule_numbers": [20, 10]})

    assert response.status_code == 400
    assert response.json() == {"detail": f"{kind} name may only contain letters, digits, hyphen and underscore"}
    assert service.executed == []


@pytest.mark.parametrize("version", VERSIONS)
@pytest.mark.parametrize("kind", KINDS)
def test_restore_rule_is_not_a_batch_op(kind, version):
    from fastapi import HTTPException

    from batch_dispatch import resolve_batch_method

    builder = BUILDERS[kind](version)
    with pytest.raises(HTTPException) as refused:
        resolve_batch_method(builder, "restore_rule")
    assert refused.value.status_code == 400
