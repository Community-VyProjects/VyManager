"""The router's saved config, read from its boot file (#1714, #1719)."""

import asyncio
import json
from types import SimpleNamespace

import pytest

import commit_confirm_state
import config_state
import device_keys
import saved_config
from routers import events
from routers.config import config as config_router
from routers.config.config import _build_discard_operations, deep_diff
from vyos_service import VyOSDeviceConfig, VyOSService

ROW = "inst-saved"

# What `show file /config/config.boot` prints before the file, per version.
HEADER_1_4 = (
    "########### FILE INFO ###########\n"
    "File Name: running:///config/config.boot\n"
    "Text File: \n"
    "  Permissions: -rw-rw----\n"
    "  Owner:\troot\n"
    "  Size:\t\t2.6K\n"
    "  Modified:\tNov 30 16:47\n"
    "  Description:\tASCII text, with very long lines (535)\n"
    "\n"
    "########### FILE DATA ###########\n"
)
HEADER_ROLLING = (
    "########## FILE INFO ##########\n"
    "Path:\t\t/config/config.boot\n"
    "Type:\t\tASCII text, with very long lines (559)\n"
    "Owner:\t\troot:vyattacfg\n"
    "Permissions:\trw-rw----\n"
    "Modified:\t2026-11-27 01:07:20\n"
    "\n"
    "########## FILE DATA ##########\n"
)
FOOTER = (
    "\n\n// Warning: Do not remove the following line.\n"
    '// vyos-config-version: "bgp@5:broadcast-relay@1"\n'
    "// Release version: 1.4.3\n"
)

# A saved config as the boot file has it (values quoted, secrets in clear)...
BOOT = '''interfaces {
    ethernet eth0 {
        address "192.0.2.1/24"
        description "uplink"
    }
    loopback lo {
    }
}
service {
    https {
        api {
            keys {
                id vym {
                    key "s3cret"
                }
            }
        }
    }
    ssh {
    }
}
system {
    host-name "lab"
    name-server "192.0.2.53"
}'''
# ...the same config as `show configuration` prints it (no quotes, secrets masked)...
RUNNING = '''interfaces {
    ethernet eth0 {
        address 192.0.2.1/24
        description uplink
    }
    loopback lo {
    }
}
service {
    https {
        api {
            keys {
                id vym {
                    key ****************
                }
            }
        }
    }
    ssh {
    }
}
system {
    host-name lab
    name-server 192.0.2.53
}'''
# ...and as `show configuration json` gives it (a multi leaf is a list, even of one).
LIVE = {
    "interfaces": {"ethernet": {"eth0": {"address": ["192.0.2.1/24"], "description": "uplink"}}, "loopback": {"lo": {}}},
    "service": {"https": {"api": {"keys": {"id": {"vym": {"key": "s3cret"}}}}}, "ssh": {}},
    "system": {"host-name": "lab", "name-server": ["192.0.2.53"]},
}


def live():
    """A copy of LIVE for a test to change."""
    return json.loads(json.dumps(LIVE))


def reply(text, status=200, error=""):
    return SimpleNamespace(status=status, error=error, result=text)


class Router:
    """A service whose router answers the three reads from what the test gives it."""

    def __init__(self, live_config, boot=BOOT, running=RUNNING, header=HEADER_ROLLING, files=None):
        self.live_config = live_config
        self.running = running
        self.files = files if files is not None else {name: header + boot + FOOTER for name in saved_config.BOOT_FILE_NAMES}
        self.shown = []
        self.device = SimpleNamespace(show=self.show)

    def show(self, path=None):
        self.shown.append(tuple(path))
        if path[0] == "file":
            answer = self.files.get(path[1], f"File or directory {path[1]} not found.")
        else:
            assert path == ["configuration"]
            answer = self.running
        return reply(answer) if isinstance(answer, str) else answer

    def get_full_config(self, refresh=False):
        assert refresh is True
        return self.live_config


@pytest.fixture(autouse=True)
def _verified_row():
    device_keys.note(ROW, "r-saved.lab", 443, "org-1")
    device_keys.verified(ROW)


# ---------------------------------------------------------------------------
# The saved tree
# ---------------------------------------------------------------------------


def test_with_nothing_unsaved_the_saved_config_is_the_running_json_itself():
    assert saved_config.saved_tree(BOOT, RUNNING, LIVE) == LIVE


def test_a_changed_value_is_saved_as_the_boot_file_has_it():
    running = RUNNING.replace("host-name lab", "host-name edited")
    now = live()
    now["system"]["host-name"] = "edited"

    saved = saved_config.saved_tree(BOOT, running, now)

    assert saved == LIVE
    assert deep_diff(now, saved) == ({}, {}, {"system.host-name": {"old": "lab", "new": "edited"}})


def test_a_node_added_and_not_saved_is_not_in_the_saved_config():
    running = RUNNING.replace("    ssh {\n    }\n", "    ssh {\n        port 2222\n    }\n    lldp {\n    }\n")
    now = live()
    now["service"]["ssh"] = {"port": ["2222"]}
    now["service"]["lldp"] = {}

    assert saved_config.saved_tree(BOOT, running, now) == LIVE


def test_a_node_deleted_and_not_saved_is_still_in_the_saved_config():
    running = RUNNING.replace("        description uplink\n", "").replace("    name-server 192.0.2.53\n", "")
    now = live()
    del now["interfaces"]["ethernet"]["eth0"]["description"]
    del now["system"]["name-server"]

    saved = saved_config.saved_tree(BOOT, running, now)

    assert saved["interfaces"]["ethernet"]["eth0"] == {"address": ["192.0.2.1/24"], "description": "uplink"}
    # Nothing in the running JSON says this leaf is multi, so it keeps the text's shape.
    assert saved["system"] == {"host-name": "lab", "name-server": "192.0.2.53"}
    added, removed, modified = deep_diff(now, saved)
    assert _build_discard_operations(added, removed, modified) == [
        {"op": "set", "path": ["interfaces", "ethernet", "eth0", "description", "uplink"]},
        {"op": "set", "path": ["system", "name-server", "192.0.2.53"]},
    ]


def test_one_more_value_on_a_multi_leaf_is_saved_as_a_list_like_the_running_json():
    running = RUNNING.replace("address 192.0.2.1/24\n", "address 192.0.2.1/24\n        address 198.51.100.1/24\n")
    now = live()
    now["interfaces"]["ethernet"]["eth0"]["address"] = ["192.0.2.1/24", "198.51.100.1/24"]

    saved = saved_config.saved_tree(BOOT, running, now)

    assert saved == LIVE
    assert saved["interfaces"]["ethernet"]["eth0"]["address"] == ["192.0.2.1/24"]


def test_a_secret_that_was_not_changed_is_not_an_unsaved_change():
    # The running text masks it, so it never matches the boot file's text.
    assert saved_config.saved_tree(BOOT, RUNNING, LIVE)["service"]["https"]["api"] == LIVE["service"]["https"]["api"]


def test_a_changed_secret_is_saved_as_the_boot_file_has_it():
    now = live()
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "rotated"

    saved = saved_config.saved_tree(BOOT, RUNNING, now)

    assert saved["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] == "s3cret"
    assert saved == LIVE


def test_a_masked_multi_value_secret_is_compared_in_the_running_json():
    boot = BOOT.replace('key "s3cret"', 'key "one"\n                    key "two"')
    running = RUNNING.replace("key ****************", "key ****\n                    key ****")
    same = live()
    same["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = ["one", "two"]
    changed = live()
    changed["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = ["one", "three"]

    assert saved_config.saved_tree(boot, running, same) == same
    assert saved_config.saved_tree(boot, running, changed) == same


def test_a_construct_the_parser_reads_wrongly_is_not_an_unsaved_change():
    # Both texts go through the same parser, so what it makes of this cancels out,
    # and the running JSON is taken for the node.
    odd = "\nweird node with many words on one line\n"
    now = live()
    now["weird"] = {"node": {"with": "many words on one line"}}

    assert saved_config.saved_tree(BOOT + odd, RUNNING + odd, now) == now


def test_the_saved_tree_shares_nothing_with_the_running_config():
    now = live()

    saved = saved_config.saved_tree(BOOT, RUNNING, now)
    saved["system"]["host-name"] = "changed"
    saved["interfaces"]["ethernet"]["eth0"]["address"].append("x")

    assert now == LIVE


# ---------------------------------------------------------------------------
# Reading the boot file
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("header", [HEADER_1_4, HEADER_ROLLING], ids=["1.4", "rolling"])
def test_the_boot_file_is_read_whatever_header_the_version_prints(header):
    router = Router(LIVE, header=header)

    assert saved_config.boot_config_text(router) == BOOT + FOOTER
    assert router.shown == [("file", "/config/config.boot")]


def test_the_second_name_is_tried_when_the_first_does_not_give_the_file():
    router = Router(LIVE, files={"running:///config/config.boot": HEADER_1_4 + BOOT + FOOTER})

    assert saved_config.boot_config_text(router) == BOOT + FOOTER
    assert router.shown == [("file", "/config/config.boot"), ("file", "running:///config/config.boot")]


@pytest.mark.parametrize(
    "answer",
    [
        reply("File: /config/config.boot not found"),  # a missing file answers 200
        reply("########## DIRECTORY LISTING ##########\ntotal 12\n"),
        reply(HEADER_ROLLING + BOOT),  # cut short: no footer
        # the footer's text inside the config does not make it whole
        reply(HEADER_ROLLING + BOOT.replace('"uplink"', '"// vyos-config-version"')),
        reply(BOOT + FOOTER),  # no FILE DATA marker
        reply(HEADER_ROLLING + BOOT + FOOTER, status=500),
        reply(HEADER_ROLLING + BOOT + FOOTER, error="op mode error"),
        reply(None),
    ],
    ids=["missing", "directory", "no-footer", "footer-in-a-value", "no-marker", "http-500", "error", "no-text"],
)
def test_a_reply_that_is_not_the_whole_file_leaves_the_saved_config_unknown(answer):
    router = Router(LIVE, files={name: answer for name in saved_config.BOOT_FILE_NAMES})

    assert saved_config.boot_config_text(router) is None
    assert saved_config.read_saved_config(router, LIVE) is None
    assert ("configuration",) not in router.shown


@pytest.mark.parametrize("running", [reply("", status=500), reply("x", error="refused"), reply(None)])
def test_without_the_running_text_the_saved_config_is_unknown(running):
    assert saved_config.read_saved_config(Router(LIVE, running=running), LIVE) is None


def test_a_router_that_cannot_be_reached_leaves_the_saved_config_unknown(caplog):
    router = Router(LIVE)

    def unreachable(path=None):
        raise ConnectionError("no route")

    router.device.show = unreachable

    assert saved_config.read_saved_config(router, LIVE) is None
    assert "Could not read the saved config" in caplog.text


# ---------------------------------------------------------------------------
# #1714: the first baseline of a router is its saved config
# ---------------------------------------------------------------------------


def unsaved_router():
    """host-name was changed and never saved; the backend has just started."""
    now = live()
    now["system"]["host-name"] = "edited"
    return Router(now, running=RUNNING.replace("host-name lab", "host-name edited")), now


def test_the_first_baseline_is_the_saved_config_so_an_unsaved_change_stays_visible():
    router, now = unsaved_router()

    running, baseline = saved_config.seed_baseline(router, ROW)

    assert running == now
    assert baseline == LIVE
    assert config_state.get_saved_config(ROW) == LIVE
    # The unsaved change counts as VyManager's, so the next reconcile keeps it.
    assert config_state.get_managed_config(ROW) == now
    assert config_state.reconcile_baseline(ROW, now) == LIVE


def test_the_first_baseline_is_the_running_config_when_the_saved_one_cannot_be_read():
    router, now = unsaved_router()
    router.files = {}

    running, baseline = saved_config.seed_baseline(router, ROW)

    assert (running, baseline) == (now, now)
    assert config_state.get_saved_config(ROW) == now


def test_a_router_that_already_has_a_baseline_is_not_seeded_again():
    router, now = unsaved_router()
    config_state.set_saved_config(ROW, {"system": {"host-name": "earlier"}})
    config_state.set_managed_config(ROW, now)  # VyManager's own unsaved change

    running, baseline = saved_config.seed_baseline(router, ROW)

    assert baseline == {"system": {"host-name": "earlier"}}
    assert router.shown == []


def test_seeding_holds_the_routers_write_lock_for_every_read():
    router, _now = unsaved_router()
    lock = device_keys.write_lock(ROW)
    held = []
    show, read = router.device.show, router.get_full_config
    router.device.show = lambda path=None: held.append(lock._is_owned()) or show(path)
    router.get_full_config = lambda refresh=False: held.append(lock._is_owned()) or read(refresh)

    saved_config.seed_baseline(router, ROW)

    assert held == [True, True, True]


def test_the_banner_stream_shows_the_unsaved_change_after_a_restart():
    router, _now = unsaved_router()

    diff = asyncio.run(events._config_diff_for(ROW, router))

    assert diff["has_changes"] is True
    assert diff["modified"] == {"system.host-name": {"old": "lab", "new": "edited"}}
    assert diff["summary"] == {"added": 0, "removed": 0, "modified": 1}


def test_the_banner_stream_shows_nothing_after_a_restart_when_everything_is_saved():
    diff = asyncio.run(events._config_diff_for(ROW, Router(live())))

    assert diff == events._no_config_changes()


def test_the_diff_endpoint_shows_the_unsaved_change_after_a_restart(monkeypatch):
    router, _now = unsaved_router()

    async def allowed(*_args, **_kwargs):
        return None

    monkeypatch.setattr(config_router, "require_read_permission", allowed)
    monkeypatch.setattr(config_router, "get_session_vyos_service", lambda _request: router)
    request = SimpleNamespace(state=SimpleNamespace(instance={"id": ROW}))

    response = asyncio.run(config_router.get_config_diff(request))

    assert response.has_changes is True
    assert response.modified == {"system.host-name": {"old": "lab", "new": "edited"}}
    assert response.summary == {"added": 0, "removed": 0, "modified": 1}


def test_discard_after_a_restart_reverts_the_unsaved_change(monkeypatch):
    router, _now = unsaved_router()
    asyncio.run(events._config_diff_for(ROW, router))  # the banner seeds the baseline
    committed = []

    def commit(operations):
        committed.extend(operations)
        router.live_config = live()
        return SimpleNamespace(status=200, error="")

    router.commit_operations = commit

    response = config_router._discard_unsaved(router, ROW)

    assert response.status == 200
    assert committed == [{"op": "set", "path": ["system", "host-name", "lab"]}]


# ---------------------------------------------------------------------------
# #1719: the commit-confirm warning counts changes made outside VyManager
# ---------------------------------------------------------------------------


def arming_service(router):
    """A real service whose reads go to ``router``."""
    service = VyOSService(VyOSDeviceConfig(
        hostname="r-saved.lab", apikey="k", version="1.5", instance_id=ROW,
        commit_confirm_enabled=True, commit_confirm_minutes=3,
    ))
    service.get_full_config = router.get_full_config
    service.device.show = router.show
    return service


def test_an_unsaved_change_made_outside_vymanager_counts_as_unsaved_before_arming():
    router, now = unsaved_router()
    # The banner's baseline has absorbed the outside change (#855): nothing to show.
    config_state.set_saved_config(ROW, now)
    assert config_state.reconcile_baseline(ROW, now) == now

    action, unsaved_before, refused = arming_service(router)._before_arming(ROW)

    assert (action, unsaved_before, refused) == (commit_confirm_state.DEFAULT_ACTION, True, None)


def test_a_router_with_everything_saved_is_not_unsaved_before_arming():
    router = Router(live())
    config_state.set_saved_config(ROW, live())

    assert arming_service(router)._before_arming(ROW)[1] is False


def test_everything_saved_on_the_router_wins_over_a_baseline_that_says_otherwise():
    # The baseline lags (VyManager's change was saved from the CLI): the router is asked.
    router = Router(live())
    config_state.set_saved_config(ROW, {"system": {"host-name": "older"}})
    config_state.set_managed_config(ROW, live())

    assert arming_service(router)._before_arming(ROW)[1] is False


@pytest.mark.parametrize("baseline,expected", [("same", False), ("different", True), (None, True)])
def test_when_the_saved_config_cannot_be_read_arming_falls_back_to_the_baseline(baseline, expected):
    router = Router(live(), files={})
    if baseline == "same":
        config_state.set_saved_config(ROW, live())
    elif baseline == "different":
        config_state.set_saved_config(ROW, {"system": {"host-name": "older"}})
        config_state.set_managed_config(ROW, live())

    assert arming_service(router)._before_arming(ROW)[1] is expected
