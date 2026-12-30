"""Interface mapper factories send a rolling version to the 1.5 class.

``show version`` on the 1.5 lab (100.64.64.5) reports
``VyOS 2026.09.23-0027-rolling`` and the 1.4 lab (100.64.64.4) reports
``VyOS 1.4.3``. Only a string that contains ``1.4`` is 1.4; every 1.4 leaf
is on the shared class, so 1.4 has no subclass file.
"""

from pathlib import Path

import pytest

from vyos_builders.interfaces.geneve import GeneveInterfaceBuilderMixin
from vyos_builders.interfaces.l2tpv3 import L2TPv3InterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.bonding import BondingInterfaceMapper
from vyos_mappers.interfaces.bonding_versions import get_bonding_mapper
from vyos_mappers.interfaces.bonding_versions.v1_5 import BondingMapper_v1_5
from vyos_mappers.interfaces.bridge import BridgeInterfaceMapper
from vyos_mappers.interfaces.bridge_versions import get_bridge_mapper
from vyos_mappers.interfaces.bridge_versions.v1_5 import BridgeMapper_v1_5
from vyos_mappers.interfaces.geneve import GeneveInterfaceMapper
from vyos_mappers.interfaces.geneve_versions import get_geneve_mapper
from vyos_mappers.interfaces.geneve_versions.v1_5 import GeneveMapper_v1_5
from vyos_mappers.interfaces.input import InputInterfaceMapper
from vyos_mappers.interfaces.l2tpv3 import L2TPv3InterfaceMapper
from vyos_mappers.interfaces.l2tpv3_versions import get_l2tpv3_mapper
from vyos_mappers.interfaces.l2tpv3_versions.v1_5 import L2TPv3Mapper_v1_5
from vyos_mappers.interfaces.loopback import LoopbackInterfaceMapper
from vyos_mappers.interfaces.loopback_versions import get_loopback_mapper
from vyos_mappers.interfaces.loopback_versions.v1_5 import LoopbackMapper_v1_5
from vyos_mappers.interfaces.macsec import MacsecInterfaceMapper
from vyos_mappers.interfaces.macsec_versions import get_macsec_mapper
from vyos_mappers.interfaces.macsec_versions.v1_5 import MacsecMapper_v1_5
from vyos_mappers.interfaces.pppoe import PppoeInterfaceMapper
from vyos_mappers.interfaces.pppoe_versions import get_pppoe_mapper
from vyos_mappers.interfaces.pppoe_versions.v1_5 import PppoeMapper_v1_5
from vyos_mappers.interfaces.pseudo_ethernet import PseudoEthernetInterfaceMapper
from vyos_mappers.interfaces.pseudo_ethernet_versions import get_pseudo_ethernet_mapper
from vyos_mappers.interfaces.pseudo_ethernet_versions.v1_5 import PseudoEthernetMapper_v1_5
from vyos_mappers.interfaces.sstpc import SstpcInterfaceMapper
from vyos_mappers.interfaces.virtual_ethernet import VirtualEthernetInterfaceMapper
from vyos_mappers.interfaces.virtual_ethernet_versions import get_virtual_ethernet_mapper
from vyos_mappers.interfaces.virtual_ethernet_versions.v1_5 import VirtualEthernetMapper_v1_5
from vyos_mappers.interfaces.tunnel import TunnelInterfaceMapper
from vyos_mappers.interfaces.tunnel_versions import get_tunnel_mapper
from vyos_mappers.interfaces.tunnel_versions.v1_5 import TunnelMapper_v1_5
from vyos_mappers.interfaces.vti import VtiInterfaceMapper
from vyos_mappers.interfaces.vti_versions import get_vti_mapper
from vyos_mappers.interfaces.vti_versions.v1_5 import VtiMapper_v1_5
from vyos_mappers.interfaces.wwan import WwanInterfaceMapper
from vyos_mappers.interfaces.wwan_versions import get_wwan_mapper
from vyos_mappers.interfaces.wwan_versions.v1_5 import WwanMapper_v1_5

MAPPERS_DIR = Path(__file__).resolve().parents[1] / "vyos_mappers" / "interfaces"

ROLLING = "2026.09.23-0027-rolling"
V14_STRINGS = ["1.4", "1.4.3", "VyOS 1.4.3"]
V15_STRINGS = ["1.5", ROLLING, "latest", "1.6", ""]

# (package, registry key, factory, shared class, 1.5 class,
#  1.5-only path method, args, expected path)
FACTORIES = [
    (
        "bonding", "interface_bonding", get_bonding_mapper,
        BondingInterfaceMapper, BondingMapper_v1_5,
        "get_eapol_ca_certificate", ("bond0", "CA1"),
        ["interfaces", "bonding", "bond0", "eapol", "ca-certificate", "CA1"],
    ),
    (
        "bridge", "interface_bridge", get_bridge_mapper,
        BridgeInterfaceMapper, BridgeMapper_v1_5,
        "get_member_interface_bpdu_guard", ("br0", "eth1"),
        ["interfaces", "bridge", "br0", "member", "interface", "eth1", "bpdu-guard"],
    ),
    (
        "geneve", "interface_geneve", get_geneve_mapper,
        GeneveInterfaceMapper, GeneveMapper_v1_5,
        "get_ipv6_address_interface_identifier", ("gnv0", "::1"),
        ["interfaces", "geneve", "gnv0", "ipv6", "address", "interface-identifier", "::1"],
    ),
    (
        "l2tpv3", "interface_l2tpv3", get_l2tpv3_mapper,
        L2TPv3InterfaceMapper, L2TPv3Mapper_v1_5,
        "get_ipv6_address_interface_identifier", ("l2tpeth0", "::1"),
        ["interfaces", "l2tpv3", "l2tpeth0", "ipv6", "address", "interface-identifier", "::1"],
    ),
    (
        "macsec", "interface_macsec", get_macsec_mapper,
        MacsecInterfaceMapper, MacsecMapper_v1_5,
        "get_dhcpv6_options_no_request_domain_name", ("macsec0",),
        ["interfaces", "macsec", "macsec0", "dhcpv6-options", "no-request-domain-name"],
    ),
    (
        "pppoe", "interface_pppoe", get_pppoe_mapper,
        PppoeInterfaceMapper, PppoeMapper_v1_5,
        "get_address", ("pppoe0", "dhcpv6"),
        ["interfaces", "pppoe", "pppoe0", "address", "dhcpv6"],
    ),
    (
        "pseudo_ethernet", "interface_pseudo_ethernet", get_pseudo_ethernet_mapper,
        PseudoEthernetInterfaceMapper, PseudoEthernetMapper_v1_5,
        "get_dhcpv6_options_no_request_dns", ("peth0",),
        ["interfaces", "pseudo-ethernet", "peth0", "dhcpv6-options", "no-request-dns"],
    ),
    (
        "virtual_ethernet", "interface_virtual_ethernet", get_virtual_ethernet_mapper,
        VirtualEthernetInterfaceMapper, VirtualEthernetMapper_v1_5,
        "get_netns", ("veth0", "ns1"),
        ["interfaces", "virtual-ethernet", "veth0", "netns", "ns1"],
    ),
    (
        "wwan", "interface_wwan", get_wwan_mapper,
        WwanInterfaceMapper, WwanMapper_v1_5,
        "get_dhcpv6_options_no_request_dns", ("wwan0",),
        ["interfaces", "wwan", "wwan0", "dhcpv6-options", "no-request-dns"],
    ),
]
IDS = [row[0] for row in FACTORIES]


@pytest.mark.parametrize("version", V14_STRINGS)
@pytest.mark.parametrize(
    "package, key, factory, shared, v15, method, args, path", FACTORIES, ids=IDS
)
def test_v14_string_gets_the_shared_class(package, key, factory, shared, v15, method, args, path, version):
    mapper = factory(version)
    assert type(mapper) is shared
    assert type(CommandMapperRegistry.get_mapper(key, version)) is shared


@pytest.mark.parametrize("version", V15_STRINGS)
@pytest.mark.parametrize(
    "package, key, factory, shared, v15, method, args, path", FACTORIES, ids=IDS
)
def test_other_strings_get_the_v15_class(package, key, factory, shared, v15, method, args, path, version):
    mapper = factory(version)
    assert type(mapper) is v15
    assert getattr(mapper, method)(*args) == path
    assert type(CommandMapperRegistry.get_mapper(key, version)) is v15


@pytest.mark.parametrize(
    "package, key, factory, shared, v15, method, args, path", FACTORIES, ids=IDS
)
def test_v15_class_takes_the_version_argument(package, key, factory, shared, v15, method, args, path):
    """The 1.5 subclass has no ``__init__`` of its own; the shared one runs."""
    assert "__init__" not in vars(v15)
    assert factory(ROLLING).version == ROLLING


@pytest.mark.parametrize(
    "package, key, factory, shared, v15, method, args, path", FACTORIES, ids=IDS
)
def test_no_v14_version_file(package, key, factory, shared, v15, method, args, path):
    versions = MAPPERS_DIR / f"{package}_versions"
    assert (versions / "__init__.py").is_file()
    assert (versions / "v1_5.py").is_file()
    assert not (versions / "v1_4.py").exists()


# Both labs have the same input, loopback and sstpc trees, so the registry
# returns the shared class for every version and there is no versions package.
# (package, registry key, shared class)
SHARED = [
    ("input", "interface_input", InputInterfaceMapper),
    ("sstpc", "interface_sstpc", SstpcInterfaceMapper),
]
SHARED_IDS = [row[0] for row in SHARED]


@pytest.mark.parametrize("version", V14_STRINGS + V15_STRINGS)
@pytest.mark.parametrize("package, key, shared", SHARED, ids=SHARED_IDS)
def test_shared_only_types_get_the_shared_class(package, key, shared, version):
    mapper = CommandMapperRegistry.get_mapper(key, version)
    assert type(mapper) is shared
    assert mapper.version == version


@pytest.mark.parametrize("package, key, shared", SHARED, ids=SHARED_IDS)
def test_shared_only_types_have_no_versions_package(package, key, shared):
    versions = MAPPERS_DIR / f"{package}_versions"
    for name in ("__init__.py", "v1_4.py", "v1_5.py"):
        assert not (versions / name).exists()


def test_rolling_geneve_capabilities_advertise_interface_identifier():
    caps = GeneveInterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"]["ipv6_address_interface_identifier"]["supported"] is True
    caps = GeneveInterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["features"]["ipv6_address_interface_identifier"]["supported"] is False


def test_rolling_l2tpv3_capabilities_advertise_interface_identifier():
    caps = L2TPv3InterfaceBuilderMixin(version=ROLLING).get_capabilities()
    assert caps["features"]["ipv6_address_interface_identifier"]["supported"] is True
    caps = L2TPv3InterfaceBuilderMixin(version="1.4.3").get_capabilities()
    assert caps["features"]["ipv6_address_interface_identifier"]["supported"] is False


@pytest.mark.parametrize("version", V14_STRINGS + V15_STRINGS)
def test_vti_factory_sends_only_1_4_to_the_shared_class(version):
    """VTI has the same leaves on both labs; only the `address` validator differs
    (1.4 `ip-host`, 1.5 `interface-address`), so the subclass adds no path."""
    mapper = get_vti_mapper(version)
    registered = CommandMapperRegistry.get_mapper("interface_vti", version)
    if "1.4" in version:
        assert type(mapper) is VtiInterfaceMapper and type(registered) is VtiInterfaceMapper
        assert mapper.address_allows_ipv6_network() is False
    else:
        assert type(mapper) is VtiMapper_v1_5 and type(registered) is VtiMapper_v1_5
        assert mapper.address_allows_ipv6_network() is True
    assert mapper.version == version


def test_vti_versions_package_has_no_v14_file():
    versions = MAPPERS_DIR / "vti_versions"
    assert (versions / "__init__.py").is_file()
    assert (versions / "v1_5.py").is_file()
    assert not (versions / "v1_4.py").exists()
    assert "__init__" not in vars(VtiMapper_v1_5)


@pytest.mark.parametrize("version", V14_STRINGS + V15_STRINGS)
def test_tunnel_factory_sends_only_1_4_to_the_shared_class(version):
    """Tunnel has the same leaves on both labs; only the `address` validator
    differs (1.4 `ip-host`, 1.5 `interface-address`), so the subclass adds no path."""
    mapper = get_tunnel_mapper(version)
    registered = CommandMapperRegistry.get_mapper("interface_tunnel", version)
    if "1.4" in version:
        assert type(mapper) is TunnelInterfaceMapper and type(registered) is TunnelInterfaceMapper
        assert mapper.address_allows_ipv6_network() is False
    else:
        assert type(mapper) is TunnelMapper_v1_5 and type(registered) is TunnelMapper_v1_5
        assert mapper.address_allows_ipv6_network() is True
    assert mapper.version == version


def test_tunnel_versions_package_has_no_v14_file():
    versions = MAPPERS_DIR / "tunnel_versions"
    assert (versions / "__init__.py").is_file()
    assert (versions / "v1_5.py").is_file()
    assert not (versions / "v1_4.py").exists()
    assert "__init__" not in vars(TunnelMapper_v1_5)


def test_tunnel_backend_lives_in_the_interface_packages():
    """`interfaces tunnel` is an interface type: no loose tunnel packages remain."""
    backend = MAPPERS_DIR.parents[1]
    for package in ("vyos_mappers", "vyos_builders", "routers"):
        assert not (backend / package / "tunnel" / "__init__.py").exists(), package
    assert (backend / "routers" / "interfaces" / "tunnel.py").is_file()
    assert (backend / "vyos_builders" / "interfaces" / "tunnel.py").is_file()


@pytest.mark.parametrize("version", V14_STRINGS + V15_STRINGS)
def test_loopback_factory_sends_only_1_4_to_the_shared_class(version):
    """Loopback has the same leaves on both labs; only the `address` validator
    differs (1.4 `ip-host`, 1.5 `interface-address`), so the subclass adds no path."""
    mapper = get_loopback_mapper(version)
    registered = CommandMapperRegistry.get_mapper("interface_loopback", version)
    if "1.4" in version:
        assert type(mapper) is LoopbackInterfaceMapper and type(registered) is LoopbackInterfaceMapper
        assert mapper.address_allows_ipv6_network() is False
    else:
        assert type(mapper) is LoopbackMapper_v1_5 and type(registered) is LoopbackMapper_v1_5
        assert mapper.address_allows_ipv6_network() is True
    assert mapper.version == version


def test_loopback_versions_package_has_no_v14_file():
    versions = MAPPERS_DIR / "loopback_versions"
    assert (versions / "__init__.py").is_file()
    assert (versions / "v1_5.py").is_file()
    assert not (versions / "v1_4.py").exists()
    assert "__init__" not in vars(LoopbackMapper_v1_5)
