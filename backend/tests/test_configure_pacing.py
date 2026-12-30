"""A configure request is kept clear of one the router rejected just before (#1756)."""

from types import SimpleNamespace

import pytest

import commit_confirm_state
import device_keys
import vyos_service
from pyvyos.core.rest_client import ApiResponse

OPS = [{"op": "set", "path": ["system", "host-name", "lab"]}]
REJECTED = "HTTP Error 400: Configuration path: [system nope] is not valid\n\nSet failed\n"
BARE = "HTTP Error 400: Set failed\n"


def reply(error=""):
    return ApiResponse(status=400 if error else 200, request={}, result={}, error=error or False)


class Clock:
    """Stands in for the time module: sleeping only moves the clock."""

    def __init__(self):
        self.now, self.slept = 1000.0, []

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(round(seconds, 3))
        self.now += seconds


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr(vyos_service, "_time", clock)
    monkeypatch.setattr(vyos_service, "SETTLE_AFTER_REJECTED_SECONDS", 1.5)
    return clock


def service(answers, host="r-pace.lab", instance_id="inst-pace", sent=None, **config):
    svc = vyos_service.VyOSService(vyos_service.VyOSDeviceConfig(hostname=host, apikey="k", version="1.5", instance_id=instance_id, **config))
    queue = list(answers)
    sent = sent if sent is not None else []

    def configure_multiple_op(op_path=None):
        sent.append(op_path)
        answer = queue.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    svc.device = SimpleNamespace(
        configure_multiple_op=configure_multiple_op, hostname=host,
        show=lambda path=None: ApiResponse(status=200, request={}, result="{}", error=False),
    )
    svc.sent = sent
    return svc


def test_a_commit_right_after_a_rejected_one_waits_out_the_rest_of_the_window(clock):
    svc = service([reply(REJECTED), reply()])

    assert svc.commit_operations(OPS).status == 400
    clock.now += 0.4
    assert svc.commit_operations(OPS).status == 200

    assert clock.slept == [1.1]
    assert len(svc.sent) == 2


def test_the_window_starts_when_the_rejection_comes_back_not_when_the_request_went_out(clock):
    svc = service([reply(REJECTED), reply()])
    send = svc.device.configure_multiple_op

    def slow(op_path=None):
        clock.now += 3  # a long batch: the router answers three seconds later
        return send(op_path)

    svc.device.configure_multiple_op = slow
    svc.commit_operations(OPS)
    svc.device.configure_multiple_op = send
    svc.commit_operations(OPS)

    assert clock.slept == [1.5]


def test_a_commit_after_the_window_does_not_wait(clock):
    svc = service([reply(REJECTED), reply()])

    svc.commit_operations(OPS)
    clock.now += 1.5
    svc.commit_operations(OPS)

    assert clock.slept == []


def test_a_commit_after_an_accepted_one_does_not_wait(clock):
    svc = service([reply(), reply()])

    svc.commit_operations(OPS)
    svc.commit_operations(OPS)

    assert clock.slept == []


def test_the_window_is_the_routers_whichever_row_was_rejected(clock):
    sent = []
    first = service([reply(REJECTED)], instance_id="inst-a", sent=sent)
    second = service([reply()], host="R-PACE.lab.", instance_id="inst-b", sent=sent)
    elsewhere = service([reply()], host="r-other.lab", instance_id="inst-c")
    other_port = service([reply()], instance_id="inst-d", port=8443)

    first.commit_operations(OPS)
    elsewhere.commit_operations(OPS)
    other_port.commit_operations(OPS)
    assert clock.slept == []
    second.commit_operations(OPS)

    assert clock.slept == [1.5]


def test_a_bare_set_failed_is_sent_once_more_after_the_window(clock):
    svc = service([reply(BARE), reply()])

    response = svc.commit_operations(OPS)

    assert response.status == 200 and not response.error
    assert svc.sent == [OPS, OPS]
    assert clock.slept == [1.5]


def test_a_bare_set_failed_twice_is_the_answer(clock):
    svc = service([reply(BARE), reply(BARE)])

    response = svc.commit_operations(OPS)

    assert (response.status, response.error) == (400, BARE)
    assert len(svc.sent) == 2
    # And the next commit still keeps clear of that second rejection.
    svc.device.configure_multiple_op = lambda op_path=None: reply()
    svc.commit_operations(OPS)
    assert clock.slept == [1.5, 1.5]


@pytest.mark.parametrize(
    "error",
    [
        REJECTED,
        "HTTP Error 400: Set failed for some reason\n",
        "HTTP Error 400: [[service dhcp-server]] failed\nCommit failed\n",
        "HTTP Error 400: Set failed\n\nCommit failed\n",
    ],
)
def test_an_error_that_says_more_than_set_failed_is_not_sent_again(clock, error):
    svc = service([reply(error)])

    assert svc.commit_operations(OPS).error == error
    assert len(svc.sent) == 1


@pytest.mark.parametrize("error", ["API Error 200: Set failed\n", "HTTP Error 400:   Set failed  \n\n"])
def test_the_bare_text_is_known_in_each_shape_pyvyos_gives_it(clock, error):
    svc = service([ApiResponse(status=200 if error.startswith("API") else 400, request={}, result={}, error=error), reply()])

    assert svc.commit_operations(OPS).status == 200
    assert len(svc.sent) == 2


@pytest.mark.parametrize(
    "answer",
    [
        ApiResponse(status=200, request={}, result={}, error="Invalid response format: Expecting value"),
        ApiResponse(status=200, request={}, result={}, error="Validation Error: Invalid response structure"),
        ApiResponse(status=500, request={}, result={}, error="Unexpected error: boom"),
        ApiResponse(status=401, request={}, result={}, error="Set failed\n"),
        ApiResponse(status=502, request={}, result={}, error="Set failed\n"),
    ],
    ids=["proxy-page", "proxy-json", "not-an-object", "refused-key", "bad-gateway"],
)
def test_a_reply_that_is_not_the_routers_rejection_opens_no_window_and_is_not_sent_again(clock, answer):
    svc = service([answer, reply()])

    svc.commit_operations(OPS)
    svc.commit_operations(OPS)

    assert clock.slept == []
    assert len(svc.sent) == 2


@pytest.mark.parametrize(
    "error",
    ["HTTP Error 400: <html><body>Bad Request</body></html>", "HTTP Error 400: Unknown error", "An internal error occured"],
    ids=["a-proxys-400-page", "a-400-with-no-body", "vyos-internal-error-as-post-api-gives-it"],
)
def test_a_400_that_may_not_be_a_rejection_costs_the_next_request_the_wait_and_is_never_sent_again(clock, error):
    # It cannot be told from the router's own 400, and waiting is harmless; sending again would not be.
    svc = service([reply(error), reply()])

    assert svc.commit_operations(OPS).error == error
    assert len(svc.sent) == 1
    svc.commit_operations(OPS)

    assert clock.slept == [1.5]
    assert len(svc.sent) == 2


def test_a_request_that_was_never_answered_opens_no_window(clock):
    import requests

    svc = service([requests.exceptions.ConnectionError("down"), reply()])

    assert svc.commit_operations(OPS).status in (502, 503)
    assert svc.commit_operations(OPS).status == 200
    assert clock.slept == []


def test_the_wait_is_inside_the_routers_write_lock(clock):
    svc = service([reply(REJECTED), reply()])
    device_keys.verified("inst-pace")
    lock = device_keys.write_lock("inst-pace")
    held = []
    clock.sleep = lambda seconds: held.append(lock._is_owned())

    svc.commit_operations(OPS)
    svc.commit_operations(OPS)

    assert held == [True]


def test_a_commit_confirm_batch_is_paced_and_sent_again_the_same_way(clock, monkeypatch):
    svc = service([], commit_confirm_enabled=True, commit_confirm_minutes=5)
    posted = []
    answers = [
        ApiResponse(status=400, request={}, result={}, error="Set failed\n"),
        ApiResponse(status=200, request={}, result={}, error=False),
    ]
    monkeypatch.setattr(svc, "_post_api", lambda endpoint, data, **_: posted.append((endpoint, data)) or answers.pop(0))
    monkeypatch.setattr(svc, "_before_arming", lambda _instance_id: ("reboot", False, None))
    monkeypatch.setattr(svc, "_record_managed_config", lambda _instance_id: None)
    batch = SimpleNamespace(is_empty=lambda: False, get_operations=lambda: OPS)

    response = svc.execute_batch(batch)

    assert response.status == 200
    assert posted == [("configure", {"commands": OPS, "confirm_time": 5})] * 2
    assert clock.slept == [1.5]
    assert commit_confirm_state.blocking("inst-pace") is not None


def test_the_suite_runs_with_no_window():
    # tests/conftest.py sets the window to nothing for every other test.
    assert vyos_service.SETTLE_AFTER_REJECTED_SECONDS == 0
    assert vyos_service._rejected_at == {}
