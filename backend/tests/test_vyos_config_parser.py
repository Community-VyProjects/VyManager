"""The config.boot text parser."""

import time

import pytest

from utils.vyos_config_parser import _tokenize as _tokens
from utils.vyos_config_parser import parse_vyos_config


def test_blocks_named_instances_leaves_flags_and_repeats():
    text = '''
interfaces {
    ethernet eth0 {
        address "192.0.2.1/24"
        address "198.51.100.1/24"
        description "uplink"
        disable
    }
    loopback lo {
    }
}
system {
    host-name lab
}
'''
    assert parse_vyos_config(text) == {
        "interfaces": {
            "ethernet": {"eth0": {
                "address": ["192.0.2.1/24", "198.51.100.1/24"], "description": "uplink", "disable": {},
            }},
            "loopback": {"lo": {}},
        },
        "system": {"host-name": "lab"},
    }


@pytest.mark.parametrize(
    "value",
    [
        "lan // office",
        "// starts with one",
        "a /* b */ c",
        "/* all of it */",
        "# not a comment",
        "see https://example.net/x // and more",
        "braces { } inside",
    ],
)
def test_a_quoted_value_keeps_comment_markers_and_braces(value):
    assert parse_vyos_config(f'node {{\n    description "{value}"\n    next x\n}}\n') == {
        "node": {"description": value, "next": "x"},
    }


def test_a_quoted_value_may_span_lines():
    assert parse_vyos_config('banner "line one\nline // two\n# three"\nafter x\n') == {
        "banner": "line one\nline // two\n# three", "after": "x",
    }


def test_escaped_quotes_and_backslashes_are_unescaped():
    assert parse_vyos_config(r'description "say \"hi\" \\ bye"') == {"description": r'say "hi" \ bye'}


def test_comments_outside_values_are_dropped():
    text = '''
# a hash line
/* a block
   over lines */
system {
    /* about the next node */
    host-name lab // trailing
    // a whole line
    url https://example.net/path
    tag US-FREE#112
    channel #5
}
// vyos-config-version: "bgp@5"
// Release version: 1.4.3
'''
    assert parse_vyos_config(text) == {
        "system": {"host-name": "lab", "url": "https://example.net/path", "tag": "US-FREE#112", "channel": "#5"},
    }


def test_a_hash_is_a_comment_only_when_nothing_but_space_is_before_it_on_the_line():
    assert _tokens('a { #x\n}\n') == ["a", "{", "#x", "\n", "}", "\n"]
    assert _tokens('} #x\n') == ["}", "#x", "\n"]
    assert _tokens('"v" #y\n') == ['"v"', "#y", "\n"]
    assert _tokens('" #y\n') == ["#y", "\n"]  # after a stray quote too
    assert _tokens("   # gone\nc d\n") == ["c", "d", "\n"]


def test_a_hash_line_after_the_first_line_is_a_comment():
    assert parse_vyos_config("a b\n# c d\n  # e f\ng h\n") == {"a": "b", "g": "h"}


def test_a_line_comment_ends_at_the_line_end_and_the_line_still_ends():
    assert parse_vyos_config("s {\n    disable // note\n    next x\n}\n") == {"s": {"disable": {}, "next": "x"}}


def test_a_block_comment_over_a_line_end_ends_that_line():
    assert parse_vyos_config("a {\n    disable /* x\n    */ other y\n}\n") == {"a": {"disable": {}, "other": "y"}}
    assert parse_vyos_config("a b /* c\n */ # d\ne f\n") == {"a": "b", "e": "f"}
    assert parse_vyos_config("a /* same line */ b\n") == {"a": "b"}


@pytest.mark.parametrize(
    "text,tokens",
    [
        ('key"v"\n', ["key", '"v"', "\n"]),
        ("node{\n", ["node", "{", "\n"]),
        ("flag}\n", ["flag", "}", "\n"]),
    ],
)
def test_a_bare_word_ends_at_a_quote_or_a_brace(text, tokens):
    assert _tokens(text) == tokens


def test_after_one_quote_that_never_closes_no_later_quote_is_tried():
    # None of them can close either; trying each one made a long broken text very slow.
    text = 'a \\"\n' * 20000

    started = time.perf_counter()
    parsed = parse_vyos_config(text)

    assert time.perf_counter() - started < 2
    assert parsed == {"a": ["\\"] * 20000}


def test_windows_line_ends_are_not_part_of_a_value():
    assert parse_vyos_config('system {\r\n    host-name lab\r\n    disable\r\n}\r\n') == {
        "system": {"host-name": "lab", "disable": {}},
    }


def test_a_backslash_before_a_line_end_inside_quotes_keeps_the_value_open():
    assert parse_vyos_config('a "one\\\ntwo"\nb c\n') == {"a": "one\\\ntwo", "b": "c"}


@pytest.mark.parametrize(
    "text,fault",
    [
        ("a {\n", "a block is not closed"),
        ("a {\n}\n}\nb c\n", "a closing brace with no block open"),
        ("a b\n/* open\nc d\n", "a block comment is not closed"),
        ('a "b\n', "a quoted value is not closed"),
    ],
)
def test_strict_parsing_refuses_text_that_is_not_well_formed(text, fault):
    with pytest.raises(ValueError, match=fault):
        parse_vyos_config(text, strict=True)
    parse_vyos_config(text)  # read as far as it goes otherwise


def test_strict_parsing_reads_well_formed_text_the_same():
    text = 'a {\n    b "c // d"\n    /* note */\n    e\n}\n// footer\n'

    assert parse_vyos_config(text, strict=True) == parse_vyos_config(text) == {"a": {"b": "c // d", "e": {}}}


def test_an_unclosed_block_comment_drops_the_rest():
    assert parse_vyos_config("a b\n/* never closed\nc d\n") == {"a": "b"}


def test_a_stray_quote_is_skipped():
    assert parse_vyos_config('a "b\n') == {"a": "b"}


def test_text_without_a_final_newline_still_ends_its_line():
    assert parse_vyos_config("system {\n    disable\n}") == {"system": {"disable": {}}}
    assert parse_vyos_config("flag") == {"flag": {}}
