"""The installers: install-vyos.sh (download/read/vbash, dest NAT, appliance env, login user) and install.sh."""

import re
import subprocess
from pathlib import Path

import pytest

import appliance_access
import appliance_mode
import router_access

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "install-vyos.sh"
LINUX_SCRIPT = ROOT / "install.sh"


def constant(name: str) -> str:
    """A constant of install-vyos.sh, with the constants it is built from filled in."""
    text = SCRIPT.read_text()
    found = re.search(rf'^{name}="?([^"\n]*)"?$', text, re.M)
    assert found is not None, name
    return re.sub(r"\$\{(\w+)\}", lambda part: constant(part.group(1)), found.group(1))


def set_commands() -> list:
    return [line.strip() for line in SCRIPT.read_text().splitlines() if line.strip().startswith("add_set ")]


def test_install_vyos_is_vbash_and_documents_download_read_run():
    text = SCRIPT.read_text()
    assert text.startswith("#!/bin/vbash")
    assert "less install-vyos.sh" in text
    assert "vbash install-vyos.sh" in text
    assert "curl -fsSL" in text
    assert "Do not pipe curl into vbash" in text
    assert "| vbash" not in text.split("Do not pipe curl into vbash", 1)[1][:400]


def test_install_vyos_does_not_write_firewall_source_nat_or_zone():
    text = SCRIPT.read_text()
    for needle in (
        "set firewall",
        "set nat source",
        "set zone-policy",
        "set zone policy",
        "set service https listen-address 0.0.0.0",
        "set service ssh listen-address",
        "set service ssh port",
        "disable service ssh",
        "delete service ssh",
    ):
        assert needle not in text, needle
    assert "nat destination rule" in text
    assert "port ui listen-address" not in text
    assert "port api listen-address" not in text


def test_install_vyos_appliance_shape():
    text = SCRIPT.read_text()
    assert "/config/containers/vymanager-postgres" in text
    assert "VYMANAGER_MODE value appliance" in text
    assert "VYMANAGER_APPLIANCE_HOST" in text
    assert "VYMANAGER_APPLIANCE_API_KEY" in text
    assert "TRUSTED_ORIGINS" in text
    assert "SSH_ENCRYPTION_KEY" in text
    assert "Commit this list and save?" in text
    assert "discard" in text
    assert "inbound-interface name" in text
    assert "PUBLIC_WS_URL" in text
    assert "vyatta_cfg_run commit" in text
    assert 'eval "$(vyatta_configure)"' in text
    assert "set +eu" in text
    assert "build_app_url" in text
    assert "URL you will type in the browser" not in text
    docs = (ROOT / "docs-site/docs/getting-started/install-vyos.md").read_text()
    assert "less install-vyos.sh" in docs
    assert "vbash install-vyos.sh" in docs
    assert "Do not pipe" in docs
    assert "destination NAT" in docs


def test_install_vyos_self_test_exercises_url_quoting_and_version_gates():
    proc = subprocess.run(
        ["bash", str(SCRIPT), "--self-test"],
        check=False,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0, proc.stderr + proc.stdout
    assert "self-test ok" in proc.stdout


def test_install_vyos_adds_the_login_user_the_backend_manages_with_the_seeded_instances_key_name():
    assert constant("SSH_USER") == router_access.MANAGED_USER
    assert constant("SSH_KEY_NAME") == router_access.key_name(appliance_mode.INSTANCE_ID)
    keys = "system login user ${SSH_USER} authentication public-keys ${SSH_KEY_NAME}"
    commands = set_commands()
    assert f'add_set "{keys} type {router_access.KEY_TYPE}"' in commands
    assert f'add_set "{keys} key $(quote_val "$SSH_PUB")"' in commands
    # Nothing else of the login tree, and nothing of service ssh but turning it on, is written.
    assert [line for line in commands if "system login" in line and keys not in line] == []
    assert [line for line in commands if "service ssh" in line] == ['add_set "service ssh"']


def test_install_vyos_hands_the_private_key_over_in_a_file_only_the_backend_reads():
    text = SCRIPT.read_text()
    commands = set_commands()
    assert appliance_mode.is_stack_volume_path(constant("HANDOFF_DIR"))
    assert constant("HANDOFF_KEY") == constant("HANDOFF_DIR") + "/ssh_key"
    # The backend's uid is a login account on the router: the directory above its own is root's alone.
    assert constant("HANDOFF_DIR").startswith(constant("VOL_HANDOFF") + "/")
    assert 'sudo chown root:root "$VOL_HANDOFF"\n  sudo chmod 700 "$VOL_HANDOFF"\n' in text
    assert 'sudo chmod 700 "$HANDOFF_DIR"\n' in text
    assert 'sudo install -m 600 -o "$BACKEND_UID" -g "$BACKEND_UID" "${KEY_TMP}/ssh_key" "$HANDOFF_KEY"\n' in text
    uid = constant("BACKEND_UID")
    assert f"USER {uid}:{uid}" in (ROOT / "backend/Dockerfile").read_text()
    assert (
        f'add_set "container name vymanager-backend environment {appliance_access.KEY_FILE_ENV} '
        'value $(quote_val "${HANDOFF_MOUNT}/ssh_key")"'
    ) in commands
    assert 'add_set "container name vymanager-backend volume handoff source $(quote_val "$HANDOFF_DIR")"' in commands
    assert (
        'add_set "container name vymanager-backend volume handoff destination $(quote_val "$HANDOFF_MOUNT")"'
    ) in commands
    # The private key is in no set command, and a commit that did not go through leaves none on disk.
    assert [line for line in commands if "KEY_TMP" in line or "HANDOFF_KEY" in line] == []
    apply = text.split("apply_config() {", 1)[1].split("\n}\n", 1)[0]
    assert apply.count("drop_handoff") == apply.count("exit 1") == 2


@pytest.mark.parametrize("script", [SCRIPT, LINUX_SCRIPT], ids=["install-vyos.sh", "install.sh"])
def test_installers_self_test_and_refuse_an_option_they_do_not_know(script):
    proc = subprocess.run(["bash", str(script), "--self-test"], check=False, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr + proc.stdout
    assert "self-test ok" in proc.stdout
    proc = subprocess.run(["bash", str(script), "--default"], check=False, capture_output=True, text=True)
    assert proc.returncode == 1
    assert "Unknown option --default" in proc.stdout + proc.stderr


def test_install_vyos_still_asks_once_before_commit_with_defaults():
    text = SCRIPT.read_text()
    confirm = text.split("prompt_yn() {", 1)[1].split("\n}\n", 1)[0]
    assert "DEFAULTS" not in confirm
    assert text.count('prompt_yn "Commit this list and save?" "n"') == 1


def test_the_install_pages_lead_with_the_defaults_command():
    readme = (ROOT / "README.md").read_text()
    vyos_page = (ROOT / "docs-site/docs/getting-started/install-vyos.md").read_text()
    docker_page = (ROOT / "docs-site/docs/getting-started/install-docker.md").read_text()
    for page in (readme, vyos_page):
        assert "less install-vyos.sh\nvbash install-vyos.sh --defaults\n" in page
        assert "vbash install-vyos.sh\n" not in page
    assert "bash install.sh --defaults\n" in readme and "bash install.sh\n" not in readme
    assert "sudo bash install.sh --defaults\n" in docker_page and "bash install.sh\n" not in docker_page
    for script in (SCRIPT, LINUX_SCRIPT):
        assert "--defaults" in script.read_text().split("\nset -e", 1)[0].split("\nif [ -n", 1)[0]


def test_install_vyos_stops_at_a_set_command_the_router_refuses():
    """The set alias of a configure session answers 0 for a refused command (both labs), my_set does not."""
    apply = SCRIPT.read_text().split("apply_config() {", 1)[1].split("\n}\n", 1)[0]
    assert 'if ! eval "/opt/vyatta/sbin/my_set ${line#set }"; then' in apply
    assert 'done < "$CMDFILE"' in apply
    assert "source \"$CMDFILE\"" not in apply
