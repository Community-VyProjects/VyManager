"""VRF mappers — core + protocol/service sub-mappers."""
from .vrf import VrfMapper
from .vrf_ospf import VrfOspfMapper
from .vrf_bgp import VrfBgpMapper

__all__ = [
    "VrfMapper",
    "VrfOspfMapper",
    "VrfBgpMapper",
]
