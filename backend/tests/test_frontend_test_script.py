"""Every frontend test file runs from one script, locally and in the PR check.

`npm test` globs the test files, so a new one needs no script of its own, no
`lint` entry and no workflow step. A per-feature script beside it would be a
second list that a new test file can be left out of.
"""

import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
FRONTEND = REPO / "frontend"
SCRIPTS = json.loads((FRONTEND / "package.json").read_text())["scripts"]
PATTERNS = ("src/**/*.test.ts", "eslint-rules/*.test.mjs", "scripts/*.test.js")
SUFFIXES = (".test.ts", ".test.tsx", ".test.js", ".test.mjs", ".test.cjs", ".spec.ts", ".spec.tsx")


def test_the_test_script_globs_every_test_file():
    command = SCRIPTS["test"]
    assert command.startswith("node --experimental-test-module-mocks --import tsx --test ")
    for pattern in PATTERNS:
        assert f'"{pattern}"' in command


def _globbed(path: Path) -> bool:
    """Whether one of PATTERNS matches a path relative to frontend/."""
    if path.parts[0] == "src":
        return path.name.endswith(".test.ts")
    if path.parent == Path("eslint-rules"):
        return path.name.endswith(".test.mjs")
    return path.parent == Path("scripts") and path.name.endswith(".test.js")


def test_no_test_file_sits_outside_the_globs():
    found = [
        path.relative_to(FRONTEND)
        for path in FRONTEND.rglob("*")
        if path.name.endswith(SUFFIXES) and "node_modules" not in path.parts and ".next" not in path.parts
    ]
    assert found
    outside = [str(path) for path in found if not _globbed(path)]
    assert outside == []


def test_no_second_list_of_test_files():
    assert [name for name in SCRIPTS if name.startswith("test:") or name == "check:messages"] == []
    assert SCRIPTS["lint"].endswith("&& npm test")
    # A cached eslint result is kept for a file whose content did not change.
    assert SCRIPTS["lint"].startswith("eslint --cache --cache-strategy content ")


def test_the_pr_check_runs_the_same_script():
    workflow = (REPO / ".github/workflows/frontend-auth-tests.yml").read_text()
    runs = [line.strip() for line in workflow.splitlines() if line.strip().startswith("run:")]
    assert runs == ["run: npm ci", "run: npm test"]
