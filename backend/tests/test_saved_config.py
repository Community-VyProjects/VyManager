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
from config_candidate.masking import MASK
from config_candidate.restore import operations_between
from tests.config_diff import by_path, deep_diff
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


def tree_of(boot_text, running_text, live_config):
    saved = saved_config.saved_from_texts(boot_text, running_text, live_config)
    assert saved is not None
    return saved.tree


def boot_only_of(boot_text, running_text, live_config):
    saved = saved_config.saved_from_texts(boot_text, running_text, live_config)
    assert saved is not None
    return saved.boot_only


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

    def get_version(self):
        return "1.5"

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
    assert tree_of(BOOT, RUNNING, LIVE) == LIVE


def test_a_changed_value_is_saved_as_the_boot_file_has_it():
    running = RUNNING.replace("host-name lab", "host-name edited")
    now = live()
    now["system"]["host-name"] = "edited"

    saved = tree_of(BOOT, running, now)

    assert saved == LIVE
    assert deep_diff(now, saved) == ({}, {}, {"system.host-name": {"old": "lab", "new": "edited"}})


def test_a_node_added_and_not_saved_is_not_in_the_saved_config():
    running = RUNNING.replace("    ssh {\n    }\n", "    ssh {\n        port 2222\n    }\n    lldp {\n    }\n")
    now = live()
    now["service"]["ssh"] = {"port": ["2222"]}
    now["service"]["lldp"] = {}

    assert tree_of(BOOT, running, now) == LIVE


def test_a_node_deleted_and_not_saved_is_still_in_the_saved_config():
    running = RUNNING.replace("        description uplink\n", "").replace("    name-server 192.0.2.53\n", "")
    now = live()
    del now["interfaces"]["ethernet"]["eth0"]["description"]
    del now["system"]["name-server"]

    saved = tree_of(BOOT, running, now)

    assert saved["interfaces"]["ethernet"]["eth0"] == {"address": ["192.0.2.1/24"], "description": "uplink"}
    # Nothing in the running JSON says this leaf is multi, so it keeps the text's shape.
    assert saved["system"] == {"host-name": "lab", "name-server": "192.0.2.53"}
    assert operations_between(now, saved) == [
        {"op": "set", "path": ["interfaces", "ethernet", "eth0", "description", "uplink"]},
        {"op": "set", "path": ["system", "name-server", "192.0.2.53"]},
    ]


def test_one_more_value_on_a_multi_leaf_is_saved_as_a_list_like_the_running_json():
    running = RUNNING.replace("address 192.0.2.1/24\n", "address 192.0.2.1/24\n        address 198.51.100.1/24\n")
    now = live()
    now["interfaces"]["ethernet"]["eth0"]["address"] = ["192.0.2.1/24", "198.51.100.1/24"]

    saved = tree_of(BOOT, running, now)

    assert saved == LIVE
    assert saved["interfaces"]["ethernet"]["eth0"]["address"] == ["192.0.2.1/24"]


def test_a_secret_that_was_not_changed_is_not_an_unsaved_change():
    # The running text masks it, so it never matches the boot file's text.
    assert tree_of(BOOT, RUNNING, LIVE)["service"]["https"]["api"] == LIVE["service"]["https"]["api"]


def test_a_changed_secret_is_saved_as_the_boot_file_has_it():
    now = live()
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "rotated"

    saved = tree_of(BOOT, RUNNING, now)

    assert saved["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] == "s3cret"
    assert saved == LIVE


def test_a_masked_multi_value_secret_is_compared_in_the_running_json():
    boot = BOOT.replace('key "s3cret"', 'key "one"\n                    key "two"')
    running = RUNNING.replace("key ****************", "key ****\n                    key ****")
    same = live()
    same["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = ["one", "two"]
    changed = live()
    changed["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = ["one", "three"]

    assert tree_of(boot, running, same) == same
    assert tree_of(boot, running, changed) == same


def test_a_construct_the_parser_reads_wrongly_leaves_the_saved_config_unknown(caplog):
    # The parser makes {"weird": "node"} of this line and the router's JSON says
    # otherwise: nothing the parser says about this router is taken.
    odd = "\nweird node with many words on one line\n"
    now = live()
    now["weird"] = {"node": {"with": "many words on one line"}}

    assert saved_config.saved_from_texts(BOOT + odd, RUNNING + odd, now) is None
    assert "differ at 'weird'" in caplog.text


@pytest.mark.parametrize(
    "change",
    [
        lambda now: now["system"].update({"host-name": "committed-meanwhile"}),  # a leaf differs
        lambda now: now["system"].pop("name-server"),  # the JSON lacks a node
        lambda now: now["service"].update({"lldp": {}}),  # the JSON has one more
        lambda now: now["interfaces"]["ethernet"]["eth0"].update({"address": ["192.0.2.1/24", "198.51.100.1/24"]}),
        lambda now: now["system"].update({"host-name": {"lab": {}}}),  # a node where the text has a leaf
        lambda now: now["service"].update({"ssh": "x"}),  # a leaf where the text has a node
    ],
    ids=["leaf", "missing", "extra", "multi", "node-for-leaf", "leaf-for-node"],
)
def test_running_text_that_is_not_the_running_json_leaves_the_saved_config_unknown(change, caplog):
    # A CLI commit between the two reads, or a cut-off reply: either way the
    # texts cannot be laid over this JSON.
    now = live()
    change(now)

    assert saved_config.saved_from_texts(BOOT, RUNNING, now) is None
    assert "s3cret" not in caplog.text and "192.0.2" not in caplog.text  # names only


@pytest.mark.parametrize("running_text", ["", "interfaces {\n}\n"], ids=["empty", "cut-off"])
def test_a_running_text_that_is_not_whole_leaves_the_saved_config_unknown(running_text):
    assert saved_config.saved_from_texts(BOOT, running_text, LIVE) is None


@pytest.mark.parametrize("boot_text", ["", "// vyos-config-version: \"x\"\n", "/* nothing */\n"])
def test_a_boot_file_with_no_nodes_leaves_the_saved_config_unknown(boot_text, caplog):
    # As a baseline it would show the whole router as unsaved, and Discard would delete it.
    assert saved_config.saved_from_texts(boot_text, RUNNING, LIVE) is None
    assert "parsed to nothing" in caplog.text


@pytest.mark.parametrize(
    "fault,why",
    [
        (lambda text: text.replace("ethernet eth0 {", "ethernet /*eth0 {"), "a block comment is not closed"),
        (lambda text: text + "\n}\n", "a closing brace with no block open"),
        (lambda text: text[:text.rindex("}")], "a block is not closed"),
        (lambda text: text.replace('"uplink"', '"uplink'), None),
    ],
    ids=["open-comment", "stray-brace", "open-block", "open-quote"],
)
@pytest.mark.parametrize("which", ["boot", "running"])
def test_a_text_that_is_not_well_formed_leaves_the_saved_config_unknown(fault, why, which, caplog):
    # Read on, and what follows the fault in the boot file would look added and not saved.
    boot = fault(BOOT) if which == "boot" else BOOT
    running = fault(RUNNING.replace("description uplink", 'description "uplink"')) if which == "running" else RUNNING

    assert saved_config.saved_from_texts(boot, running, LIVE) is None
    assert "not well formed" in caplog.text
    assert why is None or why in caplog.text
    assert "s3cret" not in caplog.text


@pytest.mark.parametrize(
    "masked_as,agrees",
    [("****************", True), ("*", True), ("ab*cd", False), ("", False)],
)
def test_only_asterisks_and_nothing_else_are_a_masked_secret(masked_as, agrees):
    running = RUNNING.replace("key ****************", f'key "{masked_as}"')

    assert (saved_config.saved_from_texts(BOOT, running, LIVE) is not None) is agrees


def test_a_multi_value_is_masked_only_when_every_value_is():
    boot = BOOT.replace('key "s3cret"', 'key "one"\n                    key "two"')
    half = RUNNING.replace("key ****************", "key ****\n                    key two-in-clear")
    now = live()
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = ["one", "two"]

    assert saved_config.saved_from_texts(boot, half, now) is None


def test_a_secret_masked_in_the_text_agrees_with_any_value_in_the_json():
    now = live()
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "rotated"

    assert saved_config.saved_from_texts(BOOT, RUNNING, now) is not None


def test_a_value_with_a_comment_marker_in_it_is_read_whole():
    boot = BOOT.replace('"uplink"', '"uplink // to ISP /* west */"')
    running = RUNNING.replace("description uplink", 'description "new // text"')
    now = live()
    now["interfaces"]["ethernet"]["eth0"]["description"] = "new // text"

    saved = tree_of(boot, running, now)

    assert saved["interfaces"]["ethernet"]["eth0"]["description"] == "uplink // to ISP /* west */"
    # ...and two values that differ only after the marker are a change.
    same_start = running.replace("new // text", "uplink // to ISP /* east */")
    now["interfaces"]["ethernet"]["eth0"]["description"] = "uplink // to ISP /* east */"
    assert deep_diff(now, tree_of(boot, same_start, now))[2] == {
        "interfaces.ethernet.eth0.description": {
            "old": "uplink // to ISP /* west */", "new": "uplink // to ISP /* east */",
        },
    }


# ---------------------------------------------------------------------------
# What only the boot file gave
# ---------------------------------------------------------------------------


def test_nothing_is_boot_only_when_nothing_is_unsaved():
    assert boot_only_of(BOOT, RUNNING, LIVE) == frozenset()


def test_a_changed_value_that_is_not_a_secret_is_not_boot_only():
    running = RUNNING.replace("host-name lab", "host-name edited")
    now = live()
    now["system"]["host-name"] = "edited"

    assert boot_only_of(BOOT, running, now) == frozenset()


def test_a_changed_secret_is_boot_only():
    now = live()
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "rotated"

    assert boot_only_of(BOOT, RUNNING, now) == {("service", "https", "api", "keys", "id", "vym", "key")}


def test_a_deleted_node_is_boot_only_as_a_whole():
    running = RUNNING[:RUNNING.index("service {")] + RUNNING[RUNNING.index("system {"):]
    now = live()
    del now["service"]

    saved = saved_config.saved_from_texts(BOOT, running, now)

    assert saved.boot_only == {("service",)}
    assert saved.tree["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] == "s3cret"  # kept for Discard


def test_a_node_that_is_a_leaf_now_is_boot_only():
    running = RUNNING.replace("    ssh {\n    }\n", "    ssh disabled\n")
    boot = BOOT.replace("    ssh {\n    }\n", "    ssh {\n        port \"2222\"\n    }\n")
    now = live()
    now["service"]["ssh"] = "disabled"

    saved = saved_config.saved_from_texts(boot, running, now)

    assert saved.boot_only == {("service", "ssh")}
    assert saved.tree["service"]["ssh"] == {"port": "2222"}


def test_a_leaf_that_is_a_node_now_is_saved_as_the_leaf():
    running = RUNNING.replace("    host-name lab\n", "    host-name {\n        x y\n    }\n")
    now = live()
    now["system"]["host-name"] = {"x": "y"}

    saved = saved_config.saved_from_texts(BOOT, running, now)

    assert saved.tree["system"]["host-name"] == "lab"
    # No running text beside it to say whether it is a secret.
    assert saved.boot_only == {("system", "host-name")}


def test_the_saved_tree_shares_nothing_with_the_running_config():
    now = live()

    saved = tree_of(BOOT, RUNNING, now)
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


@pytest.mark.parametrize(
    "tail",
    [
        # the footer's text, but not at the start of a line
        "\n// Warning: Do not remove the following line.\n   // vyos-config-version: \"x\"\n",
        "\n/* see // vyos-config-version */\n",
    ],
)
def test_the_footer_must_start_a_line_after_the_last_node(tail):
    router = Router(LIVE, files={name: HEADER_ROLLING + BOOT + tail for name in saved_config.BOOT_FILE_NAMES})

    assert saved_config.boot_config_text(router) is None


def test_the_footer_before_the_last_node_does_not_make_the_file_whole():
    cut_short = FOOTER.lstrip("\n") + BOOT  # the footer line is there, but nodes follow it
    router = Router(LIVE, files={name: HEADER_ROLLING + cut_short for name in saved_config.BOOT_FILE_NAMES})

    assert saved_config.boot_config_text(router) is None


def test_the_footer_between_nodes_does_not_make_the_file_whole():
    first, rest = BOOT.split("service {", 1)
    cut_short = first + FOOTER.lstrip("\n") + "service {" + rest
    router = Router(LIVE, files={name: HEADER_ROLLING + cut_short for name in saved_config.BOOT_FILE_NAMES})

    assert saved_config.boot_config_text(router) is None


def test_a_reply_with_the_marker_and_the_footer_but_no_nodes_is_not_a_boot_file():
    router = Router(LIVE, files={name: HEADER_ROLLING + FOOTER for name in saved_config.BOOT_FILE_NAMES})

    assert saved_config.boot_config_text(router) is None
    assert saved_config.read_saved_config(router, LIVE) is None


@pytest.mark.parametrize("running", [reply("", status=500), reply("x", error="refused"), reply(None)])
def test_without_the_running_text_the_saved_config_is_unknown(running):
    assert saved_config.read_saved_config(Router(LIVE, running=running), LIVE) is None


def test_a_router_that_cannot_be_reached_leaves_the_saved_config_unknown(caplog):
    router = Router(LIVE)

    def unreachable(path=None):
        raise ConnectionError("no route")

    router.device.show = unreachable

    assert saved_config.read_saved_config(router, LIVE) is None
    assert "Could not read the saved config of a router (ConnectionError)" in caplog.text
    assert "no route" not in caplog.text  # an error's text could quote the file


# ---------------------------------------------------------------------------
# #1714: the first baseline of a router is its saved config
# ---------------------------------------------------------------------------


async def _allowed(*_args, **_kwargs):
    return None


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


def test_seeding_stores_copies_so_a_later_change_to_the_read_config_does_not_reach_the_snapshots():
    router, now = unsaved_router()

    running, baseline = saved_config.seed_baseline(router, ROW)
    running["system"]["host-name"] = "changed after"  # the service's cached config object
    baseline["system"]["host-name"] = "changed after"

    assert config_state.get_managed_config(ROW)["system"]["host-name"] == "edited"
    assert config_state.get_saved_config(ROW)["system"]["host-name"] == "lab"


def stale_then_fresh(router):
    """The caller's own read is from before a commit; seeding reads again under the lock."""
    fresh = router.live_config
    stale = live()
    stale["system"]["host-name"] = "stale"
    stale["service"]["lldp"] = {}  # gone again by the time seeding reads
    reads = iter([stale])
    router.get_full_config = lambda refresh=False: next(reads, fresh)
    return router


def test_the_banner_stream_diffs_the_config_that_seeding_read_not_its_own_earlier_read():
    router, _now = unsaved_router()

    diff = asyncio.run(events._config_diff_for(ROW, stale_then_fresh(router)))

    assert by_path(diff["modified"]) == {"system host-name": {"old": "lab", "new": "edited"}}


def test_the_diff_endpoint_diffs_the_config_that_seeding_read_not_its_own_earlier_read(monkeypatch):
    router, _now = unsaved_router()
    monkeypatch.setattr(config_router, "require_read_permission", _allowed)
    monkeypatch.setattr(config_router, "get_live_vyos_service", lambda _request: stale_then_fresh(router))

    response = asyncio.run(config_router.get_config_diff(SimpleNamespace(state=SimpleNamespace(instance={"id": ROW}))))

    assert by_path(response.modified) == {"system host-name": {"old": "lab", "new": "edited"}}


def test_the_banner_stream_shows_the_unsaved_change_after_a_restart():
    router, _now = unsaved_router()

    diff = asyncio.run(events._config_diff_for(ROW, router))

    assert diff["has_changes"] is True
    assert by_path(diff["modified"]) == {"system host-name": {"old": "lab", "new": "edited"}}
    assert diff["summary"] == {"added": 0, "removed": 0, "modified": 1}


def test_the_banner_stream_shows_nothing_after_a_restart_when_everything_is_saved():
    diff = asyncio.run(events._config_diff_for(ROW, Router(live())))

    assert diff == events._no_config_changes()


def test_the_diff_endpoint_shows_the_unsaved_change_after_a_restart(monkeypatch):
    router, _now = unsaved_router()
    monkeypatch.setattr(config_router, "require_read_permission", _allowed)
    monkeypatch.setattr(config_router, "get_live_vyos_service", lambda _request: router)
    request = SimpleNamespace(state=SimpleNamespace(instance={"id": ROW}))

    response = asyncio.run(config_router.get_config_diff(request))

    assert response.has_changes is True
    assert by_path(response.modified) == {"system host-name": {"old": "lab", "new": "edited"}}
    assert response.summary == {"added": 0, "removed": 0, "modified": 1}


@pytest.mark.parametrize("banner_first", [True, False])
def test_discard_after_a_restart_reverts_the_unsaved_change(banner_first):
    router, _now = unsaved_router()
    if banner_first:
        asyncio.run(events._config_diff_for(ROW, router))  # the banner seeds the baseline
    committed = []

    def commit(operations, history=None):
        committed.extend(operations)
        router.live_config = live()
        return SimpleNamespace(status=200, error="")

    router.commit_operations = commit

    response = config_router._discard_unsaved(router, ROW)

    assert response.status == 200
    assert committed == [
        {"op": "delete", "path": ["system", "host-name", "edited"]},
        {"op": "set", "path": ["system", "host-name", "lab"]},
    ]


def test_discard_diffs_the_config_that_seeding_read_not_its_own_earlier_read():
    router, _now = unsaved_router()
    stale_then_fresh(router)
    committed = []
    router.commit_operations = lambda operations, history=None: committed.extend(operations) or SimpleNamespace(status=200, error="")

    config_router._discard_unsaved(router, ROW)

    assert committed == [
        {"op": "delete", "path": ["system", "host-name", "edited"]},
        {"op": "set", "path": ["system", "host-name", "lab"]},
    ]


def test_a_value_added_by_hand_beside_one_the_boot_file_gave_as_a_string_is_absorbed():
    """A multi leaf that was gone at the seeding is a string in the baseline, and a list of one once it is back."""
    now = live()
    del now["system"]["name-server"]
    router = Router(now, running=RUNNING.replace("    name-server 192.0.2.53\n", ""))
    asyncio.run(events._config_diff_for(ROW, router))
    assert config_state.get_saved_config(ROW)["system"]["name-server"] == "192.0.2.53"

    router.live_config = live()  # set back by VyManager
    config_state.set_managed_config(ROW, router.live_config)
    assert asyncio.run(events._config_diff_for(ROW, router)) == events._no_config_changes()

    router.live_config = live()
    router.live_config["system"]["name-server"].append("192.0.2.54")  # by hand

    assert asyncio.run(events._config_diff_for(ROW, router)) == events._no_config_changes()
    assert config_router._discard_unsaved(router, ROW) is None


def test_a_second_request_after_a_restart_does_not_read_the_router_again():
    router, now = unsaved_router()
    mark = device_keys.read_mark(ROW)  # taken before ``now`` was read; no write since
    saved_config.seed_baseline(router, ROW, now, mark)
    router.shown.clear()
    router.get_full_config = lambda refresh=False: pytest.fail("the baseline is there: no read under the lock")

    running, baseline = saved_config.seed_baseline(router, ROW, now, mark)
    shown_running, shown = saved_config.seed_shown_baseline(router, ROW, now, mark)

    assert running is now and shown_running is now
    assert baseline == LIVE and shown == LIVE
    assert router.shown == []


def test_the_shown_baseline_is_made_while_the_routers_write_lock_is_still_held(monkeypatch):
    # Released in between, a save or discard could replace the baseline before it is masked.
    router, now = rotated_key_router()
    lock = device_keys.write_lock(ROW)
    made = config_state.shown_baseline
    held = []

    def watched(instance_id, current, **read):
        held.append(lock._is_owned())
        return made(instance_id, current, **read)

    monkeypatch.setattr(config_state, "shown_baseline", watched)

    _running, shown = saved_config.seed_shown_baseline(router, ROW, now, device_keys.read_mark(ROW))

    assert held == [True]
    assert shown["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] == config_state.BOOT_ONLY_MASK


def test_a_row_that_stops_naming_the_router_while_seeding_is_shown_no_changes_and_no_saved_secret(monkeypatch):
    # Its key was refused right after the seeding: the row has no baseline any more.
    router, now = rotated_key_router()
    seed = config_state.set_baseline

    def seed_then_refused(instance_id, *args):
        seed(instance_id, *args)
        device_keys.rejected(instance_id)

    monkeypatch.setattr(config_state, "set_baseline", seed_then_refused)

    diff = asyncio.run(events._config_diff_for(ROW, router))

    assert diff == events._no_config_changes()
    assert "s3cret" not in json.dumps(diff)


def test_a_boot_only_value_that_is_gone_from_the_baseline_is_not_put_back_as_a_mask():
    router, now = rotated_key_router()
    asyncio.run(events._config_diff_for(ROW, router))
    # VyManager commits the saved value back...
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "s3cret"
    config_state.set_managed_config(ROW, now)
    assert asyncio.run(events._config_diff_for(ROW, router)) == events._no_config_changes()
    # ...then the key is deleted from the CLI, which the baseline absorbs.
    del now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"]

    assert asyncio.run(events._config_diff_for(ROW, router)) == events._no_config_changes()
    assert "key" not in config_state.get_saved_config(ROW)["service"]["https"]["api"]["keys"]["id"]["vym"]


def test_discard_with_nothing_looked_at_yet_and_nothing_unsaved_discards_nothing():
    router = Router(live())
    router.commit_operations = lambda operations, history=None: pytest.fail("nothing to discard")

    assert config_router._discard_unsaved(router, ROW) is None


# ---------------------------------------------------------------------------
# What only the boot file gave is not shown to clients
# ---------------------------------------------------------------------------

KEY = "service https api keys id vym key"


def rotated_key_router():
    """The API key was changed from the CLI and never saved; the backend has just started."""
    now = live()
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "rotated"
    return Router(now), now


def test_a_changed_secret_shows_as_changed_without_the_saved_value():
    router, _now = rotated_key_router()

    diff = asyncio.run(events._config_diff_for(ROW, router))

    assert by_path(diff["modified"]) == {KEY: {"old": MASK, "new": MASK}}
    assert "s3cret" not in json.dumps(diff)
    assert asyncio.run(events._config_diff_for(ROW, router)) == diff  # and on the next poll


def test_the_diff_endpoint_does_not_send_the_saved_secret_either(monkeypatch):
    router, _now = rotated_key_router()
    monkeypatch.setattr(config_router, "require_read_permission", _allowed)
    monkeypatch.setattr(config_router, "get_live_vyos_service", lambda _request: router)

    response = asyncio.run(config_router.get_config_diff(SimpleNamespace(state=SimpleNamespace(instance={"id": ROW}))))

    assert by_path(response.modified) == {KEY: {"old": MASK, "new": MASK}}
    assert "s3cret" not in response.model_dump_json()
    # ...nor on the next request, which finds the baseline already there.
    again = asyncio.run(config_router.get_config_diff(SimpleNamespace(state=SimpleNamespace(instance={"id": ROW}))))
    assert again.modified == response.modified


def test_a_deleted_node_shows_as_removed_with_every_value_masked():
    now = live()
    del now["service"]
    router = Router(now, running=RUNNING[:RUNNING.index("service {")] + RUNNING[RUNNING.index("system {"):])

    diff = asyncio.run(events._config_diff_for(ROW, router))
    again = asyncio.run(events._config_diff_for(ROW, router))  # the next poll, from the stored baseline

    assert by_path(diff["removed"]) == {"service": {"https": {"api": {"keys": {"id": {"vym": {"key": MASK}}}}}, "ssh": {}}}
    assert again == diff
    assert "s3cret" not in json.dumps(diff)


PASSWORD = ["system", "login", "user", "vyos", "authentication", "encrypted-password"]


def changed_password_router():
    """A user's password was changed and never saved (and the API key too, with ``rotated_key``)."""
    login = "    login {\n        user vyos {\n            authentication {\n                encrypted-password %s\n            }\n        }\n    }\n}"
    now = live()
    now["system"]["login"] = {"user": {"vyos": {"authentication": {"encrypted-password": "$6$new"}}}}
    boot = BOOT[:-1] + login % '"$6$saved"'
    return Router(now, boot=boot, running=RUNNING[:-1] + login % "****************"), now


def test_discard_still_restores_the_saved_secret():
    router, _now = changed_password_router()
    diff = asyncio.run(events._config_diff_for(ROW, router))
    committed = []
    router.commit_operations = lambda operations, history=None: committed.extend(operations) or SimpleNamespace(status=200, error="")

    config_router._discard_unsaved(router, ROW)

    assert by_path(diff["modified"]) == {" ".join(PASSWORD): {"old": MASK, "new": MASK}}
    assert committed == [{"op": "delete", "path": PASSWORD + ["$6$new"]}, {"op": "set", "path": PASSWORD + ["$6$saved"]}]


def test_discard_after_a_restart_leaves_the_changed_api_key_and_keeps_it_in_the_banner_masked():
    # Reverting the key VyManager got in with would lock it out (#1739).
    router, now = changed_password_router()
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "rotated"
    before = asyncio.run(events._config_diff_for(ROW, router))
    committed = []

    def commit(operations, history=None):
        committed.extend(operations)
        now["system"]["login"]["user"]["vyos"]["authentication"]["encrypted-password"] = "$6$saved"
        return SimpleNamespace(status=200, error="")

    router.commit_operations = commit

    config_router._discard_unsaved(router, ROW)
    after = asyncio.run(events._config_diff_for(ROW, router))

    assert set(by_path(before["modified"])) == {KEY, " ".join(PASSWORD)}
    assert committed == [{"op": "delete", "path": PASSWORD + ["$6$new"]}, {"op": "set", "path": PASSWORD + ["$6$saved"]}]
    assert by_path(after["modified"]) == {KEY: {"old": MASK, "new": MASK}}
    assert after["added"] == [] and after["removed"] == []
    assert "s3cret" not in json.dumps(after) and "$6$saved" not in json.dumps(after)
    assert config_router._discard_unsaved(router, ROW) is None  # nothing left that Discard reverts


def test_a_secret_set_back_to_the_saved_value_is_not_shown_as_a_change():
    router, now = rotated_key_router()
    asyncio.run(events._config_diff_for(ROW, router))
    now["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] = "s3cret"
    config_state.set_managed_config(ROW, now)  # VyManager's own commit

    assert asyncio.run(events._config_diff_for(ROW, router)) == events._no_config_changes()


def test_a_masked_multi_value_keeps_its_length_and_nothing_else():
    config_state.set_baseline(ROW, {"a": {"k": ["one", "two"]}}, {"a": {"k": ["three"]}}, [("a", "k")])

    assert config_state.shown_baseline(ROW, {"a": {"k": ["three"]}}) == {"a": {"k": [config_state.BOOT_ONLY_MASK] * 2}}


def test_the_shown_baseline_is_the_baseline_when_nothing_is_boot_only():
    config_state.set_baseline(ROW, {"a": 1}, {"a": 2})

    assert config_state.shown_baseline(ROW, {"a": 2}) == {"a": 1}
    assert config_state.shown_baseline("never-seen", {"a": 2}) is None


def test_the_shown_baseline_absorbs_an_outside_change_like_the_real_one():
    config_state.set_saved_config(ROW, {"a": 1, "b": 1})

    assert config_state.shown_baseline(ROW, {"a": 1, "b": 2}) == {"a": 1, "b": 2}
    assert config_state.get_saved_config(ROW) == {"a": 1, "b": 2}


def test_masking_does_not_change_the_baseline_discard_uses():
    router, now = rotated_key_router()
    asyncio.run(events._config_diff_for(ROW, router))

    config_state.shown_baseline(ROW, now)

    assert config_state.get_saved_config(ROW) == LIVE
    assert config_state.reconcile_baseline(ROW, now) == LIVE


def test_the_baseline_and_what_is_boot_only_in_it_are_read_in_one_step(monkeypatch):
    # A save landing between the two reads would leave the old baseline unmasked.
    router, now = rotated_key_router()
    asyncio.run(events._config_diff_for(ROW, router))
    reconcile = config_state._reconcile
    held = []

    def watched(key, current, version):
        held.append(config_state._lock._is_owned())
        return reconcile(key, current, version)

    monkeypatch.setattr(config_state, "_reconcile", watched)

    shown = config_state.shown_baseline(ROW, now)

    assert held == [True]
    assert shown["service"]["https"]["api"]["keys"]["id"]["vym"]["key"] == config_state.BOOT_ONLY_MASK


def test_the_baseline_and_its_mask_are_those_of_one_router_even_if_the_row_changes_router_meanwhile(monkeypatch):
    # Another thread verifies the row on a second router between two lookups:
    # with two lookups, that router's baseline would be paired with no mask.
    config_state.set_baseline(ROW, {"k": "s3cret"}, {"k": "rotated"}, [("k",)])
    other = "inst-other"
    device_keys.note(other, "r-other.lab", 443, "org-1")
    answers = iter([other])
    looked_up = []

    def key_for(instance_id):
        looked_up.append(config_state._lock._is_owned())
        return device_keys.key_for(next(answers, instance_id))

    monkeypatch.setattr(config_state, "key_for", key_for)

    shown = config_state.shown_baseline(ROW, {"k": "rotated"})

    assert looked_up == [True]  # once, under the lock
    assert shown is None  # the other router has no baseline; never ROW's, unmasked


def deleted_then(readd):
    """`interfaces ethernet` and `system name-server` were deleted and not saved; then ``readd`` runs."""
    now = live()
    del now["interfaces"]["ethernet"]
    del now["system"]["name-server"]
    text = RUNNING.replace(RUNNING[RUNNING.index("    ethernet eth0 {"):RUNNING.index("    loopback lo {")], "")
    router = Router(now, running=text.replace("    name-server 192.0.2.53\n", ""))
    first = asyncio.run(events._config_diff_for(ROW, router))
    readd(now)
    config_state.set_managed_config(ROW, now)  # VyManager's own commit
    return first, asyncio.run(events._config_diff_for(ROW, router)), router


def test_a_deleted_value_put_back_as_it_was_is_no_change_and_shows_none():
    def readd(now):
        now["interfaces"]["ethernet"] = {"eth0": {"address": ["192.0.2.1/24"], "description": "uplink"}}
        now["system"]["name-server"] = ["192.0.2.53"]

    first, after, router = deleted_then(readd)

    mask = config_state.BOOT_ONLY_MASK
    assert by_path(first["removed"]) == {
        "interfaces ethernet": {"eth0": {"address": mask, "description": mask}}, "system name-server": mask,
    }
    assert after == events._no_config_changes()
    assert config_router._discard_unsaved(router, ROW) is None


def test_a_deleted_node_put_back_in_part_masks_only_what_is_still_different():
    def readd(now):
        now["interfaces"]["ethernet"] = {"eth0": {"description": "uplink"}}
        now["system"]["name-server"] = ["198.51.100.53"]

    _first, after, _router = deleted_then(readd)

    mask = config_state.BOOT_ONLY_MASK
    assert by_path(after["removed"]) == {"interfaces ethernet eth0 address": mask}
    assert by_path(after["modified"]) == {"system name-server": {"old": mask, "new": ["198.51.100.53"]}}
    assert after["added"] == []


@pytest.mark.parametrize("forget", ["save", "clear"])
def test_a_new_baseline_forgets_what_was_boot_only(forget):
    router, now = rotated_key_router()
    asyncio.run(events._config_diff_for(ROW, router))

    if forget == "save":
        config_state.set_saved_config(ROW, now)
    else:
        config_state.clear_saved_config(ROW)

    assert config_state._boot_only_paths == {}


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


@pytest.mark.parametrize("unsaved", [False, True])
def test_with_no_baseline_yet_arming_is_judged_against_the_saved_config(unsaved):
    # Right after a restart nothing has seeded a baseline; the router is asked all the same.
    router = unsaved_router()[0] if unsaved else Router(live())

    assert config_state.get_saved_config(ROW) is None
    assert arming_service(router)._before_arming(ROW)[1] is unsaved
    assert ("configuration",) in router.shown


def test_the_fallback_is_the_baseline_after_it_absorbed_an_outside_change():
    # No boot file to read: as before, an outside change the baseline absorbs is not unsaved.
    now = live()
    now["system"]["host-name"] = "changed-on-the-cli"
    router = Router(now, files={})
    config_state.set_saved_config(ROW, live())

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
