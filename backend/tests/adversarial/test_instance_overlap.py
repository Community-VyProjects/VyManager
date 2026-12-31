"""Changes of an instance that overlap: each request waits for the row another one is changing."""

import asyncio
import os
import threading
from typing import Any, List

import asyncpg
import pytest

from conftest import IDS, as_user

INSTANCE = f"/session/instances/{IDS['instance_a']}"


async def _some_request_waits(conn, how: str) -> bool:
    """Whether a query of this database comes to wait this way, asked for ten seconds at most."""
    for _ in range(200):
        if await conn.fetchval(
            f"SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND {how})"
        ):
            return True
        await asyncio.sleep(0.05)
    return False


async def _while_uncommitted(statements, send) -> Any:
    """Run the statements, have ``send`` wait for them in a thread, commit, and give its answer."""
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        answers: List[Any] = []
        thread = threading.Thread(target=lambda: answers.append(send()))
        async with conn.transaction():
            for statement in statements:
                await conn.execute(*statement)
            thread.start()
            waited = await _some_request_waits(conn, "wait_event_type = 'Lock'")
        await asyncio.to_thread(thread.join, 20)
        assert waited and answers
        return answers[0]
    finally:
        await conn.close()


async def _execute(*statement) -> None:
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        await conn.execute(*statement)
    finally:
        await conn.close()


async def _edit_is_in_its_first_write() -> bool:
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        return await _some_request_waits(conn, "wait_event = 'PgSleep'")
    finally:
        await conn.close()


def _run(*statements, send):
    return asyncio.run(_while_uncommitted(statements, send))


@pytest.fixture
def browser(adversarial_world):
    """The administrator's browser; the instance is put back afterwards."""
    yield as_user(adversarial_world, "sys")
    asyncio.run(_execute(
        'UPDATE instances SET host = $2, name = $3, "siteId" = $4, "apiKey" = NULL WHERE id = $1',
        IDS["instance_a"], "192.0.2.31", "adv-router-a1", IDS["site_a"]))


def test_the_address_compared_is_the_one_being_changed(browser):
    """Another request moves the row to a new address with its key: the old address without one is refused."""
    answer = _run(
        ('UPDATE instances SET host = $2, "apiKey" = $3 WHERE id = $1', IDS["instance_a"], "198.51.100.9", "new"),
        send=lambda: browser.put(INSTANCE, json={"host": "192.0.2.31"}),
    )
    assert (answer.status_code, "API key" in answer.json()["detail"]) == (400, True)


def test_an_edit_that_waits_for_a_move_is_saved(browser):
    moved = ('UPDATE instances SET "siteId" = $2 WHERE id = $1', IDS["instance_a"], IDS["site_b"])
    answer = _run(moved, send=lambda: browser.put(INSTANCE, json={"name": "adv-renamed"}))
    assert answer.status_code == 200
    assert (answer.json()["name"], answer.json()["site_id"]) == ("adv-renamed", IDS["site_b"])


def test_a_managed_instance_that_waits_for_a_move_is_found(browser):
    moved = ('UPDATE instances SET "siteId" = $2 WHERE id = $1', IDS["instance_a"], IDS["site_b"])
    answer = _run(moved, send=lambda: browser.post(
        f"/vyos/monitoring{INSTANCE.removeprefix('/session')}/ssh-host-key/reset"))
    assert answer.status_code == 200


NEW_SITE = """INSERT INTO sites (id, name, "orgId", "createdAt", "updatedAt")
              VALUES ('s_adv_gone', 'Adversarial Gone', $1, NOW(), NOW())"""


@pytest.fixture
def leaving_site(browser):
    asyncio.run(_execute(NEW_SITE, IDS["org_a"]))
    yield "s_adv_gone"
    asyncio.run(_execute("DELETE FROM sites WHERE id = 's_adv_gone'"))


@pytest.mark.parametrize("send, detail", [
    (lambda browser, site: browser.put(INSTANCE, json={"site_id": site}), "Target site not found"),
    (lambda browser, site: browser.post("/session/instances", json={
        "site_id": site, "name": "adv-late", "host": "192.0.2.40", "api_key": "k", "vyos_version": "1.5",
    }), "Site not found"),
], ids=["move", "create"])
def test_a_site_deleted_meanwhile_is_not_found(browser, leaving_site, send, detail):
    answer = _run(("DELETE FROM sites WHERE id = $1", leaving_site), send=lambda: send(browser, leaving_site))
    assert (answer.status_code, answer.json()["detail"]) == (404, detail)


@pytest.fixture
def late_instance(browser):
    """An instance of a test's own, in the first site; it goes with the site it is deleted with."""
    asyncio.run(_execute(
        """INSERT INTO instances (id, "siteId", name, host, username, password, "createdAt", "updatedAt")
           VALUES ('i_adv_late', $1, 'adv-late', '192.0.2.41', 'vyos', '', NOW(), NOW())""", IDS["site_a"]))
    yield "i_adv_late"
    asyncio.run(_execute("DELETE FROM instances WHERE id = 'i_adv_late'"))


def test_an_edit_while_its_site_waits_to_be_deleted_is_no_deadlock(browser, leaving_site, late_instance):
    """The delete holds the site and waits for the instance, whose edit must not wait for the site.

    The edit runs between the two for real: a trigger holds its first write of the row.
    """
    moved = browser.put(f"/session/instances/{late_instance}", json={"site_id": leaving_site})
    assert moved.status_code == 200
    asyncio.run(_execute(
        """CREATE FUNCTION adv_slow() RETURNS trigger AS $$ BEGIN PERFORM pg_sleep(1); RETURN NULL; END $$
           LANGUAGE plpgsql"""))
    asyncio.run(_execute(
        "CREATE TRIGGER adv_slow AFTER UPDATE ON instances FOR EACH STATEMENT EXECUTE FUNCTION adv_slow()"))
    try:
        answers: List[Any] = []
        edit = threading.Thread(target=lambda: answers.append(browser.put(
            f"/session/instances/{late_instance}", json={"ssh_username": "ops", "name": "adv-late-2"})))
        edit.start()
        assert asyncio.run(_edit_is_in_its_first_write())
        deleted = browser.delete(f"/session/sites/{leaving_site}")
        edit.join(20)
    finally:
        asyncio.run(_execute("DROP TRIGGER adv_slow ON instances"))
        asyncio.run(_execute("DROP FUNCTION adv_slow()"))
    assert (answers[0].status_code, deleted.status_code) == (200, 200)


def test_an_instance_moved_in_meanwhile_is_retired_with_the_site(
    browser, leaving_site, late_instance, monkeypatch,
):
    from routers.session import session as session_router

    retired: List[str] = []
    monkeypatch.setattr(
        session_router, "_retire_once_committed", lambda _request, ids: retired.extend(ids))

    answer = _run(
        ('UPDATE instances SET "siteId" = $2 WHERE id = $1', late_instance, leaving_site),
        send=lambda: browser.delete(f"/session/sites/{leaving_site}"),
    )
    assert answer.status_code == 200
    assert retired == [late_instance]
