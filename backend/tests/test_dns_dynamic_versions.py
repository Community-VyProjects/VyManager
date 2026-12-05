"""DNS Dynamic mapper versions: shared class on 1.4, a real 1.5 subclass, no merge proxy."""

from pathlib import Path

import pytest

from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dns_dynamic import DNSDynamicMapper
from vyos_mappers.dns_dynamic.dns_dynamic_versions import DNSDynamicMapperV1_5, get_dns_dynamic_mapper

VERSIONS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers" / "dns_dynamic" / "dns_dynamic_versions"


@pytest.mark.parametrize("version", ["1.4", "1.4.3"])
def test_factory_returns_the_shared_class_on_1_4(version):
    mapper = get_dns_dynamic_mapper(version)
    assert type(mapper) is DNSDynamicMapper
    assert mapper.version == version


@pytest.mark.parametrize("version", ["1.5", "1.5-rolling-202501010000", "rolling", "2025.01"])
def test_factory_returns_the_subclass_otherwise(version):
    mapper = get_dns_dynamic_mapper(version)
    assert type(mapper) is DNSDynamicMapperV1_5
    assert isinstance(mapper, DNSDynamicMapper)
    assert mapper.version == version


def test_registry_uses_the_factory():
    assert type(CommandMapperRegistry.get_mapper("dns_dynamic", "1.4")) is DNSDynamicMapper
    assert type(CommandMapperRegistry.get_mapper("dns_dynamic", "1.5")) is DNSDynamicMapperV1_5


def test_subclass_overrides_only_the_values():
    own = {name for name in DNSDynamicMapperV1_5.__dict__ if not name.startswith("_")}
    assert own == {"protocol_values", "password_max_length"}


def test_v1_4_source_file_is_gone():
    names = sorted(p.name for p in VERSIONS_DIR.glob("*.py"))
    assert names == ["__init__.py", "v1_5.py"]


def test_mapper_has_no_init_and_no_duplicate_paths():
    assert "__init__" not in DNSDynamicMapper.__dict__
    assert not hasattr(DNSDynamicMapper, "get_name")
    assert not hasattr(DNSDynamicMapper, "get_name_hostname_delete")
