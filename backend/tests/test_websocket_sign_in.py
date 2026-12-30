"""One sign-in and one recheck for the console and the monitoring WebSocket (#2335)."""

import asyncio
import errno
import json
import re
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

import asyncssh
import pytest
from fastapi import WebSocketDisconnect

import stream_auth
from middleware import session as session_middleware
from rbac_permissions import FeatureGroup, PermissionLevel
from routers.console import console
from routers.monitoring import monitoring
from utils import stream_tasks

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


def test_a_sign_in_that_cannot_be_read_is_refused(signed, monkeypatch):
    signed()

    @asynccontextmanager
    async def down(websocket):
        raise RuntimeError("database unavailable")
        yield

    monkeypatch.setattr(stream_auth, "ws_conn", down)
    with pytest.raises(stream_auth.SignInRefused) as refused:
        asyncio.run(stream_auth.sign_in_websocket(_socket()))
    assert refused.value.reason == "Authorization check failed"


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

    def __init__(self, turns=1):
        self.turns = turns  # of the event loop one send takes
        self.sent, self.closed, self.asked = [], False, False

    async def accept(self):
        return None

    async def send_json(self, data):
        self.sent.append(data)
        for _ in range(self.turns):
            await asyncio.sleep(0)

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


class _Gone(_Socket):
    async def send_json(self, data):
        raise WebSocketDisconnect(1006)

    async def close(self, code=None):
        raise RuntimeError("the socket is closed")


@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_client_that_left_during_a_refusal_raises_nothing(monkeypatch, router, handler, feature, refusal, ending):
    async def refuse(websocket):
        raise stream_auth.SignInRefused("Session expired")

    monkeypatch.setattr(router, "websocket_origin_allowed", lambda origin: True)
    monkeypatch.setattr(router, "sign_in_websocket", refuse)
    asyncio.run(handler(_Gone()))


def test_a_client_that_left_before_a_second_capture_is_refused_raises_nothing(opened, monkeypatch):
    async def scenario():
        running = asyncio.create_task(asyncio.Event().wait())
        monkeypatch.setattr(monitoring, "_active_sessions", {"user-1": running})
        await monitoring.websocket_monitor(_Gone())
        assert monitoring._active_sessions == {"user-1": running}
        running.cancel()

    asyncio.run(scenario())


def test_input_that_cannot_be_written_leaves_the_end_to_the_output(opened):
    """The closed channel is told by the reading side, with its reason."""
    frames = iter([{"type": "input", "data": "x"}] * 2)

    class Socket(_Socket):
        async def receive_json(self):
            frame = next(frames, None)
            return frame if frame else await asyncio.Event().wait()

    opened["reason"] = "Session expired"
    socket = Socket()
    asyncio.run(console.websocket_console(socket))  # the fake process has no stdin: every write raises
    assert next(frames, None) is None
    assert {"type": "disconnected", "reason": "Session expired"} in socket.sent


class _Stdout:
    """What the router sends: nothing, or always more."""

    def __init__(self, busy, lost):
        self.busy, self.lost = busy, lost

    async def read(self, _n):
        if self.lost:
            raise self.lost
        if not self.busy:
            await asyncio.Event().wait()
        return "packet"  # at once: it is already in the SSH buffer


@pytest.fixture
def opened(monkeypatch):
    """Both routers with a sign-in, a permission and a fake SSH session; what became of each session."""
    state = {"busy": False, "ended": [], "sessions": 0, "reason": None, "decoding": [], "slow": None, "lost": None, "refused": None}

    async def sign_in(websocket):
        return stream_auth.SignedIn(user_id="user-1", instance_id="inst-1")

    class Conn:
        async def fetchrow(self, *args):
            return {"host": "h", "sshPort": 22, "sshUsername": "vyos",
                    "sshEncryptedPrivKey": "enc", "sshKeyNonce": "n", "sshKeyConfigured": True}

    @asynccontextmanager
    async def org_conn(*args):
        await asyncio.sleep(0)
        yield Conn()

    async def allow(*args, **kwargs):
        return True

    class Process:
        def __init__(self, number):
            self.number, self.stdout = number, _Stdout(state["busy"], state["lost"])

        def terminate(self):
            state["ended"].append(("process", self.number))

        async def wait_closed(self):
            if state["slow"]:
                await state["slow"].wait()

    class Ssh:
        def __init__(self, number):
            self.number = number

        async def create_process(self, *args, **kwargs):
            state["decoding"].append(kwargs.get("errors"))
            if state["refused"] == "silent":
                await asyncio.Event().wait()
            if state["refused"]:
                raise state["refused"]
            return Process(self.number)

        def close(self):
            state["ended"].append(("connection", self.number))

        async def wait_closed(self):
            return None

    async def connect(**kwargs):
        await asyncio.sleep(0)
        state["sessions"] += 1
        return Ssh(state["sessions"])

    state["asked"] = []

    async def close_reason(websocket, user_id, instance_id, feature):
        state["asked"].append((user_id, instance_id, feature))
        return state["reason"]

    for router in (console, monitoring):
        monkeypatch.setattr(router, "websocket_origin_allowed", lambda origin: True)
        monkeypatch.setattr(router, "sign_in_websocket", sign_in)
        monkeypatch.setattr(router, "ws_org_conn", org_conn)
        monkeypatch.setattr(router, "check_permission", allow)
        monkeypatch.setattr(router, "open_private_key", lambda *args: "key")
        monkeypatch.setattr(router, "connect_ssh", connect)
    monkeypatch.setattr(monitoring, "build_command", lambda name, params: "show version")
    monkeypatch.setattr(console, "_active_console_sessions", {})
    monkeypatch.setattr(monitoring, "_active_sessions", {})
    real = stream_auth.RecheckClock
    monkeypatch.setattr(stream_auth, "RecheckClock", lambda: real(every=0.01))
    monkeypatch.setattr(stream_auth, "stream_close_reason", close_reason)
    return state


async def _until(condition):
    async with asyncio.timeout(5):
        while not condition():
            await asyncio.sleep(0.001)


@pytest.mark.parametrize("busy, turns", [(False, 1), (True, 1), (True, 2), (True, 3), (True, 4)])
@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_running_stream_ends_with_the_reason_of_the_recheck(opened, router, handler, feature, refusal, ending, busy, turns):
    """Neither side leaves: only the recheck ends it, the SSH process with it, however busy the output is."""
    opened.update(busy=busy, reason="Active instance removed")
    socket = _Socket(turns)

    async def scenario():
        async with asyncio.timeout(5):
            await handler(socket)

    asyncio.run(scenario())
    assert opened["asked"] == [("user-1", "inst-1", feature)]
    assert opened["ended"] == [("process", 1), ("connection", 1)]
    assert opened["decoding"] == ["replace"]
    assert socket.closed is True
    after = socket.sent[socket.sent.index(ending("Active instance removed")) + 1:]
    assert len([frame for frame in after if frame["type"] == "output"]) < 10  # the few on their way, not a stream


class _Stalled(_Socket):
    """A client that stops reading once output flows: a send or a close never returns."""

    async def send_json(self, data):
        await super().send_json(data)
        if any(frame["type"] == "output" for frame in self.sent):
            await asyncio.Event().wait()

    async def close(self, code=None):
        await asyncio.Event().wait()


@pytest.mark.parametrize("cause", ["recheck", "cap"])
@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_client_that_does_not_read_cannot_keep_its_stream(opened, monkeypatch, router, handler, feature, refusal, ending, cause):
    opened["busy"] = True
    if cause == "recheck":
        opened["reason"] = "Permissions revoked"
    else:
        monkeypatch.setattr(router, "MAX_DURATION_SECONDS", 0.01)
    monkeypatch.setattr(stream_tasks, "FAREWELL_SECONDS", 0.01)

    async def scenario():
        async with asyncio.timeout(5):
            await handler(_Stalled())

    asyncio.run(scenario())
    assert opened["ended"] == [("process", 1), ("connection", 1)]


def test_a_new_console_takes_over_from_one_that_does_not_read(opened, monkeypatch, bus):
    opened["busy"] = True
    monkeypatch.setattr(stream_tasks, "FAREWELL_SECONDS", 0.01)

    async def scenario():
        stalled = _Stalled()
        first = asyncio.create_task(console.websocket_console(stalled))
        await _until(lambda: stalled.sent and stalled.sent[-1]["type"] == "output")
        opened["busy"] = False
        second = asyncio.create_task(console.websocket_console(_Socket()))
        await _until(lambda: opened["sessions"] == 2)
        assert first.done()
        second.cancel()
        await asyncio.wait([second])

    asyncio.run(scenario())


@pytest.mark.parametrize("error", [
    asyncssh.ConnectionLost("Connection lost"),
    ConnectionResetError(errno.ECONNRESET, "reset"),
    TimeoutError(errno.ETIMEDOUT, "timed out"),
    OSError(errno.EHOSTUNREACH, "no route"),
], ids=lambda error: type(error).__name__)
@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_lost_ssh_connection_is_told_as_one(opened, caplog, router, handler, feature, refusal, ending, error):
    opened["lost"] = error
    socket = _Socket()
    asyncio.run(handler(socket))
    assert ending("SSH connection lost") in socket.sent
    assert "Internal server error" not in str(socket.sent) and "inactivity" not in str(socket.sent)
    assert "Traceback" not in caplog.text


@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_silent_process_is_ended_as_idle(opened, monkeypatch, router, handler, feature, refusal, ending):
    monkeypatch.setattr(router, "IDLE_TIMEOUT_SECONDS", 0.01)
    socket = _Socket()
    asyncio.run(handler(socket))
    assert "Session timed out due to inactivity" in str(socket.sent) and "lost" not in str(socket.sent)
    assert opened["ended"] == [("process", 1), ("connection", 1)]


@pytest.mark.parametrize("router, handler, text", [
    pytest.param(console, console.websocket_console, "Failed to open shell", id="console"),
    pytest.param(monitoring, monitoring.websocket_monitor, "Failed to start the command", id="monitoring"),
])
@pytest.mark.parametrize("answer", [asyncssh.ChannelOpenError(1, "refused"), ConnectionResetError(), "silent"], ids=str)
def test_a_channel_that_does_not_open_is_told_as_one(opened, monkeypatch, router, handler, text, answer):
    opened["refused"] = answer
    monkeypatch.setattr(router, "SSH_TIMEOUT_SECONDS", 0.05)
    socket = _Socket()
    asyncio.run(handler(socket))
    assert text in str(socket.sent) and "Internal server error" not in str(socket.sent)
    assert opened["ended"] == [("connection", 1)]


def test_only_a_stop_frame_or_a_closed_socket_ends_the_capture(opened):
    async def run(last):
        frames = iter([{"command": "anything"}, ValueError("not JSON"), KeyError("text"), RecursionError("nested"), ["stop"], {"type": "other"}, last])

        class Socket(_Socket):
            async def receive_json(self):
                frame = next(frames)
                if isinstance(frame, Exception):
                    raise frame
                return frame

        socket = Socket()
        async with asyncio.timeout(5):
            await monitoring.websocket_monitor(socket)
        assert next(frames, None) is None
        assert socket.sent[-1] == {"type": "stopped"}
        assert "Internal server error" not in str(socket.sent)

    for last in ({"type": "stop"}, WebSocketDisconnect(), RuntimeError("WebSocket is not connected")):
        asyncio.run(run(last))


@pytest.mark.parametrize("router, handler, feature, refusal, ending", SOCKETS)
def test_a_cancelled_stream_leaves_nothing_running(opened, bus, router, handler, feature, refusal, ending):
    async def scenario():
        task = asyncio.create_task(handler(_Socket()))
        await _until(lambda: opened["asked"])
        task.cancel()
        await asyncio.wait([task])
        assert asyncio.all_tasks() == {asyncio.current_task()}

    asyncio.run(scenario())
    assert bus == []
    assert opened["ended"] == [("process", 1), ("connection", 1)]
    assert console._active_console_sessions == monitoring._active_sessions == {}


@pytest.mark.parametrize("turns", range(6))
def test_a_revocation_that_arrives_with_the_end_does_not_keep_the_watch(monkeypatch, bus, turns):
    async def scenario():
        async def on_close(reason):
            return None

        watch = asyncio.create_task(stream_auth.watch_stream_access(
            _socket(), "user-1", "inst-1", FeatureGroup.SSH_CONSOLE, on_close))
        await asyncio.sleep(0.01)
        bus[0].put_nowait("user:other")
        for _ in range(turns):
            await asyncio.sleep(0)
        watch.cancel()
        done, _ = await asyncio.wait([watch], timeout=1)
        assert done == {watch}

    asyncio.run(scenario())
    assert bus == []


def test_a_new_console_takes_over_and_the_old_one_is_gone(opened, bus):
    async def scenario():
        first = asyncio.create_task(console.websocket_console(_Socket()))
        await _until(lambda: opened["sessions"] == 1 and opened["asked"])
        second = asyncio.create_task(console.websocket_console(_Socket()))
        await _until(lambda: opened["sessions"] == 2 and len(bus) == 1)
        assert first.done()
        assert console._active_console_sessions == {"user-1": second}
        second.cancel()
        await asyncio.wait([second])

    asyncio.run(scenario())
    assert opened["ended"][:2] == [("process", 1), ("connection", 1)]


def test_two_consoles_opened_together_leave_one(opened, bus):
    async def scenario():
        both = [asyncio.create_task(console.websocket_console(_Socket())) for _ in range(2)]
        await _until(lambda: opened["asked"])
        (left,) = [task for task in both if not task.done()]
        assert console._active_console_sessions == {"user-1": left}
        left.cancel()
        await asyncio.wait([left])

    asyncio.run(scenario())


def test_the_newest_console_stays_while_the_first_is_still_closing(opened, bus):
    async def scenario():
        opened["slow"] = asyncio.Event()
        first = asyncio.create_task(console.websocket_console(_Socket()))
        await _until(lambda: opened["asked"])
        second = asyncio.create_task(console.websocket_console(_Socket()))
        await _until(lambda: opened["ended"])  # the first is closing, the second waits for it
        newest = asyncio.create_task(console.websocket_console(_Socket()))
        await _until(lambda: opened["sessions"] == 2 and second.done())
        opened["slow"].set()
        await asyncio.wait([first])
        await asyncio.sleep(0.02)
        assert not newest.done()
        assert console._active_console_sessions == {"user-1": newest}
        newest.cancel()
        await asyncio.wait([newest])

    asyncio.run(scenario())


def test_two_captures_opened_together_leave_the_first(opened, bus):
    async def scenario():
        sockets = [_Socket(), _Socket()]
        first, second = [asyncio.create_task(monitoring.websocket_monitor(socket)) for socket in sockets]
        await _until(lambda: opened["asked"])
        assert second.done() and not first.done()
        assert sockets[1].sent == [{
            "type": "error", "data": "You already have an active monitoring session. Stop it first."}]
        assert monitoring._active_sessions == {"user-1": first}
        first.cancel()
        await asyncio.wait([first])

    asyncio.run(scenario())


@pytest.mark.parametrize("frame", [KeyError("text"), ValueError("not JSON"), RecursionError("nested")])
def test_the_console_drops_a_malformed_frame_and_ends_when_the_socket_is_closed(opened, frame):
    frames = iter([frame, RuntimeError("WebSocket is not connected")])

    class Socket(_Socket):
        async def receive_json(self):
            raise next(frames)

    async def scenario():
        async with asyncio.timeout(5):
            await console.websocket_console(socket)

    socket = Socket()
    asyncio.run(scenario())
    assert next(frames, None) is None
    assert [frame["type"] for frame in socket.sent] == ["connected", "disconnected"]
    assert opened["ended"] == [("process", 1), ("connection", 1)]


def test_the_console_drops_a_size_that_is_no_number(opened):
    frames = iter([{"type": "resize", "cols": float("inf"), "rows": 1}, None])

    class Socket(_Socket):
        async def receive_json(self):
            frame = next(frames)
            if isinstance(frame, dict):
                return frame
            raise RuntimeError("WebSocket is not connected")

    async def scenario():
        async with asyncio.timeout(5):
            await console.websocket_console(socket)

    socket = Socket()
    asyncio.run(scenario())
    assert next(frames, None) is None
    assert [frame["type"] for frame in socket.sent] == ["connected", "disconnected"]


@pytest.mark.parametrize("frame, refusal", [
    (ValueError, "Invalid command message"),  # text that is not JSON
    (KeyError, "Invalid command message"),    # a binary frame
    (RecursionError, "Invalid command message"),  # nested too deep
    (["monitor_log"], "Invalid command message"),
    ({}, "Invalid command message"),
    ({"command": "anything", "params": None}, "Invalid command message"),
    ({"command": "anything", "params": {"iface": 1}}, "Invalid command message"),
    ({"command": "refused"}, "Unknown command: refused"),
    (None, "No command received"),
])
def test_a_first_frame_that_is_no_command_is_told_and_closed(opened, monkeypatch, frame, refusal):
    def build(name, params):
        raise ValueError(f"Unknown command: {name}")

    class Socket(_Socket):
        async def receive_json(self):
            if frame is ValueError:
                return json.loads("{")
            if frame in (KeyError, RecursionError):
                raise frame("receive_json")
            return frame if frame is not None else await asyncio.Event().wait()

    monkeypatch.setattr(monitoring, "build_command", build)
    monkeypatch.setattr(monitoring, "COMMAND_TIMEOUT_SECONDS", 0.05)
    socket = Socket()
    asyncio.run(monitoring.websocket_monitor(socket))
    assert socket.sent[:2] == [{"type": "ready"}, {"type": "error", "data": refusal}]
    assert opened["sessions"] == 0 and socket.closed is True


def test_what_the_first_part_raised_is_raised_and_the_rest_ended():
    ended = []

    async def fails():
        raise ValueError("broken")

    async def waits():
        try:
            await asyncio.Event().wait()
        finally:
            ended.append("waits")

    with pytest.raises(ValueError, match="broken"):
        asyncio.run(_together(waits, fails))
    assert ended == ["waits"]


async def _together(*parts):
    await stream_tasks.run_until_first_ends(*[part() for part in parts])


def test_the_websocket_streams_do_not_wait_with_wait_for():
    """On Python 3.11, which production runs, it drops a cancel that arrives with its result."""
    backend = Path(__file__).resolve().parent.parent
    for relative in ("stream_auth.py", "utils/stream_tasks.py", "routers/console/console.py", "routers/monitoring/monitoring.py"):
        assert "asyncio.wait_for(" not in (backend / relative).read_text(), relative
