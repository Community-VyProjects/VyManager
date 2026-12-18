"""Golden (method, args, expected_path) cases for ConsoleServerBatchBuilder.

Paths checked with validateTmplPath on 1.4 (100.64.64.50) and 1.5 (100.64.64.5).
"""

import inspect
from typing import cast

import pytest

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.console_server import ConsoleServerMapper
from vyos_builders.console_server.console_server_batch_builder import (
    ConsoleServerBatchBuilder,
)


DEVICE = "ttyS0"
BASE = ["service", "console-server"]
NODE = BASE + ["device", DEVICE]

CASES = [
    ("delete_console_server", (), "delete", BASE),
    ("set_device", (DEVICE,), "set", NODE),
    ("delete_device", (DEVICE,), "delete", NODE),
    ("set_device_alias", (DEVICE, "core-console"), "set", NODE + ["alias", "core-console"]),
    ("delete_device_alias", (DEVICE,), "delete", NODE + ["alias"]),
    ("set_device_data_bits", (DEVICE, "8"), "set", NODE + ["data-bits", "8"]),
    ("delete_device_data_bits", (DEVICE,), "delete", NODE + ["data-bits"]),
    ("set_device_description", (DEVICE, "serial"), "set", NODE + ["description", "serial"]),
    ("delete_device_description", (DEVICE,), "delete", NODE + ["description"]),
    ("set_device_parity", (DEVICE, "none"), "set", NODE + ["parity", "none"]),
    ("delete_device_parity", (DEVICE,), "delete", NODE + ["parity"]),
    ("set_device_speed", (DEVICE, "9600"), "set", NODE + ["speed", "9600"]),
    ("delete_device_speed", (DEVICE,), "delete", NODE + ["speed"]),
    ("set_device_ssh_port", (DEVICE, "2222"), "set", NODE + ["ssh", "port", "2222"]),
    ("delete_device_ssh", (DEVICE,), "delete", NODE + ["ssh"]),
    ("set_device_stop_bits", (DEVICE, "1"), "set", NODE + ["stop-bits", "1"]),
    ("delete_device_stop_bits", (DEVICE,), "delete", NODE + ["stop-bits"]),
]


def test_capabilities_do_not_branch_on_version_string():
    rolling = ConsoleServerBatchBuilder(version="2026.09.23-rolling").get_capabilities()
    one_four = ConsoleServerBatchBuilder(version="VyOS 1.4.3").get_capabilities()
    assert "version_info" not in rolling
    assert "version_info" not in one_four
    assert rolling["features"] == one_four["features"]
    assert all(item["supported"] for item in rolling["features"].values())


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_console_server_builder_paths(method, args, op, expected_path, version):
    builder = ConsoleServerBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


def test_every_builder_op_has_a_case():
    ops = {
        name
        for name, _ in inspect.getmembers(ConsoleServerBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in CASES}


@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_capabilities_read_the_lab_values_from_the_mapper(version):
    features = ConsoleServerBatchBuilder(version=version).get_capabilities()["features"]
    assert features["speed"]["options"] == [
        "300", "1200", "2400", "4800", "9600", "19200", "38400", "57600", "115200",
    ]
    assert features["data_bits"]["options"] == ["7", "8"]
    assert features["parity"]["options"] == ["even", "odd", "none"]
    assert features["stop_bits"]["options"] == ["1", "2"]
    assert (features["ssh_port"]["min"], features["ssh_port"]["max"]) == (1, 65535)


def test_service_delete_path_is_a_fresh_list():
    mapper = cast(ConsoleServerMapper, CommandMapperRegistry.get_mapper("console_server", "1.4"))
    mapper.get_console_server_delete().append("device")
    assert mapper.get_console_server_delete() == BASE
