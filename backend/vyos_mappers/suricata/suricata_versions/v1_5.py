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
from typing import Callable, List, Mapping

from vyos_builders.value_checks import PORT, choice, interface_name, number, stored_number

from ..suricata import SuricataMapper

BASE = ["service", "suricata"]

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
        return BASE + ["interface", interface_name("interface", name)]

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
        """One stored value of the ``multi:`` port list: a number in it keeps its stored spelling."""
        return self.get_port_group(name) + ["port", self._port(value, stored_number)]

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
        return BASE + ["log", "eve", "filetype", choice("log destination", filetype, tuple(self.eve_filetype_values()))]

    def get_log_eve_filetype_delete(self) -> List[str]:
        return BASE + ["log", "eve", "filetype"]

    def get_log_eve_type(self, event_type: str) -> List[str]:
        return BASE + ["log", "eve", "type", choice("log type", event_type, tuple(self.eve_type_values()))]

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
    def _port(value: str, check: Callable[[str, str, Mapping[str, int]], str] = number) -> str:
        """Port, start-end range, or /etc/services name, optionally prefixed by !.

        A range is 1-5 digits on each side (the lab port-range validator), a
        bare number is a digit string, and anything else must be a service name
        (the device checks it against /etc/services on commit). ``check`` is the
        rule of the numbers: ``number`` for a port the op writes (the lab takes
        ``080``, the shared rule does not), ``stored_number`` for one a delete names.
        """
        _reject_comma(value, "port or port range")
        body = value[1:] if value.startswith("!") else value
        if not body or body.startswith("!"):
            raise ValueError("Invalid port or port range")
        if _PORT_RANGE.match(body):
            start, end = (int(check("port", part, PORT)) for part in body.split("-", 1))
            if start > end:
                raise ValueError("Port range start must not exceed the end")
        elif body.isascii() and body.isdigit():
            check("port", body, PORT)
        elif not _SERVICE_NAME.match(body):
            raise ValueError("Invalid port or port range")
        return value
