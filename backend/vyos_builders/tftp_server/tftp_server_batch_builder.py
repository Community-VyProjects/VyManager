"""
TFTP Server Batch Builder

Generates VyOS set/delete operations for the TFTP server.

Configuration lives under: service tftp-server

Version differences:
  1.4 and 1.5 share identical TFTP server config paths — no version-specific overrides.
"""

from typing import Dict, Any, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.tftp_server import TFTPServerMapper
from vyos_builders.base import BatchBuilder


class TFTPServerBatchBuilder(BatchBuilder):
    def __init__(self, version: str):
        super().__init__(version)
        self.m = cast(
            TFTPServerMapper,
            CommandMapperRegistry.get_mapper("tftp_server", version),
        )

    # -----------------------------------------------------------------------
    # Capabilities
    # -----------------------------------------------------------------------

    def get_capabilities(self) -> Dict[str, Any]:
        return {
            "version": self.version,
            "features": {
                "tftp_server": {
                    "supported": True,
                    "description": "Trivial File Transfer Protocol server",
                },
                "directory": {
                    "supported": True,
                    "description": "Folder containing files served by TFTP",
                },
                "allow_upload": {
                    "supported": True,
                    "description": "Allow TFTP file uploads (writes)",
                },
                "port": {
                    "supported": True,
                    "description": "UDP port the server listens on",
                    "default": "69",
                    "min": 1,
                    "max": 65535,
                },
                "listen_address": {
                    "supported": True,
                    "description": "Local IP addresses to listen on, optionally per-VRF",
                },
            },
        }

    # =======================================================================
    # Global service
    # =======================================================================

    def delete_tftp_server(self) -> "TFTPServerBatchBuilder":
        return self.add_delete(self.m.get_tftp_server_delete())

    # ------------------------------------------------------------- directory
    def set_directory(self, value: str) -> "TFTPServerBatchBuilder":
        return self.add_set(self.m.get_directory(value))

    def delete_directory(self) -> "TFTPServerBatchBuilder":
        return self.add_delete(self.m.get_directory_delete())

    # --------------------------------------------------- allow-upload (flag)
    def set_allow_upload(self) -> "TFTPServerBatchBuilder":
        return self.add_set(self.m.get_allow_upload())

    def delete_allow_upload(self) -> "TFTPServerBatchBuilder":
        return self.add_delete(self.m.get_allow_upload())

    # ------------------------------------------------------------------ port
    def set_port(self, value: str) -> "TFTPServerBatchBuilder":
        return self.add_set(self.m.get_port(value))

    def delete_port(self) -> "TFTPServerBatchBuilder":
        return self.add_delete(self.m.get_port_delete())

    # --------------------------------------------- listen-address (tag node)
    def set_listen_address(self, address: str) -> "TFTPServerBatchBuilder":
        return self.add_set(self.m.get_listen_address(address))

    def delete_listen_address(self, address: str) -> "TFTPServerBatchBuilder":
        return self.add_delete(self.m.get_listen_address_delete(address))

    def set_listen_address_vrf(self, address: str, vrf: str) -> "TFTPServerBatchBuilder":
        return self.add_set(self.m.get_listen_address_vrf(address, vrf))

    def delete_listen_address_vrf(self, address: str) -> "TFTPServerBatchBuilder":
        return self.add_delete(self.m.get_listen_address_vrf_delete(address))
