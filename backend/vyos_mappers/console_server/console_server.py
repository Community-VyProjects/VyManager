"""Console Server command mapper.

service console-server is the same on VyOS 1.4 and 1.5. One class holds the commands.
"""
import re
from typing import Any, Dict, List

from ..base import BaseFeatureMapper

BASE = ["service", "console-server"]

# Lab tag regex of a device, the same on 1.4 and 1.5. It takes a comma and a pipe.
_DEVICE_NAME = re.compile(r"ttyS\d+|usb\d+b.*p.*", re.ASCII)

# Numeric bounds from the lab val_help, the same on 1.4 and 1.5.
RANGES: Dict[str, Dict[str, int]] = {
    "ssh_port": {"min": 1, "max": 65535},
}


class ConsoleServerMapper(BaseFeatureMapper):
    """Mapper for service console-server. Identical on VyOS 1.4 and 1.5."""

    def parse_config(self, full_config: Dict[str, Any]) -> Dict[str, Any]:
        from .config_parse import parse_config as parse_console_server_config

        return parse_console_server_config(self, full_config)

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {key: dict(bounds) for key, bounds in RANGES.items()}

    # ========================================================================
    # Allowed values (lab ``allowed:`` lists)
    # ========================================================================

    def speed_values(self) -> List[str]:
        return ["300", "1200", "2400", "4800", "9600", "19200", "38400", "57600", "115200"]

    def data_bits_values(self) -> List[str]:
        return ["7", "8"]

    def parity_values(self) -> List[str]:
        return ["even", "odd", "none"]

    def stop_bits_values(self) -> List[str]:
        return ["1", "2"]

    # ========================================================================
    # Top-level
    # ========================================================================

    def get_console_server_delete(self) -> List[str]:
        return list(BASE)

    # ========================================================================
    # device/<name>
    # ========================================================================

    def _device(self, device: str) -> List[str]:
        if not _DEVICE_NAME.fullmatch(device):
            raise ValueError("device must be named ttyS<number> or usb<number>b<bus>p<port>")
        return BASE + ["device", device]

    def get_device(self, device: str) -> List[str]:
        return self._device(device)

    def get_device_delete(self, device: str) -> List[str]:
        return self._device(device)

    # device/<name>/alias
    def get_device_alias(self, device: str, alias: str) -> List[str]:
        return self._device(device) + ["alias", alias]

    def get_device_alias_delete(self, device: str) -> List[str]:
        return self._device(device) + ["alias"]

    # device/<name>/data-bits
    def get_device_data_bits(self, device: str, bits: str) -> List[str]:
        return self._device(device) + ["data-bits", bits]

    def get_device_data_bits_delete(self, device: str) -> List[str]:
        return self._device(device) + ["data-bits"]

    # device/<name>/description
    def get_device_description(self, device: str, description: str) -> List[str]:
        return self._device(device) + ["description", description]

    def get_device_description_delete(self, device: str) -> List[str]:
        return self._device(device) + ["description"]

    # device/<name>/parity
    def get_device_parity(self, device: str, parity: str) -> List[str]:
        return self._device(device) + ["parity", parity]

    def get_device_parity_delete(self, device: str) -> List[str]:
        return self._device(device) + ["parity"]

    # device/<name>/speed
    def get_device_speed(self, device: str, speed: str) -> List[str]:
        return self._device(device) + ["speed", speed]

    def get_device_speed_delete(self, device: str) -> List[str]:
        return self._device(device) + ["speed"]

    # device/<name>/ssh/port
    def get_device_ssh_port(self, device: str, port: str) -> List[str]:
        return self._device(device) + ["ssh", "port", port]

    def get_device_ssh_delete(self, device: str) -> List[str]:
        return self._device(device) + ["ssh"]

    # device/<name>/stop-bits
    def get_device_stop_bits(self, device: str, bits: str) -> List[str]:
        return self._device(device) + ["stop-bits", bits]

    def get_device_stop_bits_delete(self, device: str) -> List[str]:
        return self._device(device) + ["stop-bits"]
