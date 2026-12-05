"""SLA Service Command Mapper.

service sla is the same on VyOS 1.4 and 1.5. One class holds the commands.
"""
from typing import Any, Dict, List
from ..base import BaseFeatureMapper

BASE = ["service", "sla"]


class SLAMapper(BaseFeatureMapper):
    """Mapper for service sla. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_sla_config

        return parse_sla_config(self, full_config)

    # ========================================================================
    # Global
    # ========================================================================

    def get_sla_delete(self) -> List[str]:
        return BASE

    # ========================================================================
    # OWAMP server
    # ========================================================================

    def get_owamp_server(self) -> List[str]:
        return BASE + ["owamp-server"]

    def get_owamp_server_delete(self) -> List[str]:
        return BASE + ["owamp-server"]

    def get_owamp_server_port(self, port: str) -> List[str]:
        return BASE + ["owamp-server", "port", port]

    def get_owamp_server_port_delete(self) -> List[str]:
        return BASE + ["owamp-server", "port"]

    # ========================================================================
    # TWAMP server
    # ========================================================================

    def get_twamp_server(self) -> List[str]:
        return BASE + ["twamp-server"]

    def get_twamp_server_delete(self) -> List[str]:
        return BASE + ["twamp-server"]

    def get_twamp_server_port(self, port: str) -> List[str]:
        return BASE + ["twamp-server", "port", port]

    def get_twamp_server_port_delete(self) -> List[str]:
        return BASE + ["twamp-server", "port"]
