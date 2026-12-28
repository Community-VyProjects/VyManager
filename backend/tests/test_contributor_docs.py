"""The docs name code that exists.

``backend/README.md`` teaches the feature shape with code taken from real
files. A copy that nothing compares goes stale: it taught a router and mapper
shape the project had dropped. The backend paths and npm scripts any page of
the docs names are checked too.
"""

import json
import re
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Set, Tuple

import pytest
from starlette.routing import WebSocketRoute

from app import app
from routers.console import console
from routers.monitoring import monitoring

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


def _tree_paths(text: str) -> Iterator[str]:
    """The paths of the guide's directory tree, from the depth of each entry."""
    above: List[str] = []
    for lead, name in re.findall(r"^((?:│   |    )*)[├└]── (\S+)", text, re.M):
        above = [*above[: len(lead) // 4], name.rstrip("/")]
        yield "/".join(above)


def test_the_guide_names_files_that_exist():
    text = GUIDE.read_text()
    tree = list(_tree_paths(text))
    assert "vyos_mappers/interfaces/dummy_versions/v1_5.py" in tree and len(tree) > 20
    directories = "frontend/src|routers|vyos_builders|vyos_mappers|tests"
    named = re.findall(rf"(?<![\w/<>.])((?:{directories})/[\w/.-]+)(?![\w<])", text)
    assert len(named) > 20
    single = re.findall(r"`(\w+\.py)`", text)
    missing = [path for path in [*tree, *named, *single] if not any((base / path).exists() for base in (BACKEND, ROOT))]
    assert missing == []


def _served() -> Dict[str, Set[str]]:
    """The methods of every path the backend answers; its spec leaves out its own pages and the WebSockets."""
    served = {path: {method.upper() for method in operations} for path, operations in app.openapi()["paths"].items()}
    served.update({path: {"GET"} for path in ("/docs", "/redoc", "/openapi.json")})
    for route in [*console.router.routes, *monitoring.router.routes]:
        if isinstance(route, WebSocketRoute):
            served[route.path] = {"WEBSOCKET"}
    return served


def _fits(path: str, template: str, prefix: bool = False) -> bool:
    """Whether a documented path is a call of this route, or with ``prefix`` leads to it.

    A placeholder, ``{name}`` or ``<name>``, stands for a placeholder; a word stands for itself or fills one.
    """
    words, parts = path.strip("/").split("/"), template.strip("/").split("/")
    if template == "/vyos/operations/{feature}":
        # The one parameter that takes a slash (``firewall/groups``); the spec does not say so.
        words = words[:3]
    if len(words) > len(parts) or (len(words) < len(parts) and not prefix):
        return False
    return all(part.startswith("{") or word == part for word, part in zip(words, parts))


PATH = r"/[\w\-/{}<>.]*[\w}>]"


def _calls(text: str) -> Iterator[Tuple[Optional[str], str]]:
    """Method and path of each documented call: ``GET /path``, or a URL of the backend's port.

    The method of a URL is the one of its curl command, None outside of one.
    """
    for method, path in re.findall(rf"\b(GET|POST|PUT|PATCH|DELETE) ({PATH})", text):
        yield method, path
    for command in text.replace("\\\n", " ").splitlines():
        for path in re.findall(rf":8000({PATH})", command):
            if "curl " not in command:
                yield None, path
                continue
            method = re.search(r" (?:-\w*X ?|--request[ =])([A-Z]+)", command)
            body = re.search(r" (?:-d|--data[\w-]*|--json)\b", command)
            yield (method.group(1) if method else "POST" if body else "GET"), path


def _mentions(text: str) -> Iterator[str]:
    """Every path a page names under one of the backend's own first words, called or not."""
    first = "vyos|session|user-management|oauth-config|internal|organizations|tokens"
    yield from re.findall(rf"(?<![\w.])(/(?:{first}){PATH})", text)


def _generic(path: str) -> bool:
    """The endpoints every feature has, written without naming one."""
    return re.fullmatch(r"(/vyos/(<feature>|\{feature\}))?(/(capabilities|config|batch|reorder))?", path) is not None


def _unknown_calls(text: str, served: Dict[str, Set[str]]) -> List[Tuple[Optional[str], str]]:
    return [
        (method, path)
        for method, path in _calls(text)
        if not _generic(path)
        and not any(_fits(path, route) and (method is None or method in methods) for route, methods in served.items())
    ]


def _unknown_mentions(text: str, served: Dict[str, Set[str]]) -> List[str]:
    return [
        path for path in _mentions(text)
        if not _generic(path) and not any(_fits(path, route, prefix=True) for route in served)
    ]


def test_the_docs_name_endpoints_that_exist():
    served = _served()
    texts = {str(doc.relative_to(ROOT)): doc.read_text() for doc in DOCS}
    assert sum(len(list(_calls(text))) for text in texts.values()) > 20
    assert sum(len(list(_mentions(text))) for text in texts.values()) > 40
    unknown = {name: [*_unknown_calls(text, served), *_unknown_mentions(text, served)] for name, text in texts.items()}
    assert {name: paths for name, paths in unknown.items() if paths} == {}


@pytest.mark.parametrize("text", [
    "`GET /vyos/config/diff`",
    "`GET /vyos/operations/{feature}`",
    "`GET /vyos/operations/ntp`",
    "`GET /vyos/operations/firewall/groups`",
    "`GET /vyos/{feature}/config`",
    "`GET /openapi.json`.",
    "http://localhost:8000/docs",
    'curl -X POST "http://localhost:8000/vyos/ntp/batch"',
    'curl "http://localhost:8000/vyos/ntp/batch" -sX POST',
    'curl "http://localhost:8000/vyos/ntp/batch" \\\n  -H "Accept: */*" \\\n  --request POST',
    "curl http://localhost:8000/vyos/ntp/batch -d '{}'",
    'curl "http://localhost:8000/vyos/ntp/config?refresh=true"',
    "the page behind `/vyos/config-sync`",
    "forward `/vyos/console/ws/*`",
    "`POST /batch`",
])
def test_a_right_endpoint_is_accepted(text: str):
    assert [*_unknown_calls(text, _served()), *_unknown_mentions(text, _served())] == []


@pytest.mark.parametrize("text", [
    "`GET /vyos/config/save`",
    "`DELETE /vyos/ntp/batch`",
    "`GET /vyos/config`",
    "http://localhost:8000/doc",
    'curl "http://localhost:8000/vyos/ntp/batch"',
    "https://vymanager.example.com:8000/vyos/interfaces/ethernet/config",
    "see `/vyos/interfaces/ethernet/config`",
    "`POST /vyos/<feature>/bach`",
    "see `/internal/sso-reconcil`",
])
def test_a_wrong_endpoint_is_found(text: str):
    assert [*_unknown_calls(text, _served()), *_unknown_mentions(text, _served())] != []


# The docs whose commands run in docs-site/ without a cd that says so; the others mean frontend/.
IN_DOCS_SITE = {"docs-site/README.md", "docs-site/docs/contributing/api-reference-generation.md"}


def _package_scripts() -> Dict[str, Set[str]]:
    """The npm scripts of each package; "" is the repository's root."""
    return {
        name: set(json.loads((ROOT / name / "package.json").read_text())["scripts"])
        for name in ("", "frontend", "docs-site")
    }


def _unknown_scripts(text: str, package: str, scripts: Dict[str, Set[str]]) -> List[str]:
    """Each ``npm run`` of a script that is not where the page runs it.

    After a ``cd`` in the same code block that is the directory it names;
    without one it is the page's package or the root. ``..`` and the clone's
    own name are the root.
    """
    root = {"..", ".", "VyManager"}
    unknown = []
    for block in re.split(r"^[ >]*```.*$", text, flags=re.M):
        known = scripts[package] | scripts[""]
        for directory, script in re.findall(r"\bcd ([\w./-]+)|\bnpm run ([\w:-]+)", block):
            if directory:
                words = [word for word in directory.split("/") if word and word not in root]
                known = scripts.get("/".join(words), set())
            elif script not in known:
                unknown.append(script)
    return unknown


def test_the_docs_name_npm_scripts_that_exist():
    scripts = _package_scripts()
    texts = {str(doc.relative_to(ROOT)): doc.read_text() for doc in DOCS}
    assert sum(text.count("npm run ") for text in texts.values()) > 10
    unknown = {
        name: _unknown_scripts(text, "docs-site" if name in IN_DOCS_SITE else "frontend", scripts)
        for name, text in texts.items()
    }
    assert {name: found for name, found in unknown.items() if found} == {}


def test_an_npm_script_is_looked_up_where_the_page_runs_it():
    scripts = {"": {"dev:backend"}, "frontend": {"lint"}, "docs-site": {"start"}}

    def unknown(text: str) -> List[str]:
        return _unknown_scripts(text, "frontend", scripts)

    assert unknown("`npm run lint` or `npm run dev:backend`") == []
    assert unknown("```bash\ncd frontend\nnpm run lint\n```") == []
    assert unknown("```bash\ncd backend\nnpm run lint\n```") == ["lint"]
    assert unknown("```bash\ncd frontend && npm run start\n```") == ["start"]
    assert unknown("```bash\ncd VyManager\nnpm run dev:backend\n```") == []
    assert unknown("```bash\ncd frontend; npm run lint\ncd ..\nnpm run dev:backend\n```") == []
    assert unknown("```bash\ncd ../VyManager/frontend\nnpm run lint\n```") == []
    # A cd holds for its own code block, one inside a list too.
    assert unknown("1. a\n   ```bash\n   cd docs-site\n   npm run start\n   ```\n   ```bash\n   npm run lint\n   ```") == []
