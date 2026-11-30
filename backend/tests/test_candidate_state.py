"""The in-memory candidate of each router and its write-through."""

import asyncio
import logging
import os
import threading

import pytest

import candidate_state
import commit_confirm_state
import device_keys
from config_candidate import store
from config_candidate.store import Author, StagedOperation
from ordered_writes import OrderedWrites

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


# ---------------------------------------------------------------------------
# In memory
# ---------------------------------------------------------------------------


def test_a_staged_change_is_pending_for_every_verified_row_on_the_router():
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


def test_a_change_staged_with_no_actor_has_no_author():
    row = verified_row("inst-1")

    assert candidate_state.stage(row, OPS, "rolling", "interfaces").author == Author(None, None, None)


def test_changes_keep_the_order_they_were_staged_in_per_router():
    row, sibling, elsewhere = verified_row("inst-1"), verified_row("inst-2"), verified_row("inst-3", host="r2.lab")

    first = candidate_state.stage(row, OPS, "rolling", "interfaces")
    other = candidate_state.stage(elsewhere, OPS, "rolling", "interfaces")
    second = candidate_state.stage(sibling, (operation("b"),), "rolling", "firewall")

    assert candidate_state.pending(row) == (first, second)
    assert (first.seq, second.seq, other.seq) == (1, 2, 1)
    assert candidate_state.pending(elsewhere) == (other,)


def test_an_unverified_row_sees_nothing_and_cannot_stage():
    row = verified_row("inst-1")
    candidate_state.stage(row, OPS, "rolling", "interfaces")
    device_keys.note("inst-9", HOST, 443, "org-9")  # names the router, never reached it

    assert candidate_state.pending("inst-9") == ()
    assert candidate_state.remove("inst-9", [change.id for change in candidate_state.pending(row)]) == []
    assert candidate_state.clear("inst-9") == 0
    with pytest.raises(candidate_state.CannotStage, match="has not reached its router"):
        candidate_state.stage("inst-9", OPS, "rolling", "interfaces")
    with pytest.raises(candidate_state.CannotStage):
        candidate_state.stage("never-noted", OPS, "rolling", "interfaces")
    assert len(candidate_state.pending(row)) == 1


def test_a_row_the_router_refused_stops_seeing_the_candidate():
    row, sibling = verified_row("inst-1"), verified_row("inst-2")
    change = candidate_state.stage(row, OPS, "rolling", "interfaces")

    device_keys.rejected(sibling)

    assert candidate_state.pending(sibling) == ()
    assert candidate_state.pending(row) == (change,)


def test_remove_takes_out_only_the_named_changes_of_that_router():
    row, elsewhere = verified_row("inst-1"), verified_row("inst-3", host="r2.lab")
    first = candidate_state.stage(row, OPS, "rolling", "interfaces")
    second = candidate_state.stage(row, OPS, "rolling", "interfaces")
    other = candidate_state.stage(elsewhere, OPS, "rolling", "interfaces")

    assert candidate_state.remove(row, [first.id, other.id, "no-such-id"]) == [first.id]
    assert candidate_state.pending(row) == (second,)
    assert candidate_state.pending(elsewhere) == (other,)
    assert candidate_state.remove(row, [first.id]) == []
    assert candidate_state.remove(row, []) == []


def test_clear_empties_one_router_and_a_later_change_goes_above_the_old_ones():
    row, elsewhere = verified_row("inst-1"), verified_row("inst-3", host="r2.lab")
    candidate_state.stage(row, OPS, "rolling", "interfaces")
    candidate_state.stage(row, OPS, "rolling", "interfaces")
    other = candidate_state.stage(elsewhere, OPS, "rolling", "interfaces")

    assert candidate_state.clear(row) == 2
    assert candidate_state.clear(row) == 0
    assert candidate_state.pending(row) == ()
    assert candidate_state.pending(elsewhere) == (other,)
    assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 3


@pytest.mark.parametrize("key", [None, "abc", "zz" * 32])
def test_nothing_is_staged_without_a_usable_master_key(monkeypatch, key):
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


def test_staging_from_many_threads_gives_each_change_its_own_place():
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


def test_reset_forgets_everything():
    row = verified_row("inst-1")
    candidate_state.stage(row, OPS, "rolling", "interfaces")

    candidate_state.reset()

    assert candidate_state.pending(row) == ()
    assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 1


def test_reset_lifts_a_failed_load():
    async def main():
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(RecordingPool(fetch_error=OSError("down")))
        assert candidate_state.load_error() is not None

        candidate_state.reset()

        assert candidate_state.load_error() is None
        assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 1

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
        candidate_state.stage(row, OPS, "rolling", "interfaces")
        await asyncio.sleep(0.01)

        assert pool.statements == []

    asyncio.run(main())


@pytest.mark.parametrize("act", ["stage", "remove"])
def test_a_write_is_queued_while_the_memory_lock_is_still_held(monkeypatch, act):
    # Queued after the lock is released, a remove's delete could be queued
    # before the insert of the change it removes, and the row would come back.
    row = verified_row("inst-1")
    change = candidate_state.stage(row, OPS, "rolling", "interfaces")
    held = []
    monkeypatch.setattr(candidate_state._writes, "schedule", lambda _write: held.append(candidate_state._lock.locked()))

    if act == "stage":
        candidate_state.stage(row, OPS, "rolling", "interfaces")
    else:
        candidate_state.remove(row, [change.id])

    assert held == [True]


# ---------------------------------------------------------------------------
# Write-through, against a recording pool
# ---------------------------------------------------------------------------


class RecordingPool:
    """Stands in for asyncpg: records each statement, can fail or stall one."""

    def __init__(self, rows=(), fail_on=None, fetch_error=None):
        self.statements = []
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
                    return [{"id": change_id} for change_id in args[1]]
                return pool.rows

        return Connection()


def test_changes_are_written_through_in_the_order_they_were_made():
    async def main():
        pool = RecordingPool()
        assert await candidate_state.load_and_attach(pool) == 0
        row = verified_row("inst-1")

        # From worker threads, as a page save runs.
        first = await asyncio.to_thread(candidate_state.stage, row, OPS, "rolling", "interfaces")
        second = await asyncio.to_thread(candidate_state.stage, row, OPS, "rolling", "interfaces")
        await asyncio.to_thread(candidate_state.remove, row, [first.id])
        # And on the loop itself, as the handlers that do not offload do.
        third = candidate_state.stage(row, OPS, "rolling", "interfaces")
        assert candidate_state.clear(row) == 2
        await candidate_state.flush_and_detach_store()

        assert pool.statements == [
            ("INSERT", first.id),
            ("INSERT", second.id),
            ("DELETE", (first.id,)),
            ("INSERT", third.id),
            ("DELETE", (second.id, third.id)),
        ]

    asyncio.run(main())


def test_a_failed_write_is_logged_and_the_next_ones_still_run(caplog):
    async def main():
        pool = RecordingPool(fail_on="INSERT")
        await candidate_state.load_and_attach(pool)
        row = verified_row("inst-1")

        lost = candidate_state.stage(row, OPS, "rolling", "interfaces")
        kept = candidate_state.stage(row, OPS, "rolling", "interfaces")
        await candidate_state.flush_and_detach_store()

        assert pool.statements == [("INSERT", kept.id)]
        # Memory is the authority: both are still pending.
        assert candidate_state.pending(row) == (lost, kept)

    with caplog.at_level(logging.ERROR):
        asyncio.run(main())
    assert "Could not persist staged changes: database said no" in caplog.text


def test_a_change_made_while_not_attached_is_not_written_and_says_so(caplog):
    async def main():
        pool = RecordingPool()
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(pool)
        await candidate_state.flush_and_detach_store()
        with caplog.at_level(logging.WARNING):
            candidate_state.stage(row, OPS, "rolling", "interfaces")
        await asyncio.sleep(0.01)

        assert pool.statements == []
        assert "Staged changes not persisted: not attached to the database" in caplog.text

    asyncio.run(main())


def test_loading_again_finishes_the_queued_writes_and_takes_what_the_table_holds():
    first, first_row = sealed_row(ROUTER, 1)

    async def main():
        pool = RecordingPool()
        row = verified_row("inst-1")
        await candidate_state.load_and_attach(pool)
        staged = candidate_state.stage(row, OPS, "rolling", "interfaces")

        pool.rows = [first_row]
        assert await candidate_state.load_and_attach(pool) == 1

        # The insert queued before the second load ran before it read the table.
        assert pool.statements == [("INSERT", staged.id)]
        assert candidate_state.pending(row) == (first,)
        assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 2
        await candidate_state.flush_and_detach_store()
        assert len(pool.statements) == 2

    asyncio.run(main())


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
        candidate_state.stage(row, OPS, "rolling", "interfaces")  # in memory before the load: replaced by it

        assert await candidate_state.load_and_attach(pool) == 3
        assert candidate_state.load_error() is None

        assert candidate_state.pending(row) == (first, second)
        assert candidate_state.pending(elsewhere) == (other,)
        assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 8
        assert candidate_state.stage(elsewhere, OPS, "rolling", "interfaces").seq == 2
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
        assert candidate_state.remove(row, [change.id]) == [change.id]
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
        candidate_state.stage(row, OPS, "rolling", "interfaces")  # in memory from before

        assert await candidate_state.load_and_attach(pool) == 0

        assert reason in (candidate_state.load_error() or "")
        with pytest.raises(candidate_state.CannotStage, match=reason):
            candidate_state.stage(row, OPS, "rolling", "interfaces")
        # Reads show nothing, and nothing is written through.
        assert candidate_state.pending(row) == ()
        assert candidate_state._writes._pool is None

        # A later load that works lifts the refusal.
        pool.fetch_error = None
        assert await candidate_state.load_and_attach(pool) == 0
        assert candidate_state.load_error() is None
        assert candidate_state.stage(row, OPS, "rolling", "interfaces").seq == 1
        await candidate_state.flush_and_detach_store()

    with caplog.at_level(logging.ERROR):
        asyncio.run(main())
    assert "Could not load staged changes" in caplog.text


# ---------------------------------------------------------------------------
# OrderedWrites
# ---------------------------------------------------------------------------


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
            writes.schedule(write)
        await writes.flush_and_detach()
        await asyncio.sleep(0.01)
        assert ran == []
        assert "Test state not persisted: not attached to the database" in caplog.text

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

        # As a worker caught between its two reads: the old pool, the count after the detach.
        writes.detach()
        with caplog.at_level(logging.WARNING):
            writes._start("pool", write, writes._attached)
            await asyncio.sleep(0.01)

        assert ran == []
        assert "Test state not persisted: no longer attached to the database" in caplog.text

    asyncio.run(main())


def test_ordered_writes_name_their_state_when_the_loop_is_closed(caplog):
    loop = asyncio.new_event_loop()
    loop.close()
    writes = OrderedWrites("test state")
    writes.attach("pool", loop)

    async def write(pool):
        raise AssertionError("must not run")

    with caplog.at_level(logging.WARNING):
        writes.schedule(write)

    assert "Test state not persisted: the event loop is closed" in caplog.text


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
            first = await asyncio.to_thread(candidate_state.stage, one, OPS, "rolling", "interfaces")
            dropped = await asyncio.to_thread(candidate_state.stage, one, OPS, "rolling", "interfaces")
            as_actor("u-bob", "Bob", "org-2")
            second = await asyncio.to_thread(candidate_state.stage, two, (operation("b"),), "sagitta", "firewall")
            await asyncio.to_thread(candidate_state.remove, two, [dropped.id])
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
            assert candidate_state.stage(one, OPS, "rolling", "interfaces").seq == 4
            assert candidate_state.clear(one) == 3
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
