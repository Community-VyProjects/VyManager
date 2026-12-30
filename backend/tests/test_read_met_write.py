"""A read of the router that met a VyManager write is not reconciled (#1710).

A commit takes as long as the router needs, a minute on a large config. For
that whole time a read can return part of the change, or all of it while the
managed snapshot is still the old one. Reconciling such a read took the
commit for a change made outside VyManager and folded it into the baseline,
so it never showed as unsaved.
"""

import ast
import asyncio
import threading
from types import SimpleNamespace

import pytest

import config_state
import device_keys
import saved_config
from routers import events
from routers.config import config as config_router
from tests.backend_sources import backend_trees, parsed
from tests.config_diff import by_path, deep_diff
from vyos_service import VyOSDeviceConfig, VyOSService

ROW = "inst-rmw"
ROW_SAME_ROUTER = "inst-rmw-2"

SAVED = {"system": {"host-name": "lab"}}
COMMITTED = {"system": {"host-name": "lab"}, "interfaces": {"dummy": {"dum1": {}}}}
HALF = {"system": {}, "interfaces": {"dummy": {"dum1": {}}}}  # read while the commit was applying


@pytest.fixture(autouse=True)
def _router():
    for row in (ROW, ROW_SAME_ROUTER):
        device_keys.note(row, "r-rmw.lab", 443, "org-1")
        device_keys.verified(row)
    config_state.set_saved_config(ROW, SAVED)
    yield
    config_state.clear_saved_config(ROW)


def in_another_thread(work):
    """Run ``work`` on another thread and hand back what it returned or raised."""
    out = {}

    def run():
        try:
            out["value"] = work()
        except BaseException as exc:  # handed to the test's own thread
            out["error"] = exc

    thread = threading.Thread(target=run)
    thread.start()
    thread.join(10)
    assert not thread.is_alive()
    if "error" in out:
        raise out["error"]
    return out["value"]


class Writer:
    """Another thread that is inside a write to the router until told to finish."""

    def __init__(self, row=ROW, record=None):
        self._inside = threading.Event()
        self._finish = threading.Event()
        self._thread = threading.Thread(target=self._run, args=(row, record))

    def _run(self, row, record):
        with device_keys.writing(row):
            self._inside.set()
            assert self._finish.wait(10)
            if record is not None:
                config_state.set_managed_config(row, record)

    def __enter__(self):
        self._thread.start()
        assert self._inside.wait(10)
        return self

    def finish(self):
        self._finish.set()
        self._thread.join(10)
        assert not self._thread.is_alive()

    def __exit__(self, *_exc):
        self.finish()


# ---------------------------------------------------------------------------
# The mark
# ---------------------------------------------------------------------------

def test_a_read_with_no_write_around_it_is_undisturbed():
    mark = device_keys.read_mark(ROW)

    assert device_keys.undisturbed(mark)


def test_a_read_is_disturbed_while_another_thread_writes_and_stays_so_afterwards():
    mark = device_keys.read_mark(ROW)

    with Writer() as writer:
        assert not device_keys.undisturbed(mark)
        writer.finish()
        assert not device_keys.undisturbed(mark)  # the write began and ended inside the read


def test_a_read_begun_during_a_write_is_disturbed_while_it_runs_and_after_it_ended():
    with Writer() as writer:
        mark = device_keys.read_mark(ROW)
        assert not device_keys.undisturbed(mark)
        writer.finish()
        assert not device_keys.undisturbed(mark)

    assert device_keys.undisturbed(device_keys.read_mark(ROW))  # a read begun after it is fine again


def test_the_writing_thread_reads_its_own_router_undisturbed():
    with device_keys.writing(ROW):
        mark = device_keys.read_mark(ROW)
        with device_keys.writing(ROW):  # a write that calls another write is one write
            pass
        assert device_keys.undisturbed(mark)
    assert not device_keys.undisturbed(mark)  # it ended since


def test_a_mark_taken_before_this_threads_own_write_is_disturbed_inside_it():
    mark = device_keys.read_mark(ROW)

    with device_keys.writing(ROW):
        assert not device_keys.undisturbed(mark)


def test_holding_the_write_lock_only_to_read_disturbs_nobody():
    mark = device_keys.read_mark(ROW)

    def hold():
        with device_keys.write_lock(ROW):
            return True

    assert in_another_thread(hold)
    assert device_keys.undisturbed(mark)


def test_a_write_through_another_row_of_the_same_router_disturbs_the_read():
    mark = device_keys.read_mark(ROW)

    with Writer(ROW_SAME_ROUTER):
        assert not device_keys.undisturbed(mark)


def test_a_write_to_another_router_does_not():
    device_keys.note("inst-rmw-elsewhere", "other.lab", 443, "org-1")
    mark = device_keys.read_mark(ROW)

    with Writer("inst-rmw-elsewhere"):
        assert device_keys.undisturbed(mark)


def test_a_write_that_raised_has_ended():
    with pytest.raises(RuntimeError):
        with device_keys.writing(ROW):
            raise RuntimeError("the commit failed")

    assert device_keys.undisturbed(device_keys.read_mark(ROW))
    assert in_another_thread(lambda: device_keys.undisturbed(device_keys.read_mark(ROW)))


# ---------------------------------------------------------------------------
# Reconciling
# ---------------------------------------------------------------------------

def snapshots():
    return config_state.get_saved_config(ROW), config_state.get_managed_config(ROW)


@pytest.mark.parametrize("reconcile", [config_state.reconcile_baseline, config_state.shown_baseline])
@pytest.mark.parametrize("read", [COMMITTED, HALF])
def test_a_read_that_met_a_write_is_refused_and_moves_neither_snapshot(reconcile, read):
    mark = device_keys.read_mark(ROW)

    with Writer():
        with pytest.raises(config_state.ReadMetWrite):
            reconcile(ROW, read, read=mark)

    with pytest.raises(config_state.ReadMetWrite):
        reconcile(ROW, read, read=mark)  # nor once the write has ended
    assert snapshots() == (SAVED, SAVED)


@pytest.mark.parametrize("reconcile", [config_state.reconcile_baseline, config_state.shown_baseline])
def test_a_write_cannot_record_its_result_between_the_check_and_the_reconcile(monkeypatch, reconcile):
    """Checked first and reconciled after, the old read would replace the managed snapshot
    the write just recorded, and the next read would take the commit for an outside change."""
    undisturbed = config_state.undisturbed
    writers = []

    def write():
        with device_keys.writing(ROW):
            config_state.set_managed_config(ROW, COMMITTED)

    def then_a_write_runs(mark):
        answer = undisturbed(mark)
        if not writers:
            writers.append(threading.Thread(target=write))
            writers[0].start()
            writers[0].join(0.3)  # it cannot finish: recording waits for the reconcile
        return answer

    monkeypatch.setattr(config_state, "undisturbed", then_a_write_runs)
    mark = device_keys.read_mark(ROW)

    assert reconcile(ROW, SAVED, read=mark) == SAVED
    writers[0].join(10)

    assert snapshots() == (SAVED, COMMITTED)
    assert config_state.reconcile_baseline(ROW, COMMITTED, read=device_keys.read_mark(ROW)) == SAVED


def test_a_row_given_another_host_while_its_write_starts_is_counted_on_the_router_it_locks(monkeypatch):
    key_of = device_keys.candidate_key
    asked = []

    def moved_right_after(instance_id):
        key = key_of(instance_id)
        if instance_id == ROW and not asked:
            asked.append(key)
            device_keys.note(ROW, "moved.lab", 443, "org-1")
        return key

    there = device_keys.read_mark(ROW_SAME_ROUTER)
    monkeypatch.setattr(device_keys, "candidate_key", moved_right_after)

    with device_keys.writing(ROW):
        assert asked == [key_of(ROW_SAME_ROUTER)]
        assert device_keys.write_lock(ROW_SAME_ROUTER)._is_owned()  # the router that is counted is the one locked
        assert not in_another_thread(lambda: device_keys.undisturbed(there))


def test_an_undisturbed_read_still_absorbs_a_change_made_outside_vymanager():
    outside = {"system": {"host-name": "renamed-over-ssh"}}
    mark = device_keys.read_mark(ROW)

    assert config_state.reconcile_baseline(ROW, outside, read=mark) == outside
    assert snapshots() == (outside, outside)


def test_the_commit_shows_as_unsaved_whenever_the_banner_read_the_router():
    """The defect: a read between the router applying a commit and VyManager recording it."""
    router = SimpleNamespace(get_version=lambda: "1.5", get_full_config=lambda refresh=False: COMMITTED)

    with Writer(record=COMMITTED) as writer:
        # The router already answers with the commit; the write has not ended.
        with pytest.raises(config_state.ReadMetWrite):
            saved_config.banner_trees(router, ROW, during_a_write="raise")
        live, baseline = saved_config.banner_trees(router, ROW, during_a_write="known")
        assert (live, baseline) == (SAVED, SAVED)  # what was last known: nothing unsaved yet
        writer.finish()

    live, baseline = saved_config.banner_trees(router, ROW, during_a_write="raise")
    assert baseline == SAVED
    assert deep_diff(live, baseline) == ({"interfaces": {"dummy": {"dum1": {}}}}, {}, {})


def test_a_half_applied_config_read_during_a_commit_does_not_become_the_baseline():
    router = SimpleNamespace(get_version=lambda: "1.5", get_full_config=lambda refresh=False: HALF)

    with Writer(record=COMMITTED):
        live, baseline = saved_config.banner_trees(router, ROW, during_a_write="known")

    assert (live, baseline) == (SAVED, SAVED)
    assert snapshots() == (SAVED, COMMITTED)


def test_a_write_that_began_and_ended_during_the_read_is_met_too():
    def read(refresh=False):
        def write():
            with device_keys.writing(ROW):
                config_state.set_managed_config(ROW, COMMITTED)

        in_another_thread(write)
        return SAVED  # the answer left the router before the commit

    router = SimpleNamespace(get_version=lambda: "1.5", get_full_config=read)

    with pytest.raises(config_state.ReadMetWrite):
        saved_config.banner_trees(router, ROW, during_a_write="raise")
    # Reconciled, the old config against the new managed snapshot would read as
    # the commit undone outside VyManager.
    assert snapshots() == (SAVED, COMMITTED)
    live, baseline = saved_config.banner_trees(router, ROW, during_a_write="known")
    assert (live, baseline) == (COMMITTED, SAVED)


def unanswered(refresh=False):
    raise ValueError("Failed to retrieve full config: no data")


def test_a_read_the_router_did_not_answer_during_a_write_is_shown_as_what_was_last_known():
    router = SimpleNamespace(get_full_config=unanswered)

    with Writer(record=COMMITTED):
        assert saved_config.banner_trees(router, ROW, during_a_write="known") == (SAVED, SAVED)
        with pytest.raises(config_state.ReadMetWrite):  # the poller reads through no other row
            saved_config.banner_trees(router, ROW, during_a_write="raise")


@pytest.mark.parametrize("during_a_write", ["known", "raise"])
def test_a_read_that_fails_with_no_write_around_fails_as_before(during_a_write):
    router = SimpleNamespace(get_full_config=unanswered)

    with pytest.raises(ValueError, match="no data"):
        saved_config.banner_trees(router, ROW, during_a_write=during_a_write)


def test_an_unanswered_read_with_nothing_known_fails_as_the_read_did():
    config_state.clear_managed_config(ROW)
    router = SimpleNamespace(get_full_config=unanswered)

    with Writer():
        with pytest.raises(ValueError, match="no data"):
            saved_config.banner_trees(router, ROW, during_a_write="known")


def test_a_row_the_router_refused_during_a_write_is_not_shown_the_routers_last_known_config():
    def refused(refresh=False):
        device_keys.rejected(ROW)  # as a 401/403 does
        raise ValueError("refused")

    router = SimpleNamespace(get_full_config=refused)

    with Writer(ROW_SAME_ROUTER, record=COMMITTED):
        with pytest.raises(ValueError, match="refused"):
            saved_config.banner_trees(router, ROW, during_a_write="known")


def test_with_no_record_of_the_live_config_the_read_is_shown_against_an_unmoved_baseline():
    config_state.clear_managed_config(ROW)
    router = SimpleNamespace(get_version=lambda: "1.5", get_full_config=lambda refresh=False: COMMITTED)

    with Writer():
        live, baseline = saved_config.banner_trees(router, ROW, during_a_write="known")

    assert (live, baseline) == (COMMITTED, SAVED)
    assert snapshots() == (SAVED, None)


def test_what_only_the_boot_file_gave_stays_masked_in_what_is_shown_during_a_write():
    secret = {"vpn": {"ipsec": {"psk": {"peer": {"secret": "saved-and-then-changed"}}}}}
    running = {"vpn": {"ipsec": {"psk": {"peer": {"secret": "changed"}}}}}
    config_state.set_baseline(ROW, secret, running, [("vpn", "ipsec", "psk", "peer", "secret")])
    router = SimpleNamespace(get_version=lambda: "1.5", get_full_config=lambda refresh=False: running)

    with Writer():
        live, baseline = saved_config.banner_trees(router, ROW, during_a_write="known")

    assert live == running
    assert baseline["vpn"]["ipsec"]["psk"]["peer"]["secret"] == config_state.BOOT_ONLY_MASK
    assert config_state.get_saved_config(ROW) == secret  # Discard still has the real one


def test_a_router_seen_first_during_a_write_is_seeded_from_a_read_made_after_it(monkeypatch):
    config_state.clear_saved_config(ROW)
    monkeypatch.setattr(saved_config, "read_saved_config", lambda service, running: None)
    reads = []

    def read(refresh=False):
        reads.append(device_keys.write_lock(ROW)._is_owned())
        return HALF if len(reads) == 1 else COMMITTED

    router = SimpleNamespace(get_version=lambda: "1.5", get_full_config=read)
    out = {}
    page = threading.Thread(
        target=lambda: out.update(trees=saved_config.banner_trees(router, ROW, during_a_write="known")))

    with Writer() as writer:
        page.start()
        page.join(0.3)
        assert page.is_alive() and reads == [False]  # the half read seeds nothing; it waits for the write
        assert config_state.get_saved_config(ROW) is None
        writer.finish()
    page.join(10)

    assert reads == [False, True]
    assert out["trees"] == (COMMITTED, COMMITTED)


def test_seeding_reads_again_when_the_callers_own_read_met_a_write():
    config_state.clear_saved_config(ROW)
    mark = device_keys.read_mark(ROW)
    with Writer():
        pass
    reads = []
    router = SimpleNamespace(
        get_version=lambda: "1.5",
        get_full_config=lambda refresh=False: reads.append(device_keys.write_lock(ROW)._is_owned()) or COMMITTED,
        device=SimpleNamespace(show=lambda path=None: SimpleNamespace(status=400, error="no", result="")),
    )

    running, baseline = saved_config.seed_baseline(router, ROW, HALF, mark)

    assert reads == [True]  # read again, under the lock
    assert running == COMMITTED and baseline == COMMITTED
    assert snapshots() == (COMMITTED, COMMITTED)


def test_seeding_does_not_use_an_earlier_read_that_met_a_write_even_when_a_baseline_is_there():
    mark = device_keys.read_mark(ROW)
    with Writer(record=COMMITTED):
        pass
    router = SimpleNamespace(get_version=lambda: "1.5", get_full_config=lambda refresh=False: COMMITTED)

    running, baseline = saved_config.seed_baseline(router, ROW, HALF, mark)

    assert running == COMMITTED and baseline == SAVED
    assert snapshots() == (SAVED, COMMITTED)


# ---------------------------------------------------------------------------
# Who writes, who reads
# ---------------------------------------------------------------------------

def _service(monkeypatch, router_config, during_the_commit):
    service = VyOSService(VyOSDeviceConfig(hostname="r-rmw.lab", apikey="k", version="1.5", instance_id=ROW))
    monkeypatch.setattr("vyos_service.event_manager.emit", lambda *args: None)
    monkeypatch.setattr(service, "_refuse_during_commit_confirm", lambda: None)

    def configure(op_path=None):
        router_config["now"] = COMMITTED
        during_the_commit()
        return SimpleNamespace(status=200, error=None, result={"success": True, "data": "", "error": None})

    monkeypatch.setattr(service.device, "configure_multiple_op", configure)
    monkeypatch.setattr(service, "_read_router_config", lambda refresh=False: router_config["now"], raising=False)
    monkeypatch.setattr(service, "get_full_config", lambda refresh=False: router_config["now"])
    return service


def test_a_commit_is_a_write_from_before_the_router_is_asked_until_its_result_is_recorded(monkeypatch):
    router_config = {"now": SAVED}
    seen = {}
    before = device_keys.read_mark(ROW)

    def during_the_commit():
        def banner():
            mark = device_keys.read_mark(ROW)
            return device_keys.undisturbed(before), device_keys.undisturbed(mark)

        seen["during"] = in_another_thread(banner)

    service = _service(monkeypatch, router_config, during_the_commit)
    batch = SimpleNamespace(get_operations=lambda: [{"op": "set", "path": ["interfaces", "dummy", "dum1"]}], is_empty=lambda: False)

    assert service.execute_batch(batch).status == 200

    assert seen["during"] == (False, False)
    assert not device_keys.undisturbed(before)
    # Recorded before the write ended: a read begun now sees the commit as VyManager's.
    live, baseline = saved_config.banner_trees(service, ROW, during_a_write="raise")
    assert deep_diff(live, baseline)[0] == {"interfaces": {"dummy": {"dum1": {}}}}


@pytest.mark.parametrize("held_by", [saved_config.save_boot_config, config_router._discard_unsaved])
def test_save_and_discard_are_writes(monkeypatch, held_by):
    seen = []

    def banner():
        mark = device_keys.read_mark(ROW)
        return device_keys.undisturbed(mark)

    def during(*_args, **_kwargs):
        seen.append(in_another_thread(banner))
        return SimpleNamespace(status=200, error=None, result=None)

    config_state.set_managed_config(ROW, COMMITTED)
    service = SimpleNamespace(
        config_file_save=during, commit_operations=during,
        get_version=lambda: "1.5",
        get_full_config=lambda refresh=False: COMMITTED,
    )

    held_by(service, ROW)

    assert seen == [False]
    assert device_keys.undisturbed(device_keys.read_mark(ROW))


def test_the_poller_pushes_nothing_and_reads_through_no_other_row_while_a_write_runs(monkeypatch):
    asked = []
    emitted = []

    async def diff_for(instance_id, service):
        asked.append(instance_id)
        raise config_state.ReadMetWrite(instance_id)

    services = {ROW: object(), ROW_SAME_ROUTER: object()}
    monkeypatch.setattr(events, "_config_diff_for", diff_for)
    monkeypatch.setattr(events, "_session_device_registry", SimpleNamespace(get=services.__getitem__))
    monkeypatch.setattr(events, "cached_session_service", lambda iid: None)
    monkeypatch.setattr(events.event_manager, "hears", lambda iid, kind: True)
    monkeypatch.setattr(events.event_manager, "emit_change", lambda iid, kind, state, data: emitted.append((iid, kind)))

    asyncio.run(events._poll_banner_state_for_device([ROW, ROW_SAME_ROUTER], SimpleNamespace(db_pool=None)))

    assert asked == [ROW]
    assert emitted == []


def test_the_poller_does_not_show_what_was_last_known_and_a_page_that_asks_does(monkeypatch):
    seen = []

    def banner_trees(service, instance_id, *, during_a_write):
        seen.append(during_a_write)
        return SAVED, SAVED

    monkeypatch.setattr(saved_config, "banner_trees", banner_trees)
    request = SimpleNamespace(state=SimpleNamespace(instance={"id": ROW}))
    monkeypatch.setattr(events, "get_live_vyos_service", lambda _request: object())

    asyncio.run(events._config_diff_for(ROW, SimpleNamespace(get_version=lambda: "1.5")))
    asyncio.run(events._get_config_diff_state(request))

    assert seen == ["raise", "known"]


def test_the_diff_route_answers_with_what_was_last_known_while_a_write_runs(monkeypatch):
    async def allowed(*_args, **_kwargs):
        return None

    service = SimpleNamespace(get_version=lambda: "1.5", get_full_config=lambda refresh=False: HALF)
    monkeypatch.setattr(config_router, "require_read_permission", allowed)
    monkeypatch.setattr(config_router, "get_live_vyos_service", lambda _request: service)
    request = SimpleNamespace(state=SimpleNamespace(instance={"id": ROW}))

    with Writer(record=COMMITTED):
        during = asyncio.run(config_router.get_config_diff(request))
    service.get_full_config = lambda refresh=False: COMMITTED
    after = asyncio.run(config_router.get_config_diff(request))

    assert during.has_changes is False
    assert by_path(after.added) == {"interfaces": {"dummy": {"dum1": {}}}} and after.removed == [] and after.modified == []


PLAIN_LOCKS = {"write_lock", "_write_lock_of", "router_write_lock"}
RECONCILERS = {"reconcile_baseline", "shown_baseline"}


def _references(tree, wanted):
    """The nodes that name one of the ``wanted`` functions, on its own or as an attribute."""
    return [
        node for node in ast.walk(tree)
        if isinstance(node, (ast.Name, ast.Attribute)) and getattr(node, "attr", getattr(node, "id", None)) in wanted
    ]


def _users_of_a_plain_lock(tree):
    """The functions that name a plain lock, called or handed on; ``<module>`` for one named outside a function."""
    users, inside = set(), set()
    for function in ast.walk(tree):
        if isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)) and (found := _references(function, PLAIN_LOCKS)):
            users.add(function.name)
            inside |= {id(node) for node in found}
    if any(id(node) not in inside for node in _references(tree, PLAIN_LOCKS)):
        users.add("<module>")
    return users


def _unmarked_reconciles(tree):
    """Lines that reconcile without ``read`` or ``version``, or hand the function to something that is not given them."""
    marked = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            given = {
                kw.arg for kw in node.keywords if not (isinstance(kw.value, ast.Constant) and kw.value.value is None)
            }
            if {"read", "version"} <= given:
                marked |= {id(part) for part in (node.func, *node.args)}
    return sorted(node.lineno for node in _references(tree, RECONCILERS) if id(node) not in marked)


def test_the_plain_write_lock_is_taken_only_where_nothing_is_written_to_the_router():
    """Whatever changes a router's config holds ``writing``; the plain lock is for these readers."""
    only_read = {
        ("saved_config.py", "seed_baseline"), ("saved_config.py", "seed_shown_baseline"),
        ("routers/config/pending.py", "_remove_between_commits"),  # changes the stored candidate only
        ("device_keys.py", "write_lock"), ("device_keys.py", "writing"),
        # A service is retired between writes; retiring writes nothing.
        ("device_keys.py", "router_write_lock"), ("vyos_service.py", "retire"),
    }

    assert {(name, user) for name, tree in backend_trees() for user in _users_of_a_plain_lock(tree)} == only_read


@pytest.mark.parametrize("source, users", [
    ("def f():\n    with device_keys.write_lock(row):\n        pass", {"f"}),
    ("from device_keys import write_lock\ndef f():\n    write_lock(row).acquire()", {"f"}),
    ("from device_keys import write_lock as held\nasync def f():\n    with held(row):\n        pass", {"f"}),
    ("def f():\n    from device_keys import router_write_lock as held\n    held(key)", {"f"}),
    ("import device_keys as keys\ndef f():\n    keys.write_lock(row)", {"f"}),
    ("def f():\n    held = device_keys.write_lock\n    held(row)", {"f"}),
    ("held = device_keys.write_lock\ndef f():\n    held(row)", {"<module>"}),
    ("def f():\n    with device_keys.writing(row):\n        pass", set()),
    ("from device_keys import writing as held\ndef f():\n    held(row)", set()),
])
def test_the_scan_knows_who_takes_a_plain_lock(source, users):
    assert _users_of_a_plain_lock(parsed(source)) == users


def test_every_reconcile_outside_the_tests_says_when_its_config_was_read_and_of_which_version():
    """Without ``read`` a call is reconciled whatever was going on, without ``version`` a tag node is not known as one.

    Only a test may leave them out.
    """
    assert [f"{name}:{line}" for name, tree in backend_trees() for line in _unmarked_reconciles(tree)] == []


@pytest.mark.parametrize("source, lines", [
    ("reconcile_baseline(row, config)", [1]),
    ("config_state.shown_baseline(row, config, read=mark)", [1]),
    ("reconcile_baseline(row, config, read=None, version=version)", [1]),
    ("from config_state import reconcile_baseline as settle\nsettle(row, config)", [2]),
    ("run_in_threadpool(reconcile_baseline, row, config)", [1]),
    ("settle = config_state.reconcile_baseline", [1]),
    ("reconcile_baseline(row, config, read=mark, version=version)", []),
    ("run_in_threadpool(config_state.shown_baseline, row, config, read=mark, version=version)", []),
    ("from config_state import reconcile_baseline as settle\nsettle(row, config, read=mark, version=version)", []),
])
def test_the_scan_knows_a_reconcile_that_does_not_say(source, lines):
    assert _unmarked_reconciles(parsed(source)) == lines
