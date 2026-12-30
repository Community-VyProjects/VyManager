"""VyOS 1.5 router advertisement mapper.

These leaves exist only on 1.5: interface ``captive-portal`` and prefix
``base-interface``. ``name-server-lifetime`` also takes ``0`` on 1.5. Path
methods do not re-check the node: the builder already called ``require_node``.
"""

from typing import Dict, List

from vyos_builders.value_checks import interface_name

from ..router_advert import RouterAdvertMapper


class RouterAdvertMapperV1_5(RouterAdvertMapper):
    """VyOS 1.5 router advertisement mapper with the 1.5-only leaves."""

    def name_server_lifetime_range(self) -> Dict[str, int]:
        return {"min": 0, "max": 7200}

    def get_interface_captive_portal(self, interface: str, value: str) -> List[str]:
        return self._interface(interface) + ["captive-portal", value]

    def get_interface_captive_portal_path(self, interface: str) -> List[str]:
        return self._interface(interface) + ["captive-portal"]

    def get_prefix_base_interface(self, interface: str, prefix: str, value: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "base-interface", interface_name("base-interface", value)]

    def get_prefix_base_interface_path(self, interface: str, prefix: str) -> List[str]:
        return self._interface(interface) + ["prefix", prefix, "base-interface"]
