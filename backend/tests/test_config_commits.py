"""The history of staged commits: what an entry holds, and how it is written and read."""

import asyncio
import json
import os
import threading
import uuid
from datetime import datetime, timedelta, timezone

import pytest

import config_commits
import device_keys
from events.event_manager import EVENT_CONFIG_COMMITTED, event_manager

ROUTER = "r-history.lab:443"
CHANGES = [{
    "id": "c1", "feature": "system", "train": "rolling", "author_id": "u-bob", "author_name": "Bob", "author_org_id": "org-1",
    "operations": [{"op": "set", "path": ["system", "host-name", "edge"]}],
}]

requires_db = pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="config_commits SQL needs DATABASE_URL")


def note(**over):
    values = dict(
        device_key=ROUTER, instance_id="inst-1", actor_id="u-alice", actor_name="Alice", actor_org_id="org-1",
        scope="all", status=config_commits.APPLIED, changes=CHANGES,
    )
    return config_commits.record(**{**values, **over})


class Pool:
    def __init__(self, fail=False):
        self.executed, self.fetched, self.fail = [], [], fail

    def acquire(self):
        pool = self

        class Connection:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *_exc):
                return False

            async def execute(self, sql, *args):
                if pool.fail:
                    raise RuntimeError("database said no")
                pool.executed.append((sql, args))

            async def fetch(self, sql, *args):
                pool.fetched.append((sql, args))
                return []

        return Connection()


@pytest.fixture
def attached():
    loop = asyncio.new_event_loop()
    thread = threading.Thread(target=loop.run_forever, daemon=True)
    thread.start()
    pool = Pool()
    config_commits.attach(pool, loop)
    pool.run = lambda coroutine: asyncio.run_coroutine_threadsafe(coroutine, loop).result(5)
    yield pool
    pool.run(config_commits.flush_and_detach())
    loop.call_soon_threadsafe(loop.stop)
    thread.join(5)
    loop.close()


def test_a_commit_is_written_as_one_row_with_its_changes(attached):
    before = datetime.now(timezone.utc)

    entry = note()
    attached.run(asyncio.sleep(0.05))

    (sql, args), (pruning, kept) = attached.executed
    assert "INSERT INTO config_commits" in sql
    assert args[:8] == (entry.id, ROUTER, "inst-1", "u-alice", "Alice", "org-1", "all", "applied")
    assert json.loads(args[8]) == CHANGES
    # Written without a zone, in UTC, as the column is.
    cut = entry.created_at.replace(tzinfo=None, microsecond=entry.created_at.microsecond // 1000 * 1000)
    assert args[9] == cut and entry.created_at.tzinfo is timezone.utc  # ... and to the milliseconds it holds
    assert args[10] is None  # no rollback timer
    # ... and the router's entries beyond its newest are deleted.
    assert "DELETE FROM config_commits" in pruning and kept == (ROUTER, config_commits.MOST_KEPT)
    assert before <= entry.created_at <= before + timedelta(seconds=5)
    assert len(entry.id) == 32 and note().id != entry.id


def test_a_rollback_timer_and_its_confirmation_are_written(attached):
    # 12:10:00.123456 UTC, in another zone and finer than the column holds
    until = datetime(2026, 12, 1, 14, 10, 0, 123456, tzinfo=timezone(timedelta(hours=2)))
    as_stored = datetime(2026, 12, 1, 12, 10, 0, 123000)

    entry = note(confirm_until=until)
    before = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(milliseconds=1)
    config_commits.confirmed(ROUTER, until, actor_id="u-bob", actor_name="Bob", actor_org_id="org-1")
    attached.run(asyncio.sleep(0.05))

    (_sql, args), _pruned, (sql, confirmed) = attached.executed  # in the order they happened
    assert entry.confirm_until == until and args[10] == as_stored
    assert "UPDATE config_commits" in sql
    assert '"confirmUntil" = $2' in sql and '"confirmedAt" IS NULL' in sql and '"deviceKey" = $1' in sql
    # The timer is named by the value its entry was stored with.
    assert (confirmed[0], confirmed[1], confirmed[3:]) == (ROUTER, as_stored, ("u-bob", "Bob", "org-1"))
    assert before <= confirmed[2] <= before + timedelta(seconds=5) and confirmed[2].tzinfo is None


def test_noting_a_confirmation_never_fails_the_confirmation(attached, caplog):
    attached.fail = True
    until = datetime(2026, 12, 1, 12, 10, tzinfo=timezone.utc)
    config_commits.confirmed(ROUTER, until, actor_id=None, actor_name=None, actor_org_id=None)
    attached.run(asyncio.sleep(0.05))
    assert "Could not persist commit history" in caplog.text

    attached.run(config_commits.flush_and_detach())
    caplog.clear()
    config_commits.confirmed(ROUTER, until, actor_id=None, actor_name=None, actor_org_id=None)
    assert "Commit history not persisted" in caplog.text


@pytest.fixture
def watching(attached):
    """Subscribers on two rows of the router and on a row of another one; gives what each heard."""
    device_keys.note("inst-1", "r-history.lab", 443, "org-1")
    device_keys.note("inst-2", "r-history.lab", 443, "org-2")
    device_keys.note("inst-9", "elsewhere.lab", 443, "org-1")
    for row in ("inst-1", "inst-2", "inst-9"):
        device_keys.verified(row)

    async def subscribe(row):
        return event_manager.subscribe(row, {EVENT_CONFIG_COMMITTED})

    queues = {row: attached.run(subscribe(row)) for row in ("inst-1", "inst-2", "inst-9")}

    def heard():
        async def drain():
            await asyncio.sleep(0.05)
            return {row: [json.loads(queue.get_nowait()) for _ in range(queue.qsize())] for row, queue in queues.items()}
        return attached.run(drain())

    yield heard
    for row, queue in queues.items():
        event_manager.unsubscribe(row, queue)
        device_keys.forget(row)


def test_every_row_on_the_router_is_told_of_a_written_commit_by_its_id_alone(attached, watching, monkeypatch):
    deliver = event_manager._deliver
    monkeypatch.setattr(
        event_manager, "_deliver",
        lambda rows, kind, data: (attached.executed.append((f"told {kind}", ())), deliver(rows, kind, data)),
    )
    entry = note()

    told = {"type": "config_committed", "data": {"id": entry.id}}
    assert watching() == {"inst-1": [told], "inst-2": [told], "inst-9": []}
    # Told after the entry was written, so that asking for it finds it; before the old entries are pruned.
    assert [sql.split()[0] + " " + sql.split()[1] for sql, _args in attached.executed] == [
        "INSERT INTO", "told config_committed", "DELETE FROM",
    ]


def test_a_failed_prune_is_not_a_failed_entry(attached, watching, caplog, monkeypatch):
    async def refuse(conn, device_key, keep):
        raise RuntimeError("database said no")

    monkeypatch.setattr(config_commits, "prune", refuse)
    entry = note()

    assert watching()["inst-1"] == [{"type": "config_committed", "data": {"id": entry.id}}]
    assert "Could not prune the commit history of " + ROUTER in caplog.text
    assert "Could not persist commit history" not in caplog.text


def test_nobody_is_told_of_a_commit_whose_entry_could_not_be_written(attached, watching):
    attached.fail = True
    note()

    assert watching() == {"inst-1": [], "inst-2": [], "inst-9": []}


def test_noting_a_commit_never_fails_the_commit(attached, caplog):
    attached.fail = True
    note()  # the write fails: logged, not raised
    attached.run(asyncio.sleep(0.05))
    assert "Could not persist commit history" in caplog.text

    attached.run(config_commits.flush_and_detach())
    caplog.clear()
    note()  # no database at all
    assert "Commit history not persisted" in caplog.text
    assert attached.run(config_commits.recent(ROUTER)) == []


def test_the_latest_commits_are_asked_for_by_router_with_a_bounded_count(attached):
    for asked, used in ((50, 50), (0, 1), (-3, 1), (1000, config_commits.MOST_SHOWN)):
        attached.fetched.clear()
        assert attached.run(config_commits.recent(ROUTER, asked)) == []
        ((sql, args),) = attached.fetched
        assert args == (ROUTER, used)
        assert 'WHERE "deviceKey" = $1' in sql and 'ORDER BY "createdAt" DESC' in sql


def test_a_row_is_read_whether_the_driver_gives_json_as_text_or_parsed():
    when = datetime(2026, 12, 1, 12, 0, 0)
    row = {
        "id": "e1", "deviceKey": ROUTER, "instanceId": None, "actorId": "u-alice", "actorName": "Alice",
        "actorOrgId": "org-1", "scope": "mine", "status": "reverted", "createdAt": when,
        "confirmUntil": None, "confirmedAt": None, "confirmerId": None, "confirmerName": None, "confirmerOrgId": None,
    }
    for stored in (json.dumps(CHANGES), CHANGES):
        entry = config_commits._from_row({**row, "changes": stored})
        assert entry == config_commits.Entry(
            id="e1", device_key=ROUTER, instance_id=None, actor_id="u-alice", actor_name="Alice",
            actor_org_id="org-1", scope="mine", status="reverted", changes=CHANGES,
            created_at=when.replace(tzinfo=timezone.utc),  # read back as the UTC time it is
        )

    confirmed = config_commits._from_row({
        **row, "changes": CHANGES, "confirmUntil": when + timedelta(minutes=10),
        "confirmedAt": when + timedelta(minutes=2), "confirmerId": "u-bob", "confirmerName": "Bob", "confirmerOrgId": "org-2",
    })
    assert (confirmed.confirm_until, confirmed.confirmed_at) == (
        (when + timedelta(minutes=10)).replace(tzinfo=timezone.utc), (when + timedelta(minutes=2)).replace(tzinfo=timezone.utc),
    )
    assert (confirmed.confirmer_id, confirmed.confirmer_name, confirmed.confirmer_org_id) == ("u-bob", "Bob", "org-2")


def test_an_entry_of_a_deleted_instance_row_is_stored_without_it():
    import asyncpg

    class Conn:
        def __init__(self):
            self.rows = []

        async def execute(self, sql, *args):
            if args[2] is not None:
                raise asyncpg.ForeignKeyViolationError("no such instance")
            self.rows.append(args)

    conn = Conn()
    entry = config_commits.Entry(
        id="e1", device_key=ROUTER, instance_id="gone", actor_id=None, actor_name=None, actor_org_id=None,
        scope="all", status="applied", changes=CHANGES, created_at=datetime(2026, 12, 1, 12, tzinfo=timezone.utc),
    )

    asyncio.run(config_commits.insert(conn, entry))

    ((row),) = conn.rows
    assert (row[0], row[1], row[2], row[9]) == ("e1", ROUTER, None, datetime(2026, 12, 1, 12))


@requires_db
def test_entries_are_stored_and_read_back_newest_first_for_their_router_only():
    import asyncpg

    async def body():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        suffix = uuid.uuid4().hex[:8]
        router, other = f"r-{suffix}.lab:443", f"o-{suffix}.lab:443"
        try:
            when = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)
            entries = [
                config_commits.Entry(
                    id=f"{suffix}-{index}", device_key=key, instance_id=f"gone-{suffix}", actor_id="u-alice",
                    actor_name="Alice", actor_org_id="org-1", scope="all", status=status, changes=CHANGES,
                    created_at=when + timedelta(seconds=index),
                )
                for index, (key, status) in enumerate([(router, "applied"), (other, "applied"), (router, "reverted")])
            ]
            for entry in entries:
                await config_commits.insert(conn, entry)

            listed = await config_commits.latest(conn, router, 50)
            # An instance row that does not exist is stored as none; the rest comes back as written.
            assert [(e.id, e.status, e.instance_id, e.changes) for e in listed] == [
                (entries[2].id, "reverted", None, CHANGES), (entries[0].id, "applied", None, CHANGES),
            ]
            assert listed[0].created_at == entries[2].created_at
            assert [e.id for e in await config_commits.latest(conn, router, 1)] == [entries[2].id]
            assert (listed[0].confirm_until, listed[0].confirmed_at, listed[0].confirmer_name) == (None, None, None)
        finally:
            await conn.execute('DELETE FROM config_commits WHERE "deviceKey" LIKE $1', f"%-{suffix}.lab:443")
            await conn.close()

    asyncio.run(body())


@requires_db
def test_a_confirmation_marks_the_commit_whose_timer_is_running_and_old_entries_are_pruned():
    import asyncpg

    async def body():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        suffix = uuid.uuid4().hex[:8]
        router, other = f"r-{suffix}.lab:443", f"o-{suffix}.lab:443"
        try:
            when = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)

            def entry(name, key, minutes, **more):
                return config_commits.Entry(
                    id=f"{suffix}-{name}", device_key=key, instance_id=None, actor_id="u-alice", actor_name="Alice",
                    actor_org_id="org-1", scope="all", status="applied", changes=CHANGES,
                    created_at=when + timedelta(minutes=minutes), **more,
                )

            ten = timedelta(minutes=10)
            # Finer than the column holds, and one that the database would round up.
            until = when + timedelta(minutes=30) + ten + timedelta(microseconds=123999)
            for row in (
                # Never marked (its write came after the confirmation's, say) and still "running" by the clock.
                entry("earlier", router, 0, confirm_until=until + timedelta(minutes=5)),
                entry("no-timer", router, 20),
                entry("running", router, 30, confirm_until=until),
                entry("elsewhere", other, 30, confirm_until=until),
            ):
                await config_commits.insert(conn, row)

            at = when + timedelta(minutes=32)
            await config_commits.mark_confirmed(conn, router, until, at, "u-bob", "Bob", "org-1")
            await config_commits.mark_confirmed(conn, router, until, at + timedelta(minutes=1), "u-eve", "Eve", "org-1")  # no second time

            def confirmations(entries):
                return {e.id.split("-", 1)[1]: (e.confirmed_at, e.confirmer_id, e.confirmer_name, e.confirmer_org_id) for e in entries}

            mine = await config_commits.latest(conn, router, 50)
            assert confirmations(mine) == {
                "running": (at, "u-bob", "Bob", "org-1"),
                "no-timer": (None, None, None, None),
                "earlier": (None, None, None, None),  # another timer's commit: not this confirmation's
            }
            assert mine[0].confirm_until == until.replace(microsecond=123000)
            assert confirmations(await config_commits.latest(conn, other, 50)) == {"elsewhere": (None, None, None, None)}

            await config_commits.prune(conn, router, 2)
            assert [e.id.split("-", 1)[1] for e in await config_commits.latest(conn, router, 50)] == ["running", "no-timer"]
            assert len(await config_commits.latest(conn, other, 50)) == 1
        finally:
            await conn.execute('DELETE FROM config_commits WHERE "deviceKey" LIKE $1', f"%-{suffix}.lab:443")
            await conn.close()

    asyncio.run(body())
