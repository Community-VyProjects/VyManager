"""install-vyos.sh run from start to end against a fake router: what it asks, lists, hands over and leaves behind.

The script takes its router paths under ``VYMANAGER_INSTALL_ROOT``; the commands it calls by name (``sudo``,
``ip``, ``curl``, ``id``, ``sg``) are stand-ins on ``PATH``. ``ssh-keygen`` and ``python3`` are the real ones.
"""

import contextlib
import json
import os
import shutil
import signal
import subprocess
import textwrap
import time
from pathlib import Path

import pytest

import router_access

SCRIPT = Path(__file__).resolve().parents[2] / "install-vyos.sh"
KEYS = "system login user vymanager authentication public-keys vymanager-appliance_instance"
HANDOFF_KEY = "config/containers/vymanager-handoff/backend/ssh_key"

pytestmark = pytest.mark.skipif(shutil.which("ssh-keygen") is None, reason="needs ssh-keygen")

CLI_API = r"""#!/usr/bin/env python3
# The active config is one "path words value" line per leaf in $FAKE/active.
import os, sys
command, path = sys.argv[1], sys.argv[2:]
lines = [line.split() for line in open(os.environ["FAKE"] + "/active").read().splitlines() if line.strip()]
under = [line[len(path):] for line in lines if line[:len(path)] == path]
if command == "existsActive":
    sys.exit(0 if under else 1)
if command in ("returnActiveValue", "returnActiveValues"):
    values = [rest[0] for rest in under if len(rest) == 1]
    print(" ".join("'%s'" % value for value in values) if command.endswith("s") else (values[0] if values else ""))
    sys.exit(0 if values else 1)
if command == "listNodes":
    print(" ".join("'%s'" % name for name in dict.fromkeys(rest[0] for rest in under if rest)))
    sys.exit(0)
sys.exit(2)
"""

# What the session holds is asked once for every line of the list, so it is answered without a Python start.
SESSION_API = r"""#!/bin/bash
case "$1" in
  sessionChanged) [ -s "$FAKE/session" ] ;;
  exists)
    shift
    path="$(printf '%s\037' "$@")"
    while IFS= read -r line; do [[ "$line" == "$path"* ]] && exit 0; done 2>/dev/null < "$FAKE/session"
    exit 1 ;;
  *) exec "$0.active" "$@" ;;
esac
"""

# As the router's own: `set` is an alias of the runner, and the runner answers 0 for a set the router
# refuses, for a commit that fails and for a save that fails (seen on both labs, or read in its source). It
# answers 1 only when the commit has nothing to do. $FAKE/session holds what is set and not committed.
SCRIPT_TEMPLATE = r"""
alias set='vyatta_cfg_run set'
vyatta_configure() { echo ":"; }
vyatta_cfg_run() {
  case "$1" in
    set)
      shift
      { printf '%s\037' "$@"; printf '\n'; } >> "$FAKE/set.log"
      if [ -f "$FAKE/refuses" ] && [[ "$*" == *"$(cat "$FAKE/refuses")"* ]]; then
        echo "  Value validation failed"
        return 0
      fi
      { printf '%s\037' "$@"; printf '\n'; } >> "$FAKE/session" ;;
    commit)
      echo commit >> "$FAKE/session.log"
      if [ -f "$FAKE/commit-waits" ]; then
        echo "$$" > "$FAKE/commit-started"
        # One child that an interrupt ends, and that holds none of the run's pipes.
        sleep 3600 > /dev/null 2>&1 < /dev/null
      fi
      if [ -f "$FAKE/nothing-to-commit" ]; then
        rm -f "$FAKE/session"
        echo "No configuration changes to commit"
        return 1
      fi
      if [ -f "$FAKE/commit-fails" ]; then
        echo "Commit failed"
        return 0
      fi
      rm -f "$FAKE/session" ;;
    save)
      echo save >> "$FAKE/session.log"
      case "$(cat "$FAKE/save-fails" 2>/dev/null)" in
        untouched) ;;
        cut-off) echo '// vyos-config-version: "ne' > "$VYMANAGER_INSTALL_ROOT/opt/vyatta/etc/config/config.boot" ;;
        *) printf '%s\n' '// vyos-config-version: "new"' '// Release version: new' > "$VYMANAGER_INSTALL_ROOT/opt/vyatta/etc/config/config.boot" ;;
      esac ;;
    *) echo "$1" >> "$FAKE/session.log" ;;
  esac
}
"""

SUDO = r"""#!/usr/bin/env python3
# Carries the command out under $FAKE instead of /, as the caller, and notes it.
import os, subprocess, sys
fake, args = os.environ["FAKE"], sys.argv[1:]
open(fake + "/sudo.log", "a").write(" ".join(args) + "\n")
moved = [fake + arg if arg.startswith("/config/") else arg for arg in args]
if args[0] == "podman":
    sys.exit(0 if args[1:3] == ["image", "inspect"] else 1)
if args[0] == "chown":
    sys.exit(0)
if args[0] == "install":
    moved = [arg for index, arg in enumerate(moved) if arg not in ("-o", "-g") and moved[index - 1] not in ("-o", "-g")]
sys.exit(subprocess.run(moved).returncode)
"""

IP = r"""#!/bin/bash
case "$*" in
  *"-6"*) ;;
  *"route show"*) echo "192.168.50.0/24 dev eth1 proto kernel scope link src 192.168.50.1" ;;
  *"addr show"*) [ -f "$FAKE/no-address" ] || echo "2: eth1    inet 192.168.50.1/24 brd 192.168.50.255 scope global eth1" ;;
esac
"""

CURL = '#!/bin/bash\n[ ! -f "$FAKE/ghcr-down" ]\n'
ID = '#!/bin/bash\ncase "$*" in "-u") echo 1002 ;; "-g -n") cat "$FAKE/group" ;; *) exit 2 ;; esac\n'
# Runs the command in the group asked for, as the real one does. With ``sg-swaps`` it puts a link to
# another directory under the name of the list's directory once the command has ended.
SG = r"""#!/bin/bash
echo "$*" >> "$FAKE/sg.log"
[ -f "$FAKE/sg-fails" ] && exit 1
[ -f "$FAKE/sg-waits" ] && sleep 3600 > /dev/null 2>&1 < /dev/null
echo "$1" > "$FAKE/group"
[ -f "$FAKE/sg-swaps" ] || exec bash -c "$3"
bash -c "$3"
rc=$?
ln -s "$FAKE/planted" "$VYMANAGER_INSTALL_CMDS"
exit "$rc"
"""


class Router:
    """A fake router tree, the stand-in commands, and what a run of the installer left in them."""

    def __init__(self, base: Path):
        self.fake = base / "fake"
        self.root = base / "root"
        self.bin = base / "bin"
        for path in (self.fake, self.bin, self.root / "bin", self.root / "usr/share/vyos",
                     self.root / "opt/vyatta/etc/functions", self.root / "tmp", self.root / "opt/vyatta/etc/config"):
            path.mkdir(parents=True)
        self._program(self.root / "bin/cli-shell-api", SESSION_API)
        self._program(self.root / "bin/cli-shell-api.active", CLI_API)
        (self.root / "bin/vbash").symlink_to(shutil.which("bash") or "/bin/bash")
        (self.root / "usr/share/vyos/version.json").write_text(json.dumps({"version": "1.5-rolling-202612220020"}))
        (self.root / "opt/vyatta/etc/config/config.boot").write_text('// vyos-config-version: "old"\n// Release version: old\n')
        (self.root / "opt/vyatta/etc/functions/script-template").write_text(SCRIPT_TEMPLATE)
        for name, text in (("sudo", SUDO), ("ip", IP), ("curl", CURL), ("id", ID), ("sg", SG)):
            self._program(self.bin / name, text)
        # A router as the labs are: SSH, the API with GraphQL and REST, an API key of another name.
        self.active = [
            "service ssh port 22", "service https api graphql authentication type key", "service https api rest",
            "service https api keys id lab key labkey",
        ]
        self.group = "users"
        self.started: list = []

    @staticmethod
    def _program(path: Path, text: str) -> None:
        path.write_text(textwrap.dedent(text))
        path.chmod(0o755)

    def flag(self, name: str, text: str = "") -> None:
        (self.fake / name).write_text(text)

    def env(self) -> dict:
        (self.fake / "active").write_text("\n".join(self.active) + "\n")
        (self.fake / "group").write_text(self.group + "\n")
        env = {name: value for name, value in os.environ.items() if not name.startswith(("VYMANAGER_", "SSH_"))}
        env.update(PATH=f"{self.bin}:{env['PATH']}", FAKE=str(self.fake), VYMANAGER_INSTALL_ROOT=str(self.root))
        return env

    def run(self, *options: str, answers: str = "y\n", extra_env=None, cwd=None) -> subprocess.CompletedProcess:
        env = self.env()
        env.update(extra_env or {})
        return subprocess.run(
            ["bash", str(SCRIPT), *options], input=answers, capture_output=True, text=True, env=env, timeout=60, cwd=cwd,
        )

    def log(self, name: str) -> list:
        path = self.fake / name
        return path.read_text().splitlines() if path.exists() else []

    @property
    def sets(self) -> list:
        """The words of each set the router was given."""
        return [line.split("\x1f")[:-1] for line in self.log("set.log")]

    @property
    def handed_key(self) -> Path:
        return self.fake / HANDOFF_KEY

    @property
    def left_in_tmp(self) -> set:
        """This router's own temporary directory, so another run on the host is not counted."""
        return {path.name for path in (self.root / "tmp").iterdir()}


@pytest.fixture
def router(tmp_path):
    made = Router(tmp_path)
    yield made
    # A test that stopped halfway must not leave a waiting run behind.
    for run in made.started:
        end_the_group(run)
        run.communicate()


def asked(proc) -> list:
    """The questions the run put to the user."""
    return [part.split(":")[0].split(" (")[0].split(" [")[0] for part in proc.stdout.split("  ? ")[1:]]


def listed(proc) -> list:
    """The set commands the run showed before its question."""
    block = proc.stdout.split("Proposed set commands", 1)[1].split("  ? Commit this list and save?", 1)[0]
    return [line.strip() for line in block.splitlines() if line.strip().startswith("set ")]


def public_body(private_key: Path) -> str:
    made = subprocess.run(["ssh-keygen", "-y", "-f", str(private_key)], capture_output=True, text=True, check=True)
    return made.stdout.split()[1]


CONFIRM = "Commit this list and save?"
EVERY_QUESTION = [
    "VyOS family", "IP for the web UI", "Web UI port", "Inbound interface for dest NAT",
    "Dest NAT rule number for the web UI", "Dest NAT rule number for the API websocket", CONFIRM,
]


# ---------------------------------------------------------------------------
# What is asked
# ---------------------------------------------------------------------------


def test_with_defaults_only_the_confirmation_is_asked(router):
    proc = router.run("--defaults", answers="n\n")

    assert proc.returncode == 0, proc.stderr
    assert asked(proc) == [CONFIRM]
    assert "  > IP for the web UI (bound on this address only): 192.168.50.1\n" in proc.stdout
    assert "  > Web UI port: 3000\n" in proc.stdout
    assert "  > Inbound interface for dest NAT: eth1\n" in proc.stdout


def test_without_the_option_every_value_is_asked_and_an_answer_replaces_the_default(router):
    proc = router.run(answers="\n\n3100\n\n9100\n9101\nn\n")

    assert proc.returncode == 0, proc.stderr
    assert asked(proc) == EVERY_QUESTION
    shown = listed(proc)
    assert "set nat destination rule 9100 destination port 3100" in shown
    assert "set nat destination rule 9101 destination port 8000" in shown


def test_the_confirmation_is_asked_with_defaults_too_and_no_is_the_default_answer(router):
    for answers in ("n\n", "\n", ""):
        proc = router.run("--defaults", answers=answers)
        assert proc.returncode == 0 and "Aborted. No configure session was opened." in proc.stdout
    assert router.sets == [] and router.log("session.log") == []


@pytest.mark.parametrize("flag, change, question", [
    ("no-address", None, "IP for the web UI"),
    ("ghcr-down", None, "VRF to pull images"),
    (None, "service https port 3000", "Web UI port"),
])
def test_a_value_that_cannot_be_detected_is_still_asked_with_defaults_and_only_that_one(router, flag, change, question):
    if flag:
        router.flag(flag)
    if change:
        router.active.append(change)
    answer = {"IP for the web UI": "192.168.50.9\neth1", "VRF to pull images": "mgmt", "Web UI port": "3100"}[question]
    proc = router.run("--defaults", answers=f"{answer}\nn\n")

    assert proc.returncode == 0, proc.stderr
    expected = [question, "Inbound interface for dest NAT", CONFIRM] if flag == "no-address" else [question, CONFIRM]
    assert asked(proc) == expected


def test_a_required_value_with_no_answer_stops_the_run_instead_of_asking_for_ever(router):
    router.flag("ghcr-down")
    proc = router.run("--defaults", answers="")

    assert proc.returncode == 1 and "No answer for: VRF to pull images" in proc.stderr
    assert router.left_in_tmp == set()


@pytest.mark.parametrize("vrf", ["a;b", "a b", "a'b", "$(id)"])
def test_a_vrf_name_that_is_not_one_is_refused(router, vrf):
    router.flag("ghcr-down")
    proc = router.run("--defaults", answers=f"{vrf}\ny\n")

    assert proc.returncode == 1 and "VRF name is invalid" in proc.stderr
    assert router.sets == [] and router.log("sudo.log") == [] and router.left_in_tmp == set()


def test_a_router_on_the_new_backend_is_refused_before_anything_is_asked(router):
    """The program the installer asks about the session answers for the other backend."""
    (router.root / "var/run").mkdir(parents=True)
    (router.root / "var/run/vyconf_backend").touch()
    proc = router.run("--defaults")

    assert proc.returncode == 1 and "vyconf" in proc.stderr and "Commit this list" not in proc.stdout
    assert router.sets == [] and router.log("sudo.log") == []


@pytest.mark.parametrize("stream", ["stdout", "stderr"])
def test_output_sent_to_a_file_is_refused_before_anything_is_asked(router, stream):
    """The router's daemon cannot write to it, and the commit would hang."""
    other = "stderr" if stream == "stdout" else "stdout"
    with open(router.fake / "log", "w") as log:
        proc = subprocess.run(
            ["bash", str(SCRIPT), "--defaults"], input="y\n", text=True, env=router.env(), timeout=60,
            **{stream: log, other: subprocess.PIPE},
        )

    assert proc.returncode == 1
    said = (router.fake / "log").read_text() + (proc.stdout or "") + (proc.stderr or "")
    assert "Do not send the output to a file" in said and "Commit this list" not in said
    assert router.sets == [] and router.log("sudo.log") == []


def test_an_option_that_is_not_one_is_refused_before_anything_is_asked(router):
    proc = router.run("--default")

    assert proc.returncode == 1 and "Unknown option --default" in proc.stderr and asked(proc) == []


# ---------------------------------------------------------------------------
# The login user and the key
# ---------------------------------------------------------------------------


def test_the_list_shows_the_login_user_with_its_key_and_the_handoff_before_the_question(router):
    proc = router.run("--defaults", answers="n\n")
    shown = listed(proc)

    assert f"set {KEYS} type {router_access.KEY_TYPE}" in shown
    (key_line,) = [line for line in shown if line.startswith(f"set {KEYS} key ")]
    assert key_line.split()[-1].startswith("'AAAAC3NzaC1lZDI1NTE5")
    assert "set container name vymanager-backend volume handoff source '/config/containers/vymanager-handoff/backend'" in shown
    assert "set container name vymanager-backend volume handoff destination '/handoff'" in shown
    assert "set container name vymanager-backend environment VYMANAGER_APPLIANCE_SSH_KEY_FILE value '/handoff/ssh_key'" in shown
    assert "PRIVATE KEY" not in proc.stdout + proc.stderr


def test_answering_no_writes_nothing_and_leaves_no_key_behind(router):
    proc = router.run("--defaults", answers="n\n")

    assert proc.returncode == 0
    assert router.log("sudo.log") == [] and router.sets == [] and router.log("session.log") == []
    assert not router.handed_key.exists() and router.left_in_tmp == set()


@pytest.mark.parametrize("group", ["vyattacfg", "users"])
def test_yes_hands_the_listed_key_over_and_commits_exactly_the_list(router, group):
    """In group ``users``, as the vyos user is over SSH, the commit runs in a second process started through sg."""
    router.group = group
    proc = router.run("--defaults")

    assert proc.returncode == 0, proc.stderr
    assert asked(proc) == [CONFIRM]
    shown = listed(proc)
    # Every listed line reached the router as the same words, secrets and all, in the listed order.
    sent = router.sets
    assert len(sent) == len(shown)
    for words, line in zip(sent, shown):
        redacted = line.split()[1:]
        assert len(words) <= len(redacted)
        assert words[:4] == [word.strip("'") for word in redacted[:4]]
    assert ["nat", "destination", "rule", "9000", "description", "VyManager UI"] in sent
    assert [KEYS.split() + ["type", "ssh-ed25519"]] == [words for words in sent if words[-2:-1] == ["type"]]
    (key_words,) = [words for words in sent if words[:-1] == KEYS.split() + ["key"]]
    assert router.log("session.log") == ["commit", "save"]
    assert (len(router.log("sg.log")) == 1) is (group == "users")
    # The private half of the key the router was given is the file handed to the backend, and only there.
    assert router.handed_key.stat().st_mode & 0o777 == 0o600
    assert public_body(router.handed_key) == key_words[-1]
    assert router.left_in_tmp == set()
    # The committing process says that it is done, and either way the run ends with where to go next.
    assert ("commit; save completed." in proc.stdout) is (group == "users")
    assert proc.stdout.rstrip().endswith(
        "Open http://192.168.50.1:3000 and create the first local admin.\n"
        "  > SSH remains the out-of-band path if the UI is unreachable."
    )


def test_the_key_is_handed_over_only_after_yes_into_a_directory_of_roots_own(router):
    router.run("--defaults")
    sudo = router.log("sudo.log")
    handoff = "/config/containers/vymanager-handoff"

    assert sudo[0] == "mkdir -p /config/containers/vymanager-postgres"
    start = sudo.index(f"mkdir -p {handoff}/backend")
    assert all(line.startswith("podman image inspect") for line in sudo[1:start]) and start == 4
    assert sudo[start + 1:start + 5] == [
        f"chown root:root {handoff}", f"chmod 700 {handoff}",
        f"chown 1000:1000 {handoff}/backend", f"chmod 700 {handoff}/backend",
    ]
    assert sudo[start + 5].startswith(f"install -m 600 -o 1000 -g 1000 {router.root}/tmp/vymanager-key.")
    assert sudo[start + 5].endswith(f"/ssh_key {handoff}/backend/ssh_key")
    assert len(sudo) == start + 6


def test_a_rerun_on_a_router_that_has_the_stack_adds_no_user_and_hands_no_key_over(router):
    router.active.append("container name vymanager-backend image x")
    proc = router.run("--defaults")

    assert proc.returncode == 0, proc.stderr
    assert "Not adding the vymanager login user on a re-run" in proc.stdout
    assert [words for words in router.sets if words[0] in ("system", "container")] == []
    assert router.log("sudo.log") == [] and not router.handed_key.exists() and router.left_in_tmp == set()


# ---------------------------------------------------------------------------
# A run that does not go through
# ---------------------------------------------------------------------------


def nothing_left(router) -> bool:
    return not router.handed_key.exists() and router.left_in_tmp == set()


@pytest.mark.parametrize("group", ["vyattacfg", "users"])
def test_a_commit_the_router_does_not_start_leaves_no_key_and_no_secrets_on_disk(router, group):
    """The one failure the router's runner reports itself: a commit with nothing to do."""
    router.group = group
    router.flag("nothing-to-commit")
    proc = router.run("--defaults")

    assert proc.returncode == 1 and "commit failed" in proc.stderr
    assert "completed" not in proc.stdout and "create the first local admin" not in proc.stdout
    assert router.log("session.log") == ["commit", "discard"]
    assert nothing_left(router)


@pytest.mark.parametrize("group", ["vyattacfg", "users"])
@pytest.mark.parametrize("refused", ["service ssh", "container name vymanager-backend environment DATABASE_URL"])
def test_a_set_the_router_refuses_stops_the_run_before_the_commit(router, group, refused):
    router.group = group
    router.active.remove("service ssh port 22")
    router.flag("refuses", refused)
    proc = router.run("--defaults")

    assert proc.returncode == 1 and f"The router refused: set {refused}" in proc.stderr
    # The line is named without the secret in it, and no later one is sent.
    assert "postgresql://" not in proc.stdout + proc.stderr
    assert " ".join(router.sets[-1]).startswith(refused)
    assert "completed" not in proc.stdout and "create the first local admin" not in proc.stdout
    assert router.log("session.log") == ["discard"]
    assert nothing_left(router)


@pytest.mark.parametrize("group", ["vyattacfg", "users"])
def test_a_commit_that_fails_is_not_saved_and_not_called_a_success(router, group):
    router.group = group
    router.flag("commit-fails")
    proc = router.run("--defaults")

    assert proc.returncode == 1 and "commit failed" in proc.stderr and "Nothing was saved." in proc.stderr
    assert "completed" not in proc.stdout and "create the first local admin" not in proc.stdout
    assert router.log("session.log") == ["commit", "discard"]
    assert nothing_left(router)


@pytest.mark.parametrize("group", ["vyattacfg", "users"])
@pytest.mark.parametrize(
    "how, said, not_said",
    [
        ("untouched", "A restart undoes it.", "Do not restart"),
        ("cut-off", "Do not restart the router.", "A restart undoes it"),
    ],
)
def test_a_save_that_fails_is_said_and_the_key_of_the_running_backend_stays(router, group, how, said, not_said):
    router.group = group
    router.flag("save-fails", how)
    proc = router.run("--defaults")

    assert proc.returncode == 1 and said in proc.stderr and not_said not in proc.stderr
    assert "completed" not in proc.stdout and "create the first local admin" not in proc.stdout
    assert router.log("session.log") == ["commit", "save"]
    assert router.handed_key.exists() and router.left_in_tmp == set()


def test_a_group_switch_that_fails_leaves_no_key_and_no_secrets_on_disk(router):
    """No second process starts, so the asking one is the only one left to clean up."""
    router.flag("sg-fails")
    proc = router.run("--defaults")

    assert proc.returncode == 1 and "Could not switch to group vyattacfg. Nothing was committed." in proc.stderr + proc.stdout
    assert "completed" not in proc.stdout and "create the first local admin" not in proc.stdout
    assert len(router.log("sg.log")) == 1 and router.sets == [] and router.log("session.log") == []
    assert nothing_left(router)


def command_dir(router, name: str = "vymanager-install.test") -> Path:
    """The directory the asking process hands to the committing one, with a list in it."""
    made = router.root / "tmp" / name
    made.mkdir(mode=0o700)
    (made / "cmds").write_text("set service ssh port '22'\n")
    return made


def test_the_committing_process_refuses_to_run_outside_the_configuration_group(router):
    proc = router.run("--apply", extra_env={"VYMANAGER_INSTALL_CMDS": str(command_dir(router))})

    assert proc.returncode == 1 and "not in group vyattacfg" in proc.stderr + proc.stdout
    assert router.sets == [] and router.log("session.log") == [] and router.log("sg.log") == []
    assert nothing_left(router)


def start_and_wait_for(router, waits: str, reached: str) -> subprocess.Popen:
    """A run in its own process group, as under a terminal, stopped where ``waits`` says."""
    router.flag(waits)
    run = subprocess.Popen(
        ["bash", str(SCRIPT), "--defaults"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, env=router.env(), start_new_session=True,
    )
    router.started.append(run)
    assert run.stdin is not None
    run.stdin.write("y\n")
    run.stdin.flush()
    deadline = time.monotonic() + 30
    while not (router.fake / reached).exists() and time.monotonic() < deadline:
        time.sleep(0.05)
    assert (router.fake / reached).exists()
    # The mark comes just before the wait: a signal in between is lost in the fork, and the wait outlives it.
    while not waiting_in(run.pid) and time.monotonic() < deadline:
        time.sleep(0.02)
    assert waiting_in(run.pid)
    return run


def waiting_in(group: int) -> bool:
    """Whether the stand-in's long wait runs in this process group."""
    found = subprocess.run(["ps", "-eo", "pgid=,comm="], capture_output=True, text=True, check=True).stdout
    return [str(group), "sleep"] in [line.split() for line in found.splitlines()]


def end_the_group(run: subprocess.Popen, ended_by: int = signal.SIGKILL) -> None:
    with contextlib.suppress(ProcessLookupError):
        os.killpg(run.pid, ended_by)


ENDED_BY = [signal.SIGINT, signal.SIGTERM, signal.SIGHUP]


def end_and_collect(run: subprocess.Popen, ended_by: int) -> None:
    """An interrupt or a hangup reaches every process of the run."""
    try:
        end_the_group(run, ended_by)
        run.wait(timeout=20)
        # The pipes close when the last process of the run is gone.
        run.communicate(timeout=20)
    finally:
        end_the_group(run)
        run.communicate()


@pytest.mark.parametrize("group", ["vyattacfg", "users"])
@pytest.mark.parametrize("ended_by", ENDED_BY)
def test_a_run_ended_during_the_commit_leaves_no_key_and_no_secrets_on_disk(router, group, ended_by):
    router.group = group
    run = start_and_wait_for(router, "commit-waits", "commit-started")
    assert router.handed_key.exists() and router.left_in_tmp != set()
    end_and_collect(run, ended_by)

    assert run.returncode != 0
    assert nothing_left(router)


@pytest.mark.parametrize("ended_by", ENDED_BY)
def test_a_run_ended_before_the_committing_process_starts_leaves_no_key_and_no_secrets_on_disk(router, ended_by):
    """The group switch can wait for a password; until the second process took over, the first cleans up."""
    run = start_and_wait_for(router, "sg-waits", "sg.log")
    assert router.handed_key.exists() and router.left_in_tmp != set()
    end_and_collect(run, ended_by)

    assert run.returncode != 0
    assert router.sets == [] and router.log("session.log") == []
    assert nothing_left(router)


def hand_a_key(router) -> dict:
    """As the asking process leaves things for the committing one: a key handed over, and the mark of it."""
    router.handed_key.parent.mkdir(parents=True)
    router.handed_key.write_text("handed")
    return {"VYMANAGER_INSTALL_HANDOFF": "1"}


def test_a_committing_process_that_finds_its_list_taken_commits_nothing(router):
    """The asking process cleaned up first: the list and its directory are gone, and no key stays."""
    router.group = "vyattacfg"
    gone = router.root / "tmp/vymanager-install.gone"
    proc = router.run("--apply", extra_env={"VYMANAGER_INSTALL_CMDS": str(gone), **hand_a_key(router)})

    assert proc.returncode == 1 and "missing command file" in proc.stderr + proc.stdout
    assert router.sets == [] and router.log("session.log") == []
    assert nothing_left(router)


def test_a_committing_process_that_cannot_take_the_list_under_its_own_name_commits_nothing(router):
    """The name it takes the list under is never a place to put the list into."""
    router.group = "vyattacfg"
    handed = command_dir(router)
    (handed / "cmds.run").mkdir()
    proc = router.run("--apply", extra_env={"VYMANAGER_INSTALL_CMDS": str(handed), **hand_a_key(router)})

    assert proc.returncode == 1 and "missing command file" in proc.stderr + proc.stdout
    assert router.sets == [] and router.log("session.log") == []
    # The list is still the asking process's to remove, and nothing was put under the other name.
    assert sorted(path.name for path in handed.rglob("*")) == ["cmds", "cmds.run"]
    assert not router.handed_key.exists()


def test_the_committing_process_without_a_directory_commits_nothing_and_leaves_no_key(router):
    """With a bash whose ``cd`` takes an empty name as the current directory, a list lying there is not taken either."""
    router.group = "vyattacfg"
    started_in = command_dir(router)
    proc = router.run("--apply", extra_env=hand_a_key(router), cwd=started_in)

    assert proc.returncode == 1 and "missing command file" in proc.stderr + proc.stdout
    assert router.sets == [] and router.log("session.log") == []
    assert [path.name for path in started_in.iterdir()] == ["cmds"]
    assert not router.handed_key.exists()


def planted_list(router) -> Path:
    """A list in a directory that is not the one the run made."""
    planted = router.fake / "planted"
    planted.mkdir()
    (planted / "cmds").write_text("set system host-name 'planted'\n")
    return planted


def test_the_committing_process_takes_no_list_through_a_link_under_the_directory_name(router):
    """The name was given up and taken again: what is under it now is not this run's list."""
    router.group = "vyattacfg"
    link = router.root / "tmp/vymanager-install.given-up"
    link.symlink_to(planted_list(router))
    proc = router.run("--apply", extra_env={"VYMANAGER_INSTALL_CMDS": str(link), **hand_a_key(router)})

    assert proc.returncode == 1 and "missing command file" in proc.stderr + proc.stdout
    assert router.sets == [] and router.log("session.log") == []
    assert [path.name for path in (router.fake / "planted").iterdir()] == ["cmds"]
    assert not router.handed_key.exists()


def test_a_list_put_under_the_directory_name_after_the_commit_does_not_undo_the_run(router):
    """The committing process removed the directory; a list under that name afterwards is not a failed start."""
    planted_list(router)
    router.flag("sg-swaps")
    proc = router.run("--defaults")

    assert proc.returncode == 0, proc.stderr
    assert "commit; save completed." in proc.stdout and "Could not switch" not in proc.stdout + proc.stderr
    assert router.log("session.log") == ["commit", "save"]
    assert router.handed_key.exists()
    assert [path.name for path in (router.fake / "planted").iterdir()] == ["cmds"]


def test_a_committing_process_killed_outright_leaves_no_secrets_on_disk(router):
    """It cannot clean up, so the asking process removes its copy of the list. The key stays: the commit may go through."""
    run = start_and_wait_for(router, "commit-waits", "commit-started")
    committing = int((router.fake / "commit-started").read_text())
    assert committing != run.pid
    (in_tmp,) = (router.root / "tmp").iterdir()
    assert [path.name for path in in_tmp.iterdir()] == ["cmds.run"]
    os.kill(committing, signal.SIGKILL)
    run.communicate(timeout=20)

    assert run.returncode == 128 + signal.SIGKILL
    assert router.left_in_tmp == set() and router.handed_key.exists()


def test_the_list_sits_in_a_directory_only_its_owner_can_enter(router):
    run = start_and_wait_for(router, "sg-waits", "sg.log")
    (in_tmp,) = (router.root / "tmp").iterdir()

    assert in_tmp.stat().st_mode & 0o777 == 0o700
    (the_list,) = in_tmp.iterdir()
    assert the_list.name == "cmds" and the_list.stat().st_mode & 0o777 == 0o600
    end_and_collect(run, signal.SIGTERM)
    assert nothing_left(router)


def test_the_asking_process_leaves_the_key_to_a_committing_process_that_still_runs(router):
    """Ended alone, it must not delete the key under a commit that may still go through."""
    run = start_and_wait_for(router, "commit-waits", "commit-started")
    try:
        run.send_signal(signal.SIGTERM)
        run.wait(timeout=20)
        assert run.returncode != 0
        assert router.handed_key.exists() and router.left_in_tmp != set()
        # The committing process, ended in turn, cleans up after itself.
        end_the_group(run, signal.SIGTERM)
        run.communicate(timeout=20)
    finally:
        end_the_group(run)
        run.communicate()
    assert nothing_left(router)


def test_a_pull_that_fails_after_yes_leaves_no_key_behind(router):
    (router.bin / "sudo").write_text(textwrap.dedent(SUDO).replace('["image", "inspect"]', '["image", "none"]'))
    proc = router.run("--defaults")

    assert proc.returncode != 0
    assert router.sets == [] and nothing_left(router)


def test_a_key_another_run_handed_over_is_not_this_runs_to_delete(router):
    """An earlier install's key may still wait for its backend; the variable of that run does not reach this one."""
    router.handed_key.parent.mkdir(parents=True)
    router.handed_key.write_text("earlier")
    proc = router.run("--defaults", answers="n\n", extra_env={"VYMANAGER_INSTALL_HANDOFF": "1"})

    assert proc.returncode == 0
    assert router.handed_key.read_text() == "earlier" and router.log("sudo.log") == []
