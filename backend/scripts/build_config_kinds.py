"""Build ``config_candidate/kinds_data/<train>.json.gz`` from a VyOS reference tree.

VyOS ships its reference tree as ``reference = {...}`` in
``/usr/lib/python3/dist-packages/vyos/xml_ref/cache.py``. Copy that file off a
router of the release train and run, from ``backend/``:

    python -m scripts.build_config_kinds <cache.py> <sagitta|rolling>

The file is read as a literal, never imported. The output keeps one code per
node (see ``config_candidate/kinds.py``) and is written with a fixed gzip
header (no timestamp, no file name), so a rebuild from the same input gives
the same file.
"""

import ast
import gzip
import io
import json
import sys
from pathlib import Path
from typing import Any, Dict

from config_candidate.kinds import KINDS_KEY, ROLLING, SAGITTA

NODE_DATA = "node_data"
# Top-level bookkeeping in the cache module: migration versions, not config nodes.
COMPONENT_VERSION = "component_version"
OUTPUT_DIR = Path(__file__).resolve().parent.parent / "config_candidate" / "kinds_data"


def read_reference(source: str) -> Dict[str, Any]:
    """The ``reference`` dict literal assigned in a VyOS xml_ref cache module."""
    for statement in ast.parse(source).body:
        if (
            isinstance(statement, ast.Assign)
            and len(statement.targets) == 1
            and isinstance(statement.targets[0], ast.Name)
            and statement.targets[0].id == "reference"
        ):
            reference = ast.literal_eval(statement.value)
            reference.pop(COMPONENT_VERSION, None)
            return reference
    raise ValueError("no 'reference = {...}' assignment in the cache module")


def code_for(node_data: Dict[str, Any]) -> str:
    node_type = node_data["node_type"]
    if node_type == "tag":
        return "T"
    if node_type != "leaf":
        return "N"
    if node_data["valueless"]:
        return "Lv"
    return "Lm" if node_data["multi"] else "L"


def reduce_reference(reference: Dict[str, Any]) -> Dict[str, Any]:
    """One kinds node per reference node."""
    if KINDS_KEY in reference:
        raise ValueError(f"a config node is named {KINDS_KEY!r}, which the kinds tree reserves")
    kinds: Dict[str, Any] = {KINDS_KEY: code_for(reference[NODE_DATA])}
    for name, child in reference.items():
        if name != NODE_DATA:
            kinds[name] = reduce_reference(child)
    return kinds


def dump(kinds: Dict[str, Any]) -> bytes:
    text = json.dumps(kinds, sort_keys=True, separators=(",", ":"))
    buffer = io.BytesIO()
    # GzipFile writes the same header on every Python version; gzip.compress does not.
    with gzip.GzipFile(filename="", mode="wb", compresslevel=9, fileobj=buffer, mtime=0) as handle:
        handle.write(text.encode("utf-8"))
    return buffer.getvalue()


def main(argv: list) -> int:
    if len(argv) != 3 or argv[2] not in (SAGITTA, ROLLING):
        print(__doc__)
        return 2
    kinds = reduce_reference(read_reference(Path(argv[1]).read_text(encoding="utf-8")))
    OUTPUT_DIR.mkdir(exist_ok=True)
    target = OUTPUT_DIR / f"{argv[2]}.json.gz"
    target.write_bytes(dump(kinds))
    print(f"wrote {target} ({target.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
