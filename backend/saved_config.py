"""The router's saved (boot) config, read over the HTTP API.

VyManager reads the running config as JSON. The saved config is only there as
text: op-mode ``show file /config/config.boot``. This module turns it into a
tree in the shape of the running JSON, to diff the running config against.

The text parser is not trusted on its own: a construct it reads wrongly would
show as an unsaved change that is not there. So the running config is read as
text too (op-mode ``show configuration``, the same format) and both texts go
through the same parser. Where the two parse the same, nothing is unsaved and
the running JSON is taken as it is; only where they differ is the boot file's
value used. ``show configuration`` masks secrets, so a masked value is
compared in the running JSON instead.

Every function answers None when the saved config cannot be told (the reply
is not the whole file, the router refused, the text does not parse). The
caller then does what it did before there was a saved config to read.
"""

import logging
from copy import deepcopy
from typing import Any, Dict, Optional, Tuple

import config_state
import device_keys
from utils.vyos_config_parser import parse_vyos_config

logger = logging.getLogger(__name__)

# Both names reach the boot config on 1.4 and on rolling. 1.4 reports the file
# under the second one.
BOOT_FILE_NAMES = ("/config/config.boot", "running:///config/config.boot")
# ``show file`` prints a header, this marker line, then the file.
FILE_DATA_MARKER = "FILE DATA"
# VyOS ends every saved config with this comment, after the last node: without
# it the reply is not the whole file. A missing file and a directory answer
# 200 as well.
CONFIG_FOOTER = "// vyos-config-version"

_MISSING = object()


def _show_text(service: Any, path: list) -> Optional[str]:
    response = service.device.show(path=path)
    if response.status != 200 or response.error or not isinstance(response.result, str):
        return None
    return response.result


def boot_config_text(service: Any) -> Optional[str]:
    """The text of the router's boot config, or None when no reply holds the whole file."""
    for name in BOOT_FILE_NAMES:
        text = _show_text(service, ["file", name])
        if text is None or FILE_DATA_MARKER not in text:
            continue
        _marker_line, _newline, body = text.split(FILE_DATA_MARKER, 1)[1].partition("\n")
        after_last_node = body.rpartition("}")[2]
        if any(line.startswith(CONFIG_FOOTER) for line in after_last_node.splitlines()):
            return body
    return None


def _masked(value: Any) -> bool:
    """A secret as ``show configuration`` prints it: asterisks in place of the value."""
    if isinstance(value, list):
        return bool(value) and all(_masked(item) for item in value)
    return isinstance(value, str) and value != "" and set(value) == {"*"}


def _as_list(value: Any) -> Any:
    return value if isinstance(value, list) else [value]


def _same_value(boot: Any, live: Any) -> bool:
    """The text has one value of a multi leaf as a string, the JSON as a list of one."""
    if isinstance(boot, dict) or isinstance(live, dict):
        return boot == live
    return _as_list(boot) == _as_list(live)


def _in_shape_of(boot: Any, live: Any) -> Any:
    if isinstance(live, list) and isinstance(boot, str):
        return [boot]
    return deepcopy(boot)


def _saved(boot: Any, running: Any, live: Any) -> Any:
    """What is saved at one node: ``live`` where nothing is unsaved, else the boot file's value."""
    if boot == running:
        return live
    if boot is _MISSING:
        return _MISSING
    if _masked(running) and not isinstance(boot, dict):
        return live if live is not _MISSING and _same_value(boot, live) else _in_shape_of(boot, live)
    if isinstance(boot, dict) and isinstance(running, dict) and (live is _MISSING or isinstance(live, dict)):
        live_children = {} if live is _MISSING else live
        merged: Dict[str, Any] = {}
        for name in [*boot, *(n for n in running if n not in boot), *(n for n in live_children if n not in boot and n not in running)]:
            value = _saved(
                boot.get(name, _MISSING), running.get(name, _MISSING), live_children.get(name, _MISSING),
            )
            if value is not _MISSING:
                merged[name] = value
        return merged
    return _in_shape_of(boot, live)


def saved_tree(boot_text: str, running_text: str, live: Dict[str, Any]) -> Dict[str, Any]:
    """The saved config as a tree in the shape of ``live`` (the running config as JSON)."""
    saved = _saved(parse_vyos_config(boot_text), parse_vyos_config(running_text), live)
    return deepcopy(saved) if isinstance(saved, dict) else {}


def read_saved_config(service: Any, live: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """The router's saved config in the shape of ``live``, read now; None when it cannot be told.

    ``live`` must be the running config read just before, with no VyManager
    commit in between (the caller holds the router's write lock).
    """
    try:
        boot_text = boot_config_text(service)
        if boot_text is None:
            return None
        running_text = _show_text(service, ["configuration"])
        if running_text is None:
            return None
        return saved_tree(boot_text, running_text, live)
    except Exception:
        logger.warning("Could not read the saved config of a router; treating it as unknown", exc_info=True)
        return None


def seed_baseline(service: Any, instance_id: str) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Give a router with no baseline yet one, from its saved config; returns (running, baseline).

    After a backend restart the snapshots are gone. Seeded from the running
    config, every change not saved yet would drop out of the unsaved-changes
    banner and Discard would have nothing to revert. Only when the saved
    config cannot be read is the running config the baseline, as before.

    Runs on a worker, under the router's write lock: the running config, the
    boot file and the seeding are one step for VyManager's own commits.
    """
    with device_keys.write_lock(instance_id):
        running = service.get_full_config(refresh=True)
        baseline = config_state.reconcile_baseline(instance_id, running)
        if baseline is not None:
            return running, baseline  # another request seeded it meanwhile
        saved = read_saved_config(service, running)
        if saved is None:
            config_state.set_saved_config(instance_id, running)
        else:
            config_state.set_baseline(instance_id, saved, running)
        return running, config_state.reconcile_baseline(instance_id, running) or running
