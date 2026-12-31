"""The router's error for a commit quotes config values: the secrets among them are hidden (#1741).

The router's texts are the ones the lab routers (1.4.3 and rolling) gave for these operations.
"""

import time

import pytest

import candidate_state
import config_state
import device_keys
import vyos_service
from config_candidate.masking import MASK, without_secrets
from pyvyos.core.rest_client import ApiResponse
from routers.config import config as config_router
from tests import test_staged_save as staged_save
from tests.test_staged_save import CHECKED, HOST, SENTINEL, batch, reply, service

_master_key, stored, staging = staged_save._master_key, staged_save.stored, staged_save.staging

ROW = "inst-stage"
BOGUS = ("set", "service", "snmp", "community", "s3cretname", "bogus")
NOT_VALID = "HTTP Error 400: Configuration path: [service snmp community s3cretname bogus] is not valid\n\nSet failed\n"
NOT_VALID_SHOWN = NOT_VALID.replace("s3cretname bogus", f"{MASK} {MASK}")
# The rolling router folds the message in the middle.
KEY_USED = (
    "HTTP Error 400: [ interfaces tunnel tun2 ]\nKey \"77123\" for source-address \"192.0.2.9\" is already used for tunnel\n"
    "\"tun1\"!\n[[interfaces tunnel tun2]] failed\nCommit failed\n"
)


def tunnel(number, key="77123"):
    return {"encapsulation": "gre", "source-address": f"192.0.2.{number}", "parameters": {"ip": {"key": key}}}


TUNNELS = {"interfaces": {"tunnel": {"tun1": tunnel(9), "tun2": tunnel(8)}}}
MOVED = ("set", "interfaces", "tunnel", "tun2", "source-address", "192.0.2.9")


def ops(*operations):
    return [{"op": op, "path": list(path)} for op, *path in operations]


def shown(text, *operations, config=None, train="rolling"):
    return without_secrets(text, ops(*operations), [config or {}], train)


# --- the text ---


@pytest.mark.parametrize("train", ["rolling", "sagitta"])
def test_a_quoted_path_shows_what_the_pending_list_shows_of_it(train):
    assert shown(NOT_VALID, BOGUS, train=train) == NOT_VALID_SHOWN
    isis = "Configuration path: [protocols isis area-password bogus s3cret] is not valid"
    assert shown(isis, ("set", "protocols", "isis", "area-password", "bogus", "s3cret"), train=train) == (
        f"Configuration path: [protocols isis area-password {MASK} {MASK}] is not valid"
    )


def test_a_value_the_router_quotes_without_its_path_is_hidden():
    key = ("set", "interfaces", "tunnel", "tun2", "parameters", "ip", "key", "s3cret")
    assert shown("'s3cret' is not a valid number\nkey must be between 0-4294967295", key) == (
        f"'{MASK}' is not a valid number\nkey must be between 0-4294967295"
    )


def test_a_secret_beside_the_changed_value_is_hidden_too():
    assert shown(KEY_USED, MOVED, config=TUNNELS) == KEY_USED.replace("77123", MASK)


def test_only_the_parts_of_the_config_the_operations_are_in_are_looked_at():
    # A container variable's value says nothing about a tunnel's error.
    config = {"container": {"name": {"web": {"environment": {"PORT": {"value": "tunnel"}}}}}}
    assert shown(KEY_USED, MOVED, config=config) == KEY_USED


@pytest.mark.parametrize("folded", ["a long secret\nwith spaces", "a long sec\nret with spaces", "a long secret with spaces"])
def test_a_secret_is_found_where_the_router_folds_its_message(folded):
    password = ("set", "protocols", "isis", "area-password", "md5", "a long secret with spaces")
    assert shown(f"The value {folded} is wrong", password) == f"The value {MASK} is wrong"


def test_the_names_of_config_nodes_are_not_secrets():
    # Everything after ``area-password`` is hidden in a path, the node ``md5`` too.
    text = "md5 and plaintext-password cannot both be set, not s3cret"
    assert shown(text, ("set", "protocols", "isis", "area-password", "md5", "s3cret")) == text.replace("s3cret", MASK)


@pytest.mark.parametrize(
    "text, expected",
    [
        ("the value 1 is wrong", f"the value {MASK} is wrong"),
        ("the value '1'.", f"the value '{MASK}'."),
        ("the login u:1@host", f"the login u:{MASK}@host"),
        ("the login a1:1@host", f"the login a1:{MASK}@host"),
        ("value:1 and bad:1", f"value:{MASK} and bad:{MASK}"),
        ("10.0.0.1, 10.1.0.0/16, eth0.1, eth1, wg-1, 10.0.0.0/1 and 100", None),
        ("\"2001:db8::1\", ::1, 1::, 00:50:56:aa:bb:1, 1:50:56:aa:bb:01, 8080:1 and 10.0.0.9:1.", None),
    ],
)
def test_a_short_secret_is_hidden_where_it_stands_as_a_word(text, expected):
    variable = ("set", "container", "name", "web", "environment", "DEBUG", "value", "1")
    assert shown(text, variable) == (expected or text)


def test_a_value_that_is_an_address_is_not_taken_for_a_part_of_another():
    variable = ("set", "container", "name", "web", "environment", "PEER", "value", "10.0.0.1")
    text = "10.0.0.10, 110.0.0.1, 10.0.0.1/32 and 10.0.0.1:80 but not 10.0.0.1."
    assert shown(text, variable) == text.replace("not 10.0.0.1.", f"not {MASK}.")


def test_a_long_secret_is_hidden_inside_a_longer_word():
    assert shown("xlongsecretx", ("set", "service", "snmp", "community", "longsecret")) == f"x{MASK}x"


def test_of_a_url_only_the_password_is_hidden():
    location = "sftp://admin:s3cret@backup.lab/cfg"
    archive = ("set", "system", "config-management", "commit-archive", "location", location)
    assert shown(f"no {location} here, login s3cret failed", archive) == (
        f"no sftp://admin:{MASK}@backup.lab/cfg here, login {MASK} failed"
    )


@pytest.mark.parametrize("location", ["sftp://admin:s3c/ret@backup.lab/cfg", "admin:s3cret@backup.lab"])
def test_a_url_whose_password_cannot_be_placed_is_hidden_whole(location):
    archive = ("set", "system", "config-management", "commit-archive", "location", location)
    assert shown(f"no {location} here", archive) == f"no {MASK} here"


@pytest.mark.parametrize("folded", ["othersecret", "other\nsecret"])
def test_another_secret_in_what_is_shown_of_a_url_hides_it_whole(folded):
    location = "https://u:s3cret@backup.lab/othersecret"
    archive = ("set", "system", "config-management", "commit-archive", "location", location)
    community = ("set", "service", "snmp", "community", "othersecret")
    assert shown(f"no {location.replace('othersecret', folded)} here", archive, community) == f"no {MASK} here"


@pytest.mark.parametrize("order", [1, -1])
def test_a_url_that_is_a_secret_in_one_place_is_hidden_whole(order):
    location = "https://u:s3cret@backup.lab/x"
    archive = ("set", "system", "config-management", "commit-archive", "location", location)
    variable = ("set", "container", "name", "web", "environment", "URL", "value", location)
    assert shown(f"no {location} here", *[archive, variable][::order]) == f"no {MASK} here"


def test_secrets_that_overlap_are_hidden_as_one():
    names = [("set", "service", "snmp", "community", name) for name in ("abcdefghij", "fghijklmno", "cdefghij")]
    assert shown("[abcdefghijklmno] [cdefghij]", *names) == f"[{MASK}] [{MASK}]"


LONG = vyos_service.LONGEST_ERROR - 100


@pytest.mark.parametrize(
    "name, others",
    [
        ("." * LONG + "x", [f"{'.' * length}x" for length in range(2000, 2100)]),
        ("a" * LONG, ["a" * length for length in (*range(1, 65), *range(2000, 2100))]),
        ("1:" * (LONG // 2), [("1:" * length)[:length] for length in (*range(1, 65), *range(2000, 2100))]),
    ],
    ids=["dots", "letters", "colons"],
)
def test_the_longest_error_full_of_values_that_repeat_themselves_takes_no_long_time(name, others):
    community = ("set", "service", "snmp", "community")
    began = time.monotonic()
    text = shown(f"Configuration path: [{name}] is not valid", *((*community, one) for one in (name, *others)))
    assert text == f"Configuration path: [{MASK}] is not valid"
    assert time.monotonic() - began < 10  # a second or two; far more when each hit is copied or tried at every start


def test_a_text_with_no_secret_in_it_is_the_routers_own():
    text = "HTTP Error 400: \n\nPassword must be 8 characters or less\nValue validation failed\nSet failed\n"
    assert shown(text, ("set", "protocols", "isis", "area-password", "md5", ""), MOVED, BOGUS, config=TUNNELS) == text


# --- every way an operation reaches the router ---


class Posted:
    """The answer of an HTTP API call that does not go through pyvyos."""

    status_code = 400

    def __init__(self, error):
        self.error = error

    def json(self):
        return {"success": False, "data": None, "error": self.error}


def test_a_commit(stored):
    svc = service([reply(NOT_VALID)])
    assert svc.execute_batch(batch(BOGUS)).error == NOT_VALID_SHOWN


def test_a_large_commit(stored, monkeypatch):
    monkeypatch.setattr("vyos_service.api_cert.post", lambda *_args, **_kwargs: Posted(NOT_VALID))
    svc = service()
    many = [("set", "system", "name-server", f"192.0.2.{number}") for number in range(vyos_service.LARGE_SAVE)]
    assert svc.commit_operations(ops(BOGUS, *many)).error == NOT_VALID_SHOWN


def test_a_commit_with_a_rollback_timer(stored, monkeypatch):
    monkeypatch.setattr("vyos_service.api_cert.post", lambda *_args, **_kwargs: Posted(NOT_VALID))
    svc = service()
    assert svc.execute_batch_with_confirm(batch(BOGUS), ROW).error == NOT_VALID_SHOWN


def test_the_check_of_a_save_that_is_staged(stored, staging):
    svc = service([reply(KEY_USED)], live=TUNNELS)
    assert svc.execute_batch(batch(MOVED)).error == KEY_USED.replace("77123", MASK)
    assert candidate_state.pending(ROW) == ()


def test_a_secret_that_is_a_word_of_the_checks_own_answer_does_not_refuse_the_save(stored, staging):
    svc = service([reply(CHECKED)])
    assert svc.execute_batch(batch(("set", "service", "snmp", "community", "path"))).status == 200
    assert svc.sent[0][-1] == SENTINEL


def test_a_discard_hides_a_value_only_the_saved_config_holds(stored):
    device_keys.note(ROW, HOST, 443, "org-1")
    device_keys.verified(ROW)
    community = {"service": {"snmp": {"community": {"s3cretname": {"bogus": {}}}}}}
    config_state.set_saved_config(ROW, community)
    config_state.set_managed_config(ROW, {})
    svc = service([reply(NOT_VALID)], live={})

    response = config_router._discard_unsaved(svc, ROW)

    assert (svc.sent, response.status) == ([ops(BOGUS)], 400)
    assert response.error == NOT_VALID_SHOWN


def test_the_error_is_withheld_when_the_routers_secrets_cannot_be_read(stored):
    svc = service([reply(KEY_USED)])
    svc.device.show = lambda path=None: ApiResponse(status=500, request={}, result={}, error="HTTP Error 500: no")

    response = svc.commit_operations(ops(MOVED))

    assert (response.status, response.error) == (400, vyos_service.ERROR_WITHHELD)


def test_an_error_too_long_to_look_through_is_not_passed_on(stored):
    name = "s3cret" * 5000
    svc = service([reply(NOT_VALID.replace("s3cretname", name))])

    response = svc.commit_operations(ops(("set", "service", "snmp", "community", name, "bogus")))

    assert (response.status, response.error, svc.reads) == (400, vyos_service.ERROR_TOO_LONG, [])


def test_the_last_read_serves_when_the_router_cannot_be_read_again(stored):
    svc = service([reply(KEY_USED)], live=TUNNELS)
    svc.get_full_config()
    svc.device.show = lambda path=None: ApiResponse(status=500, request={}, result={}, error="HTTP Error 500: no")

    assert svc.commit_operations(ops(MOVED)).error == KEY_USED.replace("77123", MASK)


def test_a_lost_answer_costs_no_read_of_the_router(stored):
    svc = service([ApiResponse(status=502, request={}, result={}, error="HTTP Error 502: s3cretname")])

    assert svc.commit_operations(ops(BOGUS)).error == f"HTTP Error 502: {MASK}"
    assert svc.reads == []


@pytest.mark.parametrize("key_now, key_read", [("77123", "55555"), (None, "77123")], ids=["set-since", "removed-since"])
@pytest.mark.parametrize("send", ["commit_operations", "_validate_on_router"])
def test_a_secret_is_hidden_whether_the_last_read_or_only_the_router_now_has_it(stored, send, key_now, key_read):
    svc = service([reply(KEY_USED)], live={"interfaces": {"tunnel": {"tun1": tunnel(9, key_read)}}})
    svc.get_full_config()
    svc.live = {"interfaces": {"tunnel": {"tun1": tunnel(9, key_now)}}} if key_now else {}

    assert getattr(svc, send)(ops(MOVED)).error == KEY_USED.replace("77123", MASK)
