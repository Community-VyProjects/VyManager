"""One sign-in and one recheck for the console and the monitoring WebSocket (#2335)."""

import asyncio
import re
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest

import stream_auth
from middleware import session as session_middleware
from rbac_permissions import FeatureGroup, PermissionLevel
from routers.console import console
from routers.monitoring import monitoring

LIVE = {"user_id": "user-1", "in_date": True}
EXPIRED = {"user_id": "user-1", "in_date": False}
ROW = {"instanceId": "inst-1", "sessionToken": "login-a"}
NO_INSTANCE = "No active instance. Connect to an instance first."


class _Conn:
    def __init__(self, login, row):
        self.login, self.row, self.asked = login, row, []

    async def fetchrow(self, query, *args):
        table = re.search(r"FROM (\w+)", query)
        assert table
        self.asked.append((table.group(1), args))
        return {"sessions": self.login, "active_sessions": self.row}[table.group(1)]


def _socket(pool="pool"):
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db_pool=pool)), state=SimpleNamespace())


@pytest.fixture
def signed(monkeypatch):
    """The login token of the cookie, and the connection the sign-in reads on."""
    def prepare(token="login-a", login=LIVE, row=ROW):
        conn = _Conn(login, row)

        @asynccontextmanager
        async def ws_conn(websocket):
            yield conn

        monkeypatch.setattr(session_middleware, "login_token", lambda request: token)
        monkeypatch.setattr(stream_auth, "login_token", lambda request: token)
        monkeypatch.setattr(stream_auth, "ws_conn", ws_conn)
        return conn

    return prepare


def test_the_sign_in_answers_who_and_which_instance(signed):
    conn = signed()
    assert asyncio.run(stream_auth.sign_in_websocket(_socket())) == stream_auth.SignedIn("user-1", "inst-1")
    assert conn.asked == [("sessions", ("login-a",)), ("active_sessions", ("user-1",))]


def test_a_row_without_a_login_is_taken_as_it_is(signed):
    signed(row={"instanceId": "inst-1", "sessionToken": None})
    assert asyncio.run(stream_auth.sign_in_websocket(_socket())).instance_id == "inst-1"


@pytest.mark.parametrize("answers, pool, reason", [
    ({}, None, "Database not available"),
    ({"token": None}, "pool", "Not authenticated"),
    ({"login": None}, "pool", "Session revoked"),
    ({"login": EXPIRED}, "pool", "Session expired"),
    ({"row": None}, "pool", NO_INSTANCE),
    ({"row": {"instanceId": "inst-1", "sessionToken": "login-b"}}, "pool", NO_INSTANCE),  # another device's connection
])
def test_the_sign_in_refuses(signed, answers, pool, reason):
    signed(**answers)
    with pytest.raises(stream_auth.SignInRefused) as refused:
        asyncio.run(stream_auth.sign_in_websocket(_socket(pool)))
    assert refused.value.reason == reason


# ---------------------------------------------------------------------------
# The same questions, asked again
# ---------------------------------------------------------------------------

@pytest.fixture
def access(monkeypatch):
    """What the recheck finds, and what it asked."""
    state = {"login": LIVE, "allowed": True, "holds": True, "asked": []}

    @asynccontextmanager
    async def ws_org_conn(websocket, user_id, instance_id):
        state["asked"].append(("conn", user_id, instance_id))
        if state.get("down"):
            raise RuntimeError("database unavailable")
        yield "conn"

    async def read_login(conn, websocket):
        return state["login"]

    async def check_permission(conn, user_id, instance_id, feature, level):
        state["asked"].append(("permission", user_id, instance_id, feature, level))
        return state["allowed"]

    async def still_acts_on(conn, websocket, user_id, instance_id):
        state["asked"].append(("holds", user_id, instance_id))
        return state["holds"]

    monkeypatch.setattr(stream_auth, "ws_org_conn", ws_org_conn)
    monkeypatch.setattr(stream_auth, "read_login", read_login)
    monkeypatch.setattr(stream_auth, "check_permission", check_permission)
    monkeypatch.setattr(stream_auth, "still_acts_on", still_acts_on)
    return state


def _reason():
    return asyncio.run(stream_auth.stream_close_reason(_socket(), "user-1", "inst-1", FeatureGroup.MONITORING))


def test_a_stream_goes_on_while_login_permission_and_connection_hold(access):
    assert _reason() is None
    assert access["asked"] == [
        ("conn", "user-1", "inst-1"),
        ("permission", "user-1", "inst-1", FeatureGroup.MONITORING, PermissionLevel.WRITE),
        ("holds", "user-1", "inst-1"),
    ]


@pytest.mark.parametrize("found, reason", [
    ({"login": None, "allowed": False, "holds": False}, "Session revoked"),
    ({"login": EXPIRED, "holds": False}, "Session expired"),
    ({"allowed": False, "holds": False}, "Permissions revoked"),  # a removed grant also ends the hold
    ({"holds": False}, "Active instance removed"),
    ({"down": True}, "Authorization check failed"),
])
def test_a_stream_ends_with_the_first_reason_found(access, found, reason):
    access.update(found)
    assert _reason() == reason


@pytest.fixture
def bus(monkeypatch):
    queues = []

    def subscribe():
        queues.append(asyncio.Queue())
        return queues[-1]

    monkeypatch.setattr(stream_auth.revocation_bus, "subscribe", subscribe)
    monkeypatch.setattr(stream_auth.revocation_bus, "unsubscribe", queues.remove)
    return queues


def _watch(monkeypatch, bus, reasons, clock, payloads=()):
    """Run the watch until it returns: the close reasons it gave, and how often it asked."""
    closed, asked = [], []

    async def close_reason(*args):
        asked.append(args[1:])
        return reasons.pop(0)

    async def on_close(reason):
        closed.append(reason)

    async def scenario():
        watch = asyncio.create_task(stream_auth.watch_stream_access(
            _socket(), "user-1", "inst-1", FeatureGroup.SSH_CONSOLE, on_close))
        while not bus and not watch.done():
            await asyncio.sleep(0)
        for payload in payloads:
            bus[0].put_nowait(payload)
        await asyncio.wait_for(watch, timeout=5)

    monkeypatch.setattr(stream_auth, "stream_close_reason", close_reason)
    monkeypatch.setattr(stream_auth, "RecheckClock", clock)
    asyncio.run(scenario())
    assert bus == []
    return closed, asked


def test_the_watch_asks_again_on_every_deadline(monkeypatch, bus):
    real = stream_auth.RecheckClock
    closed, asked = _watch(monkeypatch, bus, [None, None, "Session expired"], lambda: real(every=0.01))
    assert closed == ["Session expired"]
    assert asked == [("user-1", "inst-1", FeatureGroup.SSH_CONSOLE)] * 3


def test_the_watch_asks_at_once_on_a_matching_revocation_only(monkeypatch, bus):
    closed, asked = _watch(
        monkeypatch, bus, [None, "Permissions revoked"], stream_auth.RecheckClock,
        ["user:other", "user:user-1", "instance:other", "instance:inst-1"])
    assert closed == ["Permissions revoked"]
    assert len(asked) == 2


def test_unrelated_revocations_do_not_put_the_deadline_off(monkeypatch, bus):
    asks = iter([False, False, True])

    class Clock:
        def remaining(self):
            return 30.0

        def due(self):
            return next(asks)

    closed, asked = _watch(monkeypatch, bus, ["Active instance removed"], Clock, ["user:other"] * 3)
    assert closed == ["Active instance removed"]
    assert len(asked) == 1


# ---------------------------------------------------------------------------
# Both WebSockets
# ---------------------------------------------------------------------------

class _Socket:
    headers = {"origin": "https://app.example"}

    def __init__(self):
        self.sent, self.closed, self.asked = [], False, False

    async def accept(self):
        return None

    async def send_json(self, data):
        self.sent.append(data)

    async def close(self, code=None):
        self.closed = True

    async def receive_json(self):
        if not self.asked:
            self.asked = True
            return {"command": "anything", "params": {}}
        return await asyncio.Event().wait()


SOCKETS = [
    pytest.param(console, console.websocket_console, FeatureGroup.SSH_CONSOLE,
                 lambda reason: {"type": "error", "message": reason},
                 lambda reason: {"type": "disconnected", "reason": reason}, id="console"),
    pytest.param(monitoring, monitoring.websocket_monitor, FeatureGroup.MONITORING,
                 lambda reason: {"type": "error", "data": reason},
                 lambda reason: {"type": "error", "data": reason}, id="monitoring"),
]


@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_refused_sign_in_is_told_and_closed(monkeypatch, router, handler, feature, refusal, ending):
    async def refuse(websocket):
        raise stream_auth.SignInRefused("Session expired")

    monkeypatch.setattr(router, "websocket_origin_allowed", lambda origin: True)
    monkeypatch.setattr(router, "sign_in_websocket", refuse)
    socket = _Socket()
    asyncio.run(handler(socket))
    assert socket.sent == [refusal("Session expired")]
    assert socket.closed is True


@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_running_stream_ends_with_the_reason_of_the_recheck(monkeypatch, router, handler, feature, refusal, ending):
    """Neither side sends or leaves: only the recheck ends it, and the SSH process with it."""
    asked, ended = [], []

    async def sign_in(websocket):
        return stream_auth.SignedIn(user_id="user-1", instance_id="inst-1")

    class Conn:
        async def fetchrow(self, *args):
            return {"host": "h", "sshPort": 22, "sshUsername": "vyos",
                    "sshEncryptedPrivKey": "enc", "sshKeyNonce": "n", "sshKeyConfigured": True}

    @asynccontextmanager
    async def org_conn(*args):
        yield Conn()

    async def allow(*args, **kwargs):
        return True

    class Process:
        class stdout:
            @staticmethod
            async def read(_n):
                return await asyncio.Event().wait()

        def terminate(self):
            ended.append("process")

        async def wait_closed(self):
            return None

    class Ssh:
        async def create_process(self, *args, **kwargs):
            return Process()

        def close(self):
            ended.append("connection")

        async def wait_closed(self):
            return None

    async def connect(**kwargs):
        return Ssh()

    async def close_reason(websocket, user_id, instance_id, asked_feature):
        asked.append((user_id, instance_id, asked_feature))
        return "Active instance removed"

    monkeypatch.setattr(router, "websocket_origin_allowed", lambda origin: True)
    monkeypatch.setattr(router, "sign_in_websocket", sign_in)
    monkeypatch.setattr(router, "ws_org_conn", org_conn)
    monkeypatch.setattr(router, "check_permission", allow)
    monkeypatch.setattr(router, "open_private_key", lambda *args: "key")
    monkeypatch.setattr(router, "connect_ssh", connect)
    if router is monitoring:
        monkeypatch.setattr(router, "build_command", lambda name, params: "show version")
    real = stream_auth.RecheckClock
    monkeypatch.setattr(stream_auth, "RecheckClock", lambda: real(every=0.01))
    monkeypatch.setattr(stream_auth, "stream_close_reason", close_reason)

    socket = _Socket()
    asyncio.run(asyncio.wait_for(handler(socket), timeout=5))
    assert asked == [("user-1", "inst-1", feature)]
    assert ending("Active instance removed") in socket.sent
    assert ended == ["process", "connection"]
    assert socket.closed is True
