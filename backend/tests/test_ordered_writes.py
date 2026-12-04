"""Write-through of in-memory router state: order, detach, and the commit-confirm state on top of it."""

import asyncio
import logging
import threading

import pytest

import commit_confirm_state
import device_keys
from ordered_writes import OrderedWrites

ROW = "inst-1"
ROUTER = "r1.lab:443"


def test_ordered_writes_run_one_at_a_time_in_order_even_when_an_earlier_one_is_slow():
    async def main():
        writes = OrderedWrites("test state")
        writes.attach("pool", asyncio.get_running_loop())
        seen = []

        def make(name, delay):
            async def write(pool):
                seen.append(f"start {name} {pool}")
                await asyncio.sleep(delay)
                seen.append(f"end {name}")
            return write

        writes.schedule(make("a", 0.02))
        # A worker hands "b" over. The loop is held here until the worker is
        # done, so that handover is certainly still waiting when "c" is
        # scheduled on the loop, and "c" must still come after it.
        worker = threading.Thread(target=writes.schedule, args=(make("b", 0),))
        worker.start()
        worker.join()
        writes.schedule(make("c", 0))
        await writes.flush_and_detach()

        assert seen == ["start a pool", "end a", "start b pool", "end b", "start c pool", "end c"]

    asyncio.run(main())


def test_ordered_writes_do_nothing_when_not_attached_and_say_so(caplog):
    async def main():
        writes = OrderedWrites("test state")
        ran = []

        async def write(pool):
            ran.append(pool)

        with caplog.at_level(logging.WARNING):
            reason = writes.schedule(write)
            assert caplog.text == ""  # the caller may hold a lock: nothing is logged here
            writes.warn(reason)
        await writes.flush_and_detach()
        await asyncio.sleep(0.01)
        assert ran == []
        assert reason == "Test state not persisted: not attached to the database"
        assert reason in caplog.text

    asyncio.run(main())


def test_a_write_handed_over_before_a_detach_does_not_run_after_it(caplog):
    async def main():
        writes = OrderedWrites("test state")
        writes.attach("pool", asyncio.get_running_loop())
        ran = []

        async def write(pool):
            ran.append(pool)

        writes.schedule(write)  # waits for the loop
        writes.detach()
        with caplog.at_level(logging.WARNING):
            await asyncio.sleep(0.01)

        assert ran == []
        assert writes._last is None
        assert "Test state not persisted: no longer attached to the database" in caplog.text

    asyncio.run(main())


def test_a_write_handed_over_before_a_detach_does_not_run_after_the_same_pool_is_attached_again(caplog):
    async def main():
        writes = OrderedWrites("test state")
        loop = asyncio.get_running_loop()
        writes.attach("pool", loop)
        ran = []

        def make(name):
            async def write(pool):
                ran.append(name)
            return write

        writes.schedule(make("stale"))  # waits for the loop
        writes.detach()
        writes.attach("pool", loop)
        writes.schedule(make("fresh"))
        with caplog.at_level(logging.WARNING):
            await writes.flush_and_detach()

        assert ran == ["fresh"]
        assert "Test state not persisted: no longer attached to the database" in caplog.text

    asyncio.run(main())


def test_a_write_whose_pool_was_read_before_a_detach_does_not_run(caplog):
    async def main():
        writes = OrderedWrites("test state")
        writes.attach("pool", asyncio.get_running_loop())
        ran = []

        async def write(pool):
            ran.append(pool)

        # As a worker that read the attachment just before a detach and a
        # new attach of the same pool on the same loop.
        loop = asyncio.get_running_loop()
        stale = writes._attachment
        writes.detach()
        writes.attach("pool", loop)
        assert writes._attachment == stale and writes._attachment is not stale
        with caplog.at_level(logging.WARNING):
            writes._start(stale, write)
            await asyncio.sleep(0.01)

        assert ran == []
        assert "Test state not persisted: no longer attached to the database" in caplog.text

    asyncio.run(main())


def test_a_write_already_running_is_kept_until_it_is_done_after_a_detach():
    async def main():
        writes = OrderedWrites("test state")
        writes.attach("pool", asyncio.get_running_loop())
        release = asyncio.Event()
        done = []

        async def write(pool):
            await release.wait()
            done.append(pool)

        writes.schedule(write)
        await asyncio.sleep(0.01)  # running, waiting for the database
        writes.detach()

        assert len(writes._tasks) == 1  # still held: the loop keeps tasks only weakly
        release.set()
        await asyncio.sleep(0.01)
        assert done == ["pool"]
        assert writes._tasks == set()

    asyncio.run(main())


def test_ordered_writes_name_their_state_when_the_loop_is_closed(caplog):
    loop = asyncio.new_event_loop()
    loop.close()
    writes = OrderedWrites("test state")
    writes.attach("pool", loop)

    async def write(pool):
        raise AssertionError("must not run")

    with caplog.at_level(logging.WARNING):
        reason = writes.schedule(write)
        assert caplog.text == ""
        writes.warn(reason)

    assert reason == "Test state not persisted: the event loop is closed"
    assert reason in caplog.text


def test_a_queued_write_gives_no_reason_and_warn_says_nothing(caplog):
    async def main():
        writes = OrderedWrites("test state")
        writes.attach("pool", asyncio.get_running_loop())

        async def write(pool):
            return None

        with caplog.at_level(logging.WARNING):
            reason = writes.schedule(write)
            writes.warn(reason)
        await writes.flush_and_detach()
        assert reason is None
        assert caplog.text == ""

    asyncio.run(main())


# ---------------------------------------------------------------------------
# The commit-confirm state on top of it
# ---------------------------------------------------------------------------


class RecordingPool:
    """Stands in for asyncpg: keeps the commit_confirm_sessions rows by router."""

    def __init__(self):
        self.rows = {}
        self.statements = []

    def acquire(self):
        pool = self

        class Connection:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *_exc):
                return False

            async def execute(self, sql, *args):
                await asyncio.sleep(0)
                verb = sql.split()[0]
                if verb == "DELETE" and args:
                    pool.statements.append(("DELETE", args[0]))
                    if pool.rows.get(args[0]) == args[1]:
                        del pool.rows[args[0]]
                elif verb == "INSERT":
                    pool.statements.append(("INSERT", args[0]))
                    pool.rows[args[0]] = args[2]  # startedAt

            async def fetch(self, sql, *args):
                return []

        return Connection()


@pytest.fixture
def verified_row():
    device_keys.note(ROW, "r1.lab", 443, "org-1")
    device_keys.verified(ROW)
    return ROW


def test_a_clear_on_the_event_loop_does_not_overtake_the_save_a_worker_handed_over(verified_row):
    async def main():
        pool = RecordingPool()
        await commit_confirm_state.load_and_attach(pool)

        # The worker arms; the loop is held until it is done, so its save is
        # certainly still waiting for the loop when the clear is made here.
        worker = threading.Thread(target=commit_confirm_state.set_active, args=(verified_row, 2))
        worker.start()
        worker.join()
        commit_confirm_state.clear(verified_row)
        await commit_confirm_state.flush_and_detach_store()

        assert pool.statements[-2:] == [("INSERT", ROUTER), ("DELETE", ROUTER)]
        assert pool.rows == {}

    asyncio.run(main())


@pytest.mark.parametrize("act", ["set_active", "clear", "expire"])
def test_a_commit_confirm_write_is_queued_while_the_memory_lock_is_still_held(monkeypatch, verified_row, act):
    # Queued after the lock is released, a clear's delete could be queued
    # before the save of the session it clears, and the row would stay.
    session = commit_confirm_state.set_active(verified_row, 2)
    held = []
    monkeypatch.setattr(
        commit_confirm_state._store, "schedule", lambda _write: held.append(commit_confirm_state._lock.locked()),
    )

    if act == "set_active":
        commit_confirm_state.set_active(verified_row, 2)
    elif act == "clear":
        commit_confirm_state.clear(verified_row)
    else:
        session.expires_at = session.started_at
        assert commit_confirm_state.get_active(verified_row) is None

    assert held == [True]


@pytest.mark.parametrize("act", ["set_active", "clear", "expire"])
def test_a_commit_confirm_change_made_while_not_attached_says_so_after_the_lock_is_released(
    monkeypatch, caplog, verified_row, act,
):
    session = commit_confirm_state.set_active(verified_row, 2)
    held = []
    monkeypatch.setattr(
        commit_confirm_state._store, "warn",
        lambda reason: held.append((commit_confirm_state._lock.locked(), reason)),
    )

    if act == "set_active":
        commit_confirm_state.set_active(verified_row, 2)
    elif act == "clear":
        commit_confirm_state.clear(verified_row)
    else:
        session.expires_at = session.started_at
        assert commit_confirm_state.get_active(verified_row) is None

    assert held == [(False, "Commit-confirm state not persisted: not attached to the database")]


@pytest.mark.parametrize("attached", [True, False])
def test_clearing_a_router_with_nothing_pending_writes_nothing_and_warns_of_nothing(caplog, verified_row, attached):
    # confirm_commit clears after the router's 200 even when the session ran out meanwhile.
    async def main():
        pool = RecordingPool()
        if attached:
            await commit_confirm_state.load_and_attach(pool)
        with caplog.at_level(logging.WARNING):
            commit_confirm_state.clear(verified_row)
            await commit_confirm_state.flush_and_detach_store()
        return pool.statements

    statements = asyncio.run(main())

    assert statements == []
    assert caplog.text == ""


def test_a_failed_commit_confirm_write_is_logged_by_name(caplog, verified_row):
    class Broken(RecordingPool):
        def acquire(self):
            raise RuntimeError("database said no")

    async def main():
        commit_confirm_state._store.attach(Broken(), asyncio.get_running_loop())
        commit_confirm_state.set_active(verified_row, 2)
        with caplog.at_level(logging.ERROR):
            await commit_confirm_state.flush_and_detach_store()

    asyncio.run(main())
    assert "Could not persist commit-confirm state: database said no" in caplog.text
