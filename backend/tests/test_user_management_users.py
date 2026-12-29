"""The users of user management: the instances their grants reach, and the letter case their emails are stored in."""

import asyncio
import base64
import hashlib
import hmac
import os
import re
import threading
from pathlib import Path

import asyncpg
import pytest

import user_emails

requires_db = pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="user list test needs DATABASE_URL")

SECRET = b"user-list-secret"

LOWER_CASE_MIGRATION = (
    Path(__file__).resolve().parents[2] / "frontend" / "prisma" / "migrations"
    / "20261227120000_lower_case_user_emails" / "migration.sql")

INSTANCES = {"uc_a": ["uc_a1", "uc_a2", "uc_a3"], "uc_b": ["uc_b1", "uc_b2"], "uc_empty": []}

# user: (granted sites, granted instances, instances the grants reach)
GRANTS = {
    "uc_none": ([], [], 0),
    "uc_instance": ([], ["uc_a1"], 1),
    "uc_site": (["uc_a"], [], 3),
    "uc_overlap": (["uc_a"], ["uc_a1"], 3),
    "uc_mixed": (["uc_a"], ["uc_b1"], 4),
    "uc_two_sites": (["uc_a", "uc_b"], [], 5),
    "uc_empty_site": (["uc_empty"], [], 0),
}


async def _cleanup(conn):
    await conn.execute("DELETE FROM users WHERE id LIKE 'uc\\_%'")
    await conn.execute("DELETE FROM sites WHERE id LIKE 'uc\\_%'")


async def _seed(conn):
    await _cleanup(conn)
    for site, instances in INSTANCES.items():
        await conn.execute(
            'INSERT INTO sites (id,name,"orgId","updatedAt") VALUES ($1,$1,\'default\',NOW())', site)
        for instance in instances:
            await conn.execute(
                'INSERT INTO instances (id,"siteId",name,host,username,password,"updatedAt")'
                " VALUES ($1,$2,$1,'192.0.2.1','vyos','enc-placeholder',NOW())", instance, site)
    for user, role in [("uc_admin", "ADMIN"), *((user, "VIEWER") for user in GRANTS)]:
        await conn.execute(
            'INSERT INTO users (id,email,name,role,"emailVerified","createdAt","updatedAt")'
            " VALUES ($1,$1 || '@t.test',$1,$2,true,NOW(),NOW())", user, role)
    await conn.execute(
        'INSERT INTO sessions (id,token,"userId","expiresAt","createdAt","updatedAt")'
        " VALUES ('uc_s','uc_token','uc_admin',NOW()+interval '1 h',NOW(),NOW())")
    for user, (sites, instances, _) in GRANTS.items():
        for site, instance in [*((s, None) for s in sites), *((None, i) for i in instances)]:
            await conn.execute(
                'INSERT INTO user_instance_roles (id,"userId","siteId","instanceId",role,"updatedAt","assignedBy")'
                " VALUES (gen_random_uuid()::text,$1,$2,$3,'VIEWER',NOW(),'uc_admin')", user, site, instance)


def _run(step):
    async def connected():
        conn = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            await step(conn)
        finally:
            await conn.close()

    asyncio.run(connected())


def _sql(statement):
    _run(lambda conn: conn.execute(statement))


@pytest.fixture
def client(monkeypatch):
    """The app with the seeded users, called as their administrator."""
    import session_cookie
    from app import app
    from fastapi.testclient import TestClient

    monkeypatch.setattr(session_cookie, "_secret", SECRET)

    signature = base64.b64encode(hmac.new(SECRET, b"uc_token", hashlib.sha256).digest()).decode()
    _run(_seed)
    try:
        with TestClient(app) as test_client:
            test_client.cookies.set("better-auth.session_token", f"uc_token.{signature}")
            yield test_client
    finally:
        _run(_cleanup)


@requires_db
def test_instance_count_covers_whole_site_grants(client):
    users = client.get("/user-management/users").json()
    # One row per user, however many instances the grants join to.
    shown = [(user["id"], user["instance_count"]) for user in users if user["id"] in GRANTS]
    assert sorted(shown) == sorted((user, reached) for user, (_, _, reached) in GRANTS.items())


@requires_db
def test_an_edit_saves_the_email_in_the_case_the_sign_in_looks_up(client):
    def edit(user, email):
        return client.put(f"/user-management/users/{user}", json={"email": email})

    saved = edit("uc_none", "Jane.Doe@Example.com")
    assert (saved.status_code, saved.json()["email"]) == (200, "jane.doe@example.com")
    # Another user's email is taken in any letter case; the user's own is not.
    taken = edit("uc_site", "JANE.DOE@example.com")
    assert (taken.status_code, taken.json()["detail"]) == (400, "Email already exists")
    assert edit("uc_none", "JANE.DOE@example.com").json()["email"] == "jane.doe@example.com"


@requires_db
def test_an_edit_does_not_take_an_email_stored_with_capitals(client):
    # Edits once saved the letter case as typed.
    _sql("UPDATE users SET email = 'New.Case@example.com' WHERE id = 'uc_site'")
    taken = client.put("/user-management/users/uc_none", json={"email": "new.case@example.com"})
    assert (taken.status_code, taken.json()["detail"]) == (400, "Email already exists")


@requires_db
def test_an_email_taken_after_the_check_is_answered_as_taken(client):
    # The unique index refuses what the check could not see: another save that got there first.
    _sql("UPDATE users SET email = 'race@example.com' WHERE id = 'uc_site'")
    real = asyncpg.Connection.fetchval

    async def blind(self, query, *args, **kwargs):
        if "lower(email)" in query:
            return None
        return await real(self, query, *args, **kwargs)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(asyncpg.Connection, "fetchval", blind)
        taken = client.put("/user-management/users/uc_none", json={"email": "race@example.com"})
    assert (taken.status_code, taken.json()["detail"]) == (400, "Email already exists")


@requires_db
def test_a_refused_email_is_answered_with_a_list_that_names_the_field(client):
    # What the user form's `saveRefusalKey` reads.
    refused = client.put("/user-management/users/uc_none", json={"email": "jane@lab.local"})
    assert refused.status_code == 422
    assert [item["loc"][-1] for item in refused.json()["detail"]] == ["email"]


@requires_db
@pytest.mark.parametrize("email", [
    "a!b@example.com", "ädmin@example.com", "jane@exämple.com", "jane@example.c", "Jane <a!b@example.com>",
])
def test_an_edit_does_not_save_an_email_the_sign_in_refuses(client, email):
    refused = client.put("/user-management/users/uc_none", json={"name": "Jane", "email": email})
    assert refused.status_code == 422
    assert [item["loc"][-1] for item in refused.json()["detail"]] == ["email"]
    stored = next(user for user in client.get("/user-management/users").json() if user["id"] == "uc_none")
    assert (stored["name"], stored["email"]) == ("uc_none", "uc_none@t.test")


@requires_db
@pytest.mark.parametrize("email", ["o'brien+lab_1@mail.example.co.uk", "jane@home.lan"])
def test_an_edit_saves_the_unusual_emails_the_sign_in_takes(client, email):
    saved = client.put("/user-management/users/uc_none", json={"email": email})
    assert (saved.status_code, saved.json()["email"]) == (200, email)


def _emails(*users):
    found = {}

    async def read(conn):
        rows = await conn.fetch("SELECT id, email FROM users WHERE id = ANY($1::text[])", list(users))
        found.update({row["id"]: row["email"] for row in rows})

    _run(read)
    return [found[user] for user in users]


@requires_db
def test_the_migration_lower_cases_only_the_emails_no_other_user_has(client):
    users = {
        "uc_none": "Jane.Doe@Example.com",
        "uc_site": "sam@example.com",  # signs in today and keeps the address
        "uc_mixed": "Sam@example.com",
        "uc_instance": "Kim@example.com",  # neither can be told to be the owner
        "uc_overlap": "kIM@example.com",
    }
    for user, email in users.items():
        _sql(f"UPDATE users SET email = '{email}' WHERE id = '{user}'")
    for _ in range(2):
        _sql(LOWER_CASE_MIGRATION.read_text(encoding="utf-8"))
        assert _emails(*users) == ["jane.doe@example.com", *list(users.values())[1:]]


def test_the_statement_run_after_a_write_is_the_one_of_the_migration():
    def statement(sql):
        return " ".join(re.sub(r"--.*", "", sql).replace('"users"', "users").replace('"email"', "email")
                        .replace('"id"', "id").rstrip().rstrip(";").split())

    assert statement(user_emails.LOWER_CASE_EMAILS) == statement(LOWER_CASE_MIGRATION.read_text(encoding="utf-8"))


def _twins():
    """Two users whose emails differ in capitals only, as the migration leaves them."""
    _sql("UPDATE users SET email = 'Kim@example.com' WHERE id = 'uc_instance'")
    _sql("UPDATE users SET email = 'kIM@example.com' WHERE id = 'uc_overlap'")


@requires_db
def test_a_restore_does_not_bring_emails_with_capitals_back(client):
    _sql("UPDATE users SET email = 'Jane.Doe@Example.com' WHERE id = 'uc_none'")
    _twins()
    backup = client.post("/session/backup", json={"passphrase": "pw"})
    _sql("UPDATE users SET email = 'jane.doe@example.com' WHERE id = 'uc_none'")

    restored = client.post(
        "/session/restore", files={"file": ("b.vymgr", backup.content)},
        data={"passphrase": "pw", "mode": "merge", "confirm": "merge"})
    assert (restored.status_code, restored.json()["data"]["skipped"]) == (200, {})
    assert _emails("uc_none", "uc_instance", "uc_overlap") == [
        "jane.doe@example.com", "Kim@example.com", "kIM@example.com"]


@requires_db
def test_deleting_one_of_two_users_with_an_email_lets_the_other_sign_in(client):
    _twins()
    assert client.delete("/user-management/users/uc_overlap").status_code == 200
    assert _emails("uc_instance") == ["kim@example.com"]


@requires_db
def test_moving_one_of_two_users_off_an_email_lets_the_other_sign_in(client):
    _twins()
    moved = client.put("/user-management/users/uc_overlap", json={"email": "Other@example.com"})
    assert (moved.status_code, moved.json()["email"]) == (200, "other@example.com")
    assert _emails("uc_instance", "uc_overlap") == ["kim@example.com", "other@example.com"]


def _warnings(caplog):
    return [record.getMessage() for record in caplog.records if record.name == "user_emails"]


@requires_db
def test_the_lower_casing_gives_up_while_another_save_holds_a_user(client, caplog):
    _twins()
    held, done = threading.Event(), threading.Event()

    async def hold(conn):
        async with conn.transaction():
            await conn.execute("SELECT 1 FROM users WHERE id = 'uc_instance' FOR UPDATE")
            held.set()
            await asyncio.to_thread(done.wait, 20)

    holder = threading.Thread(target=_run, args=(hold,))
    holder.start()
    try:
        assert held.wait(10)
        with caplog.at_level("WARNING", logger="user_emails"):
            assert client.delete("/user-management/users/uc_overlap").status_code == 200
    finally:
        done.set()
        holder.join()
    # The delete stands; the next write lower-cases.
    assert _warnings(caplog) == ["Stored emails were left in their letter case: LockNotAvailableError"]
    assert _emails("uc_instance") == ["Kim@example.com"]
    assert client.delete("/user-management/users/uc_none").status_code == 200
    assert _emails("uc_instance") == ["kim@example.com"]


@requires_db
def test_a_delete_stands_when_the_lower_casing_fails(client, monkeypatch, caplog):
    # Whatever Postgres refuses the statement for: here an address another user has.
    monkeypatch.setattr(
        user_emails, "LOWER_CASE_EMAILS", "UPDATE users SET email = 'uc_site@t.test' WHERE id = 'uc_none'")
    with caplog.at_level("WARNING", logger="user_emails"):
        assert client.delete("/user-management/users/uc_overlap").status_code == 200
    assert _warnings(caplog) == ["Stored emails were left in their letter case: UniqueViolationError"]
    listed = {user["id"]: user["email"] for user in client.get("/user-management/users").json()}
    assert "uc_overlap" not in listed and listed["uc_none"] == "uc_none@t.test"


@requires_db
def test_a_restore_stands_when_the_lower_casing_fails(client, monkeypatch, caplog):
    backup = client.post("/session/backup", json={"passphrase": "pw"})
    _sql("UPDATE users SET name = 'changed' WHERE id = 'uc_site'")
    monkeypatch.setattr(
        user_emails, "LOWER_CASE_EMAILS", "UPDATE users SET email = 'uc_site@t.test' WHERE id = 'uc_none'")
    with caplog.at_level("WARNING", logger="user_emails"):
        restored = client.post(
            "/session/restore", files={"file": ("b.vymgr", backup.content)},
            data={"passphrase": "pw", "mode": "merge", "confirm": "merge"})
    assert restored.status_code == 200, restored.text
    assert _warnings(caplog) == ["Stored emails were left in their letter case: UniqueViolationError"]
    listed = {user["id"]: user["name"] for user in client.get("/user-management/users").json()}
    assert listed["uc_site"] == "uc_site"


@requires_db
def test_a_save_that_waits_for_the_deleted_user_is_not_ended_by_the_lower_casing(client):
    """The other save holds the row the lower-casing wants and waits for the deleted user's row
    from 0.3 s on; the delete is through at 1 s. Inside the delete's transaction the lower-casing
    would wait for that save from then on, and Postgres, looking for a deadlock at 1.3 s, would end it."""
    _twins()
    _sql('INSERT INTO sessions (id,token,"userId","expiresAt","createdAt","updatedAt")'
         " VALUES ('uc_slow','uc_slow','uc_overlap',NOW()+interval '1 h',NOW(),NOW())")
    slowed, held, deleting = threading.Event(), threading.Event(), threading.Event()
    failed = []

    async def slow_the_delete(conn):
        # The delete of the user waits here for its cascade, holding the user's row.
        async with conn.transaction():
            await conn.execute("SELECT 1 FROM sessions WHERE id = 'uc_slow' FOR UPDATE")
            slowed.set()
            await asyncio.to_thread(deleting.wait, 10)
            await asyncio.sleep(1.0)

    async def other_save(conn):
        try:
            async with conn.transaction():
                await conn.execute("UPDATE users SET name = 'Kim' WHERE id = 'uc_instance'")
                held.set()
                await asyncio.to_thread(deleting.wait, 10)
                await asyncio.sleep(0.3)
                await conn.execute("UPDATE users SET name = 'kim' WHERE id = 'uc_overlap'")
        except asyncpg.PostgresError as ended:
            failed.append(type(ended).__name__)

    threads = [threading.Thread(target=_run, args=(step,)) for step in (slow_the_delete, other_save)]
    for thread in threads:
        thread.start()
    try:
        assert slowed.wait(10) and held.wait(10)
        deleting.set()
        deleted = client.delete("/user-management/users/uc_overlap")
    finally:
        deleting.set()
        for thread in threads:
            thread.join()
    assert (deleted.status_code, failed) == (200, [])


def _beside(save, request):
    """Run `save(conn, ready, begun)` on a connection of its own beside `request()`.

    `save` sets `ready` once it holds what it is to hold; `begun` is set when the
    lower-casing of the request begins. Returns the answer and what ended the save, if anything.
    """
    ready, begun, ended = threading.Event(), threading.Event(), []
    real = asyncpg.Connection.execute

    async def noticed(self, query, *args, **kwargs):
        if query.startswith("SET LOCAL lock_timeout"):
            begun.set()
        return await real(self, query, *args, **kwargs)

    async def other(conn):
        try:
            await save(conn, ready, begun)
        except asyncpg.PostgresError as stopped:
            ended.append(type(stopped).__name__)
        finally:
            ready.set()

    thread = threading.Thread(target=_run, args=(other,))
    thread.start()
    try:
        assert ready.wait(10)
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(asyncpg.Connection, "execute", noticed)
            answer = request()
    finally:
        begun.set()
        thread.join()
    return answer, ended


@requires_db
def test_a_user_added_while_the_lower_casing_waits_keeps_both_emails_as_stored(client):
    """A restore has rewritten one user of a pair when the other is deleted, and adds that one
    again while the lower-casing waits: the statement must see the user added, not the table as
    it was when it began to wait."""
    _twins()

    async def restore(conn, ready, begun):
        async with conn.transaction():
            await conn.execute("UPDATE users SET name = 'Kim' WHERE id = 'uc_instance'")
            ready.set()
            await asyncio.to_thread(begun.wait, 10)
            await asyncio.sleep(0.1)
            await conn.execute(
                'INSERT INTO users (id,email,name,role,"emailVerified","createdAt","updatedAt")'
                " VALUES ('uc_again','kIM@example.com','uc_again','VIEWER',true,NOW(),NOW())")

    deleted, ended = _beside(restore, lambda: client.delete("/user-management/users/uc_overlap"))
    assert (deleted.status_code, ended) == (200, [])
    assert _emails("uc_instance", "uc_again") == ["Kim@example.com", "kIM@example.com"]


@requires_db
def test_the_lower_casing_waits_once_for_all_other_saves_not_once_for_each(client, caplog):
    """Two saves hold one user each, for 0.35 s and for 0.8 s after the lower-casing begins. One
    wait for both ends at the limit; a wait for each row in turn would get both, having waited
    longer than the limit in all while it held the first."""
    _sql("UPDATE users SET email = 'Jane.Doe@Example.com' WHERE id = 'uc_none'")
    _sql("UPDATE users SET email = 'Sam@Example.com' WHERE id = 'uc_site'")

    def hold(user, seconds):
        async def save(conn, ready, begun):
            async with conn.transaction():
                await conn.execute("UPDATE users SET name = name WHERE id = $1", user)
                ready.set()
                await asyncio.to_thread(begun.wait, 10)
                await asyncio.sleep(seconds)
        return save

    def delete_beside_the_longer_save():
        return _beside(hold("uc_site", 0.8), lambda: client.delete("/user-management/users/uc_overlap"))

    with caplog.at_level("WARNING", logger="user_emails"):
        (deleted, longer), shorter = _beside(hold("uc_none", 0.35), delete_beside_the_longer_save)
    assert (deleted.status_code, longer, shorter) == (200, [], [])
    assert _warnings(caplog) == ["Stored emails were left in their letter case: LockNotAvailableError"]
    assert _emails("uc_none", "uc_site") == ["Jane.Doe@Example.com", "Sam@Example.com"]


@requires_db
def test_a_restore_that_takes_the_caller_out_of_the_administrators_still_lower_cases(client):
    """The caller is in two organizations and the backup holds them as a viewer: no one
    organization could be told for them once the restore is through, and none is needed."""
    from backup_crypto import decrypt_backup, encrypt_backup

    _sql("""INSERT INTO organizations (id,name,"createdAt","updatedAt") VALUES ('uc_org','uc_org',NOW(),NOW())""")
    try:
        _sql('INSERT INTO org_memberships (id,"userId","orgId","updatedAt")'
             " SELECT 'uc_m_' || o.id, 'uc_admin', o.id, NOW() FROM organizations o"
             ' ON CONFLICT ("userId","orgId") DO NOTHING')
        payload = decrypt_backup(client.post("/session/backup", json={"passphrase": "pw"}).content, "pw")
        for user in payload["tables"]["users"]:
            if user["id"] == "uc_admin":
                user["role"] = "VIEWER"
            if user["id"] == "uc_none":
                user["email"] = "Jane.Doe@Example.com"
        restored = client.post(
            "/session/restore", files={"file": ("b.vymgr", encrypt_backup(payload, "pw"))},
            data={"passphrase": "pw", "mode": "merge", "confirm": "merge"})
        assert restored.status_code == 200, restored.text
        assert _emails("uc_none") == ["jane.doe@example.com"]
    finally:
        _sql("DELETE FROM organizations WHERE id = 'uc_org'")


@requires_db
def test_an_edit_of_a_user_deleted_meanwhile_is_answered_as_not_found(client):
    real = asyncpg.Connection.execute

    async def deleted_first(self, query, *args, **kwargs):
        if query.startswith("UPDATE users SET"):
            await real(self, "DELETE FROM users WHERE id = 'uc_none'")
        return await real(self, query, *args, **kwargs)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(asyncpg.Connection, "execute", deleted_first)
        gone = client.put("/user-management/users/uc_none", json={"name": "Jane"})
    assert (gone.status_code, gone.json()["detail"]) == (404, "User not found")
