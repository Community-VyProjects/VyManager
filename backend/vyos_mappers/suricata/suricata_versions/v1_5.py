"""VyOS 1.5 Suricata mapper.

``service suricata`` exists only on 1.5. Path methods do not re-check the
node: the builder already called ``require_node``.

Leaves under ``service suricata``:

  interface <name>                         multi
  address-group <name>                    tag [a-z0-9-]+
    address <ipv4|ipv6|prefix|!exclude>   multi
    group <name|!name>                    multi
  port-group <name>                       tag [a-z0-9-]+
    port <port|range|!exclude>            multi
    group <name|!name>                    multi
  log eve filename <name>
  log eve filetype <regular|syslog>
  log eve type <allowlist>                multi
"""

from __future__ import annotations

import ipaddress
import re
from typing import List

from ..suricata import SuricataMapper

BASE = ["service", "suricata"]

# The interface leaf passes validate-value when either its regex or
# interface-exists passes (any existing interface, QinQ and host names
# included), so only a shape that cannot reach the CLI as one word is refused:
# printable ASCII without a comma or a quote. \Z so a trailing newline cannot pass.
_INTERFACE = re.compile(r"(?:(?![,'\"])[\x21-\x7e])+\Z")
_GROUP_NAME = re.compile(r"^[a-z0-9-]+\Z")
_FILENAME = re.compile(r"^[^\x00-\x1f\x7f-\x9f\u2028\u2029,]+\Z")
# Lab port-range validator: a range is ^[0-9]{1,5}-[0-9]{1,5}$; any other
# non-numeric value is an /etc/services name (all of them match this shape
# and hold a letter, so a malformed digit-and-hyphen range is rejected).
_PORT_RANGE = re.compile(r"^[0-9]{1,5}-[0-9]{1,5}\Z", re.ASCII)
_SERVICE_NAME = re.compile(r"^(?=[a-z0-9-]*[a-z])[a-z0-9][a-z0-9-]*\Z")

# Lab `allowed:` lines for log eve filetype and log eve type.
EVE_FILETYPES = ("regular", "syslog")
EVE_TYPES = (
    "alert",
    "anomaly",
    "http",
    "dns",
    "tls",
    "files",
    "drop",
    "smtp",
    "dnp3",
    "ftp",
    "rdp",
    "nfs",
    "smb",
    "tftp",
    "ikev2",
    "dcerpc",
    "krb5",
    "snmp",
    "rfb",
    "sip",
    "dhcp",
    "ssh",
    "mqtt",
    "http2",
    "flow",
    "netflow",
)


def _reject_comma(value: str, label: str) -> None:
    if "," in value or any(ch.isspace() for ch in value):
        raise ValueError(f"Invalid {label}")


class SuricataMapperV1_5(SuricataMapper):
    """Suricata mapper for VyOS 1.5 and rolling."""

    # ------------------------------------------------------------------
    # Value lists
    # ------------------------------------------------------------------

    def eve_filetype_values(self) -> List[str]:
        return list(EVE_FILETYPES)

    def eve_type_values(self) -> List[str]:
        return list(EVE_TYPES)

    # ------------------------------------------------------------------
    # Service
    # ------------------------------------------------------------------

    def get_suricata_delete(self) -> List[str]:
        return list(BASE)

    def get_interface(self, name: str) -> List[str]:
        if not _INTERFACE.match(name):
            raise ValueError("Invalid interface name")
        return BASE + ["interface", name]

    def get_interface_delete(self, name: str) -> List[str]:
        return self.get_interface(name)

    # ------------------------------------------------------------------
    # Address groups
    # ------------------------------------------------------------------

    def get_address_group(self, name: str) -> List[str]:
        return BASE + ["address-group", self._group_name(name)]

    def get_address_group_delete(self, name: str) -> List[str]:
        return self.get_address_group(name)

    def get_address(self, name: str, value: str) -> List[str]:
        return self.get_address_group(name) + ["address", self._address(value)]

    def get_address_delete(self, name: str, value: str) -> List[str]:
        return self.get_address(name, value)

    def get_address_group_ref(self, name: str, ref: str) -> List[str]:
        return self.get_address_group(name) + ["group", self._group_ref(ref)]

    def get_address_group_ref_delete(self, name: str, ref: str) -> List[str]:
        return self.get_address_group_ref(name, ref)

    # ------------------------------------------------------------------
    # Port groups
    # ------------------------------------------------------------------

    def get_port_group(self, name: str) -> List[str]:
        return BASE + ["port-group", self._group_name(name)]

    def get_port_group_delete(self, name: str) -> List[str]:
        return self.get_port_group(name)

    def get_port(self, name: str, value: str) -> List[str]:
        return self.get_port_group(name) + ["port", self._port(value)]

    def get_port_delete(self, name: str, value: str) -> List[str]:
        return self.get_port(name, value)

    def get_port_group_ref(self, name: str, ref: str) -> List[str]:
        return self.get_port_group(name) + ["group", self._group_ref(ref)]

    def get_port_group_ref_delete(self, name: str, ref: str) -> List[str]:
        return self.get_port_group_ref(name, ref)

    # ------------------------------------------------------------------
    # EVE log
    # ------------------------------------------------------------------

    def get_log_delete(self) -> List[str]:
        return BASE + ["log"]

    def get_log_eve_filename(self, filename: str) -> List[str]:
        if not filename or not _FILENAME.match(filename):
            raise ValueError("Invalid log file name")
        return BASE + ["log", "eve", "filename", filename]

    def get_log_eve_filename_delete(self) -> List[str]:
        return BASE + ["log", "eve", "filename"]

    def get_log_eve_filetype(self, filetype: str) -> List[str]:
        if filetype not in self.eve_filetype_values():
            raise ValueError("Invalid log destination")
        return BASE + ["log", "eve", "filetype", filetype]

    def get_log_eve_filetype_delete(self) -> List[str]:
        return BASE + ["log", "eve", "filetype"]

    def get_log_eve_type(self, event_type: str) -> List[str]:
        if event_type not in self.eve_type_values():
            raise ValueError("Invalid log type")
        return BASE + ["log", "eve", "type", event_type]

    def get_log_eve_type_delete(self, event_type: str) -> List[str]:
        return self.get_log_eve_type(event_type)

    # ------------------------------------------------------------------
    # Value checks
    # ------------------------------------------------------------------

    @staticmethod
    def _group_name(name: str) -> str:
        if not _GROUP_NAME.match(name):
            raise ValueError(
                "Group names must be lowercase letters, digits, and hyphens"
            )
        return name

    @staticmethod
    def _group_ref(ref: str) -> str:
        _reject_comma(ref, "group reference")
        body = ref[1:] if ref.startswith("!") else ref
        if not body or body.startswith("!") or not _GROUP_NAME.match(body):
            raise ValueError("Invalid group reference")
        return ref

    @staticmethod
    def _address(value: str) -> str:
        _reject_comma(value, "address or prefix")
        body = value[1:] if value.startswith("!") else value
        if not body or body.startswith("!") or "%" in body:
            raise ValueError("Invalid address or prefix")
        try:
            if "/" in body:
                ipaddress.ip_network(body, strict=True)
            else:
                ipaddress.ip_address(body)
        except ValueError as exc:
            raise ValueError("Invalid address or prefix") from exc
        return value

    @staticmethod
    def _port_number(text: str) -> int:
        # The lab port-range validator takes leading zeros (080 is port 80).
        if not text.isascii() or not text.isdigit():
            raise ValueError("Invalid port or port range")
        number = int(text)
        if not 1 <= number <= 65535:
            raise ValueError("Invalid port or port range")
        return number

    @staticmethod
    def _port(value: str) -> str:
        """Port, start-end range, or /etc/services name, optionally prefixed by !.

        Mirrors the lab port-range validator: a range is 1-5 digits on each
        side, a bare number is any digit string, and anything else must be a
        service name (the device checks it against /etc/services on commit).
        """
        _reject_comma(value, "port or port range")
        body = value[1:] if value.startswith("!") else value
        if not body or body.startswith("!"):
            raise ValueError("Invalid port or port range")
        if _PORT_RANGE.match(body):
            start_s, end_s = body.split("-", 1)
            if SuricataMapperV1_5._port_number(start_s) > SuricataMapperV1_5._port_number(end_s):
                raise ValueError("Port range start must not exceed the end")
        elif body.isascii() and body.isdigit():
            SuricataMapperV1_5._port_number(body)
        elif not _SERVICE_NAME.match(body):
            raise ValueError("Invalid port or port range")
        return value
