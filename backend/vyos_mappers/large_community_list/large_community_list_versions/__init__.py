"""Large community list mapper by VyOS version."""

from ..large_community_list import LargeCommunityListMapper
from .v1_5 import LargeCommunityListMapper_v1_5


def get_large_community_list_mapper(version: str) -> LargeCommunityListMapper:
    """A rolling string is 1.5. Only a string that contains ``1.4`` is 1.4."""
    if "1.4" in version:
        return LargeCommunityListMapper(version)
    return LargeCommunityListMapper_v1_5(version)


__all__ = ["LargeCommunityListMapper_v1_5", "get_large_community_list_mapper"]
