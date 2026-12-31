"""Lab value checks shared by the policy builders.

Both labs (1.4 and 1.5) refuse a single or double quote in any config value at
set, and the policy description regex ``.{0,255}`` counts bytes: 255 ASCII and
85 three-byte characters pass, 256 and 86 do not (prefix-list, prefix-list6,
access-list, access-list6, route-map, policy route and route6, list and rule
level). One module
holds those checks; ``test_value_checks_shared.py`` locks that no builder or
mapper keeps a copy.
"""

import pytest

from tests.test_access_list_builder_paths import CASES as ACCESS_CASES
from tests.test_access_list_builder_paths import IPV6_CASES as ACCESS_IPV6_CASES
from tests.test_prefix_list_builder_paths import CASES as PREFIX_CASES
from tests.test_prefix_list_builder_paths import IPV6_CASES as PREFIX_IPV6_CASES
from tests.test_route_map_builder_paths import CASES as ROUTE_MAP_CASES
from tests.test_route_map_builder_paths import V15_CASES as ROUTE_MAP_V15_CASES
import vyos_builders.firewall.family_batch_builder as family_batch_builder
import vyos_builders.system.system_batch_builder as system_batch_builder
import vyos_builders.value_checks as value_checks
import vyos_mappers.load_balancing.load_balancing as load_balancing
from vyos_builders.access_list.access_list_batch_builder import AccessListBatchBuilder
from vyos_builders.prefix_list.prefix_list_batch_builder import PrefixListBatchBuilder
from vyos_builders.route.route_batch_builder import RouteBatchBuilder
from vyos_builders.route_map.route_map_batch_builder import RouteMapBatchBuilder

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


@pytest.mark.parametrize("allowed", [["bgp", "static"], ("bgp", "static"), frozenset({"bgp", "static"})])
def test_supported_answers_one_text_for_a_value_outside_the_device_list(allowed):
    assert value_checks.supported("redistribute", "bgp", allowed) == "bgp"
    with pytest.raises(ValueError, match="^redistribute nhrp is not supported on this device$"):
        value_checks.supported("redistribute", "nhrp", allowed)


def test_choice_counts_a_long_list_instead_of_writing_it_out():
    zones = tuple(f"Zone/{number}" for number in range(301))
    assert value_checks.choice("time zone", "Zone/7", zones) == "Zone/7"
    with pytest.raises(ValueError, match="^time zone must be one of the 301 allowed values$"):
        value_checks.choice("time zone", "Mars/Olympus", zones)
    with pytest.raises(ValueError, match="^time zone must be one of: Zone/0, "):
        value_checks.choice("time zone", "Mars/Olympus", zones[:300])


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
    (RouteBatchBuilder, "set_policy_description", ("route", "PBR")),
    (RouteBatchBuilder, "set_policy_description", ("route6", "PBR6")),
    (RouteBatchBuilder, "set_rule_description", ("route", "PBR", "10")),
    (RouteBatchBuilder, "set_rule_description", ("route6", "PBR6", "10")),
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
    with pytest.raises(ValueError, match="^match as-path must not contain a quote character$"):
        builder.set_match_as_path("RM-1", "10", f"AS{quote}1")
    assert builder.get_operations() == []


# ---------------------------------------------------------------- one CLI word, VRF names, rule digits


@pytest.mark.parametrize("value", ["", "A B", "AB\n", "A\tB", "A\x01B", "A\x7fB", "A\u00a0B", "A\ud800B"])
def test_word_refuses_what_is_not_one_cli_word(value):
    with pytest.raises(ValueError, match="^peer must not be empty or contain whitespace or control characters$"):
        value_checks.word("peer", value)


def test_word_refuses_a_quote_and_takes_other_text():
    with pytest.raises(ValueError, match="^peer must not contain a quote character$"):
        value_checks.word("peer", "a'b")
    assert value_checks.word("peer", "T.x/y-é") == "T.x/y-é"


# Each row: the name, what the 1.4 lab said at set, what the 1.5 lab said
# (`set policy route-map T rule 10 match source-vrf <name>`, discarded).
VRF_NAMES = [
    ("default", True, True),
    ("red", True, True),
    ("local-vrf", True, True),
    ("vtun0", True, True),
    ("a" * 15, True, True),
    ("a.b", True, False),
    ("a/b", True, False),
    ("a" * 16, False, False),
    ("thisisaverylongvrfname", False, False),
    ("lo", False, False),
    ("1abc", False, False),
    ("eth0", False, False),
    ("br0", False, False),
    ("enp1", False, False),
    ("wg", False, False),
    ("wgx", False, False),
    ("bondx", False, False),
    ("tun", False, False),
]


VRF_REFUSAL = {
    "1.4": "^match source-vrf must be a VRF name: at most 15 characters, "
    "not lo, and not starting with a digit or an interface type$",
    "1.5": "^match source-vrf must be a VRF name: at most 15 characters, only letters, digits, hyphen and "
    "underscore and starting with a letter, not lo, and not starting with a digit or an interface type$",
}


@pytest.mark.parametrize("name,on_1_4,on_1_5", VRF_NAMES)
def test_route_map_source_vrf_takes_what_the_lab_vrf_name_validator_takes(name, on_1_4, on_1_5):
    for version, taken in (("1.4", on_1_4), ("1.5", on_1_5)):
        builder = RouteMapBatchBuilder(version)
        if taken:
            builder.set_match_source_vrf("RM-1", "10", name)
            assert builder.get_operations()[0]["path"][-2:] == ["source-vrf", name]
        else:
            with pytest.raises(ValueError, match=VRF_REFUSAL[version]):
                builder.set_match_source_vrf("RM-1", "10", name)
            assert builder.get_operations() == []


def test_vrf_name_characters_come_from_the_mapper(monkeypatch):
    builder = RouteMapBatchBuilder("1.4")
    monkeypatch.setattr(type(builder._mapper()), "vrf_name_characters", lambda _self: "[a-c]+")
    builder.set_match_source_vrf("RM-1", "10", "abc")
    with pytest.raises(ValueError, match="^match source-vrf must be a VRF name"):
        builder.set_match_source_vrf("RM-1", "10", "abd")


@pytest.mark.parametrize("rule", ["10", "0000000010", "00000000000000000010"])
def test_a_rule_number_keeps_its_stored_spelling(rule):
    """A rule is a tag: the op names it as the device holds it, whatever the count of leading zeros."""
    builder = PrefixListBatchBuilder(VERSION).create_rule("ipv4", "PL", rule)
    assert builder.get_operations()[0]["path"][-1] == rule
    with pytest.raises(ValueError, match="^rule must be a number from 1 to 65535$"):
        PrefixListBatchBuilder(VERSION).create_rule("ipv4", "PL", "0000000065536")


# ---------------------------------------------------------------- the two number rules

BOUNDS = {"min": 1, "max": 65535}
FROM_ZERO = {"min": 0, "max": 65535}
# The widest lab bound: twenty digits.
WIDE = {"min": 0, "max": 18446744073709551615}
RULE_REFUSAL = "^rule must be a number from 1 to 65535$"
# Neither rule takes these: empty, digits that are not ASCII, a sign, a space, another notation.
NOT_DECIMAL = ["", "\u0661\u0660", "\uff11\uff10", "\u00b2", "+10", "-10", " 10", "10 ", "10\n", "1 0", "1.0", "0x10", "1e3"]


@pytest.mark.parametrize("value", ["1", "10", "65535"])
def test_number_takes_a_plain_decimal_in_the_bounds(value):
    assert value_checks.number("rule", value, BOUNDS) == value


def test_number_takes_zero_itself_where_the_bounds_do():
    assert value_checks.number("table", "0", FROM_ZERO) == "0"
    with pytest.raises(ValueError, match=RULE_REFUSAL):
        value_checks.number("rule", "0", BOUNDS)


@pytest.mark.parametrize("value", ["010", "00", "000", "01", "0000000010", "065535"])
def test_number_refuses_any_leading_zero(value):
    """The number an op writes: the labs store ``010`` as typed and ``ip`` reads it as octal."""
    with pytest.raises(ValueError, match="^table must be a number from 0 to 65535$"):
        value_checks.number("table", value, FROM_ZERO)


@pytest.mark.parametrize("value", NOT_DECIMAL)
def test_number_refuses_what_is_not_ascii_digits(value):
    with pytest.raises(ValueError, match=RULE_REFUSAL):
        value_checks.number("rule", value, BOUNDS)


@pytest.mark.parametrize("value", ["0", "65536", "99999", "4294967296"])
def test_number_enforces_the_bounds(value):
    with pytest.raises(ValueError, match=RULE_REFUSAL):
        value_checks.number("rule", value, BOUNDS)


@pytest.mark.parametrize("value", ["1", "10", "010", "0000000010", "65535", "0000065535", "0" * 40 + "10"])
def test_stored_number_takes_leading_zeros_of_any_count(value):
    """The number that names a stored node: the CLI keeps ``010`` as its own tag beside ``10``."""
    assert value_checks.stored_number("rule", value, BOUNDS) == value


@pytest.mark.parametrize("value", NOT_DECIMAL)
def test_stored_number_refuses_what_is_not_ascii_digits(value):
    with pytest.raises(ValueError, match=RULE_REFUSAL):
        value_checks.stored_number("rule", value, BOUNDS)


@pytest.mark.parametrize("value", ["0", "000", "65536", "0065536", "0" * 40 + "65536", "4294967296"])
def test_stored_number_enforces_the_bounds_however_padded(value):
    with pytest.raises(ValueError, match=RULE_REFUSAL):
        value_checks.stored_number("rule", value, BOUNDS)
    assert value_checks.stored_number("table", "000", FROM_ZERO) == "000"


@pytest.mark.parametrize("check", [value_checks.number, value_checks.stored_number], ids=["number", "stored_number"])
def test_the_bounds_decide_and_no_digit_count_does(check):
    """Neither rule stops at ten digits: a twenty-digit bound is reachable, and one digit more is outside it."""
    for value in ("10000000000", "18446744073709551615"):
        assert check("rule", value, WIDE) == value
    for value in ("18446744073709551616", "118446744073709551615"):
        with pytest.raises(ValueError, match="^rule must be a number from 0 to 18446744073709551615$"):
            check("rule", value, WIDE)
    for bounds in (BOUNDS, {"min": 0, "max": 4294967295}):
        for value in ("10000000000", "18446744073709551615"):
            with pytest.raises(ValueError, match=f"^rule must be a number from {bounds['min']} to {bounds['max']}$"):
                check("rule", value, bounds)
    assert value_checks.stored_number("rule", "00000000010", BOUNDS) == "00000000010"


@pytest.mark.parametrize("check", [value_checks.number, value_checks.stored_number], ids=["number", "stored_number"])
@pytest.mark.parametrize("digit", ["1", "9"])
def test_a_number_too_long_for_int_is_refused_with_the_shared_text(check, digit):
    """``int()`` of more than 4300 digits raises its own ValueError: the length is read before the conversion."""
    for bounds, text in ((BOUNDS, RULE_REFUSAL), (WIDE, "^rule must be a number from 0 to 18446744073709551615$")):
        with pytest.raises(ValueError, match=text):
            check("rule", digit * 5000, bounds)


def test_a_stored_number_of_5000_zeros_is_read_as_its_value():
    assert value_checks.stored_number("table", "0" * 5000, FROM_ZERO) == "0" * 5000
    assert value_checks.stored_number("rule", "0" * 5000 + "7", BOUNDS) == "0" * 5000 + "7"
    with pytest.raises(ValueError, match=RULE_REFUSAL):
        value_checks.stored_number("rule", "0" * 5000, BOUNDS)


def test_the_ip_protocol_bounds_are_the_shared_ones():
    """The lab ``ip-protocol`` validator takes 0-255; the conntrack builder and the rule match check read one table."""
    assert value_checks.IP_PROTOCOL == {"min": 0, "max": 255}
    assert system_batch_builder.IP_PROTOCOL is value_checks.IP_PROTOCOL
    assert family_batch_builder.match_protocol is value_checks.match_protocol
    assert load_balancing.match_protocol is value_checks.match_protocol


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


# ---------------------------------------------------------------------------
# Shared interface, address and secret checks
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("value", ["eth0", "eth0.100.10", "br0", "wg-uplink", "dum91", "pppoe0", "lo"])
def test_interface_name_takes_one_cli_word(value):
    assert value_checks.interface_name("source-interface", value) == value


@pytest.mark.parametrize("value", ["", " ", "dum 91", "dum91,dum92", "dum'91", 'dum"91', "dum91\n", "\tdum91", "dümmy", "eth0\x7f"])
def test_interface_name_refuses_what_cannot_be_one_word(value):
    with pytest.raises(ValueError, match="^source-interface must be an interface name$"):
        value_checks.interface_name("source-interface", value)


@pytest.mark.parametrize("value", ["eth0", "eth0.100", "a..b", ".a", "a.", "a/b", "/a", "CORP\\bob", "$(id)", "a-b"])
def test_op_argument_takes_a_plain_value(value):
    assert value_checks.op_argument("username", value) == value


@pytest.mark.parametrize("value", ["", "a=b", "enp=$(id)", "-h", ".", "..", "/.", "./a", "../all", "a/../b", "a/..", "a\n/../b", "a\n=b"])
def test_op_argument_refuses_what_the_op_wrapper_reads_as_more(value):
    with pytest.raises(ValueError, match="^username must not contain '=', start with '-' or hold"):
        value_checks.op_argument("username", value)


@pytest.mark.parametrize("value", ["192.0.2.1", "0.0.0.0", "255.255.255.255"])
def test_ipv4_address_takes_a_dotted_address(value):
    assert value_checks.ipv4_address("router-id", value) == value


@pytest.mark.parametrize("value", [
    "", "192.0.2", "192.0.2.256", "192.0.2.01", "192.0.2.1/32", " 192.0.2.1", "192.0.2.1\n", "2001:db8::1", "1", "x",
])
def test_ipv4_address_refuses_anything_else(value):
    with pytest.raises(ValueError, match="^router-id must be an IPv4 address$"):
        value_checks.ipv4_address("router-id", value)


@pytest.mark.parametrize("value", ["192.0.2.1", "2001:db8::1", "::", "fe80::1"])
def test_ip_address_takes_either_family(value):
    assert value_checks.ip_address("nexthop", value) == value


@pytest.mark.parametrize("value", ["", "192.0.2.1/32", "2001:db8::/64", "fe80::1%eth0", "192.0.2.01", "host", " ::1"])
def test_ip_address_refuses_a_prefix_a_zone_and_a_name(value):
    with pytest.raises(ValueError, match="^nexthop must be an IPv4 or IPv6 address$"):
        value_checks.ip_address("nexthop", value)


# The lab ip-address and ipv6-address validators refuse an IPv6 address written with a dotted IPv4 tail.
DOTTED_TAILS = ["::ffff:192.0.2.1", "::192.0.2.1", "64:ff9b::192.0.2.1", "2001:db8::1.2.3.4"]


@pytest.mark.parametrize("value", DOTTED_TAILS)
def test_ip_address_refuses_a_dotted_ipv4_tail(value):
    with pytest.raises(ValueError, match="^nexthop must be an IPv4 or IPv6 address$"):
        value_checks.ip_address("nexthop", value)


@pytest.mark.parametrize(
    "value",
    ["192.0.2.1", "192.0.2.0/24", "192.0.2.1/32", "0.0.0.0/0", "2001:db8::1", "2001:DB8::/32", "::1/128", "::/0"],
)
def test_ip_address_or_prefix_takes_either_family(value):
    assert value_checks.ip_address_or_prefix("address", value) == value


@pytest.mark.parametrize(
    "value",
    [
        "", "192.0.2.1/24", "192.0.2.0/", "192.0.2.0/024", "192.0.2.0/255.255.255.0", "192.0.2.0/33",
        "192.0.2.01", "192.0.2.1\n", "2001:db8::1/32", "2001:db8::/129", "fe80::1%eth0", "fe80::%eth0/64",
        "::192.0.2.0/120", "host", "192.0.2.1-192.0.2.9", *DOTTED_TAILS,
    ],
)
def test_ip_address_or_prefix_refuses_what_the_lab_refuses(value):
    with pytest.raises(
        ValueError, match="^address must be an IPv4 or IPv6 address, or a prefix with no host bits set$"
    ):
        value_checks.ip_address_or_prefix("address", value)


def test_ip_address_or_prefix_takes_no_negation():
    """A leaf that takes a leading ``!`` strips it before the check."""
    with pytest.raises(ValueError, match="^address must be an IPv4 or IPv6 address, or a prefix"):
        value_checks.ip_address_or_prefix("address", "!192.0.2.1")


@pytest.mark.parametrize("value", ["2001:db8::1", "::", "::1", "fe80::1", "::ffff:c000:201", "2001:DB8::A"])
def test_ipv6_address_takes_an_address(value):
    assert value_checks.ipv6_address("nexthop", value) == value


@pytest.mark.parametrize(
    "value",
    ["", "192.0.2.1", "2001:db8::/64", "2001:db8::1/128", "fe80::1%eth0", " ::1", "::1\n", "2001:db8::g", "host", *DOTTED_TAILS],
)
def test_ipv6_address_refuses_a_prefix_a_zone_ipv4_and_a_dotted_tail(value):
    with pytest.raises(ValueError, match="^nexthop must be an IPv6 address$"):
        value_checks.ipv6_address("nexthop", value)


def test_secret_is_set_printable_and_unquoted():
    assert value_checks.secret("password", "s3 cret-ü`") == "s3 cret-ü`"
    for value in ("", "a\nb", "a\tb", "a\x00b", "a\x7fb"):
        with pytest.raises(ValueError, match="^password must not be empty or contain control characters$"):
            value_checks.secret("password", value)
    for value in ("it's", 'say "x"'):
        with pytest.raises(ValueError, match="^password must not contain a quote character$"):
            value_checks.secret("password", value)
