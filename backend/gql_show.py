"""Aliased GraphQL op fields and their results, for every VyOS op sent over GraphQL.

One POST may carry several ops, one aliased field each. A ``Show`` field reads an op path that the feature's mapper
returns. VyOS answers a command that failed with ``success: false``,
``data: null`` and the command output in ``errors``; a field error leaves the
alias out or null. Both are a failed read, never empty output, so the fields
built here select ``success errors`` and are read through ``gql_result``. A
typed op (``ShowSummaryBgp``) that raised its own op-mode error carries it in
the field ``op_mode_error``. A query also puts that name in ``errors`` as a
marker; a mutation leaves ``errors`` null (both labs).
"""

import json
import logging
import re
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

# Selection set of every field built by this module.
RESULT_SELECTION = "{ success errors data { result } }"
# The same with the text of the op's own error.
OP_ERROR_SELECTION = "{ success errors op_mode_error { name message } data { result } }"

# The line in ``errors`` that stands for the error under ``op_mode_error``.
_OP_ERROR_MARKER = "op_mode_error"


class EnumValue(str):
    """An op input whose type is a GraphQL enum: written without quotes."""


class Variable(str):
    """An op input the document takes as a variable: ``Variable("name")`` is written ``$name``."""


# The key literal of a document that takes the API key as the variable ``$key``.
KEY_VARIABLE = "$key"


def _input(value: Any) -> str:
    if isinstance(value, Variable):
        return f"${value}"
    return str(value) if isinstance(value, EnumValue) else json.dumps(value)


def _field(alias: str, op: str, key_literal: str, args: Optional[Dict[str, Any]], selection: str) -> str:
    inputs = "".join(f", {name}: {_input(value)}" for name, value in (args or {}).items())
    return f"{alias}: {op}(data: {{key: {key_literal}{inputs}}}) {selection}"


def op_field(
    alias: str, op: str, key_literal: str, args: Optional[Dict[str, Any]] = None, *, op_error: bool = False
) -> str:
    """One aliased typed op field with no path (``ShowSummaryCpu``).

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``) or
    ``KEY_VARIABLE``: the VyOS schema takes the key inside ``data``. ``args``
    are the op's other inputs (``{"detail": True}``), each JSON-encoded after
    the key, or bare for an ``EnumValue`` or a ``Variable``.

    ``op_error`` selects the text of the op's own error. Only for an op that
    raises the named kinds (``UnconfiguredSubsystem``): on both labs the plain
    ``vyos.opmode.Error`` of the QoS ops is not in the schema and makes that
    selection a GraphQL error, and the composite ``SystemStatus`` has no such field.
    """
    return _field(alias, op, key_literal, args, OP_ERROR_SELECTION if op_error else RESULT_SELECTION)


def show_field(alias: str, key_literal: str, path: List[str]) -> str:
    """One aliased ``Show`` field for a mapper op path."""
    return _field(alias, "Show", key_literal, {"path": path}, RESULT_SELECTION)


# ``humps.decamelize`` 3.8.0, the version on both labs.
_ACRONYM = re.compile(r"([A-Z\d]+)(?=[A-Z\d]|$)")
_CAMEL_WORD = re.compile(r"([\-_]*[A-Z][^A-Z]*[\-_]*)")


def _decamelized(name: Any) -> str:
    text = re.sub(r"\s+", "", str(name))
    if text.isupper() or text.isnumeric():
        return str(name)
    text = _ACRONYM.sub(lambda match: match.group(0).title(), text)
    return "_".join(word for word in _CAMEL_WORD.split(text) if word).lower()


def op_result_key(name: Any) -> str:
    """The key VyOS gives ``name`` in the result of a typed op.

    VyOS rewrites every dict key of such a result, the same on both labs:
    ``humps.decamelize``, then ``_normalize_field_name`` of ``vyos/opmode.py``
    (``normalize_output`` in the GraphQL service). ``eth1.91`` arrives as
    ``eth1_91``, ``2001:db8::1`` as ``2001_db8_1`` and ``pod-MyNet`` as
    ``pod_my_net``. Values are left alone. The name cannot be rebuilt from
    the key, so a reader that knows the name looks its key up with this.
    """
    key = re.sub(r"""(\s|[\(\)\[\]\{\}\-\.\,:\"\'\`])+""", "_", _decamelized(name))
    key = key.replace("@", "_at_").replace("%", "_percentage_").replace("~", "_tilde_")
    key = re.sub(r"(^(_+)(?=[^_])|_+$)", "", key.lower())
    return re.sub(r"_+", "_", key)


def gql_result(gql: Optional[dict], alias: str) -> Optional[Any]:
    """The ``data.result`` of one alias, or ``None`` when that read failed.

    Logged at debug level: the dashboard reads through this every few seconds.
    A caller that reports a failure takes its text from ``gql_errors``.
    """
    node = (gql or {}).get(alias)
    if not isinstance(node, dict):
        return None
    if not gql_succeeded(gql, alias):
        logger.debug("GraphQL %s failed: %s", alias, node.get("errors"))
        return None
    data = node.get("data")
    if not isinstance(data, dict):
        return None
    return data.get("result")


def gql_succeeded(gql: Optional[dict], alias: str) -> bool:
    """Whether the op of one alias ran, whatever it returned."""
    node = (gql or {}).get(alias)
    return isinstance(node, dict) and node.get("success") is True


def _error_lines(gql: Optional[dict], alias: str) -> List[str]:
    node = (gql or {}).get(alias)
    errors = node.get("errors") if isinstance(node, dict) else None
    return [str(error) for error in errors if error] if isinstance(errors, list) else []


def _op_error(gql: Optional[dict], alias: str) -> dict:
    node = (gql or {}).get(alias)
    error = node.get("op_mode_error") if isinstance(node, dict) else None
    return error if isinstance(error, dict) else {}


def op_reported(gql: Optional[dict], alias: str) -> bool:
    """True when a query's op raised its own op-mode error; any other exception has its repr in ``errors``."""
    return _error_lines(gql, alias) == [_OP_ERROR_MARKER]


def op_unconfigured(gql: Optional[dict], alias: str) -> bool:
    """True when the op says its subsystem is not set up or not running."""
    return _op_error(gql, alias).get("name") == "UnconfiguredSubsystem"


def gql_errors(gql: Optional[dict], alias: str) -> str:
    """The device's error text for one failed alias: the op's own, then the other lines; ``""`` when none."""
    message = str(_op_error(gql, alias).get("message") or "")
    lines = [line for line in _error_lines(gql, alias) if line != _OP_ERROR_MARKER]
    return "\n".join([message, *lines] if message else lines).strip()


def gql_text(gql: Optional[dict], alias: str) -> Optional[str]:
    """Text output of one ``Show`` alias, or ``None`` when that read failed."""
    result = gql_result(gql, alias)
    return result if isinstance(result, str) else None
