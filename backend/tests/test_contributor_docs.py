"""The docs name code that exists.

``backend/README.md`` teaches the feature shape with code taken from real
files. A copy that nothing compares goes stale: it taught a router and mapper
shape the project had dropped. The endpoints and npm scripts any page of the
docs names are checked the same way.
"""

import json
import re
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Set, Tuple

import pytest

from app import app

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
GUIDE = BACKEND / "README.md"

DOCS = sorted(
    [
        *ROOT.glob("*.md"),
        GUIDE,
        *(ROOT / "charts/vymanager").glob("*.md"),
        ROOT / "docs-site/README.md",
        *(ROOT / "docs-site/docs").rglob("*.md"),
        ROOT / "frontend/README.md",
        ROOT / "frontend/messages/README.md",
    ]
)

ELISION = "# ..."


def excerpts(text: str) -> List[Tuple[str, List[str]]]:
    """Each ``**File:** `path` `` with the lines of the Python block right after it."""
    found = re.findall(r"^\*\*File:\*\* `([^`]+)`\n\n```python\n(.*?)^```$", text, re.M | re.S)
    return [(path, block.splitlines()) for path, block in found]


def missing_line(excerpt: List[str], source: List[str]) -> Optional[str]:
    """The first excerpt line that breaks from the source, None when it is a true excerpt.

    Lines between two elisions must stand together in the source, blank lines
    aside; the runs must come in the source's order.
    """
    runs: List[List[str]] = [[]]
    for line in excerpt:
        if line.strip() == ELISION:
            runs.append([])
        elif line.strip():
            runs[-1].append(line)
    lines = [line for line in source if line.strip()]
    start = 0
    for run in filter(None, runs):
        best = 0
        for at in range(start, len(lines)):
            same = 0
            while same < len(run) and at + same < len(lines) and lines[at + same] == run[same]:
                same += 1
            best = max(best, same)
            if same == len(run):
                start = at + same
                break
        else:
            return run[best]
    return None


def test_the_guide_shows_every_part_of_a_feature():
    assert [path for path, _ in excerpts(GUIDE.read_text())] == [
        "vyos_mappers/interfaces/dummy.py",
        "vyos_mappers/interfaces/dummy_config_parse.py",
        "vyos_mappers/interfaces/dummy_versions/v1_5.py",
        "vyos_mappers/interfaces/dummy_versions/__init__.py",
        "vyos_builders/interfaces/dummy.py",
        "routers/interfaces/dummy.py",
        "routers/ntp/ntp.py",
        "vyos_mappers/__init__.py",
        "app.py",
    ]
    # No **File:** heading escapes the comparison by its layout.
    assert GUIDE.read_text().count("**File:**") == 9


@pytest.mark.parametrize("path, excerpt", [pytest.param(*found, id=found[0]) for found in excerpts(GUIDE.read_text())])
def test_the_guide_code_is_the_code(path: str, excerpt: List[str]):
    missing = missing_line(excerpt, (BACKEND / path).read_text().splitlines())
    assert missing is None, f"backend/README.md shows a line {path} does not have there: {missing!r}"


def test_an_excerpt_is_compared_in_order_and_without_gaps():
    source = ["a", "", "b", "c", "a", "d"]
    assert missing_line(["a", "b"], source) is None
    assert missing_line(["a", ELISION, "c"], source) is None
    assert missing_line(["a", "d"], source) is None
    assert missing_line(["a", "c"], source) == "c"
    assert missing_line(["c", ELISION, "b"], source) == "b"
    assert missing_line(["  a"], source) == "  a"


def test_the_guide_names_files_that_exist():
    paths = re.findall(r"`((?:routers|vyos_builders|vyos_mappers|tests)/[^`<]*|\w+\.py)`", GUIDE.read_text())
    assert len(paths) > 10
    assert [path for path in paths if not (BACKEND / path).exists()] == []


def _shape(path: str) -> str:
    return re.sub(r"\{[^}]*\}|<[^>]*>", "{}", path).rstrip("/")


def _served() -> Set[str]:
    # The spec holds the routers' routes; app.routes adds the docs pages and the spec itself.
    return {_shape(path) for path in [*app.openapi()["paths"], *(getattr(route, "path", "") for route in app.routes)]}


def _endpoints(text: str) -> Iterator[str]:
    """Paths written as a call: after a method, or in a URL of the backend's port.

    Not the three endpoints of a feature named without one.
    """
    for path in re.findall(r"(?:\b(?:GET|POST|PUT|PATCH|DELETE) |:8000)(/[\w\-/{}<>]+)", text):
        if "<feature>" not in path and path not in ("/capabilities", "/config", "/batch"):
            yield path


def test_the_docs_name_endpoints_that_exist():
    served = _served()
    named: Dict[str, List[str]] = {str(doc.relative_to(ROOT)): list(_endpoints(doc.read_text())) for doc in DOCS}
    assert sum(map(len, named.values())) > 20
    unknown = [(doc, path) for doc, paths in named.items() for path in paths if _shape(path) not in served]
    assert unknown == []


# The docs whose commands run in docs-site/ without a cd that says so; the others mean frontend/.
IN_DOCS_SITE = {"docs-site/README.md", "docs-site/docs/contributing/api-reference-generation.md"}


def _package_scripts() -> Dict[str, Set[str]]:
    return {
        name: set(json.loads((ROOT / name / "package.json").read_text())["scripts"])
        for name in ("frontend", "docs-site")
    }


def _npm_calls(text: str, package: str) -> Iterator[Tuple[str, str]]:
    """(package, script) of each ``npm run``; a ``cd`` in the same code block names the package."""
    for block in re.split(r"^```.*$", text, flags=re.M):
        here = package
        for line in block.splitlines():
            moved = re.search(r"\bcd (?:\.\./)?(frontend|docs-site)\b", line)
            here = moved.group(1) if moved else here
            for script in re.findall(r"\bnpm run ([\w:-]+)", line):
                yield here, script


def test_the_docs_name_npm_scripts_that_exist():
    scripts = _package_scripts()
    names = {doc: str(doc.relative_to(ROOT)) for doc in DOCS}
    calls = [
        (names[doc], package, script)
        for doc in DOCS
        for package, script in _npm_calls(doc.read_text(), "docs-site" if names[doc] in IN_DOCS_SITE else "frontend")
    ]
    assert len(calls) > 10
    assert [call for call in calls if call[2] not in scripts[call[1]]] == []
