"""The monitoring command list carries no display text (#1194).

The screen names a command from ``commands`` in the ``monitoring`` message
catalog, so every locale has it; the backend sends the name only.
"""

import json
from pathlib import Path

import pytest

from monitoring_commands import COMMANDS, get_available_commands

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"


def test_a_command_is_sent_by_name_with_its_parameters_only():
    served = get_available_commands()
    assert [command["name"] for command in served] == list(COMMANDS)
    for command in served:
        assert set(command) == {"name", "params"}
        for param in command["params"].values():
            assert set(param) == {"required", "default"}


@pytest.mark.parametrize("locale", ["en", "zh-CN"])
def test_every_command_has_a_name_in_the_catalog(locale):
    names = json.loads((FRONTEND / "messages" / locale / "monitoring.json").read_text(encoding="utf-8"))["commands"]
    assert list(names) == list(COMMANDS)
    assert all(text.strip() for text in names.values())


def test_the_picker_names_a_command_from_the_catalog():
    page = (FRONTEND / "src/app/monitoring/page.tsx").read_text()
    assert "{t(`commands.${cmd.name}`)}" in page
    assert ".description" not in page
