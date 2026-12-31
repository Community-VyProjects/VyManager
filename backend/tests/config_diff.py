"""The differences of two config trees keyed by their paths, for assertions."""

from typing import Any, Dict, List

from routers.config.config import _diff_by_path


def deep_diff(current: Dict, saved: Dict) -> tuple:
    """(added, removed, modified) of ``_diff_by_path``, unmasked, each path joined with dots."""
    return tuple(
        {".".join(path): value for path, value in changes.items()}
        for changes in _diff_by_path(current, saved)
    )


def by_path(changes: List[Any]) -> Dict[str, Any]:
    """One list of a ``ConfigDiffResponse`` (or of its dict) keyed by the path's names, a space between them.

    What a change holds beside its path is its value, or ``{"old": ..., "new": ...}``.
    """
    keyed: Dict[str, Any] = {}
    for change in changes:
        rest = dict(change)
        name = " ".join(rest.pop("path"))
        assert name not in keyed, f"two changes at {name}"
        keyed[name] = rest["value"] if set(rest) == {"value"} else rest
    return keyed
