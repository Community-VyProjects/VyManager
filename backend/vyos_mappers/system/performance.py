"""System option performance mapper shared by every VyOS version.

Both labs have ``system option performance <profile>``. The profile list here
is the 1.4 lab ``allowed:`` line; the 1.5 subclass in ``performance_versions``
returns the 1.5 line. The leaf holds one profile on 1.4 and is ``multi:`` on
1.5 (``performance_is_multi``), so it parses as a list on both and a profile
delete names its value.
"""

from typing import Any, Dict, List, Tuple

from ..base import BaseFeatureMapper

# (value, label, description) for the capabilities answer.
PERFORMANCE_OPTION = Tuple[str, str, str]


class SystemPerformanceMapper(BaseFeatureMapper):
    """Shared mapper for ``system option performance``."""

    # ========================================================================
    # Command paths
    # ========================================================================

    def get_performance_set_path(self, value: str) -> List[str]:
        return self.get_performance_delete_path() + [value]

    def get_performance_delete_path(self) -> List[str]:
        return ["system", "option", "performance"]

    def get_delete_performance_profile_path(self, profile: str) -> List[str]:
        """One profile of the leaf (the only one on 1.4, one of several on 1.5)."""
        return self.get_performance_set_path(profile)

    def performance_is_multi(self) -> bool:
        """True where the lab leaf is ``multi:`` (several profiles at once)."""
        return False

    # ========================================================================
    # Value list (lab `allowed:` line)
    # ========================================================================

    def get_valid_performance_options(self) -> List[PERFORMANCE_OPTION]:
        """Profiles this device takes, in lab order."""
        return [
            ("throughput", "Throughput", "Tune for maximum network throughput"),
            ("latency", "Latency", "Tune for low network latency"),
        ]

    def get_valid_performance_values(self) -> List[str]:
        return [option[0] for option in self.get_valid_performance_options()]

    # ========================================================================
    # Config parsing (for READ)
    # ========================================================================

    def parse_performance(self, option_config: Dict[str, Any]) -> List[str]:
        """Every configured profile from the ``system option`` node, [] when unset."""
        from .config_parse import parse_performance_option

        return parse_performance_option(option_config)
