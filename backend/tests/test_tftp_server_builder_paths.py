"""Golden (method, args, expected_path) cases for TFTPServerBatchBuilder.

service tftp-server is the same on VyOS 1.4 and 1.5; every row runs on both.
"""

import inspect

import pytest

from vyos_builders.tftp_server.tftp_server_batch_builder import TFTPServerBatchBuilder

BASE = ["service", "tftp-server"]
ADDR = "192.0.2.1"

CASES = [
    ("delete_tftp_server", (), "delete", BASE),
    ("set_directory", ("/config/tftp",), "set", BASE + ["directory", "/config/tftp"]),
    ("delete_directory", (), "delete", BASE + ["directory"]),
    ("set_allow_upload", (), "set", BASE + ["allow-upload"]),
    ("delete_allow_upload", (), "delete", BASE + ["allow-upload"]),
    ("set_port", ("6969",), "set", BASE + ["port", "6969"]),
    ("delete_port", (), "delete", BASE + ["port"]),
    ("set_listen_address", (ADDR,), "set", BASE + ["listen-address", ADDR]),
    ("delete_listen_address", (ADDR,), "delete", BASE + ["listen-address", ADDR]),
    ("set_listen_address_vrf", (ADDR, "mgmt"), "set", BASE + ["listen-address", ADDR, "vrf", "mgmt"]),
    ("delete_listen_address_vrf", (ADDR,), "delete", BASE + ["listen-address", ADDR, "vrf"]),
]


@pytest.mark.parametrize("method, args, op, expected_path", CASES)
@pytest.mark.parametrize("version", ["1.4", "1.5"])
def test_tftp_server_builder_paths(method, args, op, expected_path, version):
    builder = TFTPServerBatchBuilder(version=version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [(op, expected_path)]


def test_every_builder_op_has_a_case():
    ops = {
        name
        for name, _ in inspect.getmembers(TFTPServerBatchBuilder, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_"))
    }
    assert ops == {case[0] for case in CASES}


@pytest.mark.parametrize("version", ["1.4", "1.5", "2026.09.23-0027-rolling"])
def test_capabilities_have_no_version_info(version):
    caps = TFTPServerBatchBuilder(version=version).get_capabilities()
    assert "version_info" not in caps
    assert all(flag["supported"] is True for flag in caps["features"].values())
    assert caps["features"]["port"] == {
        "supported": True,
        "description": "UDP port the server listens on",
        "default": "69",
    }
    assert caps["ranges"] == {"port": {"min": 1, "max": 65535}}
