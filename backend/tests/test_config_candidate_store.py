"""The staged changes of each router: encryption, and the SQL against Postgres."""

import asyncio
import base64
import dataclasses
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict

import pytest

from config_candidate import store
from config_candidate.store import Author, StagedOperation

KEY_A = "11" * 32
KEY_B = "22" * 32
ROUTER = "r1.lab:443"
SECRET = "s3cr3t-psk-value"
ALICE = Author(user_id="u-alice", name="Alice", org_id="org-1")

OPERATIONS = (
    StagedOperation(
        op="set",
        path=("vpn", "ipsec", "authentication", "psk", "P1", "secret", SECRET),
        observed={
            "node": ["vpn", "ipsec", "authentication", "psk", "P1", "secret"],
            "objects": [{"path": ["vpn", "ipsec", "authentication", "psk", "P1"], "present": True}],
            "value": "old-secret",
        },
    ),
    StagedOperation(
        op="delete",
        path=("interfaces", "dummy", "dum0", "address", "192.0.2.1/32"),
        observed={
            "node": ["interfaces", "dummy", "dum0", "address"],
            "objects": [{"path": ["interfaces", "dummy", "dum0"], "present": True}],
        },
    ),
)

requires_db = pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="staged_changes SQL needs DATABASE_URL")


@pytest.fixture(autouse=True)
def _master_key(monkeypatch):
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", KEY_A)


# ---------------------------------------------------------------------------
# Encryption
# ---------------------------------------------------------------------------

WHEN = datetime(2026, 11, 30, 12, 0, 0, 123000, tzinfo=timezone.utc)


def bound(change_id="c1", seq=7, device_key=ROUTER, train="rolling", author=ALICE, feature="vpn_ipsec", created_at=WHEN):
    return store._bound(change_id, seq, device_key, train, author, feature, created_at)


def sealed():
    return store._seal(ROUTER, bound(), OPERATIONS)


def test_sealed_operations_open_to_the_same_operations():
    payload, nonce = sealed()

    assert store._open(ROUTER, bound(), payload, nonce) == (OPERATIONS, ())


def test_the_ciphertext_does_not_show_config_values():
    payload, _nonce = sealed()
    raw = base64.b64decode(payload)

    for text in (SECRET, "old-secret", "ipsec", "dum0"):
        assert text.encode() not in raw
        assert text not in payload


def test_every_seal_uses_a_new_nonce():
    first = sealed()
    second = sealed()

    assert first[1] != second[1]
    assert first[0] != second[0]
    assert len(base64.b64decode(first[1])) == 12


@pytest.mark.parametrize(
    "relabelled",
    [
        dict(change_id="c2"),
        dict(seq=8),
        dict(train="sagitta"),
        dict(author=Author("u-bob", "Alice", "org-1")),
        dict(author=Author("u-alice", "Bob", "org-1")),
        dict(author=Author("u-alice", "Alice", "org-2")),
        dict(author=Author(None, None, None)),
        dict(feature="dashboard"),
        dict(created_at=WHEN + timedelta(milliseconds=1)),
    ],
)
def test_a_relabelled_row_does_not_open(relabelled):
    payload, nonce = sealed()

    assert store._open(ROUTER, bound(**relabelled), payload, nonce) is None


def test_a_ciphertext_does_not_open_on_another_router():
    payload, nonce = sealed()

    # Neither with the other router's key, nor when only the label says so.
    assert store._open("r2.lab:443", bound(device_key="r2.lab:443"), payload, nonce) is None
    assert store._open("r2.lab:443", bound(), payload, nonce) is None
    assert store._open(ROUTER, bound(device_key="r2.lab:443"), payload, nonce) is None


def test_the_bound_fields_cannot_run_into_each_other():
    import json

    # Each field is its own JSON value, so no choice of characters moves a boundary.
    assert json.loads(bound()) == [
        "c1", 7, ROUTER, "rolling", "u-alice", "Alice", "org-1", "vpn_ipsec", "2026-11-30T12:00:00.123000+00:00",
    ]
    for separator in (",", "|", " ", ":", "\n", '"'):
        left = Author("a", f"b{separator}c", None)
        right = Author(f"a{separator}b", "c", None)
        assert bound(author=left) != bound(author=right)
    assert bound(author=Author(None, None, None)) != bound(author=Author("None", "None", "None"))
    assert bound(author=Author(None, None, None)) != bound(author=Author("null", "null", "null"))
    assert bound(change_id="c1", device_key="x") != bound(change_id="c1x", device_key="")


def test_each_router_has_its_own_key():
    assert store._key(ROUTER) != store._key("r2.lab:443")
    assert len(store._key(ROUTER)) == 32


def test_the_key_is_not_the_ssh_key_of_an_instance_with_the_same_name():
    import ssh_key_manager

    # An unverified row is keyed by its instance id, which also names an SSH key.
    assert store._key("inst-1") != ssh_key_manager._derive_instance_key("inst-1")


def test_a_ciphertext_does_not_open_under_another_master_key(monkeypatch):
    payload, nonce = sealed()

    monkeypatch.setenv("SSH_ENCRYPTION_KEY", KEY_B)

    assert store._open(ROUTER, bound(), payload, nonce) is None


@pytest.mark.parametrize("key", [None, "", "abc", "zz" * 32])
def test_reading_without_a_usable_master_key_is_an_error_not_an_unreadable_row(monkeypatch, key):
    payload, nonce = sealed()
    if key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", key)

    with pytest.raises(ValueError):
        store._open(ROUTER, bound(), payload, nonce)


@pytest.mark.parametrize(
    "payload,nonce",
    [("not base64!", "AAAAAAAAAAAAAAAA"), ("", ""), ("AAAA", "AAAA"), ("AAAA", "AAAAAAAAAAAAAAAA"), ("AAAA", "not base64!")],
)
def test_a_damaged_row_does_not_open(payload, nonce):
    assert store._open(ROUTER, bound(), payload, nonce) is None


def test_a_tampered_ciphertext_does_not_open():
    payload, nonce = sealed()
    raw = bytearray(base64.b64decode(payload))
    raw[0] ^= 1

    assert store._open(ROUTER, bound(), base64.b64encode(bytes(raw)).decode(), nonce) is None


@pytest.mark.parametrize("plain", [b"not json", b'{"x": 1}', b'[{"op": "set"}]', b"[1]"])
def test_an_authentic_row_that_is_not_a_list_of_operations_is_an_error(plain):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    nonce = os.urandom(12)
    payload = base64.b64encode(AESGCM(store._key(ROUTER)).encrypt(nonce, plain, bound())).decode()

    # It opened under the real key, so only a bug in sealing can have written it.
    with pytest.raises((ValueError, KeyError, TypeError)):
        store._open(ROUTER, bound(), payload, base64.b64encode(nonce).decode())


def test_config_values_stay_out_of_repr():
    change = store.StagedChange(
        id="c1", seq=1, device_key=ROUTER, instance_id=None, author=ALICE, feature="vpn_ipsec",
        train="rolling", created_at=WHEN, operations=OPERATIONS,
    )

    for text in (repr(change), repr(OPERATIONS[0]), str(OPERATIONS), f"{change}"):
        assert SECRET not in text
        assert "old-secret" not in text
    assert "c1" in repr(change) and "Alice" in repr(change)


def test_as_operation_is_what_the_tree_functions_take():
    assert OPERATIONS[1].as_operation() == {
        "op": "delete",
        "path": ["interfaces", "dummy", "dum0", "address", "192.0.2.1/32"],
    }


class NoSql:
    """A connection that must not be used."""

    def __getattr__(self, name):
        raise AssertionError(f"conn.{name} was used")


def _seal(**overrides):
    arguments: Dict[str, Any] = dict(
        device_key=ROUTER, seq=1, train="rolling", operations=OPERATIONS, author=ALICE, feature="vpn_ipsec"
    )
    arguments.update(overrides)
    return store.seal_change(**arguments)


async def _add(conn, **overrides):
    """Seal a change at the end of its router's order and insert it."""
    device_key = overrides.get("device_key", ROUTER)
    if "seq" not in overrides:
        last = await conn.fetchval('SELECT max("seq") FROM staged_changes WHERE "deviceKey" = $1', device_key)
        overrides["seq"] = (last or 0) + 1
    sealed = _seal(**overrides)
    await store.insert(conn, sealed)
    return sealed.change


def test_a_sealed_change_holds_what_it_was_given_and_opens():
    sealed = _seal(seq=4, instance_id="inst-1")
    change = sealed.change

    assert (change.seq, change.device_key, change.train, change.feature) == (4, ROUTER, "rolling", "vpn_ipsec")
    assert (change.author, change.instance_id, change.operations) == (ALICE, "inst-1", OPERATIONS)
    assert len(change.id) == 32
    assert change.created_at.microsecond % 1000 == 0 and change.created_at.tzinfo is timezone.utc
    bound = store._bound(change.id, 4, ROUTER, "rolling", ALICE, "vpn_ipsec", change.created_at)
    assert store._open(ROUTER, bound, sealed.payload, sealed.nonce) == (OPERATIONS, ())
    assert _seal().change.id != _seal().change.id


def test_a_sealed_change_keeps_its_ciphertext_out_of_repr():
    sealed = _seal()

    assert sealed.payload not in repr(sealed)
    assert sealed.nonce not in repr(sealed)
    assert SECRET not in repr(sealed)


@pytest.mark.parametrize("key", [None, "", "abc", "zz" * 32])
def test_nothing_is_sealed_without_a_usable_master_key(monkeypatch, key):
    if key is None:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")
    else:
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", key)

    with pytest.raises(ValueError):
        _seal()


def test_a_change_needs_an_operation():
    with pytest.raises(ValueError):
        _seal(operations=())


def test_an_insert_refused_for_its_instance_row_is_repeated_without_it():
    import asyncpg

    class Conn:
        def __init__(self, refusals):
            self.refusals = refusals
            self.instance_ids = []

        async def execute(self, sql, *args):
            # No lookup in instances: under row-level security this connection
            # sees none of them, and every change would lose its instance.
            assert "instances" not in sql
            self.instance_ids.append(args[3])
            if self.refusals:
                self.refusals -= 1
                raise asyncpg.ForeignKeyViolationError("staged_changes_instanceId_fkey")

    sealed = _seal(instance_id="inst-1")

    kept = Conn(refusals=0)
    asyncio.run(store.insert(kept, sealed))
    assert kept.instance_ids == ["inst-1"]

    gone = Conn(refusals=1)
    asyncio.run(store.insert(gone, sealed))
    assert gone.instance_ids == ["inst-1", None]

    # Only once: a second refusal is not this foreign key's doing.
    broken = Conn(refusals=2)
    with pytest.raises(asyncpg.ForeignKeyViolationError):
        asyncio.run(store.insert(broken, sealed))
    assert broken.instance_ids == ["inst-1", None]


def test_a_resealed_change_is_the_same_change_holding_fewer_operations_and_opens_in_its_row():
    sealed = _seal(seq=4, instance_id="inst-1", groups=["nat"])
    old = sealed.change

    cut = store.reseal_change(old, OPERATIONS[1:])

    assert cut.change == dataclasses.replace(old, operations=OPERATIONS[1:])
    assert cut.nonce != sealed.nonce
    bound = store._bound(old.id, 4, ROUTER, "rolling", ALICE, "vpn_ipsec", old.created_at)
    assert store._open(ROUTER, bound, cut.payload, cut.nonce) == (OPERATIONS[1:], ("nat",))
    assert SECRET not in repr(cut)


def test_a_change_cannot_be_resealed_with_nothing_left_or_without_a_usable_key(monkeypatch):
    old = _seal().change
    with pytest.raises(ValueError):
        store.reseal_change(old, ())
    monkeypatch.setenv("SSH_ENCRYPTION_KEY", "zz" * 32)
    with pytest.raises(ValueError):
        store.reseal_change(old, OPERATIONS[:1])


def test_replacing_the_operations_rewrites_only_that_rows_ciphertext():
    class Conn:
        def __init__(self):
            self.calls = []

        async def execute(self, sql, *args):
            self.calls.append((sql, args))

    cut = store.reseal_change(_seal().change, OPERATIONS[:1])
    conn = Conn()

    asyncio.run(store.replace_operations(conn, cut))

    ((sql, args),) = conn.calls
    assert sql.startswith("UPDATE staged_changes") and '"id" = $1 AND "deviceKey" = $2' in sql
    assert args == (cut.change.id, ROUTER, cut.payload, cut.nonce)


def test_removing_no_ids_runs_no_sql():
    assert asyncio.run(store.remove(NoSql(), ROUTER, [])) == []


# ---------------------------------------------------------------------------
# Postgres
# ---------------------------------------------------------------------------


async def rows_of(conn, device_key):
    """One router's staged changes as the table holds them, in seq order."""
    return [change for change in await store.list_all(conn) if change.device_key == device_key]


def run_db(body):
    """Run body(conn, suffix) on a real connection and delete this run's rows."""
    import asyncpg

    async def main():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        suffix = os.urandom(4).hex()
        try:
            return await body(conn, suffix)
        finally:
            await conn.execute('DELETE FROM staged_changes WHERE "deviceKey" LIKE $1', f"%-{suffix}.lab:443")
            await conn.execute("DELETE FROM instances WHERE id LIKE $1", f"%-{suffix}")
            await conn.execute("DELETE FROM sites WHERE id LIKE $1", f"%-{suffix}")
            await conn.execute("DELETE FROM organizations WHERE id LIKE $1", f"%-{suffix}")
            await conn.close()

    return asyncio.run(main())


@requires_db
def test_a_change_is_stored_encrypted_and_read_back():
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"
        before = datetime.now(timezone.utc) - timedelta(seconds=1)

        added = await _add(conn, device_key=router)

        row = await conn.fetchrow('SELECT * FROM staged_changes WHERE "id" = $1', added.id)
        assert SECRET not in row["payload"]
        assert SECRET.encode() not in base64.b64decode(row["payload"])
        assert (row["authorId"], row["authorName"], row["authorOrgId"]) == ("u-alice", "Alice", "org-1")
        assert (row["deviceKey"], row["train"], row["feature"], row["instanceId"]) == (router, "rolling", "vpn_ipsec", None)

        listed = await rows_of(conn, router)
        assert listed == [added]
        change = listed[0]
        assert change.operations == OPERATIONS
        assert change.author == ALICE
        assert (change.device_key, change.train, change.feature, change.instance_id) == (router, "rolling", "vpn_ipsec", None)
        assert before <= change.created_at <= datetime.now(timezone.utc) + timedelta(seconds=1)
        assert change.created_at.tzinfo is timezone.utc

    run_db(body)


@requires_db
def test_the_candidate_is_per_router_and_in_the_order_it_was_staged():
    async def body(conn, suffix):
        router, other = f"r-{suffix}.lab:443", f"other-{suffix}.lab:443"
        bob = Author(user_id="u-bob", name="Bob", org_id="org-2")

        first = await _add(conn, device_key=router)
        elsewhere = await _add(conn, device_key=other)
        second = await _add(conn, device_key=router, author=bob, operations=OPERATIONS[1:])
        third = await _add(conn, device_key=router, train="sagitta")
        # Rewrite the first row, so it is no longer first on disk: only ORDER BY keeps it first.
        await conn.execute('UPDATE staged_changes SET "nonce" = "nonce" WHERE "id" = $1', first.id)

        listed = await rows_of(conn, router)
        assert [change.id for change in listed] == [first.id, second.id, third.id]
        assert [change.seq for change in listed] == sorted(change.seq for change in listed)
        assert len({first.id, second.id, third.id, elsewhere.id}) == 4
        assert listed[1].author == bob
        assert listed[1].operations == OPERATIONS[1:]
        assert listed[2].train == "sagitta"
        assert [change.id for change in await rows_of(conn, other)] == [elsewhere.id]
        assert await rows_of(conn, f"none-{suffix}.lab:443") == []
        # The order is seq, not the time shown: a row whose time says "last" stays first.
        await conn.execute(
            'UPDATE staged_changes SET "createdAt" = "createdAt" + interval \'1 day\' WHERE "id" = $1', first.id)
        assert [change.id for change in await rows_of(conn, router)] == [first.id, second.id, third.id]

    run_db(body)


@requires_db
def test_rows_moved_in_the_order_are_listed_without_operations():
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"
        first = await _add(conn, device_key=router)
        second = await _add(conn, device_key=router)
        third = await _add(conn, device_key=router)
        assert first.seq < second.seq < third.seq

        # Swap the first two: each row still holds its own ciphertext.
        await conn.execute('UPDATE staged_changes SET "seq" = -1 WHERE "id" = $1', first.id)
        await conn.execute('UPDATE staged_changes SET "seq" = $1 WHERE "id" = $2', first.seq, second.id)
        await conn.execute('UPDATE staged_changes SET "seq" = $1 WHERE "id" = $2', second.seq, first.id)

        listed = await rows_of(conn, router)
        assert [(change.id, change.operations) for change in listed] == [
            (second.id, None), (first.id, None), (third.id, OPERATIONS),
        ]

    run_db(body)


@requires_db
def test_a_router_cannot_hold_two_changes_at_one_place_in_the_order():
    import asyncpg

    async def body(conn, suffix):
        router, other = f"r-{suffix}.lab:443", f"other-{suffix}.lab:443"
        first = await _add(conn, device_key=router, seq=5)

        with pytest.raises(asyncpg.UniqueViolationError):
            await _add(conn, device_key=router, seq=5)
        # The order is per router.
        elsewhere = await _add(conn, device_key=other, seq=5)

        assert [change.id for change in await rows_of(conn, router)] == [first.id]
        assert [change.id for change in await rows_of(conn, other)] == [elsewhere.id]

    run_db(body)


@requires_db
def test_list_all_gives_each_router_its_changes_in_seq_order():
    async def body(conn, suffix):
        router, other = f"r-{suffix}.lab:443", f"other-{suffix}.lab:443"
        late = await _add(conn, device_key=router, seq=9)
        early = await _add(conn, device_key=router, seq=2)
        elsewhere = await _add(conn, device_key=other, seq=1)
        # Rewrite the early row, so it is last on disk.
        await conn.execute('UPDATE staged_changes SET "nonce" = "nonce" WHERE "id" = $1', early.id)

        assert await rows_of(conn, router) == [early, late]
        assert await rows_of(conn, other) == [elsewhere]

    run_db(body)


@requires_db
def test_a_change_whose_instance_row_is_gone_before_the_insert_is_stored_without_it():
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"

        added = await _add(conn, device_key=router, instance_id=f"deleted-{suffix}")

        assert added.instance_id == f"deleted-{suffix}"
        stored = await rows_of(conn, router)
        assert [(change.id, change.instance_id, change.operations) for change in stored] == [
            (added.id, None, OPERATIONS)
        ]

    run_db(body)


@requires_db
def test_a_change_cut_down_in_its_row_reads_back_with_what_is_left():
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"
        added = await _add(conn, device_key=router)
        other = await _add(conn, device_key=f"o-{suffix}.lab:443")

        await store.replace_operations(conn, store.reseal_change(added, OPERATIONS[:1]))
        # The same id on another router is not touched.
        await store.replace_operations(conn, store.reseal_change(dataclasses.replace(added, device_key=other.device_key), OPERATIONS[:1]))

        assert [change.operations for change in await rows_of(conn, router)] == [OPERATIONS[:1]]
        assert [change.operations for change in await rows_of(conn, other.device_key)] == [OPERATIONS]

    run_db(body)


@requires_db
def test_remove_deletes_only_the_named_changes_of_that_router():
    async def body(conn, suffix):
        router, other = f"r-{suffix}.lab:443", f"other-{suffix}.lab:443"
        first = await _add(conn, device_key=router)
        second = await _add(conn, device_key=router)
        elsewhere = await _add(conn, device_key=other)

        removed = await store.remove(conn, router, [first.id, elsewhere.id, "no-such-id"])

        assert removed == [first.id]
        assert [change.id for change in await rows_of(conn, router)] == [second.id]
        assert [change.id for change in await rows_of(conn, other)] == [elsewhere.id]

    run_db(body)


@requires_db
def test_a_row_sealed_under_another_master_key_is_listed_without_operations(monkeypatch):
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"
        added = await _add(conn, device_key=router)
        monkeypatch.setenv("SSH_ENCRYPTION_KEY", KEY_B)

        listed = await rows_of(conn, router)

        assert [(change.id, change.author, change.operations) for change in listed] == [(added.id, ALICE, None)]
        assert await store.remove(conn, router, [added.id]) == [added.id]

    run_db(body)


@requires_db
@pytest.mark.parametrize(
    "column,value",
    [("authorId", "u-bob"), ("authorName", "Bob"), ("authorOrgId", "org-2"), ("feature", "dashboard"), ("train", "sagitta")],
)
def test_a_row_relabelled_in_the_database_is_listed_without_operations(column, value):
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"
        added = await _add(conn, device_key=router)
        assert (await rows_of(conn, router))[0].operations == OPERATIONS

        await conn.execute(f'UPDATE staged_changes SET "{column}" = $1 WHERE "id" = $2', value, added.id)

        assert [change.operations for change in await rows_of(conn, router)] == [None]

    run_db(body)


@requires_db
def test_a_row_moved_in_time_or_to_another_router_is_listed_without_operations():
    async def body(conn, suffix):
        router, other = f"r-{suffix}.lab:443", f"other-{suffix}.lab:443"
        first = await _add(conn, device_key=router)
        second = await _add(conn, device_key=router)

        await conn.execute(
            'UPDATE staged_changes SET "createdAt" = "createdAt" - interval \'1 day\' WHERE "id" = $1', first.id)
        await conn.execute('UPDATE staged_changes SET "deviceKey" = $1 WHERE "id" = $2', other, second.id)

        assert [change.operations for change in await rows_of(conn, router)] == [None]
        assert [change.operations for change in await rows_of(conn, other)] == [None]

    run_db(body)


@requires_db
def test_listing_without_a_usable_master_key_is_an_error(monkeypatch):
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"
        await _add(conn, device_key=router)
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")

        with pytest.raises(ValueError):
            await store.list_all(conn)

    run_db(body)


@requires_db
def test_a_change_outlives_the_instance_row_it_was_staged_from():
    async def body(conn, suffix):
        org, site, instance = f"org-{suffix}", f"site-{suffix}", f"inst-{suffix}"
        router = f"r-{suffix}.lab:443"
        await conn.execute('INSERT INTO organizations (id, name, "updatedAt") VALUES ($1, $1, now())', org)
        await conn.execute('INSERT INTO sites (id, name, "orgId", "updatedAt") VALUES ($1, $1, $2, now())', site, org)
        await conn.execute(
            'INSERT INTO instances (id, "siteId", name, host, username, password, "updatedAt") '
            "VALUES ($1, $2, $1, $3, '', '', now())",
            instance, site, f"r-{suffix}.lab",
        )
        added = await _add(conn, device_key=router, instance_id=instance)
        assert [change.instance_id for change in await rows_of(conn, router)] == [instance]

        await conn.execute("DELETE FROM instances WHERE id = $1", instance)

        listed = await rows_of(conn, router)
        assert [(change.id, change.instance_id, change.operations) for change in listed] == [(added.id, None, OPERATIONS)]

    run_db(body)


@requires_db
def test_the_stored_time_is_the_time_the_ciphertext_is_tied_to():
    async def body(conn, suffix):
        router = f"r-{suffix}.lab:443"
        for _ in range(5):
            added = await _add(conn, device_key=router)
            assert added.created_at.microsecond % 1000 == 0
            assert added.operations == OPERATIONS

    run_db(body)


def test_staged_changes_are_left_out_of_a_backup():
    from routers.session.session import BACKUP_EXCLUDED_TABLES, BACKUP_TABLES

    assert "staged_changes" in BACKUP_EXCLUDED_TABLES
    assert "staged_changes" not in BACKUP_TABLES
