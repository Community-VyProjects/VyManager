"""The installers: install-vyos.sh (download/read/vbash, dest NAT, appliance env, login user) and install.sh."""

import re
import shutil
import subprocess
from pathlib import Path

import pytest

import appliance_access
import appliance_mode
import router_access
import router_setup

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


def test_install_vyos_adds_the_login_user_the_backend_manages_with_the_seeded_instances_key_name():
    assert constant("SSH_USER") == router_access.MANAGED_USER
    assert constant("SSH_KEY_NAME") == router_access.key_name(appliance_mode.INSTANCE_ID)
    keys = "system login user ${SSH_USER} authentication public-keys ${SSH_KEY_NAME}"
    commands = set_commands()
    assert f'add_set "{keys} type {router_access.KEY_TYPE}"' in commands
    assert f'add_set "{keys} key $(quote_val "$SSH_PUB")"' in commands
    # Nothing else of the login tree is written, and of service ssh only that it is on, for a new home
    # network on its address alone.
    assert [line for line in commands if "system login" in line and keys not in line] == []
    assert [line for line in commands if "service ssh" in line] == [
        'add_set "service ssh listen-address $(quote_val "$LAN_IP")"', 'add_set "service ssh"',
    ]


def test_install_vyos_hands_the_private_key_to_where_the_backend_looks_as_the_user_it_runs_as():
    commands = set_commands()
    # The stack's volumes are guarded from the Containers page by their path.
    assert appliance_mode.is_stack_volume_path(constant("HANDOFF_DIR"))
    assert constant("HANDOFF_KEY") == constant("HANDOFF_DIR") + "/ssh_key"
    # The backend's uid is a login account on the router: the directory above its own is root's alone.
    assert constant("HANDOFF_DIR").startswith(constant("VOL_HANDOFF") + "/")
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


def test_the_setup_wizard_knows_the_dhcp_server_the_installer_makes():
    assert constant("LAN_DHCP_NAME") == router_setup.INSTALLER_DHCP


@pytest.mark.parametrize("script", [SCRIPT, LINUX_SCRIPT], ids=["install-vyos.sh", "install.sh"])
def test_installers_self_test_and_read_their_one_option(script):
    if script == SCRIPT and shutil.which("ssh-keygen") is None:
        pytest.skip("the self-test of install-vyos.sh makes a key with ssh-keygen")
    for options, state in ((["--self-test"], "off"), (["--self-test", "--defaults"], "on"), (["--defaults", "--self-test"], "on")):
        proc = subprocess.run(["bash", str(script), *options], check=False, capture_output=True, text=True, timeout=60)
        assert proc.returncode == 0, proc.stderr + proc.stdout
        assert f"self-test ok (--defaults {state})" in proc.stdout
    proc = subprocess.run(
        ["bash", str(script), "--default"], check=False, capture_output=True, text=True, timeout=60,
    )
    assert proc.returncode == 1
    assert "Unknown option --default" in proc.stdout + proc.stderr


def test_install_sh_with_defaults_asks_for_the_url_only_when_the_host_address_is_unknown():
    """install.sh needs root and Docker, so its questions are read from its text; the self-test runs the parts."""
    text = LINUX_SCRIPT.read_text()
    main = text.split("\nbanner\n", 1)[1]
    assert (
        'prompt       APP_URL       "Application URL (e.g. https://vymanager.example.com)" '
        '"$(default_app_url "$(host_address)")"\n'
    ) in main
    assert 'prompt       FRONTEND_PORT "Frontend port" "3000"\n' in main
    assert 'prompt       BACKEND_PORT  "Backend port" "8000"\n' in main
    assert 'prompt DB_USER "PostgreSQL username" "vymanager"\n' in main
    assert 'if [[ $DEFAULTS -eq 1 ]] || prompt_yn "Generate random secrets automatically?" "y"; then\n' in main
    assert main.count("prompt ") + main.count("prompt_yn ") + main.count("prompt_secret ") == 7


def test_install_sh_refuses_a_second_run_and_keeps_its_secrets_from_other_accounts():
    main = LINUX_SCRIPT.read_text().split("\nbanner\n", 1)[1]
    refused = main.index('if [[ -e "${INSTALL_DIR}/.env" ]]; then\n  fail "VyManager is already installed')
    private = main.index('umask 077\nmkdir -p "${INSTALL_DIR}"\nchmod 700 "${INSTALL_DIR}"\n')
    # Before anything is asked or installed, and before either file is written.
    assert refused < main.index("install_docker\n") < main.index("prompt ") < private
    assert private < main.index('cat > "${INSTALL_DIR}/docker-compose.yml"') < main.index('cat > "${INSTALL_DIR}/.env"')


def test_install_sh_does_not_need_a_terminal():
    assert "  clear 2>/dev/null || true\n" in LINUX_SCRIPT.read_text()


def test_the_install_pages_lead_with_the_defaults_command():
    readme = (ROOT / "README.md").read_text()
    vyos_page = (ROOT / "docs-site/docs/getting-started/install-vyos.md").read_text()
    docker_page = (ROOT / "docs-site/docs/getting-started/install-docker.md").read_text()
    # A router with nothing set up is the one case where the questions are worth asking: which port is which.
    before, blank = vyos_page.split("## A router with nothing set up\n")
    blank, after = blank.split("\n## ", 1)
    assert blank.count("vbash install-vyos.sh\n") == 1
    vyos_page = before + after
    for page in (readme, vyos_page):
        assert "less install-vyos.sh\nvbash install-vyos.sh --defaults\n" in page
        assert "vbash install-vyos.sh\n" not in page
    for page in (readme, docker_page):
        assert "sudo bash install.sh --defaults\n" in page and "bash install.sh\n" not in page
    for script in (SCRIPT, LINUX_SCRIPT):
        assert "--defaults" in script.read_text().split("\nset -e", 1)[0].split("\nif [ -n", 1)[0]
