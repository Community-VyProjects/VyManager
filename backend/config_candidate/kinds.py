"""The VyOS reference tree, reduced to the kind of each config node.

A config path such as ``interfaces dummy dum0 address 192.0.2.1/32`` cannot
be split into nodes and a value without knowing that ``dummy`` is a tag node
and ``address`` a multi leaf. VyOS ships that in ``vyos/xml_ref/cache.py``;
``scripts/build_config_kinds.py`` reduces it to one code per node and writes
``kinds_data/<train>.json.gz``.

A kinds node is ``{"_": code, child: {...}, ...}``. The code is ``T`` (tag
node), ``N`` (plain node) or ``L`` (leaf), and a leaf adds ``m`` (multi) or
``v`` (valueless). The children of a tag node are the children of each of its
tag values.
"""

import gzip
import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict

Kinds = Dict[str, Any]

KINDS_KEY = "_"
SAGITTA = "sagitta"
ROLLING = "rolling"

_KINDS_DIR = Path(__file__).resolve().parent / "kinds_data"


def train_for(version: str) -> str:
    """The release train of a device version string.

    The same rule the mapper factories use: only a string that contains
    ``1.4`` is 1.4, and a rolling string is the 1.5 train.
    """
    return SAGITTA if "1.4" in version else ROLLING


@lru_cache(maxsize=None)
def _load(train: str) -> Kinds:
    with gzip.open(_KINDS_DIR / f"{train}.json.gz", "rt", encoding="utf-8") as handle:
        return json.load(handle)


def kinds_of(train: str) -> Kinds:
    """The kinds tree of a release train. Raises ValueError for a name that is not one."""
    if train not in (SAGITTA, ROLLING):
        raise ValueError(f"not a release train: {train!r}")
    return _load(train)


def kinds_for(version: str) -> Kinds:
    """The kinds tree for a device version. Shared, so callers must not change it."""
    return _load(train_for(version))
