"""A certificate of its own for the router's API: made, installed, pinned and saved (#2189)."""

import asyncio
import base64
import datetime
import logging
from typing import Any, cast

import pytest
import requests
from cryptography import x509
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import HTTPException

import commit_confirm_state
import config_state
import own_certificate
import router_access
import router_save
import vyos_service
from events.event_manager import EVENT_CONFIG_DIFF
from tests import test_staged_save as staged_save
from tests.test_api_certificate_pin import _Pool
from tests.test_router_access import (
    ALICE, GRAPHQL_OPS, HOST, ROW, Router, RowStore, answered, config, open_conn, row,
)
from utils import api_cert

_master_key, stored, reply = staged_save._master_key, staged_save.stored, staged_save.reply

ENDPOINT: api_cert.Endpoint = (ROW, HOST, 443)
DEFAULT = b"the default certificate of the image"
OWN = ("own_certificate", "ok", None)


def pinned(instance_id=ROW, host=HOST):
    return api_cert.pinned(instance_id, host, 443)


def present(der: bytes, endpoint: api_cert.Endpoint = ENDPOINT):
    """A handshake with this endpoint ended, and this certificate was presented."""
    cast(Any, api_cert.verify_for(*endpoint, "https", False)).check(der)


def refused(der, endpoint=ENDPOINT):
    try:
        present(der, endpoint)
    except api_cert.ApiCertificateRefused as exc:
        return exc.detail == api_cert.CHANGED
    return False


@pytest.fixture(autouse=True)
def loaded():
    """The pins were read (none stored). The loop is closed, so nothing is written through."""
    asyncio.run(api_cert.load_and_attach(cast(Any, _Pool())))


# ---------------------------------------------------------------------------
# The pin while a certificate is replaced
# ---------------------------------------------------------------------------

NEW, THIRD = b"the new certificate", b"a third one"


def test_either_certificate_is_accepted_until_the_replacement_is_finished():
    present(DEFAULT)
    assert refused(NEW) is True

    assert api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW)) is True
    assert (api_cert.replacing(ENDPOINT), api_cert.presents_new(ENDPOINT)) == (True, False)
    # The router goes on with the old one until its web server is restarted, takes the change back, and so on.
    for der in (DEFAULT, NEW, NEW, DEFAULT, NEW):
        present(der)
        assert pinned() == api_cert.fingerprint(der)
        assert api_cert.presents_new(ENDPOINT) is (der is NEW)
        # Whichever is pinned now, no other certificate ever is.
        assert refused(THIRD) is True and pinned() == api_cert.fingerprint(der)

    api_cert.finish_replacing(ENDPOINT)

    assert api_cert.replacing(ENDPOINT) is False
    present(NEW)
    assert refused(DEFAULT) is True and pinned() == api_cert.fingerprint(NEW)


def test_a_replacement_is_not_finished_while_the_old_certificate_is_presented():
    present(DEFAULT)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))

    assert api_cert.finish_replacing(ENDPOINT) is False

    assert api_cert.replacing(ENDPOINT) is True and pinned() == api_cert.fingerprint(DEFAULT)
    present(NEW)


def test_nothing_is_replaced_where_nothing_is_pinned():
    assert api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW)) is False
    present(DEFAULT)
    assert refused(NEW) is True
    api_cert.finish_replacing(ENDPOINT)  # none: nothing to end
    assert (api_cert.replacing(ENDPOINT), api_cert.presents_new(ENDPOINT)) == (False, False)


def test_a_replacement_begun_again_drops_the_certificate_of_the_first():
    present(DEFAULT)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(THIRD))
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))

    assert refused(THIRD) is True
    present(NEW)
    api_cert.finish_replacing(ENDPOINT)
    assert refused(DEFAULT) is True


def test_the_other_rows_of_the_router_move_with_it():
    """Two rows can name one router: they have its certificate pinned both."""
    beside = ("inst-beside", f" {HOST.upper()} ", 443)
    for endpoint in (ENDPOINT, beside):
        present(DEFAULT, endpoint)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))
    present(NEW)

    assert api_cert.finish_replacing(ENDPOINT) is True

    present(NEW, beside)
    assert refused(DEFAULT, beside) is True


def test_another_router_with_the_same_certificate_is_left_alone():
    """Clones of one installed VM present the same default certificate, and can be two organizations'."""
    clone: api_cert.Endpoint = ("inst-clone", "192.0.2.8", 443)
    present(DEFAULT)
    present(DEFAULT, clone)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))
    assert refused(NEW, clone) is True
    # A run on the clone does not end the one here.
    api_cert.replace(clone, api_cert.fingerprint(THIRD))
    present(NEW)

    assert api_cert.finish_replacing(ENDPOINT) is True

    assert pinned("inst-clone", "192.0.2.8") == api_cert.fingerprint(DEFAULT)
    present(DEFAULT, clone)
    present(THIRD, clone)
    assert refused(NEW, clone) is True


def test_a_replacement_the_router_did_not_take_is_cancelled():
    present(DEFAULT)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))
    api_cert.cancel_replacing(ENDPOINT, api_cert.fingerprint(THIRD))  # not the one in progress
    assert api_cert.replacing(ENDPOINT) is True

    api_cert.cancel_replacing(ENDPOINT, api_cert.fingerprint(NEW))

    assert api_cert.replacing(ENDPOINT) is False and refused(NEW) is True
    present(DEFAULT)


def test_each_move_of_the_pin_is_written_to_the_table_in_order():
    beside = ("inst-beside", HOST, 443)
    pool = _Pool()

    async def scenario():
        await api_cert.load_and_attach(pool)
        present(DEFAULT)
        present(DEFAULT, beside)
        api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))
        present(NEW)
        api_cert.finish_replacing(ENDPOINT)
        await api_cert.stop()

    asyncio.run(scenario())

    old, new = api_cert.fingerprint(DEFAULT), api_cert.fingerprint(NEW)
    assert [args for _query, args in pool.executed] == [(*ENDPOINT, old), (*beside, old), (*ENDPOINT, new), (*beside, new)]


def test_the_endpoint_is_that_of_a_pinned_context_only():
    assert api_cert.endpoint_of(api_cert.verify_for(*ENDPOINT, "https", False)) == ENDPOINT
    assert api_cert.endpoint_of(True) is None and api_cert.endpoint_of(False) is None


# ---------------------------------------------------------------------------
# The certificate and the operations
# ---------------------------------------------------------------------------


def test_the_certificate_is_self_signed_for_its_key_and_outlives_the_router():
    made = own_certificate.generate()

    der = base64.b64decode(made.certificate, validate=True)
    certificate = x509.load_der_x509_certificate(der)
    key = serialization.load_der_private_key(base64.b64decode(made.private_key, validate=True), None)
    assert isinstance(key, ec.EllipticCurvePrivateKey)
    assert certificate.public_key() == key.public_key()
    certificate.verify_directly_issued_by(certificate)
    assert made.fingerprint == api_cert.fingerprint(der)
    now = datetime.datetime.now(datetime.timezone.utc)
    assert certificate.not_valid_before_utc < now - datetime.timedelta(hours=23)
    assert certificate.not_valid_after_utc > now + datetime.timedelta(days=365 * 25)
    assert own_certificate.generate().fingerprint != made.fingerprint


CERTIFICATE = own_certificate.Certificate("AA==", "BB==", "11:22")


@pytest.mark.parametrize("version", ["1.4.3", "1.5"])
@pytest.mark.parametrize("taken, name", [
    ([], "vymanager-api"),
    (["other"], "vymanager-api"),
    # A certificate of that name may be used elsewhere: it is never overwritten.
    (["vymanager-api"], "vymanager-api-2"),
    (["vymanager-api", "vymanager-api-2"], "vymanager-api-3"),
])
def test_the_operations_put_it_in_the_pki_and_name_it_in_the_service(version, taken, name):
    live = {**config(), "pki": {"certificate": {held: {"certificate": "CC=="} for held in taken}}}

    assert own_certificate.operations(live, version, CERTIFICATE) == [
        {"op": "set", "path": ["pki", "certificate", name, "certificate", "AA=="]},
        {"op": "set", "path": ["pki", "certificate", name, "private", "key", "BB=="]},
        {"op": "set", "path": ["service", "https", "certificates", "certificate", name]},
    ]


def with_certificate(name="corporate"):
    live = config(graphql={})
    live["service"]["https"]["certificates"] = {"certificate": name}
    return {**live, "pki": {"certificate": {name: {"certificate": "CC=="}}}}


def test_a_certificate_the_administrator_set_is_left_alone():
    assert own_certificate.operations(with_certificate(), "1.5", CERTIFICATE) == []
    # A CA certificate alone is not one the API presents.
    live = config()
    live["service"]["https"]["certificates"] = {"ca-certificate": "root"}
    assert own_certificate.installed(live, "1.5") is False


# ---------------------------------------------------------------------------
# The run
# ---------------------------------------------------------------------------


class Presenting(Router):
    """A router that presents a certificate on every read: the one its config names, ``lag`` reads after the commit."""

    def __init__(self, live, version, lag=0):
        super().__init__(live, version)
        self.lag = lag

    def presented(self):
        name = self.live["service"]["https"].get("certificates", {}).get("certificate")
        if name is None:
            return DEFAULT
        if self.lag > 0:
            self.lag -= 1
            return DEFAULT
        return base64.b64decode(self.live["pki"]["certificate"][name]["certificate"])

    def show(self, path=None):
        present(self.presented())
        return super().show(path)


def service(live=None, version="1.5", lag=0, **settings) -> Any:
    svc: Any = vyos_service.VyOSService(vyos_service.VyOSDeviceConfig(
        hostname=HOST, apikey="k", version=version, instance_id=ROW,
        verify=api_cert.verify_for(*ENDPOINT, "https", False), **settings,
    ))
    svc.device = Presenting(config(graphql={}) if live is None else live, version, lag)
    return svc


@pytest.fixture
def emitted(monkeypatch):
    kinds = []
    monkeypatch.setattr(router_save.event_manager, "emit", lambda _instance, kind, _data: kinds.append(kind))
    return kinds


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    """The clock goes on only while the flow sleeps."""
    now = [0.0]
    monkeypatch.setattr(own_certificate, "_clock", lambda: now[0])
    monkeypatch.setattr(own_certificate, "_sleep", lambda seconds: now.__setitem__(0, now[0] + seconds))
    return now


def run(svc, accepted=("own_certificate",)):
    steps, _row = asyncio.run(router_access.provision(svc, row(), ALICE, accepted, False, RowStore([]), open_conn))
    return [(step.id, step.status, step.reason) for step in steps]


# The new certificate's step saves everything; one that failed leaves everything unsaved.
SAVE = {"ok": ("save", "ok", None), "failed": ("save", "failed", "certificate_unfinished")}


def done(own, commit="ok", reason=None):
    return [("api", "ok", None), ("commit", commit, reason), ("confirm", "skipped", None), own, SAVE.get(own[1], ("save", "skipped", None)), ("ssh", "skipped", None)]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("lag", [0, 7])
def test_the_router_is_given_its_certificate_the_config_is_saved_and_the_pin_moves(stored, emitted, version, lag):
    svc = service(version=version, lag=lag)

    assert run(svc) == done(OWN)

    (operations,) = svc.device.commits
    assert [operation["path"][:4] for operation in operations] == [
        ["pki", "certificate", "vymanager-api", "certificate"],
        ["pki", "certificate", "vymanager-api", "private"],
        ["service", "https", "certificates", "certificate"],
    ]
    sent = base64.b64decode(operations[0]["path"][-1])
    # The pin is the certificate that was sent, and the default one is refused from now on.
    assert pinned() == api_cert.fingerprint(sent) and refused(DEFAULT) is True
    # Saved once, with the certificate in it, so that the banner has nothing unsaved.
    (saved,) = svc.device.saves
    assert saved["service"]["https"]["certificates"] == {"certificate": "vymanager-api"}
    assert config_state.get_saved_config(ROW) == svc.device.live
    assert EVENT_CONFIG_DIFF in emitted
    # And the plan has nothing left to offer.
    (change,) = [c for c in router_access.plan(svc.device.live, version, row(), ENDPOINT) if c.id == "own_certificate"]
    assert (change.needed, change.commands) == (False, [])


def test_the_private_key_is_in_no_log_and_not_in_the_history(stored, emitted, monkeypatch, caplog):
    entries = []
    monkeypatch.setattr(router_access.config_commits, "record", lambda **entry: entries.append(entry))
    caplog.set_level(logging.DEBUG)
    svc = service()

    run(svc)

    key = svc.device.commits[0][1]["path"][-1]
    assert len(entries) == 1 and key not in repr(entries) and key not in caplog.text


def test_the_other_changes_go_in_the_same_commit(stored, emitted):
    svc = service(config())

    assert run(svc, ("graphql", "own_certificate")) == done(OWN)

    (operations,) = svc.device.commits
    assert operations[:2] == GRAPHQL_OPS and len(operations) == 5


def test_nothing_is_sent_or_saved_for_a_router_that_has_its_own(stored, emitted):
    svc = service(with_certificate())
    svc.device.presented = lambda: DEFAULT

    assert run(svc) == done(("own_certificate", "skipped", None), commit="skipped")
    assert (svc.device.commits, svc.device.saves) == ([], [])


def test_the_certificate_is_not_made_where_it_is_not_accepted_or_not_pinned(stored, emitted):
    svc = service(config())
    assert "own_certificate" not in [step[0] for step in run(svc, ("graphql",))]
    assert svc.device.commits == [GRAPHQL_OPS] and len(svc.device.saves) == 1

    svc.config.verify = True
    assert run(svc) == done(("own_certificate", "skipped", None), commit="skipped")
    assert len(svc.device.saves) == len(svc.device.commits) == 1


def test_a_commit_the_router_rejects_leaves_the_default_certificate_accepted(stored, emitted):
    svc = service()
    svc.device.commit_answer = reply("HTTP Error 400: no")

    assert run(svc) == done(("own_certificate", "skipped", None), commit="failed", reason="rejected")

    assert svc.device.saves == [] and api_cert.replacing(ENDPOINT) is False
    present(DEFAULT)
    # Tried again with another certificate.
    svc.device.commit_answer = None
    assert run(svc) == done(OWN)


@pytest.mark.parametrize("reason, still", [
    ("not_staged", False), ("conflict", False), ("already_pending", False), ("commit_confirm_pending", False),
    ("refused", False), ("unreachable", True), ("certificate", True), ("outcome_unknown", True),
])
def test_the_new_certificate_stays_accepted_only_while_the_router_may_have_it(stored, emitted, monkeypatch, reason, still):
    def failing(_service, _actor, operations_for, **_kwargs):
        assert operations_for(config(graphql={}))
        return router_access.Step("commit", "failed", reason), router_access.Step("confirm", "skipped")

    monkeypatch.setattr(router_access, "apply", failing)

    assert run(service()) == done(("own_certificate", "skipped", None), commit="failed", reason=reason)

    assert api_cert.replacing(ENDPOINT) is still
    present(DEFAULT)


def test_a_commit_whose_answer_was_lost_is_finished_by_the_next_run(stored, emitted):
    """The router carries it out all the same: neither certificate is refused, and the retry only saves."""
    svc = service()
    committing = svc.device.configure_multiple_op

    def lost(op_path: Any = None):
        answer = committing(op_path)
        if op_path[-1] == staged_save.SENTINEL:
            return answer
        raise requests.exceptions.ReadTimeout()

    svc.device.configure_multiple_op = lost
    assert run(svc) == done(("own_certificate", "skipped", None), commit="failed", reason="outcome_unknown")
    assert svc.device.saves == []

    svc.device.configure_multiple_op = committing
    present(svc.device.presented())
    (change,) = [c for c in router_access.plan(svc.device.live, "1.5", row(), ENDPOINT) if c.id == "own_certificate"]
    assert (change.needed, change.commands) == (True, [])
    assert run(svc) == done(OWN, commit="skipped")
    assert len(svc.device.commits) == 1 and len(svc.device.saves) == 1
    assert refused(DEFAULT) is True


def test_a_certificate_that_is_never_presented_is_said_and_nothing_is_saved(stored, emitted, no_waiting):
    svc = service(lag=10_000)

    assert run(svc) == done(("own_certificate", "failed", "certificate_not_presented"))

    assert svc.device.saves == [] and no_waiting[0] == own_certificate.PRESENT_SECONDS
    # Both are still accepted: it may yet present it.
    present(DEFAULT)
    svc.device.lag = 0
    present(svc.device.presented())


def test_a_router_that_does_not_answer_for_a_while_is_waited_for(stored, emitted):
    svc = service(lag=6)
    svc.device.reads_failing = 3
    shown = svc.device.show

    def show(path=None):
        if svc.device.commits and svc.device.reads_failing:
            svc.device.reads_failing -= 1
            raise requests.exceptions.ConnectionError("restarting")
        return shown(path)

    svc.device.show = show

    assert run(svc) == done(OWN)


def test_a_save_that_fails_keeps_the_default_certificate_accepted(stored, emitted):
    """A router restarted now boots without the certificate and presents the default one."""
    svc = service()
    svc.device.save_answer = reply("disk full")

    steps, _row = asyncio.run(
        router_access.provision(svc, row(), ALICE, ("own_certificate",), False, RowStore([]), open_conn)
    )

    own = steps[3]
    assert (own.status, own.reason, own.detail) == ("failed", "not_saved", "disk full")
    present(DEFAULT)
    present(base64.b64decode(svc.device.commits[0][0]["path"][-1]))
    svc.device.save_answer = None
    assert run(svc) == done(OWN, commit="skipped")
    assert refused(DEFAULT) is True


def test_a_save_refused_for_a_rollback_timer_is_said_and_names_nobody(monkeypatch):
    present(DEFAULT)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))
    present(NEW)

    def pending(_service, _instance_id):
        raise HTTPException(status_code=409, detail="A commit-confirm started by Bob is pending on this router.")

    monkeypatch.setattr(router_save.saved_config, "save_boot_config", pending)

    assert own_certificate.finish(service(), ENDPOINT) == own_certificate.Unfinished("not_saved")
    # The certificate is not seen through, so nobody's save of the setup keeps it either.
    assert router_access.save_config(service()) == router_access.Failure("certificate_unfinished")
    present(DEFAULT)


def test_a_router_restarted_before_the_save_is_not_said_to_be_done(monkeypatch):
    """It booted without the certificate: the config that was saved then has none."""
    present(DEFAULT)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))
    present(NEW)

    def restarted(_service, _instance_id):
        present(DEFAULT)
        return reply()

    monkeypatch.setattr(router_save.saved_config, "save_boot_config", restarted)

    assert own_certificate.finish(service(), ENDPOINT) == own_certificate.Unfinished("certificate_not_presented")
    present(DEFAULT)


@pytest.mark.parametrize("while_saving", [False, True])
def test_an_edit_of_the_instance_ends_the_wait_and_is_said(stored, emitted, monkeypatch, no_waiting, while_saving):
    """The retired service sends nothing more, so there is nothing to wait for."""
    svc = service(lag=0 if while_saving else 5)

    def retired(*_args, **_kwargs):
        raise vyos_service.settings_changed()

    committed = svc.device.configure_multiple_op

    def commit(op_path: Any = None):
        answer = committed(op_path)
        if op_path[-1] != staged_save.SENTINEL and not while_saving:
            monkeypatch.setattr(own_certificate.VyOSService, "get_full_config", retired)
        return answer

    svc.device.configure_multiple_op = commit
    if while_saving:
        monkeypatch.setattr(router_save.saved_config, "save_boot_config", retired)

    assert run(svc)[3] == ("own_certificate", "failed", "instance_changed")
    assert no_waiting[0] < own_certificate.PRESENT_SECONDS / 2 and svc.device.saves == []


def test_a_save_that_gets_no_answer_is_a_failed_step_and_not_an_error(monkeypatch):
    present(DEFAULT)
    api_cert.replace(ENDPOINT, api_cert.fingerprint(NEW))
    present(NEW)

    def unanswered(_service, _instance_id):
        raise requests.exceptions.ConnectionError("http://192.0.2.1 secret")

    monkeypatch.setattr(router_save.saved_config, "save_boot_config", unanswered)

    assert own_certificate.finish(service(), ENDPOINT) == own_certificate.Unfinished("not_saved")
    present(DEFAULT)


def test_a_certificate_taken_back_by_the_rollback_timer_is_not_saved(stored, emitted, monkeypatch):
    svc = service()
    monkeypatch.setattr(
        router_access, "_confirm", lambda *_args: router_access.Step("confirm", "failed", "confirm_failed"),
    )

    assert run(svc)[2:4] == [("confirm", "failed", "confirm_failed"), ("own_certificate", "skipped", None)]
    assert svc.device.saves == []
    present(DEFAULT)


def test_a_pin_reset_during_the_run_sends_nothing(stored, emitted, monkeypatch):
    svc = service()
    monkeypatch.setattr(api_cert, "replace", lambda *_args: False)

    assert run(svc) == done(("own_certificate", "skipped", None), commit="failed", reason="instance_changed")
    assert svc.device.commits == []


@pytest.mark.parametrize("problem", ["api", "timer", "key"])
def test_a_run_that_stops_early_still_lists_the_step(stored, emitted, monkeypatch, problem):
    svc = service()
    accepted = ("ssh", "own_certificate")
    if problem == "api":
        svc.device.read_answer = answered(401, error="no")
    elif problem == "timer":
        monkeypatch.setattr(commit_confirm_state, "blocking", lambda _instance_id: object())
    else:
        monkeypatch.delenv("SSH_ENCRYPTION_KEY")

    steps = run(svc, accepted)

    assert [step[0] for step in steps] == ["api", "commit", "confirm", "own_certificate", "save", "ssh"]
    assert steps[3][1] == "skipped" and svc.device.commits == []
