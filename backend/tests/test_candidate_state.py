"""The in-memory candidate of each router and its write-through."""

import asyncio
import dataclasses
import logging
import os
import threading
import time

import pytest

import candidate_state
import commit_confirm_state
import device_keys
from config_candidate import store
from config_candidate.store import Author, StagedOperation

KEY_A = "11" * 32
HOST = "r1.lab"
ROUTER = "r1.lab:443"


def operation(value="a"):
    return StagedOperation(
        op="set",
        path=("interfaces", "dummy", "dum0", "description", value),
        observed={"node": ["interfaces", "dummy", "dum0", "description"], "objects": [], "value": None},
    )


OPS = (operation(),)

requires_db = pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="staged_changes SQL needs DATABASE_URL")


@pytest.fixture(autouse=True)
def _master_key(monkeypatch):
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", KEY_A)


def verified_row(instance_id, host=HOST, org="org-1"):
    device_keys.note(instance_id, host, 443, org)
    device_keys.verified(instance_id)
    return instance_id


def as_actor(user_id="u-alice", name="Alice", org="org-1"):
    commit_confirm_state.current_actor.set(commit_confirm_state.Actor(user_id=user_id, name=name, org_id=org))


@pytest.fixture(autouse=True)
def _no_actor():
    token = commit_confirm_state.current_actor.set(None)
    yield
    commit_confirm_state.current_actor.reset(token)


class StoreThread:
    """An event loop on its own thread with a recording pool attached, as the app has while it runs."""

    def __init__(self):
        self.pool = RecordingPool()
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.thread.start()
        self.attach()

    def run(self, coroutine):
        return asyncio.run_coroutine_threadsafe(coroutine, self.loop).result(5)

    def attach(self, pool=None):
        self.pool = pool or self.pool
        return self.run(candidate_state.load_and_attach(self.pool))

    def close(self):
        self.run(candidate_state.flush_and_detach_store())
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(5)
        self.loop.close()


@pytest.fixture
def stored():
    """Staging waits for its row, so a test that stages needs a store to write to."""
    thread = StoreThread()
    yield thread
    thread.close()


async def stage(*args):
    """Stage from a worker thread, as a page save does, while this loop runs the write."""
    return await asyncio.to_thread(candidate_state.stage, *args)


# ---------------------------------------------------------------------------
# In memory
# ---------------------------------------------------------------------------


def test_a_staged_change_is_pending_for_every_verified_row_on_the_router(stored):
    row, sibling = verified_row("inst-1"), verified_row("inst-2", org="org-2")
    elsewhere = verified_row("inst-3", host="r2.lab")
    as_actor()

    change = candidate_state.stage(row, OPS, "rolling", "interfaces")

    assert candidate_state.pending(row) == (change,)
    assert candidate_state.pending(sibling) == (change,)
    assert candidate_state.pending(elsewhere) == ()
    assert (change.device_key, change.seq, change.train, change.feature) == (ROUTER, 1, "rolling", "interfaces")
    assert (change.instance_id, change.operations) == (row, OPS)
    assert change.author == Author("u-alice", "Alice", "org-1")


def test_a_change_staged_with_no_actor_has_no_author(stored):
    row = verified_row("inst-1")

    assert candidate_state.stage(row, OPS, "rolling", "interfaces").author == Author(None, None, None)


def test_changes_keep_the_order_they_were_staged_in_per_router(stored):
    row, sibling, elsewhere = verified_row("inst-1"), verified_row("inst-2"), verified_row("inst-3", host="r2.lab")

    first = candidate_state.stage(row, OPS, "rolling", "interfaces")
    other = candidate_state.stage(elsewhere, OPS, "rolling", "interfaces")
    second = candidate_state.stage(sibling, (operation("b"),), "rolling", "firewall")

    assert candidate_state.pending(row) == (first, second)
    assert (first.seq, second.seq, other.seq) == (1, 2, 1)
    assert candidate_state.pending(elsewhere) == (other,)


def test_an_unverified_row_sees_nothing_and_cannot_stage(stored):
    row = verified_row("inst-1")
    candidate_state.stage(row, OPS, "rolling", "interfaces")
    device_keys.note("inst-9", HOST, 443, "org-9")  # names the router, never reached it

    assert candidate_state.pending("inst-9") == ()
    assert candidate_state.router_of("inst-9") is None  # so it has no candidate to remove from
    with pytest.raises(candidate_state.CannotStage, match="has not reached its router"):
        candidate_state.stage("inst-9", OPS, "rolling", "interfaces")
    with pytest.raises(candidate_state.CannotStage):
        candidate_state.stage("never-noted", OPS, "rolling", "interfaces")
    assert len(candidate_state.pending(row)) == 1


def test_a_row_the_router_refused_stops_seeing_the_candidate(stored):
    row, sibling = verified_row("inst-1"), verified_row("inst-2")
    change = candidate_state.stage(row, OPS, "rolling", "interfaces")

    device_keys.rejected(sibling)

    assert candidate_state.pending(sibling) == ()
    assert candidate_state.pending(row) == (change,)


def test_remove_takes_out_only_the_named_changes_of_that_router(stored):
    row, elsewhere = verified_row("inst-1"), verified_row("inst-3", host="r2.lab")
    first = candidate_state.stage(row, OPS, "rolling", "interfaces")
    second = candidate_state.stage(row, OPS, "rolling", "interfaces")
    other = candidate_state.stage(elsewhere, OPS, "rolling", "interfaces")

    assert candidate_state.remove_on(ROUTER, [first.id, other.id, "no-such-id"]) == [first.id]
    assert candidate_state.pending(row) == (second,)
    assert candidate_state.pending(elsewhere) == (other,)
    assert candidate_state.remove_on(ROUTER, [first.id]) == []
    assert candidate_state.remove_on(ROUTER, []) == []


def test_emptying_one_router_leaves_the_others_and_a_later_change_goes_above_the_old_ones(stored):
    row, elsewhere = verified_row("inst-1"), verified_row("inst-3", host="r2.lab")
    first = candidate_state.stage(row, OPS, "rolling", "interfaces")
    second = candidate_state.stage(row, OPS, "rolling", "interfaces")
    other = candidate_state.stage(elsewhere, OPS, "rolling", "interfaces")

    assert candidate_state.remove_on(ROUTER, [first.id, second.id]) == [first.id, second.id]
    assert candidate_state.pending(row) == ()
    assert candidate_state.pending(elsewhere) == (other,)
    assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 3


@pytest.mark.parametrize("key", [None, "abc", "zz" * 32])
def test_nothing_is_staged_without_a_usable_master_key(monkeypatch, key, stored):
    row = verified_row("inst-1")
    if key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", key)

    with pytest.raises(candidate_state.CannotStage) as refused:
        candidate_state.stage(row, OPS, "rolling", "interfaces")
    # The same text whatever is wrong with the key, and nothing of its value.
    assert str(refused.value) == "SSH_ENCRYPTION_KEY is missing or malformed, so the change cannot be stored encrypted."

    monkeypatch.setenv("SSH_ENCRYPTION_KEY", KEY_A)
    assert candidate_state.pending(row) == ()
    # The refused attempt took no place in the order.
    assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 1


def test_a_save_with_no_operations_is_not_staged():
    row = verified_row("inst-1")

    with pytest.raises(candidate_state.CannotStage, match="nothing to stage"):
        candidate_state.stage(row, (), "rolling", "interfaces")
    assert candidate_state.pending(row) == ()


def test_staging_from_many_threads_gives_each_change_its_own_place(stored):
    row = verified_row("inst-1")
    threads = [
        threading.Thread(target=candidate_state.stage, args=(row, (operation(str(n)),), "rolling", "interfaces"))
        for n in range(40)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    changes = candidate_state.pending(row)
    assert [change.seq for change in changes] == list(range(1, 41))
    assert len({change.id for change in changes}) == 40


def test_reset_forgets_everything(stored):
    row = verified_row("inst-1")
    candidate_state.stage(row, OPS, "rolling", "interfaces")

    candidate_state.reset()

    assert candidate_state.pending(row) == ()
    stored.attach()
    assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 1


def test_reset_lifts_a_failed_load():
    async def main():
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(RecordingPool(fetch_error=OSError("down")))
        assert candidate_state.load_error() is not None

        candidate_state.reset()

        assert candidate_state.load_error() is None
        await candidate_state.load_and_attach(RecordingPool())
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == 1
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_the_store_is_attached_while_the_memory_lock_is_held(monkeypatch):
    # Attached after the lock is released, a change made in between would miss its write.
    held = []
    monkeypatch.setattr(candidate_state._writes, "attach", lambda *_args: held.append(candidate_state._lock.locked()))

    asyncio.run(candidate_state.load_and_attach(RecordingPool()))

    assert held == [True]


def test_reset_stops_writing_through():
    async def main():
        pool = RecordingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")

        candidate_state.reset()
        with pytest.raises(candidate_state.CannotStage):
            await stage(row, OPS, "rolling", "interfaces")
        await asyncio.sleep(0.01)

        assert pool.statements == []
        assert candidate_state.pending(row) == ()

    asyncio.run(main())


@pytest.mark.parametrize("act", ["stage", "remove"])
def test_a_write_is_queued_while_the_memory_lock_is_still_held(monkeypatch, act, stored):
    # Queued after the lock is released, a remove's delete could be queued
    # before the insert of the change it removes, and the row would come back.
    row = verified_row("inst-1")
    change = candidate_state.stage(row, OPS, "rolling", "interfaces")
    held, said = [], []
    monkeypatch.setattr(
        candidate_state._writes, "schedule",
        lambda _write: held.append(candidate_state._lock.locked()) or "not queued",
    )
    # And what schedule answered is said only after the lock is released.
    monkeypatch.setattr(
        candidate_state._writes, "warn", lambda reason: said.append((candidate_state._lock.locked(), reason)),
    )

    if act == "stage":
        with pytest.raises(candidate_state.CannotStage):
            candidate_state.stage(row, OPS, "rolling", "interfaces")
        assert candidate_state.pending(row) == (change,)  # a change that was not queued is nobody's
    else:
        candidate_state.remove_on(ROUTER, [change.id])

    assert held == [True]
    assert said == [(False, "not queued")]


# ---------------------------------------------------------------------------
# Write-through, against a recording pool
# ---------------------------------------------------------------------------


class RecordingPool:
    """Stands in for asyncpg: records each statement, can fail or stall one."""

    def __init__(self, rows=(), fail_on=None, fetch_error=None):
        self.statements = []
        self.deleted_on = []  # the router key each DELETE named
        self.rows = list(rows)
        self.fail_on = fail_on
        self.fetch_error = fetch_error

    def acquire(self):
        pool = self

        class Connection:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *_exc):
                return False

            async def execute(self, sql, *args):
                await asyncio.sleep(0)
                if pool.fail_on and pool.fail_on in sql:
                    pool.fail_on = None
                    raise RuntimeError("database said no")
                pool.statements.append((sql.split()[0], args[0]))

            async def fetch(self, sql, *args):
                await asyncio.sleep(0)
                if pool.fetch_error is not None:
                    raise pool.fetch_error
                if sql.startswith("DELETE"):
                    pool.statements.append(("DELETE", tuple(args[1])))
                    pool.deleted_on.append(args[0])
                    return [{"id": change_id} for change_id in args[1]]
                return pool.rows

        return Connection()


def test_changes_are_written_through_in_the_order_they_were_made():
    async def main():
        pool = RecordingPool()
        assert await candidate_state.load_and_attach(pool) == 0
        row = verified_row("inst-1")

        # From worker threads, as a page save runs.
        first = await stage(row, OPS, "rolling", "interfaces")
        second = await stage(row, OPS, "rolling", "interfaces")
        await asyncio.to_thread(candidate_state.remove_on, ROUTER, [first.id])
        third = await stage(row, OPS, "rolling", "interfaces")
        # A remove does not wait, so it may run on the loop itself.
        assert candidate_state.remove_on(ROUTER, [second.id, third.id]) == [second.id, third.id]
        await candidate_state.flush_and_detach_store()

        assert pool.statements == [
            ("INSERT", first.id),
            ("INSERT", second.id),
            ("DELETE", (first.id,)),
            ("INSERT", third.id),
            ("DELETE", (second.id, third.id)),
        ]

    asyncio.run(main())


def test_a_change_whose_write_fails_is_refused_and_is_in_nobodys_candidate(caplog, monkeypatch):
    # Refused as soon as the write fails, not when the wait runs out.
    monkeypatch.setattr(candidate_state, "STORE_TIMEOUT_SECONDS", 30)

    async def main():
        pool = RecordingPool(fail_on="INSERT")
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")

        started = time.monotonic()
        with pytest.raises(candidate_state.CannotStage) as refused:
            await stage(row, OPS, "rolling", "interfaces")
        assert time.monotonic() - started < 5
        kept = await stage(row, OPS, "rolling", "interfaces")
        await candidate_state.flush_and_detach_store()

        assert str(refused.value) == candidate_state.NOT_STORED
        assert "database said no" not in str(refused.value)
        assert candidate_state.pending(row) == (kept,)
        # The refused change kept its place, and its delete went behind its insert.
        assert kept.seq == 2
        (deleted, lost_ids), inserted = pool.statements
        assert (deleted, len(lost_ids), inserted) == ("DELETE", 1, ("INSERT", kept.id))
        assert lost_ids[0] != kept.id
        assert pool.deleted_on == [ROUTER]

    with caplog.at_level(logging.ERROR):
        asyncio.run(main())
    assert "Could not persist staged changes: database said no" in caplog.text


def test_a_change_whose_write_does_not_finish_in_time_is_refused_and_deleted_when_it_lands(monkeypatch):
    monkeypatch.setattr(candidate_state, "STORE_TIMEOUT_SECONDS", 0.05)

    async def main():
        pool = RecordingPool()
        release = asyncio.Event()
        execute = pool.acquire

        class Stalled:
            async def __aenter__(self):
                await release.wait()
                return await execute().__aenter__()

            async def __aexit__(self, *_exc):
                return False

        await candidate_state.load_and_attach(pool)
        pool.acquire = Stalled
        row = verified_row("inst-1")

        with pytest.raises(candidate_state.CannotStage, match="could not be stored"):
            await stage(row, OPS, "rolling", "interfaces")
        assert candidate_state.pending(row) == ()

        pool.acquire = execute
        release.set()
        await candidate_state.flush_and_detach_store()
        (inserted, late_id), (deleted, deleted_ids) = pool.statements
        assert (inserted, deleted, deleted_ids) == ("INSERT", "DELETE", (late_id,))
        assert pool.deleted_on == [ROUTER]

    asyncio.run(main())


def test_a_change_whose_write_is_cancelled_is_refused_at_once_and_its_delete_is_queued(monkeypatch):
    monkeypatch.setattr(candidate_state, "STORE_TIMEOUT_SECONDS", 30)

    async def main():
        pool = RecordingPool()
        await candidate_state.load_and_attach(pool)
        execute = pool.acquire

        def cancelled():
            pool.acquire = execute
            raise asyncio.CancelledError()

        pool.acquire = cancelled
        row = verified_row("inst-1")

        started = time.monotonic()
        with pytest.raises(candidate_state.CannotStage, match="could not be stored"):
            await stage(row, OPS, "rolling", "interfaces")

        assert time.monotonic() - started < 5
        assert candidate_state.pending(row) == ()
        await candidate_state.flush_and_detach_store()
        assert [kind for kind, _ids in pool.statements] == ["DELETE"]
        assert pool.deleted_on == [ROUTER]

    asyncio.run(main())


def test_the_delete_behind_a_refused_change_is_queued_under_the_lock_and_said_outside_it(monkeypatch):
    monkeypatch.setattr(candidate_state, "STORE_TIMEOUT_SECONDS", 30)

    async def main():
        await candidate_state.load_and_attach(RecordingPool(fail_on="INSERT"))
        row = verified_row("inst-1")
        schedule = candidate_state._writes.schedule
        held, said = [], []

        def watched(write):
            held.append(candidate_state._lock.locked())
            # The insert is queued for real; the delete behind it is refused, to hear what is said.
            return schedule(write) if len(held) == 1 else "delete not queued"

        monkeypatch.setattr(candidate_state._writes, "schedule", watched)
        monkeypatch.setattr(
            candidate_state._writes, "warn", lambda reason: said.append((candidate_state._lock.locked(), reason)),
        )

        with pytest.raises(candidate_state.CannotStage):
            await stage(row, OPS, "rolling", "interfaces")

        assert held == [True, True]
        assert said == [(False, None), (False, "delete not queued")]
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_a_change_made_while_not_attached_is_refused_and_says_so(caplog):
    async def main():
        pool = RecordingPool()
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(pool)
        await candidate_state.flush_and_detach_store()
        with caplog.at_level(logging.WARNING):
            with pytest.raises(candidate_state.CannotStage, match="could not be stored"):
                await stage(row, OPS, "rolling", "interfaces")
        await asyncio.sleep(0.01)

        assert pool.statements == []
        assert candidate_state.pending(row) == ()
        assert "Staged changes not persisted: not attached to the database" in caplog.text

    asyncio.run(main())


def test_staging_on_the_event_loop_is_an_error_not_a_deadlock():
    async def main():
        await candidate_state.load_and_attach(RecordingPool())
        row = verified_row("inst-1")

        with pytest.raises(RuntimeError, match="cannot run on the event loop"):
            candidate_state.stage(row, OPS, "rolling", "interfaces")
        assert candidate_state.pending(row) == ()
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == 1
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_a_change_is_in_the_candidate_only_once_its_row_is_written():
    async def main():
        pool = RecordingPool()
        seen = []
        execute = pool.acquire

        def acquire():
            seen.append(candidate_state.pending("inst-1"))
            return execute()

        await candidate_state.load_and_attach(pool)
        pool.acquire = acquire
        row = verified_row("inst-1")

        change = await stage(row, OPS, "rolling", "interfaces")

        assert seen == [()]
        assert candidate_state.pending(row) == (change,)
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


class StallingPool(RecordingPool):
    """A recording pool whose next connection waits until the test lets it through."""

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.gate = None  # an asyncio.Event while stalling

    def acquire(self):
        connection, gate = super().acquire(), self.gate

        class Gated:
            async def __aenter__(self):
                if gate is not None:
                    await gate.wait()
                return await connection.__aenter__()

            async def __aexit__(self, *exc):
                return await connection.__aexit__(*exc)

        return Gated()


async def until(condition):
    for _ in range(500):
        if condition():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("never happened")


def test_a_load_waits_for_a_save_in_flight_and_then_holds_its_row_once(monkeypatch):
    sealed = []
    seal = store.seal_change
    monkeypatch.setattr(candidate_state.store, "seal_change", lambda **kw: sealed.append(seal(**kw)) or sealed[-1])

    async def main():
        pool = StallingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        pool.gate = asyncio.Event()
        save = asyncio.create_task(stage(row, OPS, "rolling", "interfaces"))
        await until(lambda: candidate_state._saves_waiting == 1)

        load = asyncio.create_task(candidate_state.load_and_attach(pool))
        await asyncio.sleep(0.1)
        assert not load.done() and pool.statements == []
        # While it waits no other save starts, or a steady stream of saves would keep it waiting for ever.
        with pytest.raises(candidate_state.CannotStage) as refused:
            await stage(verified_row("inst-3", host="r2.lab"), OPS, "rolling", "interfaces")
        assert str(refused.value) == candidate_state.RELOADING

        gate, pool.gate = pool.gate, None
        gate.set()
        change = await save
        # What the table holds now is the row that save wrote.
        pool.rows = [row_of(sealed[0])]
        assert await load == 1

        assert pool.statements == [("INSERT", change.id)]
        assert candidate_state.pending(row) == (change,)
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == change.seq + 1
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


class SlowForWorkers:
    """The memory lock, taken slowly by any thread but the loop's: widens every gap in a save's last steps."""

    def __init__(self, lock):
        self.lock, self.loop_thread = lock, threading.current_thread()

    def __enter__(self):
        if threading.current_thread() is not self.loop_thread:
            time.sleep(0.15)
        return self.lock.__enter__()

    def __exit__(self, *exc):
        return self.lock.__exit__(*exc)


def test_a_saved_change_is_in_memory_before_a_waiting_load_goes_on(monkeypatch):
    # Added after the load read its row from the table, it would be listed twice.
    sealed = []
    seal = store.seal_change
    monkeypatch.setattr(candidate_state.store, "seal_change", lambda **kw: sealed.append(seal(**kw)) or sealed[-1])

    async def main():
        pool = StallingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        pool.gate = asyncio.Event()
        save = asyncio.create_task(stage(row, OPS, "rolling", "interfaces"))
        await until(lambda: candidate_state._saves_waiting == 1)
        load = asyncio.create_task(candidate_state.load_and_attach(pool))
        await until(lambda: candidate_state._reloading)

        pool.rows = [row_of(sealed[0])]
        monkeypatch.setattr(candidate_state, "_lock", SlowForWorkers(candidate_state._lock))
        gate, pool.gate = pool.gate, None
        gate.set()
        change = await save
        assert await load == 1
        await asyncio.sleep(0.4)  # anything the save still does after its answer

        assert candidate_state.pending(row) == (change,)
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


@pytest.mark.parametrize("what", ["load", "flush"])
def test_a_cancelled_load_or_flush_does_not_leave_saves_refused(what):
    async def main():
        pool = StallingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        pool.gate = asyncio.Event()
        save = asyncio.create_task(stage(row, OPS, "rolling", "interfaces"))
        await until(lambda: candidate_state._saves_waiting == 1)
        waiting = asyncio.create_task(
            candidate_state.load_and_attach(pool) if what == "load" else candidate_state.flush_and_detach_store()
        )
        await until(lambda: candidate_state._reloading)

        waiting.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiting

        assert candidate_state._reloading is False
        gate, pool.gate = pool.gate, None
        gate.set()
        first = await save
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == first.seq + 1
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_a_refused_save_gets_its_delete_queued_before_a_waiting_load_detaches(monkeypatch):
    monkeypatch.setattr(candidate_state, "STORE_TIMEOUT_SECONDS", 0.2)

    async def main():
        pool = StallingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        pool.gate = asyncio.Event()
        # The delete is queued slowly: the load must still be waiting when it is.
        queue_delete = candidate_state._queue_delete
        monkeypatch.setattr(
            candidate_state, "_queue_delete", lambda *args: time.sleep(0.2) or queue_delete(*args),
        )
        save = asyncio.create_task(stage(row, OPS, "rolling", "interfaces"))
        await until(lambda: candidate_state._saves_waiting == 1)
        load = asyncio.create_task(candidate_state.load_and_attach(pool))

        with pytest.raises(candidate_state.CannotStage, match="could not be stored"):
            await save
        gate, pool.gate = pool.gate, None
        gate.set()
        assert await load == 0

        # The late insert landed and the delete behind it ran, both before the load read the table.
        (inserted, late_id), (deleted, deleted_ids) = pool.statements
        assert (inserted, deleted, deleted_ids, pool.deleted_on) == ("INSERT", "DELETE", (late_id,), [ROUTER])
        assert candidate_state.pending(row) == ()
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == 1  # the table is empty again
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_a_save_that_starts_during_a_load_is_refused_and_works_after_it():
    async def main():
        pool = StallingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        pool.gate = asyncio.Event()
        load = asyncio.create_task(candidate_state.load_and_attach(pool))
        await until(lambda: candidate_state._reloading)

        with pytest.raises(candidate_state.CannotStage) as refused:
            await stage(row, OPS, "rolling", "interfaces")
        assert str(refused.value) == candidate_state.RELOADING
        assert candidate_state._saves_waiting == 0

        gate, pool.gate = pool.gate, None
        gate.set()
        await load
        assert candidate_state._reloading is False
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == 1
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_the_shutdown_flush_waits_for_a_save_in_flight():
    async def main():
        pool = StallingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        pool.gate = asyncio.Event()
        save = asyncio.create_task(stage(row, OPS, "rolling", "interfaces"))
        await until(lambda: candidate_state._saves_waiting == 1)

        flush = asyncio.create_task(candidate_state.flush_and_detach_store())
        await asyncio.sleep(0.1)
        assert not flush.done()

        gate, pool.gate = pool.gate, None
        gate.set()
        change = await save
        await flush

        assert pool.statements == [("INSERT", change.id)]
        assert (candidate_state._reloading, candidate_state._saves_waiting) == (False, 0)
        assert candidate_state._writes._attachment is None

    asyncio.run(main())


def test_a_save_refused_during_the_shutdown_flush_still_gets_its_delete_queued(monkeypatch):
    monkeypatch.setattr(candidate_state, "STORE_TIMEOUT_SECONDS", 0.2)

    async def main():
        pool = StallingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        pool.gate = asyncio.Event()
        save = asyncio.create_task(stage(row, OPS, "rolling", "interfaces"))
        await until(lambda: candidate_state._saves_waiting == 1)
        flush = asyncio.create_task(candidate_state.flush_and_detach_store())

        with pytest.raises(candidate_state.CannotStage, match="could not be stored"):
            await save
        gate, pool.gate = pool.gate, None
        gate.set()
        await flush

        (inserted, late_id), (deleted, deleted_ids) = pool.statements
        assert (inserted, deleted, deleted_ids) == ("INSERT", "DELETE", (late_id,))

    asyncio.run(main())


@pytest.mark.parametrize("outcome", ["stored", "refused", "not queued"])
def test_no_save_is_counted_as_waiting_once_it_has_its_answer(outcome):
    async def main():
        pool = RecordingPool(fail_on="INSERT" if outcome == "refused" else None)
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        if outcome == "not queued":
            await candidate_state.flush_and_detach_store()

        if outcome == "stored":
            await stage(row, OPS, "rolling", "interfaces")
        else:
            with pytest.raises(candidate_state.CannotStage):
                await stage(row, OPS, "rolling", "interfaces")

        assert candidate_state._saves_waiting == 0
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_loading_again_finishes_the_queued_writes_and_takes_what_the_table_holds():
    first, first_row = sealed_row(ROUTER, 1)

    async def main():
        pool = RecordingPool()
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(pool)
        staged = await stage(row, OPS, "rolling", "interfaces")

        pool.rows = [first_row]
        assert await candidate_state.load_and_attach(pool) == 1

        # The insert queued before the second load ran before it read the table.
        assert pool.statements == [("INSERT", staged.id)]
        assert candidate_state.pending(row) == (first,)
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == 2
        await candidate_state.flush_and_detach_store()
        assert len(pool.statements) == 2

    asyncio.run(main())


def row_of(sealed):
    """The staged_changes row a sealed change is written as."""
    change = sealed.change
    return {
        "id": change.id, "seq": change.seq, "deviceKey": change.device_key, "instanceId": change.instance_id,
        "authorId": change.author.user_id, "authorName": change.author.name, "authorOrgId": change.author.org_id,
        "feature": change.feature, "train": change.train, "payload": sealed.payload, "nonce": sealed.nonce,
        "createdAt": change.created_at.replace(tzinfo=None),
    }


def sealed_row(router, seq, value="a", author=Author("u-alice", "Alice", "org-1")):
    """A staged_changes row as the table returns it."""
    sealed = store.seal_change(
        device_key=router, seq=seq, train="rolling", operations=(operation(value),), author=author, feature="interfaces"
    )
    change = sealed.change
    return change, {
        "id": change.id, "seq": seq, "deviceKey": router, "instanceId": None,
        "authorId": author.user_id, "authorName": author.name, "authorOrgId": author.org_id,
        "feature": "interfaces", "train": "rolling", "payload": sealed.payload, "nonce": sealed.nonce,
        "createdAt": change.created_at.replace(tzinfo=None),
    }


def test_stored_candidates_are_loaded_and_new_changes_go_above_them():
    first, first_row = sealed_row(ROUTER, 3)
    second, second_row = sealed_row(ROUTER, 7, "b")
    other, other_row = sealed_row("r2.lab:443", 1)

    async def main():
        # Not in seq order: the loader does not rely on the order it is given.
        pool = RecordingPool(rows=[second_row, other_row, first_row])
        row, elsewhere = verified_row("inst-1"), verified_row("inst-3", host="r2.lab")
        await candidate_state.load_and_attach(RecordingPool())
        await stage(row, OPS, "rolling", "interfaces")  # in memory before the load: replaced by it

        assert await candidate_state.load_and_attach(pool) == 3
        assert candidate_state.load_error() is None

        assert candidate_state.pending(row) == (first, second)
        assert candidate_state.pending(elsewhere) == (other,)
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == 8
        assert (await stage(elsewhere, OPS, "rolling", "interfaces")).seq == 2
        await candidate_state.flush_and_detach_store()

    asyncio.run(main())


def test_a_stored_change_that_does_not_open_is_still_pending_and_removable(monkeypatch):
    change, row_data = sealed_row(ROUTER, 1)
    row_data["authorName"] = "Mallory"  # relabelled in the database

    async def main():
        pool = RecordingPool(rows=[row_data])
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(pool)

        pending = candidate_state.pending(row)
        assert [(item.id, item.operations) for item in pending] == [(change.id, None)]
        assert candidate_state.remove_on(ROUTER, [change.id]) == [change.id]
        await candidate_state.flush_and_detach_store()
        assert pool.statements == [("DELETE", (change.id,))]

    asyncio.run(main())


@pytest.mark.parametrize(
    "error,reason",
    [(ValueError("SSH_ENCRYPTION_KEY environment variable is required"), "SSH_ENCRYPTION_KEY"), (OSError("down"), "database")],
)
def test_when_the_stored_candidates_cannot_be_loaded_staging_is_refused(error, reason, caplog):
    async def main():
        pool = RecordingPool(fetch_error=error)
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(RecordingPool())
        await stage(row, OPS, "rolling", "interfaces")  # in memory from before

        assert await candidate_state.load_and_attach(pool) == 0

        assert reason in (candidate_state.load_error() or "")
        with pytest.raises(candidate_state.CannotStage, match=reason):
            await stage(row, OPS, "rolling", "interfaces")
        # Reads show nothing, and nothing is written through.
        assert candidate_state.pending(row) == ()
        assert candidate_state._writes._attachment is None

        # A later load that works lifts the refusal.
        pool.fetch_error = None
        assert await candidate_state.load_and_attach(pool) == 0
        assert candidate_state.load_error() is None
        assert (await stage(row, OPS, "rolling", "interfaces")).seq == 1
        await candidate_state.flush_and_detach_store()

    with caplog.at_level(logging.ERROR):
        asyncio.run(main())
    assert "Could not load staged changes" in caplog.text


# ---------------------------------------------------------------------------
# Cutting down changes a later save replaces (#1859)
# ---------------------------------------------------------------------------


def test_a_new_save_cuts_down_and_removes_what_it_replaces_once_its_row_is_written():
    async def main():
        pool = RecordingPool()
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")
        as_actor()
        both = await stage(row, (operation("a"), operation("b")), "rolling", "interfaces")
        whole = await stage(row, (operation("c"),), "rolling", "interfaces")
        told = []
        real_tell = candidate_state._tell
        candidate_state._tell = told.append
        try:
            new = await stage(row, (operation("d"),), "rolling", "interfaces", [(both, (operation("b"),)), (whole, ())])
        finally:
            candidate_state._tell = real_tell
        await candidate_state.flush_and_detach_store()

        (cut, last) = candidate_state.pending(row)
        assert last is new
        assert (cut.id, cut.seq, cut.created_at, cut.author, cut.feature) == (both.id, both.seq, both.created_at, both.author, both.feature)
        assert cut.operations == (operation("b"),)
        assert told == [ROUTER]  # once, for the whole save
        assert pool.statements[2:] == [("INSERT", new.id), ("UPDATE", both.id), ("DELETE", (whole.id,))]

    asyncio.run(main())


def test_a_save_that_only_replaces_stages_nothing_new_and_says_the_candidate_changed(stored, monkeypatch):
    row = verified_row("inst-1")
    as_actor()
    first = candidate_state.stage(row, OPS, "rolling", "interfaces")
    told = []
    monkeypatch.setattr(candidate_state, "_tell", told.append)

    assert candidate_state.stage(row, (), "rolling", "interfaces", [(first, ())]) is None

    assert candidate_state.pending(row) == ()
    assert told == [ROUTER]
    # Its place in the order was not used.
    assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 2


def test_a_change_that_is_no_longer_the_one_read_is_left_as_it_is(stored, monkeypatch):
    row = verified_row("inst-1")
    as_actor()
    first = candidate_state.stage(row, (operation("a"), operation("b")), "rolling", "interfaces")
    gone = candidate_state.stage(row, OPS, "rolling", "interfaces")
    candidate_state.remove_on(ROUTER, [gone.id])
    key = device_keys.key_for(row)
    reloaded = dataclasses.replace(first)  # equal, but another object: the candidate was loaded again
    candidate_state._candidates[key] = [reloaded]
    told = []
    monkeypatch.setattr(candidate_state, "_tell", told.append)

    assert candidate_state.stage(row, (), "rolling", "interfaces", [(first, (operation("b"),)), (gone, ())]) is None

    assert candidate_state.pending(row) == (reloaded,) and candidate_state.pending(row)[0] is reloaded
    assert told == []  # nothing changed


def test_nothing_is_cut_down_when_the_new_change_is_refused():
    async def main():
        pool = RecordingPool()
        row = verified_row("inst-1")
        as_actor()
        await candidate_state.load_and_attach(pool)
        first = await stage(row, OPS, "rolling", "interfaces")
        pool.fail_on = "INSERT"

        with pytest.raises(candidate_state.CannotStage):
            await stage(row, (operation("d"),), "rolling", "interfaces", [(first, ())])
        await candidate_state.flush_and_detach_store()

        assert [change.id for change in candidate_state.pending(row)] == [first.id]
        assert not [statement for statement in pool.statements if statement[0] == "UPDATE"]

    asyncio.run(main())


@pytest.mark.parametrize("new", [(), (operation("d"),)], ids=["only-replaces", "with-a-new-change"])
def test_a_change_that_cannot_be_sealed_again_leaves_the_candidate_as_it_was(stored, monkeypatch, new):
    row = verified_row("inst-1")
    as_actor()
    first = candidate_state.stage(row, (operation("a"), operation("b")), "rolling", "interfaces")

    def refuse(*_args):
        raise ValueError("bad hex")

    monkeypatch.setattr(candidate_state.store, "reseal_change", refuse)
    with pytest.raises(candidate_state.CannotStage) as refused:
        candidate_state.stage(row, new, "rolling", "interfaces", [(first, (operation("b"),))])

    assert str(refused.value) == candidate_state.NO_KEY
    assert candidate_state.pending(row) == (first,)
    assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 2


def test_a_save_that_only_replaces_is_refused_while_the_candidates_cannot_be_trusted(stored):
    row = verified_row("inst-1")
    as_actor()
    first = candidate_state.stage(row, OPS, "rolling", "interfaces")

    with candidate_state._lock:
        candidate_state._reloading = True
    try:
        with pytest.raises(candidate_state.CannotStage, match="being loaded"):
            candidate_state.stage(row, (), "rolling", "interfaces", [(first, ())])
    finally:
        with candidate_state._lock:
            candidate_state._reloading = False
    with candidate_state._lock:
        candidate_state._load_error = "Staged changes could not be loaded (test)"
    with pytest.raises(candidate_state.CannotStage, match="could not be loaded"):
        candidate_state.stage(row, (), "rolling", "interfaces", [(first, ())])

    assert candidate_state._candidates[device_keys.key_for(row)] == [first]


def test_the_write_of_what_is_cut_down_is_queued_under_the_lock_and_said_outside_it(stored, monkeypatch):
    row = verified_row("inst-1")
    as_actor()
    first = candidate_state.stage(row, OPS, "rolling", "interfaces")
    held, said = [], []
    monkeypatch.setattr(
        candidate_state._writes, "schedule",
        lambda _write: held.append(candidate_state._lock.locked()) or "not queued",
    )
    monkeypatch.setattr(
        candidate_state._writes, "warn", lambda reason: said.append((candidate_state._lock.locked(), reason)),
    )

    candidate_state.stage(row, (), "rolling", "interfaces", [(first, ())])

    assert held == [True]
    assert said == [(False, "not queued")]


# ---------------------------------------------------------------------------
# Postgres
# ---------------------------------------------------------------------------


@requires_db
def test_the_candidate_is_still_there_after_the_process_starts_again():
    import asyncpg

    async def main():
        pool = await asyncpg.create_pool(os.environ["DATABASE_URL"], min_size=1, max_size=4)
        suffix = os.urandom(4).hex()
        host = f"r-{suffix}.lab"
        key = device_keys.device_key(host, 443)
        org, site, one, two = f"org-{suffix}", f"site-{suffix}", f"inst1-{suffix}", f"inst2-{suffix}"

        def rows_on_this_router():
            for instance in (one, two):
                device_keys.note(instance, host, 443, org)
                device_keys.verified(instance)

        try:
            async with pool.acquire() as conn:
                await conn.execute('INSERT INTO organizations (id, name, "updatedAt") VALUES ($1, $1, now())', org)
                await conn.execute(
                    'INSERT INTO sites (id, name, "orgId", "updatedAt") VALUES ($1, $1, $2, now())', site, org)
                for instance in (one, two):
                    await conn.execute(
                        'INSERT INTO instances (id, "siteId", name, host, username, password, "updatedAt") '
                        "VALUES ($1, $2, $1, $3, '', '', now())", instance, site, host)
            await candidate_state.load_and_attach(pool)
            rows_on_this_router()
            as_actor()
            first = await stage(one, OPS, "rolling", "interfaces")
            dropped = await stage(one, OPS, "rolling", "interfaces")
            as_actor("u-bob", "Bob", "org-2")
            second = await stage(two, (operation("b"),), "sagitta", "firewall")
            await asyncio.to_thread(candidate_state.remove_on, key, [dropped.id])
            await candidate_state.flush_and_detach_store()

            # A new process: nothing in memory.
            candidate_state.reset()
            with device_keys._lock:
                device_keys._candidate_by_instance.clear()
                device_keys._key_by_instance.clear()
            await candidate_state.load_and_attach(pool)
            rows_on_this_router()

            assert candidate_state.pending(one) == (first, second)
            assert (first.seq, second.seq) == (1, 3)
            assert (second.author, second.instance_id) == (Author("u-bob", "Bob", "org-2"), two)
            third = await stage(one, OPS, "rolling", "interfaces")
            assert third.seq == 4
            everything = [first.id, second.id, third.id]
            assert candidate_state.remove_on(key, everything) == everything
            await candidate_state.flush_and_detach_store()
            async with pool.acquire() as conn:
                assert [change for change in await store.list_all(conn) if change.device_key == key] == []
        finally:
            # Let queued writes land first, so the deletes below catch their rows.
            await candidate_state.flush_and_detach_store()
            candidate_state.reset()
            async with pool.acquire() as conn:
                await conn.execute('DELETE FROM staged_changes WHERE "deviceKey" = $1', key)
                await conn.execute("DELETE FROM instances WHERE id = ANY($1::text[])", [one, two])
                await conn.execute("DELETE FROM sites WHERE id = $1", site)
                await conn.execute("DELETE FROM organizations WHERE id = $1", org)
            await pool.close()

    asyncio.run(main())
