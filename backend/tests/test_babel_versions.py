"""Babel version wiring is a subclass factory, not a merge proxy.

validateTmplPath: ``protocols babel redistribute ipv4 nhrp`` and
``ipv6 nhrp`` are absent on VyOS 1.4 (100.64.64.4) and present on 1.5
(100.64.64.5). Shared redistribute protocols stay on the base class.
The factory returns that shared class for 1.4.
"""

from pathlib import Path

import pytest

from vyos_builders.babel.babel_batch_builder import BabelBatchBuilder
from vyos_mappers.babel.babel import BabelMapper
from vyos_mappers.babel.babel_versions import get_babel_mapper
from vyos_mappers.babel.babel_versions.v1_5 import BabelMapperV1_5


FACTORY = (
    Path(__file__).resolve().parents[1]
    / "vyos_mappers"
    / "babel"
    / "babel_versions"
    / "__init__.py"
)


def test_factory_returns_shared_on_1_4_and_subclass_on_1_5():
    assert type(get_babel_mapper("1.4")) is BabelMapper
    assert type(get_babel_mapper("1.4.3")) is BabelMapper
    assert isinstance(get_babel_mapper("1.5"), BabelMapperV1_5)
    assert isinstance(get_babel_mapper("2026.09.23-rolling"), BabelMapperV1_5)
    assert isinstance(get_babel_mapper("latest"), BabelMapperV1_5)
    factory = FACTORY.read_text()
    assert "__getattr__" not in factory
    assert "MergedMapper" not in factory
    assert "v1_4" not in factory
    assert not (FACTORY.parent / "v1_4.py").exists()


def test_base_allowlist_does_not_read_version():
    on_15 = BabelMapper("1.5")
    on_14 = BabelMapper("1.4")
    assert on_15.redistribute_ipv4_protocols() == on_14.redistribute_ipv4_protocols()
    assert on_15.redistribute_ipv6_protocols() == on_14.redistribute_ipv6_protocols()
    assert "nhrp" not in on_15.redistribute_ipv4_protocols()
    assert "nhrp" not in on_15.redistribute_ipv6_protocols()


def test_v14_mapper_does_not_gain_nhrp():
    mapper = get_babel_mapper("1.4.3")
    assert type(mapper) is BabelMapper
    assert "nhrp" not in mapper.redistribute_ipv4_protocols()
    assert "nhrp" not in mapper.redistribute_ipv6_protocols()
    with pytest.raises(ValueError, match="not supported"):
        mapper.get_redistribute_ipv4("nhrp")
    with pytest.raises(ValueError, match="not supported"):
        mapper.get_redistribute_ipv6("nhrp")
    with pytest.raises(ValueError, match="not supported"):
        mapper.get_redistribute_ipv4_delete("nhrp")
    with pytest.raises(ValueError, match="not supported"):
        mapper.get_redistribute_ipv6_delete("nhrp")


def test_v15_subclass_owns_nhrp_not_the_version_string():
    mapper = BabelMapperV1_5("1.4.2")
    assert "nhrp" in mapper.redistribute_ipv4_protocols()
    assert "nhrp" in mapper.redistribute_ipv6_protocols()
    assert mapper.get_redistribute_ipv4("nhrp") == [
        "protocols", "babel", "redistribute", "ipv4", "nhrp",
    ]
    assert mapper.get_redistribute_ipv6("nhrp") == [
        "protocols", "babel", "redistribute", "ipv6", "nhrp",
    ]
    assert mapper.get_redistribute_ipv4_delete("nhrp") == [
        "protocols", "babel", "redistribute", "ipv4", "nhrp",
    ]
    assert mapper.get_redistribute_ipv6_delete("nhrp") == [
        "protocols", "babel", "redistribute", "ipv6", "nhrp",
    ]


def test_redistribute_delete_rejects_an_unknown_protocol():
    builder = BabelBatchBuilder(version="2026.09.23-rolling")
    with pytest.raises(ValueError, match="not supported"):
        builder.delete_redistribute_ipv4("not-a-protocol")
    with pytest.raises(ValueError, match="not supported"):
        builder.delete_redistribute_ipv6("not-a-protocol")
    assert builder.get_operations() == []


def test_shared_mapper_has_no_init_override():
    assert "__init__" not in BabelMapper.__dict__
    assert "__init__" not in BabelMapperV1_5.__dict__
    assert BabelMapper("1.4").version == "1.4"


def test_nhrp_capability_reads_the_mapper(monkeypatch):
    """A handwritten version check in get_capabilities() would ignore this."""
    monkeypatch.setattr(
        BabelMapperV1_5,
        "redistribute_ipv4_protocols",
        lambda self: BabelMapper.redistribute_ipv4_protocols(self),
    )
    monkeypatch.setattr(
        BabelMapperV1_5,
        "redistribute_ipv6_protocols",
        lambda self: BabelMapper.redistribute_ipv6_protocols(self),
    )
    caps = BabelBatchBuilder(version="1.5").get_capabilities()
    assert "redistribute_nhrp" not in caps["features"]
    assert "redistribute_protocols" not in caps
    assert "nhrp" not in caps["features"]["redistribute"]["protocols"]["ipv4"]
    assert "nhrp" not in caps["features"]["redistribute"]["protocols"]["ipv6"]
    builder = BabelBatchBuilder(version="1.5")
    with pytest.raises(ValueError, match="not supported"):
        builder.set_redistribute_ipv4("nhrp")
    assert builder.get_operations() == []


def test_capabilities_do_not_read_a_version_string():
    caps = BabelBatchBuilder(version="2026.09.23-rolling").get_capabilities()
    assert "version_info" not in caps
    text = Path(__file__).resolve().parents[1].joinpath(
        "vyos_builders", "babel", "babel_batch_builder.py"
    ).read_text()
    assert "version_info" not in text
    assert "1.5" not in text
    assert "1.4" not in text


def test_delete_interface_filter_removes_the_tag_node():
    builder = BabelBatchBuilder(version="2026.09.23-rolling")
    builder.delete_distribute_list_ipv4_iface("eth0")
    builder.delete_distribute_list_ipv6_iface("eth1")
    assert builder.get_operations() == [
        {"op": "delete", "path": ["protocols", "babel", "distribute-list", "ipv4", "interface", "eth0"]},
        {"op": "delete", "path": ["protocols", "babel", "distribute-list", "ipv6", "interface", "eth1"]},
    ]


@pytest.mark.parametrize("version", ["1.4", "2026.09.23-rolling"])
def test_interface_value_lists_come_from_the_mapper(version):
    caps = BabelBatchBuilder(version=version).get_capabilities()["features"]["interfaces"]
    assert caps["type_values"] == ["auto", "wired", "wireless"]
    assert caps["split_horizon_values"] == ["default", "enable", "disable"]
    builder = BabelBatchBuilder(version=version)
    builder.set_interface_type("eth0", "wired")
    builder.set_interface_split_horizon("eth0", "disable")
    assert builder.get_operations() == [
        {"op": "set", "path": ["protocols", "babel", "interface", "eth0", "type", "wired"]},
        {"op": "set", "path": ["protocols", "babel", "interface", "eth0", "split-horizon", "disable"]},
    ]
    with pytest.raises(ValueError, match="type bogus is not supported"):
        builder.set_interface_type("eth0", "bogus")
    with pytest.raises(ValueError, match="split-horizon poison-reverse is not supported"):
        builder.set_interface_split_horizon("eth0", "poison-reverse")


@pytest.mark.parametrize("version", ["1.4", "2026.09.23-rolling"])
def test_channel_takes_a_keyword_or_1_to_254(version):
    caps = BabelBatchBuilder(version=version).get_capabilities()["features"]["interfaces"]
    assert caps["channel_keywords"] == ["interfering", "non-interfering"]
    builder = BabelBatchBuilder(version=version)
    for value in ("interfering", "non-interfering", "1", "254"):
        builder.set_interface_channel("eth0", value)
    assert [op["path"][-1] for op in builder.get_operations()] == [
        "interfering", "non-interfering", "1", "254",
    ]
    for bad in ("0", "255"):
        with pytest.raises(ValueError, match="channel must be a number from 1 to 254"):
            builder.set_interface_channel("eth0", bad)
    for bad in ("-1", "auto", "", "١٢", "²"):
        with pytest.raises(ValueError, match="is not supported"):
            builder.set_interface_channel("eth0", bad)
