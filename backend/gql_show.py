"""Aliased GraphQL op fields and their results for the dashboard reads.

The dashboard batches several VyOS ops into one GraphQL POST, one aliased
field each. A ``Show`` field reads an op path that the feature's mapper
returns. VyOS answers a command that failed with ``success: false``,
``data: null`` and the command output in ``errors``; a field error leaves the
alias out or null. Both are a failed read, never empty output, so the fields
built here select ``success errors`` and are read through ``gql_result``.
"""

import json
import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

# Selection set of every field built by this module.
RESULT_SELECTION = "{ success errors data { result } }"


def op_field(alias: str, op: str, key_literal: str, args: Optional[Dict[str, Any]] = None) -> str:
    """One aliased typed op field with no path (``ShowSummaryCpu``).

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``): the
    VyOS schema takes the key inside ``data``. ``args`` are the op's other
    inputs (``{"detail": True}``), each JSON-encoded after the key.
    """
    inputs = "".join(f", {name}: {json.dumps(value)}" for name, value in (args or {}).items())
    return f"{alias}: {op}(data: {{key: {key_literal}{inputs}}}) {RESULT_SELECTION}"


def show_field(alias: str, key_literal: str, path: List[str]) -> str:
    """One aliased ``Show`` field for a mapper op path."""
    return f"{alias}: Show(data: {{key: {key_literal}, path: {json.dumps(path)}}}) {RESULT_SELECTION}"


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


def gql_errors(gql: Optional[dict], alias: str) -> str:
    """The device's error lines for one failed alias, joined; ``""`` when none."""
    node = (gql or {}).get(alias)
    errors = node.get("errors") if isinstance(node, dict) else None
    if not isinstance(errors, list):
        return ""
    return "\n".join(str(error) for error in errors if error)


def gql_text(gql: Optional[dict], alias: str) -> Optional[str]:
    """Text output of one ``Show`` alias, or ``None`` when that read failed."""
    result = gql_result(gql, alias)
    return result if isinstance(result, str) else None
