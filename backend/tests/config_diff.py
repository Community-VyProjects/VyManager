"""The differences of two config trees keyed by dotted paths, unmasked, for assertions."""

from typing import Dict

from routers.config.config import _diff_by_path


def deep_diff(current: Dict, saved: Dict) -> tuple:
    """(added, removed, modified) of ``_diff_by_path``, each path joined with dots."""
    return tuple(
        {".".join(path): value for path, value in changes.items()}
        for changes in _diff_by_path(current, saved)
    )
