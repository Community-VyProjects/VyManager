"""
Lightweight VyOS config.boot format parser.

Converts VyOS hierarchical config text (the format used in config.boot and
`show configuration` output) into a plain Python dict that matches the
structure returned by `show configuration json`.

Format rules:
  - key { ... }           → unnamed block   → {key: {...}}
  - key value { ... }     → named instance  → {key: {value: {...}}}
  - key value             → leaf node       → {key: "value"}
  - key (alone on line)   → presence flag   → {key: {}}
  - Repeated leaf key     → list            → {key: ["v1", "v2"]}
  - Quoted strings strip surrounding quotes; a quoted value may span lines
    and may hold comment markers.

The tokenizer emits a "\n" sentinel at the end of each source line so
the parser can distinguish a presence-flag key (nothing else on its line)
from a key followed by a value on the same line.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple


def parse_vyos_config(text: str, strict: bool = False) -> Dict[str, Any]:
    """Parse config text. Text that is not well formed is read as far as it goes;
    with ``strict`` it raises ValueError (the message names the fault only,
    never a line of the text)."""
    tokens = _tokenize(text, strict)
    if strict:
        depth = 0
        for token in tokens:
            depth += (token == "{") - (token == "}")
            if depth < 0:
                raise ValueError("a closing brace with no block open")
        if depth:
            raise ValueError("a block is not closed")
    result, _ = _parse_block(tokens, 0)
    return result


# ---------------------------------------------------------------------------
# Tokenizer
# ---------------------------------------------------------------------------

_QUOTED_RE = re.compile(r'"(?:[^"\\]|\\.)*"', re.DOTALL)


def _tokenize(text: str, strict: bool = False) -> List[str]:
    """Tokens of the config text, with a newline sentinel after each line that has any.

    A comment is dropped only where a token could start, never inside a
    quoted value: ``/* ... */`` (may span lines), ``//`` to the end of the
    line (so ``https://`` inside a bare word stays), and a line that starts
    with ``#``. A quoted value may hold any of these, and newlines.
    """
    tokens: List[str] = []
    line_had_tokens = False
    at_line_start = True  # only whitespace on this line so far
    quotes_can_close = True  # False after one quote found no closing quote: no later one can
    i, end = 0, len(text)
    while i < end:
        c = text[i]
        if c == "\n":
            if line_had_tokens:
                tokens.append("\n")  # sentinel: end of source line
            line_had_tokens, at_line_start = False, True
            i += 1
        elif c in " \t\r":
            i += 1
        elif (c == "#" and at_line_start) or text.startswith("//", i):
            i = _line_end(text, i)
        elif text.startswith("/*", i):
            close = text.find("*/", i + 2)
            if close < 0 and strict:
                raise ValueError("a block comment is not closed")
            after = end if close < 0 else close + 2
            if "\n" in text[i:after]:
                # The comment ran over a line end: that line is over.
                if line_had_tokens:
                    tokens.append("\n")
                line_had_tokens, at_line_start = False, True
            i = after
        elif c in "{}":
            tokens.append(c)
            line_had_tokens, at_line_start = True, False
            i += 1
        elif c == '"':
            quoted = _QUOTED_RE.match(text, i) if quotes_can_close else None
            if quoted:
                tokens.append(quoted.group())
                line_had_tokens = True
                i = quoted.end()
            elif strict:
                raise ValueError("a quoted value is not closed")
            else:
                quotes_can_close = False
                i += 1  # no closing quote: skip the stray character
            at_line_start = False
        else:
            j = i
            while j < end and text[j] not in ' \t\r\n{}"':
                j += 1
            tokens.append(text[i:j])
            line_had_tokens, at_line_start = True, False
            i = j

    if line_had_tokens:
        tokens.append("\n")
    return tokens


def _line_end(text: str, start: int) -> int:
    end = text.find("\n", start)
    return len(text) if end < 0 else end


# ---------------------------------------------------------------------------
# Recursive block parser
# ---------------------------------------------------------------------------

def _parse_block(tokens: List[str], pos: int) -> Tuple[Dict[str, Any], int]:
    result: Dict[str, Any] = {}

    while pos < len(tokens):
        tok = tokens[pos]

        if tok == "}":
            return result, pos + 1

        if tok == "\n":
            pos += 1
            continue

        # tok is a key
        key = _unquote(tok)
        pos += 1

        # If the next token is a newline, end-of-block, or end-of-stream
        # then this key stands alone on its line → presence flag.
        if pos >= len(tokens) or tokens[pos] in ("\n", "}"):
            _merge(result, key, {})
            continue  # leave the \n / } for the outer loop to consume

        next_tok = tokens[pos]

        if next_tok == "{":
            # key { ... } — unnamed block
            sub, pos = _parse_block(tokens, pos + 1)
            _merge(result, key, sub)

        elif pos + 1 < len(tokens) and tokens[pos + 1] == "{":
            # key value { ... } — named instance
            name = _unquote(next_tok)
            pos += 2  # consume value + '{'
            sub, pos = _parse_block(tokens, pos)
            if key not in result or not isinstance(result[key], dict):
                result[key] = {}
            result[key][name] = sub

        else:
            # key value — leaf node
            value = _unquote(next_tok)
            pos += 1
            _merge(result, key, value)

    return result, pos


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _unquote(s: str) -> str:
    if s.startswith('"') and s.endswith('"') and len(s) >= 2:
        return s[1:-1].replace('\\"', '"').replace("\\\\", "\\")
    return s


def _merge(d: Dict[str, Any], key: str, value: Any) -> None:
    """Insert value; convert to list on duplicate leaf keys."""
    if key not in d:
        d[key] = value
        return
    existing = d[key]
    if isinstance(existing, list):
        existing.append(value)
    else:
        d[key] = [existing, value]
