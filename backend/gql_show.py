"""Aliased GraphQL op fields and their results for the dashboard reads.

The dashboard batches several VyOS ops into one GraphQL POST, one aliased
field each. A ``Show`` field reads an op path that the feature's mapper
returns. VyOS answers a command that failed with ``success: false``,
``data: null`` and the command output in ``errors``; a field error leaves the
alias out or null. Both are a failed read, never empty output, so the fields
built here select ``success errors`` and are read through ``gql_result``. A
typed op (``ShowSummaryBgp``) that raised its own op-mode error carries the
marker ``op_mode_error`` in ``errors`` and the text in a field of that name.
"""

import json
import logging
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


def _input(value: Any) -> str:
    return str(value) if isinstance(value, EnumValue) else json.dumps(value)


def _field(alias: str, op: str, key_literal: str, args: Optional[Dict[str, Any]], selection: str) -> str:
    inputs = "".join(f", {name}: {_input(value)}" for name, value in (args or {}).items())
    return f"{alias}: {op}(data: {{key: {key_literal}{inputs}}}) {selection}"


def op_field(
    alias: str, op: str, key_literal: str, args: Optional[Dict[str, Any]] = None, *, op_error: bool = False
) -> str:
    """One aliased typed op field with no path (``ShowSummaryCpu``).

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``): the
    VyOS schema takes the key inside ``data``. ``args`` are the op's other
    inputs (``{"detail": True}``), each JSON-encoded after the key, or bare
    for an ``EnumValue``.

    ``op_error`` selects the text of the op's own error. Only for an op that
    raises the named kinds (``UnconfiguredSubsystem``): on both labs the plain
    ``vyos.opmode.Error`` of the QoS ops is not in the schema and makes that
    selection a GraphQL error, and the composite ``SystemStatus`` has no such field.
    """
    return _field(alias, op, key_literal, args, OP_ERROR_SELECTION if op_error else RESULT_SELECTION)


def show_field(alias: str, key_literal: str, path: List[str]) -> str:
    """One aliased ``Show`` field for a mapper op path."""
    return _field(alias, "Show", key_literal, {"path": path}, RESULT_SELECTION)


def gql_result(gql: Optional[dict], alias: str) -> Optional[Any]:
    """The ``data.result`` of one alias, or ``None`` when that read failed.

    Logged at debug level: the dashboard polls every few seconds, and each
    caller keeps its card's last snapshot.
    """
    node = (gql or {}).get(alias)
    if not isinstance(node, dict):
        return None
    if node.get("success") is not True:
        logger.debug("GraphQL %s failed: %s", alias, node.get("errors"))
        return None
    data = node.get("data")
    if not isinstance(data, dict):
        return None
    return data.get("result")


def _error_lines(gql: Optional[dict], alias: str) -> List[str]:
    node = (gql or {}).get(alias)
    errors = node.get("errors") if isinstance(node, dict) else None
    return [str(error) for error in errors if error] if isinstance(errors, list) else []


def _op_error(gql: Optional[dict], alias: str) -> dict:
    node = (gql or {}).get(alias)
    error = node.get("op_mode_error") if isinstance(node, dict) else None
    return error if isinstance(error, dict) else {}


def op_reported(gql: Optional[dict], alias: str) -> bool:
    """True when the op raised its own op-mode error; any other exception has its repr in ``errors``."""
    return _error_lines(gql, alias) == [_OP_ERROR_MARKER]


def op_unconfigured(gql: Optional[dict], alias: str) -> bool:
    """True when the op says its subsystem is not set up or not running."""
    return op_reported(gql, alias) and _op_error(gql, alias).get("name") == "UnconfiguredSubsystem"


def gql_errors(gql: Optional[dict], alias: str) -> str:
    """The device's error lines for one failed alias, joined; ``""`` when none."""
    message = str(_op_error(gql, alias).get("message") or "")
    lines = [message if line == _OP_ERROR_MARKER else line for line in _error_lines(gql, alias)]
    return "\n".join(line for line in lines if line)


def gql_text(gql: Optional[dict], alias: str) -> Optional[str]:
    """Text output of one ``Show`` alias, or ``None`` when that read failed."""
    result = gql_result(gql, alias)
    return result if isinstance(result, str) else None
