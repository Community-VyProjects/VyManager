"""VRF mappers — core + protocol/service sub-mappers."""
from .vrf import VrfMapper
from .vrf_ospf import VrfOspfMapper

__all__ = [
    "VrfMapper",
    "VrfOspfMapper",
]
