"""Console Server Batch Builder.

Generates VyOS set/delete operations for the console-server service.

Configuration lives under: service console-server

Structure:
  service console-server
    device <name>                           # tagged node: ttyS<N> or usb<N>b<bus>p<port> (usb0b2.4p1.0)
      alias <text>                          # [-_a-zA-Z0-9.], 1-128 chars
      data-bits <7|8>                       # default: 8
      description <text>                    # 0-255 chars
      parity <even|odd|none>                # default: none
      speed <300|1200|2400|4800|9600|
             19200|38400|57600|115200>
      ssh
        port <1-65535>                      # SSH port for remote console access
      stop-bits <1|2>                       # default: 1

The template structure is identical between VyOS 1.4 and 1.5.
Device ops take the device name first; the batch router passes it from the
operation's own ``device`` field, so a name may hold any character its tag
regex allows.
"""

from typing import Any, Dict, cast
from vyos_mappers import CommandMapperRegistry
from vyos_builders.base import BatchBuilder
from vyos_mappers.console_server.console_server import ConsoleServerMapper


class ConsoleServerBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(ConsoleServerMapper, CommandMapperRegistry.get_mapper("console_server", version))

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        port_range = self.m.ssh_port_range()
        return {
            "version": self.version,
            "features": {
                "console_server": {
                    "supported": True,
                    "description": "Serial console server service",
                },
                "alias": {
                    "supported": True,
                    "description": "Human-readable name for a console device",
                },
                "data_bits": {
                    "supported": True,
                    "description": "Serial port data bits",
                    "options": self.m.data_bits_values(),
                    "default": "8",
                },
                "description": {
                    "supported": True,
                    "description": "Free-text description for a console device",
                },
                "parity": {
                    "supported": True,
                    "description": "Serial port parity",
                    "options": self.m.parity_values(),
                    "default": "none",
                },
                "speed": {
                    "supported": True,
                    "description": "Serial port baud rate",
                    "options": self.m.speed_values(),
                },
                "ssh_port": {
                    "supported": True,
                    "description": "TCP port for SSH remote access to this console",
                    "min": port_range["min"],
                    "max": port_range["max"],
                },
                "stop_bits": {
                    "supported": True,
                    "description": "Serial port stop bits",
                    "options": self.m.stop_bits_values(),
                    "default": "1",
                },
            },
        }

    # -----------------------------------------------------------------------
    # Top-level delete
    # -----------------------------------------------------------------------

    def delete_console_server(self) -> "ConsoleServerBatchBuilder":
        """Delete the entire console-server configuration."""
        return self.add_delete(self.m.get_console_server_delete())

    # -----------------------------------------------------------------------
    # device (tagged node)
    # -----------------------------------------------------------------------

    def set_device(self, device: str) -> "ConsoleServerBatchBuilder":
        """Create or touch a device node."""
        return self.add_set(self.m.get_device(device))

    def delete_device(self, device: str) -> "ConsoleServerBatchBuilder":
        return self.add_delete(self.m.get_device_delete(device))

    # device/<name>/alias
    def set_device_alias(self, device: str, alias: str) -> "ConsoleServerBatchBuilder":
        return self.add_set(self.m.get_device_alias(device, alias))

    def delete_device_alias(self, device: str) -> "ConsoleServerBatchBuilder":
        return self.add_delete(self.m.get_device_alias_delete(device))

    # device/<name>/data-bits
    def set_device_data_bits(self, device: str, bits: str) -> "ConsoleServerBatchBuilder":
        return self.add_set(self.m.get_device_data_bits(device, bits))

    def delete_device_data_bits(self, device: str) -> "ConsoleServerBatchBuilder":
        return self.add_delete(self.m.get_device_data_bits_delete(device))

    # device/<name>/description
    def set_device_description(self, device: str, description: str) -> "ConsoleServerBatchBuilder":
        return self.add_set(self.m.get_device_description(device, description))

    def delete_device_description(self, device: str) -> "ConsoleServerBatchBuilder":
        return self.add_delete(self.m.get_device_description_delete(device))

    # device/<name>/parity
    def set_device_parity(self, device: str, parity: str) -> "ConsoleServerBatchBuilder":
        return self.add_set(self.m.get_device_parity(device, parity))

    def delete_device_parity(self, device: str) -> "ConsoleServerBatchBuilder":
        return self.add_delete(self.m.get_device_parity_delete(device))

    # device/<name>/speed
    def set_device_speed(self, device: str, speed: str) -> "ConsoleServerBatchBuilder":
        return self.add_set(self.m.get_device_speed(device, speed))

    def delete_device_speed(self, device: str) -> "ConsoleServerBatchBuilder":
        return self.add_delete(self.m.get_device_speed_delete(device))

    # device/<name>/ssh/port
    def set_device_ssh_port(self, device: str, port: str) -> "ConsoleServerBatchBuilder":
        return self.add_set(self.m.get_device_ssh_port(device, port))

    def delete_device_ssh(self, device: str) -> "ConsoleServerBatchBuilder":
        """Remove the entire ssh block for a device."""
        return self.add_delete(self.m.get_device_ssh_delete(device))

    # device/<name>/stop-bits
    def set_device_stop_bits(self, device: str, bits: str) -> "ConsoleServerBatchBuilder":
        return self.add_set(self.m.get_device_stop_bits(device, bits))

    def delete_device_stop_bits(self, device: str) -> "ConsoleServerBatchBuilder":
        return self.add_delete(self.m.get_device_stop_bits_delete(device))
