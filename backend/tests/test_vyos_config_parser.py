"""The config.boot text parser."""

import pytest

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


def test_an_unclosed_block_comment_drops_the_rest():
    assert parse_vyos_config("a b\n/* never closed\nc d\n") == {"a": "b"}


def test_a_stray_quote_is_skipped():
    assert parse_vyos_config('a "b\n') == {"a": "b"}


def test_text_without_a_final_newline_still_ends_its_line():
    assert parse_vyos_config("system {\n    disable\n}") == {"system": {"disable": {}}}
    assert parse_vyos_config("flag") == {"flag": {}}
