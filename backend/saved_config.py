"""The router's saved (boot) config, read over the HTTP API.

VyManager reads the running config as JSON. The saved config is only there as
text: op-mode ``show file /config/config.boot``. This module turns it into a
tree in the shape of the running JSON, to diff the running config against.

The text parser is not trusted on its own: a construct it reads wrongly would
show as an unsaved change that is not there, and Discard would then "revert"
it on the router. So the running config is read as text too (op-mode
``show configuration``, the same format) and goes through the same parser:

- The parsed running text must agree with the running JSON at every node
  (a secret is masked in the text and counts as agreeing). If it does not,
  the parser misread something or the router changed between the reads, and
  the saved config is unknown.
- Where the two texts parse the same, nothing is unsaved and the running JSON
  node is taken as it is. Only where they differ is the boot file's value used.

A value that only the boot file gave (a secret that was changed, anything
under a node that was deleted) is kept for Discard but listed in
``SavedConfig.boot_only``, so it is not shown to clients: the running JSON
never gave it to them.

Every function that reads it answers None when the saved config cannot be told.
The caller then does what it did before there was a saved config to read.

``only_unsaved`` says whether given operations are all that is not saved.

``save_boot_config`` writes it, and ``reseed_baseline`` makes the running config
the baseline after a save or a discard.
"""

import logging
from copy import deepcopy
from dataclasses import dataclass
from typing import Any, Dict, FrozenSet, List, Optional, Sequence, Tuple

import candidate_state
import config_state
import device_keys
from config_candidate import kinds, tree as config_tree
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

Path = Tuple[str, ...]
_MISSING = object()


@dataclass(frozen=True)
class SavedConfig:
    tree: Dict[str, Any]  # the saved config, in the shape of the running JSON
    boot_only: FrozenSet[Path]  # nodes whose value only the boot file gave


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
        _nodes, last_brace, after_last_node = body.rpartition("}")
        if last_brace and any(line.startswith(CONFIG_FOOTER) for line in after_last_node.splitlines()):
            return body
    return None


def _masked(value: Any) -> bool:
    """A secret as ``show configuration`` prints it: asterisks in place of the value."""
    if isinstance(value, list):
        return all(_masked(item) for item in value)
    return isinstance(value, str) and value != "" and set(value) == {"*"}


def _values(leaf: Any) -> List[str]:
    """A leaf's values: the text has one value of a multi leaf as a string, the JSON as a list of one."""
    return [str(item) for item in (leaf if isinstance(leaf, list) else [leaf])]


def _disagreement(running: Any, live: Any, path: Path = ()) -> Optional[Path]:
    """The first node where the parsed running text is not the running JSON, or None."""
    if isinstance(running, dict) or isinstance(live, dict):
        if not (isinstance(running, dict) and isinstance(live, dict)):
            return path
        for name in [*running, *(n for n in live if n not in running)]:
            if name not in running or name not in live:
                return path + (name,)
            found = _disagreement(running[name], live[name], path + (name,))
            if found is not None:
                return found
        return None
    if _masked(running) or _values(running) == _values(live):
        return None
    return path


def _in_shape_of(boot: Any, live: Any) -> Any:
    if isinstance(live, list) and isinstance(boot, str):
        return [boot]
    return deepcopy(boot)


def _saved(boot: Any, running: Any, live: Any, path: Path, boot_only: List[Path]) -> Any:
    """What is saved at one node; ``running`` (text) and ``live`` (JSON) agree here."""
    if boot == running:
        return live  # nothing unsaved here, whatever the parser made of it
    if running is _MISSING:
        boot_only.append(path)  # deleted and not saved
        return deepcopy(boot)
    if isinstance(boot, dict) and isinstance(running, dict):
        merged: Dict[str, Any] = {}
        # A name only the running config has was added and not saved: left out.
        for name in boot:
            merged[name] = _saved(
                boot[name], running.get(name, _MISSING), live.get(name, _MISSING), path + (name,), boot_only,
            )
        return merged
    if isinstance(boot, dict) or isinstance(running, dict):
        # A node in one and a leaf in the other: no running text beside the
        # boot file's values to say which of them is a secret.
        boot_only.append(path)
        return deepcopy(boot)
    if _values(boot) == _values(live):
        return live  # a secret that was not changed: masked in the text, the same in the JSON
    if _masked(running):
        boot_only.append(path)  # a secret that was changed
    return _in_shape_of(boot, live)


def saved_from_texts(boot_text: str, running_text: str, live: Dict[str, Any]) -> Optional[SavedConfig]:
    """The saved config in the shape of ``live`` (the running config as JSON); None when in doubt."""
    try:
        boot = parse_vyos_config(boot_text, strict=True)
        running = parse_vyos_config(running_text, strict=True)
    except ValueError as exc:
        # Read on, and the rest of the boot file would look added and not saved.
        logger.warning("A config text of a router is not well formed (%s); its saved config is unknown", exc)
        return None
    if not boot:
        # A saved config always has nodes. As a baseline, an empty one would
        # show the whole router as unsaved and Discard would delete it all.
        logger.warning("The boot file of a router parsed to nothing; its saved config is unknown")
        return None
    where = _disagreement(running, live)
    if where is not None:
        # Names only: a value could be a secret.
        logger.warning(
            "The running config text and JSON of a router differ at '%s'; its saved config is unknown",
            " ".join(where),
        )
        return None
    boot_only: List[Path] = []
    tree = _saved(boot, running, live, (), boot_only)
    return SavedConfig(tree=deepcopy(tree), boot_only=frozenset(boot_only))


def read_saved_config(service: Any, live: Dict[str, Any]) -> Optional[SavedConfig]:
    """The router's saved config, read now; None when it cannot be told.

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
        return saved_from_texts(boot_text, running_text, live)
    except Exception as exc:
        # The type only: a parser error could quote a line of the file.
        logger.warning("Could not read the saved config of a router (%s); it is unknown", type(exc).__name__)
        return None


def _same(one: Any, other: Any) -> bool:
    """Whether two configs are the same; the order of a multi leaf's values, and one value as a list, do not count."""
    if isinstance(one, dict) and isinstance(other, dict):
        return one.keys() == other.keys() and all(_same(one[name], other[name]) for name in one)
    if isinstance(one, dict) or isinstance(other, dict):
        return False
    return sorted(_values(one)) == sorted(_values(other))


def only_unsaved(
    saved: Dict[str, Any], running: Dict[str, Any], version: str, operations: Sequence[Dict[str, Any]],
) -> Optional[bool]:
    """Whether these operations, carried out already, are all that ``running`` has beyond ``saved``.

    None when nothing of them is unsaved. Raises ``PathError`` for an
    operation the reference tree cannot place.
    """
    with_them = config_tree.apply_operations(saved, kinds.kinds_for(version), operations)
    if _same(with_them, saved):
        return None
    return _same(with_them, running)


def seed_baseline(
    service: Any, instance_id: str, earlier_read: Optional[Dict[str, Any]] = None,
    earlier_mark: Optional[device_keys.ReadMark] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Give a router with no baseline yet one, from its saved config; returns (running, baseline).

    After a backend restart the snapshots are gone. Seeded from the running
    config, every change not saved yet would drop out of the unsaved-changes
    banner and Discard would have nothing to revert. Only when the saved
    config cannot be read is the running config the baseline, as before.

    Runs on a worker, under the router's write lock: the running config, the
    boot file and the seeding are one step for VyManager's own commits. The
    caller must diff the running config returned here, not an earlier read.

    After a restart every open page asks at once. Whoever comes second finds
    the baseline there and goes on with its own ``earlier_read``, without
    another read of the router under the lock. ``earlier_read`` counts only
    together with ``earlier_mark``, the mark taken before it was read, and
    only when no write ran since.
    """
    with device_keys.write_lock(instance_id), candidate_state.live_reads():
        # An earlier read that met a write is not used: it is read again here,
        # under the lock, where no write runs but this thread's own.
        if earlier_read is not None and earlier_mark is not None and device_keys.undisturbed(earlier_mark):
            baseline = config_state.reconcile_baseline(instance_id, earlier_read, read=earlier_mark)
            if baseline is not None:
                return earlier_read, baseline  # another request seeded it meanwhile
        mark = device_keys.read_mark(instance_id)
        running = service.get_full_config(refresh=True)
        baseline = config_state.reconcile_baseline(instance_id, running, read=mark)
        if baseline is not None:
            return running, baseline
        saved = read_saved_config(service, running)
        if saved is None:
            config_state.set_saved_config(instance_id, running)
            return running, running
        config_state.set_baseline(instance_id, saved.tree, running, saved.boot_only)
        return running, saved.tree


def banner_trees(
    service: Any, instance_id: str, *, during_a_write: str,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Read the router; returns (its config, the baseline a client may see) for the unsaved-changes diff.

    Runs on a worker. A router seen for the first time is seeded from its
    saved config. A read that met a VyManager write (a commit can run for a
    minute) is not reconciled: with ``during_a_write`` ``"known"`` what
    VyManager last knew is returned instead (a page that asks now gets an
    answer), with ``"raise"`` it is ``config_state.ReadMetWrite`` (the poller
    reads again on its next tick).
    """
    mark = device_keys.read_mark(instance_id)
    try:
        with candidate_state.live_reads():  # the router's own config, never the candidate laid over it
            current = service.get_full_config(refresh=True)
    except Exception as failed:
        # A router that is applying a commit may not answer a read at all.
        if device_keys.undisturbed(mark):
            raise
        if during_a_write != "known":
            raise config_state.ReadMetWrite(instance_id) from failed
        # For a row the router just refused this is None: it shares no snapshots.
        known = config_state.trees_during_a_write(instance_id, None)
        if known is None:
            raise
        return known
    try:
        baseline = config_state.shown_baseline(instance_id, current, read=mark)
    except config_state.ReadMetWrite:
        if during_a_write != "known":
            raise
        known = config_state.trees_during_a_write(instance_id, current)
        if known is not None:
            return known
        baseline = None
    if baseline is None:
        # First look at this router: the baseline is its saved config.
        return seed_shown_baseline(service, instance_id, current, mark)
    return current, baseline


def seed_shown_baseline(
    service: Any, instance_id: str, earlier_read: Dict[str, Any], earlier_mark: device_keys.ReadMark,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Seed as :func:`seed_baseline`; returns (running, the baseline as a client may see it)."""
    with device_keys.write_lock(instance_id):
        running, _baseline = seed_baseline(service, instance_id, earlier_read, earlier_mark)
        # Under the write lock no save or discard replaces the baseline in between,
        # and ``running`` was read with no write running (seed_baseline saw to it).
        shown = config_state.shown_baseline(instance_id, running, read=device_keys.read_mark(instance_id))
        # None when the row stopped naming this router meanwhile (its key was
        # refused, the instance was edited). Never the real baseline then: it
        # may hold what only the boot file gave. No changes are shown instead,
        # and the next request seeds again.
        return running, shown if shown is not None else running


def reseed_baseline(
    service: Any, instance_id: str, fallback: Optional[Dict[str, Any]], kept: Sequence[Path] = (),
) -> None:
    """Make live config the saved baseline after a save or a discard.

    After a discard that left unsaved changes in some nodes (``kept``), those
    nodes of the baseline stay as they were.

    The save or discard already happened on the router, so a failed re-read
    must not fail the request. Fall back to the config this operation is
    known to have left on the router (``fallback``). Only with no known state
    is the baseline dropped; reseeding it later from live config could
    swallow a VyManager edit committed in between.

    Runs on a worker under the router's write lock (see save_boot_config and
    _discard_unsaved in routers/config): the snapshots are shared by every row
    on the router, so another row's commit must not land between the operation
    and the re-read.
    """
    try:
        current_config = service.get_full_config(refresh=True)
    except Exception:
        logger.exception(
            "Could not re-read config for instance %s after save/discard; using the last known state",
            instance_id,
        )
        if fallback is None:
            config_state.clear_saved_config(instance_id)
            return
        current_config = fallback
    if kept:
        config_state.set_saved_config_except(instance_id, current_config, kept)
    else:
        config_state.set_saved_config(instance_id, current_config)


def save_boot_config(service: Any, instance_id: str) -> Any:
    """Save to the boot config and reseed the baseline, as one step on the router; the router's answer.

    Raises HTTPException 409 while a commit-confirm is pending on the router.
    """
    with device_keys.writing(instance_id), candidate_state.live_reads():
        # Always the device default path. A client-supplied file is not accepted.
        response = service.config_file_save()
        if response.status == 200:
            # The baseline becomes the config just written to disk. If it cannot
            # be re-read, the last config VyManager produced is the best record.
            reseed_baseline(service, instance_id, config_state.get_managed_config(instance_id))
        return response
