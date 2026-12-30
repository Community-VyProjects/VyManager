"""Config discard goes through VyOSService.commit_operations.

A rejected discard must not overwrite the saved baseline. Discard leaves
`service https` alone, since VyManager reaches the router through it.
"""

import asyncio
import copy
import functools
import time
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import config_state
import device_keys
from pyvyos.core.rest_client import ApiResponse
from routers import events
from config_candidate import kinds, restore, tree
from config_candidate.masking import MASK
from routers.config import config as config_router


def test_discard_rejected_commit_does_not_save_baseline(monkeypatch):
    saved = []

    async def allow(*_args, **_kwargs):
        return None

    class Service:
        def get_version(self):
            return "1.5"

        def get_full_config(self, refresh=False):
            return {"nat": {"destination": {"rule": {"10": {"description": "live"}}}}}

        def commit_operations(self, operations, history=None):
            return ApiResponse(status=400, request={}, result={}, error="rejected")

    monkeypatch.setattr("routers.config.config.require_write_permission", allow)
    monkeypatch.setattr("routers.config.config.get_live_vyos_service", lambda _req: Service())
    monkeypatch.setattr("routers.config.config.reconcile_baseline", lambda _id, _cfg, **_read: {"nat": {}})
    monkeypatch.setattr("config_state.set_saved_config", lambda *args: saved.append(args))

    from routers.config.config import router

    app = FastAPI()

    @app.middleware("http")
    async def add_instance(request, call_next):
        request.state.instance = {"id": "inst"}
        return await call_next(request)

    app.include_router(router)
    response = TestClient(app).post("/vyos/config/discard")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is False
    assert "rejected" in (body.get("error") or "")
    assert saved == []


# ---------------------------------------------------------------------------
# Discard leaves `service https` alone: VyManager reaches the router through it (#1739)
# ---------------------------------------------------------------------------

ROW = "inst-discard"
API = {"api": {"keys": {"id": {"vym": {"key": "k1"}}}}}
# The host name back from "edited" to "lab".
HOST_NAME_BACK = [
    {"op": "delete", "path": ["system", "host-name", "edited"]},
    {"op": "set", "path": ["system", "host-name", "lab"]},
]


class Router:
    """A router that applies set and delete operations to its running config as VyOS does."""

    def __init__(self, running, reread_fails=False):
        self.running = copy.deepcopy(running)
        self.committed = []
        self.reread_fails = reread_fails

    def get_version(self):
        return "1.5"

    def get_full_config(self, refresh=False):
        if self.reread_fails and self.committed:
            raise RuntimeError("router gone")
        return copy.deepcopy(self.running)

    def commit_operations(self, operations, history=None):
        assert operations, "pyvyos raises for an empty list"
        self.committed.extend(operations)
        try:
            self.running = tree.apply_operations(self.running, kinds.kinds_for(self.get_version()), operations)
        except tree.PathError as refused:
            return SimpleNamespace(status=400, error=str(refused))
        return SimpleNamespace(status=200, error="")


@pytest.fixture
def row():
    device_keys.note(ROW, "r-discard.lab", 443, "org-1")
    device_keys.verified(ROW)
    return ROW


def unsaved(saved, running):
    """A router whose running config VyManager changed from ``saved`` and did not save."""
    config_state.set_saved_config(ROW, saved)
    config_state.set_managed_config(ROW, running)
    return Router(running)


def banner(router):
    return asyncio.run(events._config_diff_for(ROW, router))


def test_the_kept_node_is_the_https_service_the_mapper_names():
    assert config_router.DISCARD_KEEPS == ("service", "https")


def test_discard_does_not_delete_an_api_that_was_never_saved(row):
    saved = {"system": {"host-name": "lab"}}
    router = unsaved(saved, {"system": {"host-name": "edited"}, "service": {"https": API, "ssh": {"port": "22"}}})

    response = config_router._discard_unsaved(router, ROW)

    assert response.status == 200
    assert router.committed == [
        *HOST_NAME_BACK,
        {"op": "delete", "path": ["service", "ssh"]},
    ]
    assert router.running == {"system": {"host-name": "lab"}, "service": {"https": API}}


def test_what_discard_left_alone_is_still_an_unsaved_change_afterwards(row):
    router = unsaved({"system": {"host-name": "lab"}}, {"system": {"host-name": "edited"}, "service": {"https": API}})

    config_router._discard_unsaved(router, ROW)

    # No empty `service` left in the baseline: it would show as removed once https is gone.
    assert config_state.get_saved_config(ROW) == {"system": {"host-name": "lab"}}
    after = banner(router)
    assert after["added"] == {"service": {"https": {"api": {"keys": {"id": {"vym": {"key": MASK}}}}}}}
    assert after["modified"] == {} and after["removed"] == {}


@pytest.mark.parametrize(
    "saved_https,running_https",
    [
        ({"api": {"keys": {"id": {"vym": {"key": "old"}}}}}, API),  # the key was changed
        ({**API, "allow-client": {"address": ["192.0.2.0/24"]}}, API),  # a restriction was removed
        ({**API, "port": "443"}, {**API, "port": "8443"}),  # the port was changed
        (API, {"api": {"keys": {"id": {"vym": {"key": "k1"}, "second": {"key": "k2"}}}}}),  # a key was added
    ],
    ids=["key", "allow-client", "port", "second-key"],
)
def test_discard_sends_nothing_under_the_https_service(row, saved_https, running_https):
    saved = {"system": {"host-name": "lab"}, "service": {"https": saved_https}}
    router = unsaved(saved, {"system": {"host-name": "edited"}, "service": {"https": running_https}})

    config_router._discard_unsaved(router, ROW)

    assert router.committed == HOST_NAME_BACK
    assert config_state.get_saved_config(ROW) == saved


def test_with_only_https_changes_there_is_nothing_to_discard_and_the_baseline_stays(row):
    saved = {"service": {"https": {"api": {}}}}
    router = unsaved(saved, {"service": {"https": API}})

    assert config_router._discard_unsaved(router, ROW) is None
    assert router.committed == []
    assert config_state.get_saved_config(ROW) == saved
    assert banner(router)["added"] == {"service.https.api.keys": {"id": {"vym": {"key": MASK}}}}


def test_with_nothing_unsaved_under_https_discard_reseeds_from_the_router_as_before(row, monkeypatch):
    router = unsaved({"system": {"host-name": "lab"}, "service": {"https": API}},
                     {"system": {"host-name": "edited"}, "service": {"https": API}})
    monkeypatch.setattr(config_state, "set_saved_config_except", lambda *_args: pytest.fail("nothing was kept"))

    config_router._discard_unsaved(router, ROW)

    assert config_state.get_saved_config(ROW) == {"system": {"host-name": "lab"}, "service": {"https": API}}


def test_the_kept_change_stays_unsaved_when_the_reread_after_the_discard_fails(row):
    saved = {"system": {"host-name": "lab"}, "service": {"https": {"api": {}}}}
    running = {"system": {"host-name": "edited"}, "service": {"https": API}}
    router = unsaved(saved, running)
    router.reread_fails = True

    response = config_router._discard_unsaved(router, ROW)

    assert response.status == 200
    assert config_state.get_saved_config(ROW) == saved
    # What the discard left on the router is what VyManager made: nothing there is an outside change.
    assert config_state.get_managed_config(ROW) == {"system": {"host-name": "lab"}, "service": {"https": API}}


def test_a_rejected_discard_changes_no_snapshot(row):
    saved = {"system": {"host-name": "lab"}}
    running = {"system": {"host-name": "edited"}, "service": {"https": API}}
    router = unsaved(saved, running)
    router.commit_operations = lambda _operations, history=None: SimpleNamespace(status=400, error="rejected")

    assert config_router._discard_unsaved(router, ROW).status == 400
    assert config_state.get_saved_config(ROW) == saved
    assert config_state.get_managed_config(ROW) == running


# --- what the HTTPS service names is left with it (#1752) ---

PKI = {
    "certificate": {"api": {"certificate": "AA", "private": {"key": "BB"}}, "vpn": {"certificate": "CC"}},
    "ca": {"root": {"certificate": "DD"}},
    "dh": {"params": {"parameters": "EE"}},
}
NAMING = {
    **API, "vrf": "mgmt",
    "certificates": {"certificate": "api", "ca-certificate": "root", "dh-params": "params"},
}


def test_discard_leaves_the_objects_the_https_service_names(row):
    saved = {"service": {"https": API}, "system": {"host-name": "lab"}}
    running = {
        "service": {"https": NAMING}, "system": {"host-name": "edited"}, "pki": PKI,
        "vrf": {"name": {"mgmt": {"table": "100"}, "guest": {"table": "200"}}},
    }
    router = unsaved(saved, running)

    assert config_router._discard_unsaved(router, ROW).status == 200

    # What nothing under service https names goes, beside what it names.
    assert router.committed == [
        *HOST_NAME_BACK,
        {"op": "delete", "path": ["pki", "certificate", "vpn"]},
        {"op": "delete", "path": ["vrf", "name", "guest"]},
    ]
    # All that was left is still unsaved, and the baseline got no empty parents for it.
    assert config_state.get_saved_config(ROW) == saved
    assert banner(router)["added"] == {
        "service.https.vrf": "mgmt", "service.https.certificates": NAMING["certificates"],
        "pki": {
            "certificate": {"api": {"certificate": "AA", "private": {MASK: MASK}}},
            "ca": PKI["ca"], "dh": PKI["dh"],
        },
        "vrf": {"name": {"mgmt": {"table": "100"}}},
    }


def test_discard_leaves_the_certificate_the_api_presents_as_it_is(row):
    """Reverted, the router would present another certificate than the pinned one."""
    https = {**API, "certificates": {"certificate": "api"}}
    saved = {"service": {"https": https}, "pki": {"certificate": {"api": {"certificate": "old"}}}, "system": {"host-name": "lab"}}
    router = unsaved(saved, {**saved, "pki": {"certificate": {"api": {"certificate": "new"}}}, "system": {"host-name": "edited"}})

    config_router._discard_unsaved(router, ROW)

    assert router.committed == HOST_NAME_BACK
    assert config_state.get_saved_config(ROW) == saved


@pytest.mark.parametrize("config,named", [
    ({}, []),
    ({"service": {"https": {}}}, []),
    ({"service": {"https": {"certificates": {}}}}, []),
    ({"service": {"https": {"vrf": "mgmt"}}}, [("vrf", "name", "mgmt", "table")]),
])
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_the_objects_the_https_service_names(config, named, version):
    assert config_router._kept_nodes(config, {}, version) == [("service", "https"), *named]


def test_discard_leaves_the_interfaces_in_the_vrf_of_the_api_in_it(row):
    """Out of it, the API would listen in a VRF that nobody reaches."""
    port, other = {"address": ["192.0.2.1/24"]}, {"address": ["198.51.100.1/24"]}
    saved = {"service": {"https": API}, "interfaces": {"ethernet": {"eth1": port, "eth2": {**other, "vif": {"10": {}}}}}}
    running = {
        "service": {"https": {**API, "vrf": "mgmt"}}, "vrf": {"name": {"mgmt": {"table": "100"}}},
        "interfaces": {"ethernet": {
            "eth1": {**port, "vrf": "mgmt", "description": "edited"},
            "eth2": {**other, "vif": {"10": {"vrf": "mgmt"}}, "vrf": "guest"},
        }},
    }
    router = unsaved(saved, running)

    config_router._discard_unsaved(router, ROW)

    assert router.committed == [
        {"op": "delete", "path": ["interfaces", "ethernet", "eth1", "description"]},
        {"op": "delete", "path": ["interfaces", "ethernet", "eth2", "vrf"]},
    ]
    assert config_state.get_saved_config(ROW) == saved


def test_discard_takes_a_new_interface_in_the_vrf_of_the_api_with_what_names_it(row):
    """With nothing but its VRF left, the router would refuse a tunnel, and the discard with it."""
    https = {**API, "vrf": "mgmt"}
    saved = {
        "service": {"https": https}, "vrf": {"name": {"mgmt": {"table": "100"}}},
        "interfaces": {"ethernet": {"eth1": {"address": ["192.0.2.1/24"]}}},
    }
    running = copy.deepcopy(saved)
    running["interfaces"]["openvpn"] = {"vtun0": {"tls": {"certificate": "tunnel"}, "vrf": "mgmt"}}
    running["pki"] = {"certificate": {"tunnel": {"certificate": "AA"}}}
    running["vrf"]["name"]["mgmt"]["protocols"] = {"ospf": {"interface": {"vtun0": {"area": "0"}}}}
    running["interfaces"]["ethernet"]["eth1"].update(vrf="mgmt", vif={"10": {"vrf": "mgmt"}})
    router = unsaved(saved, running)

    config_router._discard_unsaved(router, ROW)

    assert sorted(operation["path"] for operation in router.committed) == [
        ["interfaces", "ethernet", "eth1", "vif"], ["interfaces", "openvpn"], ["pki"],
        ["vrf", "name", "mgmt", "protocols"],
    ]
    assert router.running["interfaces"]["ethernet"]["eth1"]["vrf"] == "mgmt"
    assert config_state.get_saved_config(ROW) == saved


# --- what clients are shown ---


def test_two_changes_whose_names_are_secrets_are_both_shown():
    communities = {"a": {"authorization": "ro"}}
    baseline = {"service": {"snmp": {"community": communities}}}
    running = {"service": {"snmp": {"community": {**communities, "b": {"authorization": "ro"}, "c": {"authorization": "rw"}}}}}

    shown = config_router.unsaved_changes(running, baseline, "1.5")

    assert list(shown["added"]) == [f"service.snmp.community.{MASK}", f"service.snmp.community.{MASK}(2)"]
    assert shown["summary"]["added"] == 2


def test_many_changes_whose_names_are_secrets_are_numbered_without_searching_again():
    """An archived backup can hold thousands: each gets the next number, found without a search from 2."""
    count = 20000
    baseline = {"service": {"snmp": {"community": {}}}}
    running = {"service": {"snmp": {"community": {f"c{n}": {} for n in range(count)}}}}

    started = time.monotonic()
    shown = config_router.shown_changes(running, baseline, "1.5")
    took = time.monotonic() - started

    names = list(shown["added"])
    assert len(names) == count and len(set(names)) == count
    assert names[0] == f"service.snmp.community.{MASK}"
    assert names[1] == f"service.snmp.community.{MASK}(2)"
    assert names[-1] == f"service.snmp.community.{MASK}({count})"
    assert shown["summary"] == {"added": count, "removed": 0, "modified": 0}
    # Searching from 2 for each took half a minute for this many; numbering on takes a fraction of a second.
    assert took < 10


def test_the_unsaved_changes_hide_every_secret():
    baseline = {"service": {"https": {"api": {"keys": {"id": {"vym": {"key": "old-key"}}}}}}}
    running = {
        "service": {
            "https": {"api": {"keys": {"id": {"vym": {"key": "new-key"}}}}},
            "snmp": {"community": {"s3cret": {"authorization": "ro"}}},
        },
        "pki": {"certificate": {"api": {"certificate": "AA", "private": {"key": "s3cret"}}}},
        "system": {"login": {"user": {"bob": {"authentication": {"plaintext-password": "s3cret"}, "full-name": "Bob"}}}},
    }

    shown = config_router.unsaved_changes(running, baseline, "1.5")

    assert "s3cret" not in repr(shown) and "old-key" not in repr(shown) and "new-key" not in repr(shown)
    assert shown["added"]["pki"] == {"certificate": {"api": {"certificate": "AA", "private": {MASK: MASK}}}}
    assert shown["modified"] == {"service.https.api.keys.id.vym.key": {"old": MASK, "new": MASK}}
    assert shown["added"]["system"]["login"]["user"]["bob"]["full-name"] == "Bob"
    assert shown["has_changes"] is True and shown["summary"] == {"added": 3, "removed": 0, "modified": 1}


@pytest.mark.parametrize("running, keeps", [
    ({"service": {"https": API}}, False),
    ({"service": {"https": {**API, "port": "8443"}}}, True),
    # Named by the service or not: that decides, not where the change is.
    ({"service": {"https": API}, "pki": PKI, "vrf": {"name": {"guest": {"table": "200"}}}}, False),
])
def test_the_unsaved_changes_say_whether_a_discard_keeps_some(running, keeps):
    assert config_router.unsaved_changes(running, {"service": {"https": API}}, "1.5")["discard_keeps"] is keeps


# --- config_state ----------------------------------------------------------

KEPT = ("service", "https")


def test_with_node_as_in_gives_the_baseline_itself_when_the_node_is_the_same():
    baseline = {"a": 1, "service": {"https": API}}

    target, differs = config_state.with_node_as_in(baseline, {"a": 2, "service": {"https": API}}, KEPT)

    assert target is baseline and differs is False


def test_one_value_as_a_string_or_a_list_is_nothing_that_a_discard_keeps():
    baseline = {"service": {"https": {**API, "listen-address": "192.0.2.1"}}}
    running = {"service": {"https": {**API, "listen-address": ["192.0.2.1"]}}, "system": {"host-name": "lab"}}

    assert config_state.with_node_as_in(baseline, running, KEPT) == (baseline, False)
    assert config_router.unsaved_changes(running, baseline, "1.5")["discard_keeps"] is False


@pytest.mark.parametrize(
    "baseline,current,expected",
    [
        ({"a": 1}, {"service": {"https": API}}, {"a": 1, "service": {"https": API}}),  # added
        ({"a": 1, "service": {"https": API, "ssh": {}}}, {}, {"a": 1, "service": {"ssh": {}}}),  # gone
        ({"a": 1, "service": {"https": API}}, {"a": 1}, {"a": 1}),  # gone, and its parent with it
        ({"service": {"https": API}}, {"service": {}}, {"service": {}}),  # gone; the parent is there
        ({"service": {"https": {"port": "443"}}}, {"service": {"https": API}}, {"service": {"https": API}}),  # changed
    ],
    ids=["added", "gone", "gone-with-parent", "gone-parent-stays", "changed"],
)
def test_with_node_as_in_takes_the_node_from_the_running_config_into_a_copy(baseline, current, expected):
    before = copy.deepcopy(baseline)

    target, differs = config_state.with_node_as_in(baseline, current, KEPT)

    assert (target, differs) == (expected, True)
    assert baseline == before
    target.setdefault("service", {}).setdefault("https", {})["touched"] = True
    assert "touched" not in str(current)


def test_set_saved_config_except_keeps_that_node_of_the_baseline_and_no_other(row):
    config_state.set_saved_config(ROW, {"a": 1, "service": {"https": {"port": "443"}, "ssh": {}}})
    now = {"a": 2, "service": {"https": API, "ssh": {"port": "22"}}}

    config_state.set_saved_config_except(ROW, now, [KEPT])

    assert config_state.get_saved_config(ROW) == {"a": 2, "service": {"https": {"port": "443"}, "ssh": {"port": "22"}}}
    assert config_state.get_managed_config(ROW) == now
    now["a"] = 3
    assert config_state.get_managed_config(ROW)["a"] == 2  # copies


def test_set_saved_config_except_drops_the_node_the_baseline_did_not_have(row):
    config_state.set_saved_config(ROW, {"a": 1})

    config_state.set_saved_config_except(ROW, {"a": 1, "service": {"https": API, "ssh": {}}}, [KEPT])

    assert config_state.get_saved_config(ROW) == {"a": 1, "service": {"ssh": {}}}


@pytest.mark.parametrize("before,after", [({"a": 1}, {"a": 1}), ({"a": 1, "service": {}}, {"a": 1, "service": {}})])
def test_set_saved_config_except_leaves_no_empty_parent_the_baseline_did_not_have(row, before, after):
    config_state.set_saved_config(ROW, before)

    config_state.set_saved_config_except(ROW, {"a": 1, "service": {"https": API}}, [KEPT])

    assert config_state.get_saved_config(ROW) == after


def test_set_saved_config_except_with_no_baseline_is_the_config(row):
    config_state.clear_saved_config(ROW)

    config_state.set_saved_config_except(ROW, {"service": {"https": API}}, [KEPT])

    assert config_state.get_saved_config(ROW) == {"service": {"https": API}}
    assert config_state.shown_baseline(ROW, {"service": {"https": API}}) == {"service": {"https": API}}


@pytest.mark.parametrize(
    "boot_only,still_masked",
    [
        ([("service", "https", "api", "keys", "id", "vym", "key")], True),  # under the kept node
        ([("service",)], True),  # above it
        ([("service", "https")], True),
        ([("system", "login")], False),  # elsewhere: the discard restored it
        ([("service", "httpsx")], False),
    ],
    ids=["under", "above", "the-node", "elsewhere", "like-named"],
)
def test_set_saved_config_except_keeps_the_mask_on_what_only_the_boot_file_gave_there(row, boot_only, still_masked):
    saved = {"service": {"https": {"api": {"keys": {"id": {"vym": {"key": "s3cret"}}}}}}, "system": {"login": "x"}}
    now = {"service": {"https": API}, "system": {"login": "x"}}
    config_state.set_baseline(ROW, saved, now, boot_only)

    config_state.set_saved_config_except(ROW, now, [KEPT])

    shown = config_state.shown_baseline(ROW, now)
    key = shown["service"]["https"]["api"]["keys"]["id"]["vym"]["key"]
    assert key == (config_state.BOOT_ONLY_MASK if still_masked else "s3cret")


def test_set_saved_config_except_drops_the_mask_on_what_the_discard_restored(row):
    # The running config has the restored value now, so a client may see it when it changes again.
    saved = {"service": {"https": {"port": "443"}}, "system": {"login": "saved"}}
    config_state.set_baseline(ROW, saved, {"service": {"https": API}, "system": {"login": "new"}}, [("system", "login")])
    restored = {"service": {"https": API}, "system": {"login": "saved"}}

    config_state.set_saved_config_except(ROW, restored, [KEPT])
    changed_again = {"service": {"https": API}, "system": {"login": "newer"}}
    config_state.set_managed_config(ROW, changed_again)

    assert config_state.shown_baseline(ROW, changed_again)["system"]["login"] == "saved"


# ---------------------------------------------------------------------------
# A name with dots in it is one name (#1746)
# ---------------------------------------------------------------------------

ROUTE = {"protocols": {"static": {"route": {"172.16.0.0/12": {"blackhole": {}}}}}}
HOSTS = {"system": {"static-host-mapping": {"host-name": {"a.example.com": {"inet": ["192.0.2.1"]}}}}}


def discard_ops(current, baseline):
    return restore.operations_between(current, baseline)


def test_an_added_route_is_deleted_by_its_whole_prefix():
    saved = {"protocols": {"static": {"route": {"10.0.0.0/8": {"blackhole": {}}}}}}
    now = copy.deepcopy(saved)
    now["protocols"]["static"]["route"]["172.16.0.0/12"] = {"blackhole": {}}

    assert discard_ops(now, saved) == [{"op": "delete", "path": ["protocols", "static", "route", "172.16.0.0/12"]}]


def test_a_removed_node_under_a_dotted_name_is_set_back_under_that_name():
    assert discard_ops({"system": {"static-host-mapping": {"host-name": {}}}}, HOSTS) == [
        {"op": "set", "path": ["system", "static-host-mapping", "host-name", "a.example.com", "inet", "192.0.2.1"]},
    ]


def test_a_changed_leaf_under_a_dotted_name_is_set_back_under_that_name():
    now = copy.deepcopy(HOSTS)
    now["system"]["static-host-mapping"]["host-name"]["a.example.com"]["alias"] = "www.example.com"
    saved = copy.deepcopy(HOSTS)
    saved["system"]["static-host-mapping"]["host-name"]["a.example.com"]["alias"] = "old.example.com"

    assert discard_ops(now, saved) == [
        {"op": "delete", "path": ["system", "static-host-mapping", "host-name", "a.example.com", "alias", "www.example.com"]},
        {"op": "set", "path": ["system", "static-host-mapping", "host-name", "a.example.com", "alias", "old.example.com"]},
    ]


def test_a_changed_multi_leaf_under_a_dotted_name_touches_only_the_values_that_differ():
    now = copy.deepcopy(HOSTS)
    now["system"]["static-host-mapping"]["host-name"]["a.example.com"]["inet"] = ["192.0.2.1", "192.0.2.9"]

    assert discard_ops(now, HOSTS) == [
        {"op": "delete", "path": ["system", "static-host-mapping", "host-name", "a.example.com", "inet", "192.0.2.9"]},
    ]


def test_a_value_removed_from_a_multi_leaf_under_a_dotted_name_is_set_back_under_that_name():
    saved = copy.deepcopy(HOSTS)
    saved["system"]["static-host-mapping"]["host-name"]["a.example.com"]["inet"] = ["192.0.2.1", "192.0.2.9"]

    assert discard_ops(HOSTS, saved) == [
        {"op": "set", "path": ["system", "static-host-mapping", "host-name", "a.example.com", "inet", "192.0.2.9"]},
    ]


def test_a_dotted_name_and_the_same_words_as_nested_nodes_are_two_paths():
    now = {"a.b": {"x": "1"}, "a": {"b": {"x": "2"}}}

    assert sorted(config_router._diff_by_path(now, {})[0]) == [("a",), ("a.b",)]
    assert discard_ops(now, {"a": {}}) == [{"op": "delete", "path": ["a.b"]}, {"op": "delete", "path": ["a", "b"]}]


def test_a_value_with_dots_is_still_one_word():
    assert discard_ops({"system": {"domain-name": "new.example.com"}}, {"system": {"domain-name": "old.example.com"}}) == [
        {"op": "delete", "path": ["system", "domain-name", "new.example.com"]},
        {"op": "set", "path": ["system", "domain-name", "old.example.com"]},
    ]


def test_the_diff_a_client_is_shown_still_joins_the_path_with_dots():
    now = copy.deepcopy(ROUTE)
    now["system"] = {"host-name": "edited"}
    saved = {"system": {"host-name": "lab"}, "protocols": {"static": {"route": {}}}, "ntp": {}}

    shown = config_router.shown_changes(now, saved, "1.5")

    assert shown["added"] == {"protocols.static.route.172.16.0.0/12": {"blackhole": {}}}
    assert shown["removed"] == {"ntp": {}}
    assert shown["modified"] == {"system.host-name": {"old": "lab", "new": "edited"}}


def test_discard_takes_the_router_back_to_the_saved_config_through_dotted_names(row):
    saved = {**copy.deepcopy(HOSTS), "protocols": {"static": {"route": {"10.0.0.0/8": {"next-hop": {"192.0.2.254": {}}}}}}}
    running = copy.deepcopy(saved)
    running["protocols"]["static"]["route"]["172.16.0.0/12"] = {"next-hop": {"192.0.2.253": {"distance": "5"}}}
    running["protocols"]["static"]["route"]["10.0.0.0/8"]["next-hop"]["192.0.2.254"] = {"distance": "9"}
    running["system"]["static-host-mapping"]["host-name"]["a.example.com"]["alias"] = "www.example.com"
    router = unsaved(saved, running)

    assert config_router._discard_unsaved(router, ROW).status == 200
    assert router.running == saved
    assert banner(router) == events._no_config_changes()


# ---------------------------------------------------------------------------
# A leaf without a value, an empty node and the order of a multi leaf (#1738, #1748)
# ---------------------------------------------------------------------------

DUMMY = {"address": ["192.0.2.1/32", "192.0.2.2/32"], "description": "uplink", "disable": {}}


def with_dummy(**changed):
    """A config with one dummy interface: ``DUMMY`` with these leaves changed, None for a leaf it does not have."""
    leaves = {name: value for name, value in {**DUMMY, **changed}.items() if value is not None}
    return {"interfaces": {"dummy": {"dum0": leaves}}, "service": {"https": API}}


@pytest.mark.parametrize("saved,running,expected", [
    (with_dummy(), with_dummy(disable=None), [("set", "disable")]),
    (with_dummy(disable=None), with_dummy(), [("delete", "disable")]),
    # The router keeps the values in the order they were set.
    (with_dummy(), with_dummy(address=["192.0.2.2/32", "192.0.2.1/32"]), [
        ("delete", "address", "192.0.2.2/32"), ("delete", "address", "192.0.2.1/32"),
        ("set", "address", "192.0.2.1/32"), ("set", "address", "192.0.2.2/32"),
    ]),
    (with_dummy(), with_dummy(address=["192.0.2.2/32"]), [
        ("delete", "address", "192.0.2.2/32"), ("set", "address", "192.0.2.1/32"), ("set", "address", "192.0.2.2/32"),
    ]),
], ids=["removed-flag", "added-flag", "reordered-values", "first-value-removed"])
def test_a_change_that_is_the_only_one_is_taken_back(row, saved, running, expected):
    router = unsaved(saved, running)

    assert config_router._discard_unsaved(router, ROW).status == 200

    assert router.committed == [
        {"op": op, "path": ["interfaces", "dummy", "dum0", *path]} for op, *path in expected
    ]
    assert router.running == saved
    assert banner(router) == events._no_config_changes()


@pytest.mark.parametrize("saved,running,path", [
    ({"interfaces": {"dummy": {"dum0": {}, "dum1": {}}}}, {"interfaces": {"dummy": {"dum1": {}}}},
     ["interfaces", "dummy", "dum0"]),  # a tag value with nothing in it
    ({"service": {"ssh": {}, "https": API}}, {"service": {"https": API}}, ["service", "ssh"]),  # a plain node
], ids=["tag-value", "plain-node"])
def test_a_removed_node_with_nothing_in_it_is_set_back(row, saved, running, path):
    router = unsaved(saved, running)

    assert config_router._discard_unsaved(router, ROW).status == 200

    assert router.committed == [{"op": "set", "path": path}]
    assert router.running == saved


def test_a_removed_flag_deep_in_a_removed_node_is_set_back_with_it(row):
    saved = {"service": {"https": API}, "protocols": {"static": {"route": {"10.0.0.0/8": {"blackhole": {}}}}}}
    router = unsaved(saved, {"service": {"https": API}})

    assert config_router._discard_unsaved(router, ROW).status == 200

    assert router.committed == [{"op": "set", "path": ["protocols", "static", "route", "10.0.0.0/8", "blackhole"]}]
    assert router.running == saved


# What a router holds before and after each case, and the node VyManager deletes last. In both, the only saved
# value of a tag node was deleted outside VyManager after VyManager had added one of its own there.
EMPTIED = {
    # The tag node goes with its last value: nothing is left to take back.
    "the-value-added": (
        ["interfaces", "dummy"], {"dum0": {}}, {"dum1": {}}, ["interfaces", "dummy", "dum1"], None,
    ),
    # The object the tag node was in is to be set back, without it.
    "the-object-it-is-in": (
        ["firewall", "ipv4", "name", "FOO", "rule"], {"10": {"action": "accept"}}, {"20": {"action": "drop"}},
        ["firewall", "ipv4", "name", "FOO"], ["firewall", "ipv4", "name", "FOO"],
    ),
}


@pytest.mark.parametrize("edited", [True, False], ids=["beside-a-change", "alone"])
@pytest.mark.parametrize("node,by_hand,by_vymanager,deleted,set_back", EMPTIED.values(), ids=EMPTIED.keys())
def test_a_tag_node_that_reconciling_emptied_is_no_change(row, node, by_hand, by_vymanager, deleted, set_back, edited):
    known = kinds.kinds_for("1.5")

    def after(config, *operations):
        return tree.apply_operations(config, known, [{"op": op, "path": path} for op, path in operations])

    def leaves(values):
        return restore.operations_between({}, functools.reduce(lambda below, name: {name: below}, reversed(node), values))

    system = {"system": {"host-name": "lab"}, "service": {"https": API}}
    saved = tree.apply_operations(system, known, leaves(by_hand))
    running = tree.apply_operations(saved, known, leaves(by_vymanager))
    if edited:
        running["system"]["host-name"] = "edited"
    router = unsaved(saved, running)
    router.running = after(router.running, *(("delete", [*node, value]) for value in by_hand))
    banner(router)  # absorbs what was deleted by hand
    router.running = after(router.running, ("delete", deleted))
    config_state.set_managed_config(ROW, router.running)
    assert config_state.node_at(config_state.get_saved_config(ROW), tuple(node)) is None

    shown = banner(router)
    response = config_router._discard_unsaved(router, ROW)

    expected = [*(HOST_NAME_BACK if edited else []), *([{"op": "set", "path": set_back}] if set_back else [])]
    assert shown["summary"] == {"added": 0, "removed": int(bool(set_back)), "modified": int(edited)}
    assert shown["removed"] == ({"firewall.ipv4.name": {"FOO": {}}} if set_back else {})
    assert sorted(router.committed, key=str) == sorted(expected, key=str)
    assert response is None if not expected else response.status == 200
    assert banner(router) == events._no_config_changes()
    if set_back:
        assert config_state.node_at(router.running, tuple(set_back)) == {}


def test_what_is_added_by_hand_where_reconciling_emptied_a_tag_node_is_not_reverted(row):
    def dummies(*names):
        return {"service": {"https": API}, "interfaces": {"dummy": {name: {} for name in names}} if names else {}}

    router = unsaved(dummies("dum0"), dummies("dum0", "dum1"))
    router.running = dummies("dum1")  # dum0 deleted by hand
    banner(router)
    router.running = dummies()  # dum1 deleted by VyManager
    config_state.set_managed_config(ROW, router.running)
    banner(router)
    router.running = dummies("dum5")  # added by hand

    assert banner(router) == events._no_config_changes()
    assert config_router._discard_unsaved(router, ROW) is None
    assert router.committed == []
