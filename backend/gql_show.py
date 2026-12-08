"""Aliased GraphQL op fields and their results for the dashboard reads.

The dashboard batches several VyOS ops into one GraphQL POST, one aliased
field each. A ``Show`` or ``ShowConfig`` field reads an op or config path that
the feature's mapper returns. VyOS answers a command that failed with
``success: false``, ``data: null`` and the command output in ``errors``; a
field error leaves the alias out or null. Both are a failed read, never empty
output, so every field selects ``success errors`` and every read goes through
``gql_result``.
"""

import json
import logging
from typing import Any, List, Optional

logger = logging.getLogger(__name__)

# Selection set of every dashboard op field.
RESULT_SELECTION = "{ success errors data { result } }"


def op_field(alias: str, op: str, key_literal: str) -> str:
    """One aliased typed op field with no path (``ShowSummaryCpu``).

    ``key_literal`` must be a JSON-encoded API key (``json.dumps(key)``): the
    VyOS schema takes the key inside ``data``.
    """
    return f"{alias}: {op}(data: {{key: {key_literal}}}) {RESULT_SELECTION}"


def show_field(alias: str, key_literal: str, path: List[str], op: str = "Show") -> str:
    """One aliased ``Show`` (or ``ShowConfig``) field for a mapper path."""
    return f"{alias}: {op}(data: {{key: {key_literal}, path: {json.dumps(path)}}}) {RESULT_SELECTION}"


def gql_result(gql: Optional[dict], alias: str) -> Optional[Any]:
    """The ``data.result`` of one alias, or ``None`` when that read failed."""
    node = (gql or {}).get(alias)
    if not isinstance(node, dict):
        return None
    if node.get("success") is not True:
        logger.warning("GraphQL %s failed: %s", alias, node.get("errors"))
        return None
    data = node.get("data")
    if not isinstance(data, dict):
        return None
    return data.get("result")


def gql_text(gql: Optional[dict], alias: str) -> Optional[str]:
    """Text output of one ``Show`` alias, or ``None`` when that read failed."""
    result = gql_result(gql, alias)
    return result if isinstance(result, str) else None
