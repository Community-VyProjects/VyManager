"""An instance row as a test database answers and writes it.

``managed_instance.write_ssh_key`` and the SELECTs of the routes name
columns by their quoted database names (``"sshPublicKey"``) and alias some
(``i.id as instance_id``). A fake connection keeps the row under the
database names and answers through these two helpers, so a fake does not
have to know the parameter numbers of one write.
"""

import re
from typing import Any, Dict, Optional, Sequence

_ASSIGNMENT = re.compile(r'"?(\w+)"? = \$(\d+)')
_CONDITIONS = {
    "id": re.compile(r"id = \$(\d+)"),
    "host": re.compile(r"host = \$(\d+)"),
    "sshPort": re.compile(r'"sshPort" = \$(\d+)'),
    "sshPublicKey": re.compile(r'"sshPublicKey" IS NOT DISTINCT FROM \$(\d+)'),
    "sshUsername": re.compile(r"""COALESCE\("sshUsername", ''\) = \$(\d+)"""),
}
_ALIAS = re.compile(r'(?:\w+\.)?"?(\w+)"?\s+(?:as|AS)\s+(\w+)')
_NAME = re.compile(r'(?:\w+\.)?"?(\w+)"?$')


def select(row: Optional[Dict[str, Any]], query: str) -> Optional[Dict[str, Any]]:
    """The row's columns the SELECT names, under the names it gives them; None when there is no row."""
    if row is None:
        return None
    named: Dict[str, Any] = {}
    for column in query.split("FROM")[0].replace("SELECT", "", 1).split(","):
        column = " ".join(column.split())
        alias = _ALIAS.fullmatch(column)
        if alias:
            source, name = alias.groups()
            # A column the row does not have is a misspelled one: KeyError, not None.
            named[name] = row[source]
            continue
        plain = _NAME.search(column)
        assert plain, column
        named[plain.group(1)] = row[plain.group(1)]
    return named


def update(row: Optional[Dict[str, Any]], query: str, args: Sequence[Any]) -> Optional[str]:
    """Apply an ``UPDATE instances SET ... WHERE ... RETURNING id`` to the row; its id, or None when it does not match."""
    query = " ".join(query.split())
    assert query.startswith("UPDATE instances SET ") and query.endswith(" RETURNING id"), query
    assignments, where = query[len("UPDATE instances SET "):-len(" RETURNING id")].split(" WHERE ")
    terms = where.split(" AND ")
    unknown = [term for term in terms if not any(pattern.fullmatch(term) for pattern in _CONDITIONS.values())]
    assert not unknown, f"a condition the fake does not know: {unknown}"
    if row is None:
        return None
    for column, pattern in _CONDITIONS.items():
        found = next((match for match in map(pattern.fullmatch, terms) if match), None)
        if found is None:
            continue
        wanted = args[int(found.group(1)) - 1]
        have = row[column] or "" if column == "sshUsername" else row[column]
        if have != wanted:
            return None
    for column, number in _ASSIGNMENT.findall(assignments):
        row[column] = args[int(number) - 1]
    return row["id"]
