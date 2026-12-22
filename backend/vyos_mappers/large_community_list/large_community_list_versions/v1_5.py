"""Large community list mapper - VyOS 1.5 (a wider rule ``regex`` validator)."""

from typing import Any, Dict

from ..large_community_list import LargeCommunityListMapper


class LargeCommunityListMapper_v1_5(LargeCommunityListMapper):
    def regex_format(self) -> Dict[str, Any]:
        """1.5 also takes ``_`` and a space, more than three parts, and compiles the pattern."""
        return {"characters": "0123456789.+*?^$()[]{}|\\:-_ ", "min_parts": 3, "max_parts": None, "compiles": True}
