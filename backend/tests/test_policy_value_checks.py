"""Lab value checks shared by the policy builders.

Both labs (1.4 and 1.5) refuse a single or double quote in any config value at
set, and the policy description regex ``.{0,255}`` counts bytes: 255 ASCII and
85 three-byte characters pass, 256 and 86 do not (prefix-list, prefix-list6,
access-list, access-list6 and route-map, list and rule level). One module
holds those checks; the builders import it instead of keeping a copy.
"""

import ast
from pathlib import Path

import pytest

from tests.test_access_list_builder_paths import CASES as ACCESS_CASES
from tests.test_access_list_builder_paths import IPV6_CASES as ACCESS_IPV6_CASES
from tests.test_prefix_list_builder_paths import CASES as PREFIX_CASES
from tests.test_prefix_list_builder_paths import IPV6_CASES as PREFIX_IPV6_CASES
from tests.test_route_map_builder_paths import CASES as ROUTE_MAP_CASES
from tests.test_route_map_builder_paths import V15_CASES as ROUTE_MAP_V15_CASES
import vyos_builders.value_checks as value_checks
from vyos_builders.access_list.access_list_batch_builder import AccessListBatchBuilder
from vyos_builders.prefix_list.prefix_list_batch_builder import PrefixListBatchBuilder
from vyos_builders.route_map.route_map_batch_builder import RouteMapBatchBuilder

BUILDERS = Path(__file__).resolve().parents[1] / "vyos_builders"
SHARED_USERS = (
    "access_list/access_list_batch_builder.py",
    "policy_list/policy_list_batch_builder.py",
    "prefix_list/prefix_list_batch_builder.py",
    "route_map/route_map_batch_builder.py",
)
QUOTES = ("'", '"')
VERSION = "1.5"


# ---------------------------------------------------------------- the shared module


@pytest.mark.parametrize("quote", QUOTES)
def test_unquoted_refuses_either_quote(quote):
    with pytest.raises(ValueError, match="^peer name must not contain a quote character$"):
        value_checks.unquoted("peer name", f"a{quote}b")
    assert value_checks.unquoted("peer name", "a`b") == "a`b"


@pytest.mark.parametrize("text", ["", "a" * 255, "中" * 85, "a b, c|d"])
def test_description_takes_what_the_lab_takes(text):
    assert value_checks.description(text) == text


@pytest.mark.parametrize("text", ["a" * 256, "中" * 86, "two\nlines", "a\rb"])
def test_description_counts_bytes_on_one_line(text):
    with pytest.raises(ValueError, match="^description must be one line of at most 255 bytes$"):
        value_checks.description(text)


@pytest.mark.parametrize("quote", QUOTES)
def test_description_refuses_a_quote(quote):
    with pytest.raises(ValueError, match="^description must not contain a quote character$"):
        value_checks.description(f"Bob{quote}s peers")


def test_choice_names_the_allowed_values():
    assert value_checks.choice("action", "deny", ("permit", "deny")) == "deny"
    with pytest.raises(ValueError, match="^action must be one of: permit, deny$"):
        value_checks.choice("action", "accept", ("permit", "deny"))


@pytest.mark.parametrize("path", SHARED_USERS)
def test_policy_builders_keep_no_copy_of_a_shared_check(path):
    tree = ast.parse((BUILDERS / path).read_text())
    defined = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
    assigned = {
        target.id
        for node in tree.body
        if isinstance(node, (ast.Assign, ast.AnnAssign))
        for target in (node.targets if isinstance(node, ast.Assign) else [node.target])
        if isinstance(target, ast.Name)
    }
    assert not defined & {"_unquoted", "unquoted", "_description", "description", "_choice", "choice"}
    assert "DESCRIPTION_MAX_LENGTH" not in assigned


# ---------------------------------------------------------------- descriptions per builder

DESCRIPTION_OPS = [
    (PrefixListBatchBuilder, "set_prefix_list_description", ("ipv4", "PL")),
    (PrefixListBatchBuilder, "set_prefix_list_description", ("ipv6", "PL6")),
    (PrefixListBatchBuilder, "set_rule_description", ("ipv4", "PL", "10")),
    (PrefixListBatchBuilder, "set_rule_description", ("ipv6", "PL6", "10")),
    (AccessListBatchBuilder, "set_access_list_description", ("ipv4", "100")),
    (AccessListBatchBuilder, "set_access_list_description", ("ipv6", "ACL6")),
    (AccessListBatchBuilder, "set_rule_description", ("ipv4", "100", "10")),
    (AccessListBatchBuilder, "set_rule_description", ("ipv6", "ACL6", "10")),
    (RouteMapBatchBuilder, "set_route_map_description", ("RM-1",)),
    (RouteMapBatchBuilder, "set_rule_description", ("RM-1", "10")),
]
DESCRIPTION_IDS = [f"{cls.__name__}.{method}.{args[0]}" for cls, method, args in DESCRIPTION_OPS]


@pytest.mark.parametrize("cls,method,args", DESCRIPTION_OPS, ids=DESCRIPTION_IDS)
def test_description_limit_is_255_bytes(cls, method, args):
    builder = cls(VERSION)
    getattr(builder, method)(*args, "中" * 85)
    assert builder.get_operations()[0]["path"][-1] == "中" * 85
    for text in ("中" * 86, "a" * 256):
        refused = cls(VERSION)
        with pytest.raises(ValueError, match="^description must be one line of at most 255 bytes$"):
            getattr(refused, method)(*args, text)
        assert refused.get_operations() == []


@pytest.mark.parametrize("quote", QUOTES)
@pytest.mark.parametrize("cls,method,args", DESCRIPTION_OPS, ids=DESCRIPTION_IDS)
def test_description_refuses_a_quote_in_every_builder(cls, method, args, quote):
    builder = cls(VERSION)
    with pytest.raises(ValueError, match="^description must not contain a quote character$"):
        getattr(builder, method)(*args, f"Bob{quote}s peers")
    assert builder.get_operations() == []


# ---------------------------------------------------------------- every argument of every op


def _quoted_arguments(cls, cases, first=()):
    """One row per string argument of each golden case, with a quote put into it."""
    rows = []
    for method, args, *_rest in cases:
        args = first + tuple(args)
        for index, arg in enumerate(args):
            for quote in QUOTES:
                bad = args[:index] + (f"{arg}{quote}x",) + args[index + 1:]
                rows.append(pytest.param(cls, method, bad, id=f"{cls.__name__}.{method}[{index}]{quote}"))
    return rows


@pytest.mark.parametrize(
    "cls,method,args",
    _quoted_arguments(PrefixListBatchBuilder, PREFIX_CASES + PREFIX_IPV6_CASES)
    + _quoted_arguments(AccessListBatchBuilder, ACCESS_CASES + ACCESS_IPV6_CASES)
    + _quoted_arguments(RouteMapBatchBuilder, ROUTE_MAP_CASES + ROUTE_MAP_V15_CASES, first=("RM-1",)),
)
def test_no_op_passes_a_quote_to_the_device(cls, method, args):
    builder = cls(VERSION)
    with pytest.raises(ValueError):
        getattr(builder, method)(*args)
    assert builder.get_operations() == []


@pytest.mark.parametrize("quote", QUOTES)
def test_access_list6_name_refuses_a_quote(quote):
    builder = AccessListBatchBuilder(VERSION)
    with pytest.raises(ValueError, match="^access-list6 name must not contain a quote character$"):
        builder.create_access_list("ipv6", f"T{quote}x")
    assert builder.get_operations() == []


@pytest.mark.parametrize("quote", QUOTES)
def test_route_map_word_names_its_leaf(quote):
    builder = RouteMapBatchBuilder(VERSION)
    with pytest.raises(ValueError, match="^match interface must not contain a quote character$"):
        builder.set_match_interface("RM-1", "10", f"eth{quote}0")
    assert builder.get_operations() == []


# ---------------------------------------------------------------- the action text follows the mapper


@pytest.mark.parametrize(
    "cls,args",
    [(PrefixListBatchBuilder, ("ipv4", "PL", "10")), (AccessListBatchBuilder, ("ipv4", "100", "10"))],
)
def test_action_error_lists_the_mapper_values(monkeypatch, cls, args):
    builder = cls(VERSION)
    monkeypatch.setattr(type(builder._mapper()), "rule_action_values", lambda _self: ("allow", "block"))

    with pytest.raises(ValueError, match="^action must be one of: allow, block$"):
        builder.set_rule_action(*args, "permit")
    assert builder.get_operations() == []

    builder.set_rule_action(*args, "block")
    assert builder.get_operations()[0]["path"][-1] == "block"
