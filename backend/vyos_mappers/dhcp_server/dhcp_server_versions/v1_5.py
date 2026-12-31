"""VyOS 1.5 DHCP server mapper.

On 1.5 (Kea) the subnet and shared-network options sit under ``option`` and
the static-mapping hardware address is ``mac``. These leaves exist only here:
``subnet-id``, ``listen-interface``, ``subnet disable``, static-mapping
``duid`` and ``description``, high-availability ``certificate`` and
``ca-certificate``, the Kea ``dynamic-dns-update`` children, and
``client-class``.
"""
from typing import Any, Dict, List, Tuple

from gql_show import KEY_VARIABLE, EnumValue, Variable, op_field
from vyos_builders.value_checks import choice, interface_name, route_map_name

from ..dhcp_server import DDNS_DOMAIN_KINDS, DDNS_SCALAR_FIELDS, DHCPServerMapper
from ..dhcp_server_catalog import LEAF_RANGES

# Lab validators of the 1.5-only leaves.
RANGES_V1_5: Dict[str, Dict[str, int]] = {
    "subnet_id": {"min": 1, "max": 4294967294},
    "ddns_ttl_percent": LEAF_RANGES["ttl-percent"],
    "ddns_dns_server_id": {"min": 1, "max": 999999},
    "ddns_dns_server_port": {"min": 1, "max": 65535},
}


class DHCPServerMapperV1_5(DHCPServerMapper):
    """VyOS 1.5 DHCP server mapper."""

    OPTION_PREFIX = ("option",)
    MAC_LEAF = "mac"
    # The tag's fqdn validator.
    MAPPING_PATTERN = r"[A-Za-z0-9][-.A-Za-z0-9]*"
    CATALOG_KEY = "1.5"
    # 1.5 GraphQL ClearDhcpServerLeaseDhcp clears any lease state.
    CLEARS_INACTIVE_LEASES = True
    LEASE_CLEAR_MUTATION = "ClearDhcpServerLeaseDhcp"

    def ranges(self) -> Dict[str, Dict[str, int]]:
        return {**super().ranges(), **{key: dict(bounds) for key, bounds in RANGES_V1_5.items()}}

    def lease_clear_request(self, address: str) -> Tuple[str, Dict[str, Any]]:
        # Family is fixed to inet: an inet6 clear reaches the DHCPv6 server.
        op = self.LEASE_CLEAR_MUTATION
        args = {"family": EnumValue("inet"), "address": Variable("address")}
        field = op_field(op, op, KEY_VARIABLE, args, op_error=True)
        return "mutation ($key: String, $address: String!) { " + field + " }", {"address": address}

    def failover_address_families(self) -> List[str]:
        return ["ipv4", "ipv6"]

    def ddns_toggle_values(self) -> List[str]:
        return ["enable", "disable"]

    def ddns_replace_client_name_values(self) -> List[str]:
        return ["never", "always", "when-present", "when-not-present"]

    def ddns_tsig_algorithms(self) -> List[str]:
        return ["md5", "sha1", "sha224", "sha256", "sha384", "sha512"]

    # ==================== Global ====================

    def get_listen_interface(self, interface: str) -> List[str]:
        return ["service", "dhcp-server", "listen-interface", interface_name("listen-interface", interface)]

    def get_listen_interface_path(self, interface: str) -> List[str]:
        return ["service", "dhcp-server", "listen-interface", interface_name("listen-interface", interface)]

    # ==================== Subnet ====================

    def get_subnet_subnet_id(self, network_name: str, subnet: str, subnet_id: int) -> List[str]:
        return self.get_subnet(network_name, subnet) + ["subnet-id", str(subnet_id)]

    def get_subnet_disable(self, network_name: str, subnet: str) -> List[str]:
        return self.get_subnet(network_name, subnet) + ["disable"]

    def get_subnet_disable_path(self, network_name: str, subnet: str) -> List[str]:
        return self.get_subnet(network_name, subnet) + ["disable"]

    # ==================== Static Mapping ====================

    def get_static_mapping_duid(
        self, network_name: str, subnet: str, mapping_name: str, duid: str
    ) -> List[str]:
        return self.get_static_mapping(network_name, subnet, mapping_name) + ["duid", duid]

    def get_static_mapping_duid_path(
        self, network_name: str, subnet: str, mapping_name: str
    ) -> List[str]:
        return self.get_static_mapping(network_name, subnet, mapping_name) + ["duid"]

    def get_static_mapping_description(
        self, network_name: str, subnet: str, mapping_name: str, description: str
    ) -> List[str]:
        return self.get_static_mapping(network_name, subnet, mapping_name) + [
            "description", description,
        ]

    def get_static_mapping_description_path(
        self, network_name: str, subnet: str, mapping_name: str
    ) -> List[str]:
        return self.get_static_mapping(network_name, subnet, mapping_name) + ["description"]

    # ==================== High Availability ====================

    def get_failover_certificate(self, name: str) -> List[str]:
        return ["service", "dhcp-server", "high-availability", "certificate", name]

    def get_failover_certificate_path(self) -> List[str]:
        return ["service", "dhcp-server", "high-availability", "certificate"]

    def get_failover_ca_certificate(self, name: str) -> List[str]:
        return ["service", "dhcp-server", "high-availability", "ca-certificate", name]

    def get_failover_ca_certificate_path(self) -> List[str]:
        return ["service", "dhcp-server", "high-availability", "ca-certificate"]

    # ==================== Kea dynamic-dns-update ====================

    def _ddns(self) -> List[str]:
        return ["service", "dhcp-server", "dynamic-dns-update"]

    def get_ddns_scalar(self, field: str, value: str) -> List[str]:
        return self.get_ddns_scalar_path(field) + [value]

    def get_ddns_scalar_path(self, field: str) -> List[str]:
        return self._ddns() + [choice("dynamic-dns-update field", field, DDNS_SCALAR_FIELDS)]

    def get_ddns_send_updates(self, value: str) -> List[str]:
        return self._ddns() + ["send-updates", value]

    def get_ddns_send_updates_path(self) -> List[str]:
        return self._ddns() + ["send-updates"]

    def get_ddns_tsig_key(self, name: str) -> List[str]:
        return self._ddns() + ["tsig-key", name]

    def get_ddns_tsig_key_path(self, name: str) -> List[str]:
        return self._ddns() + ["tsig-key", name]

    def get_ddns_tsig_key_algorithm(self, name: str, algorithm: str) -> List[str]:
        return self.get_ddns_tsig_key(name) + ["algorithm", algorithm]

    def get_ddns_tsig_key_secret(self, name: str, secret: str) -> List[str]:
        return self.get_ddns_tsig_key(name) + ["secret", secret]

    def get_ddns_domain(self, kind: str, domain: str) -> List[str]:
        return self._ddns() + [choice("dynamic-dns-update domain list", kind, DDNS_DOMAIN_KINDS), domain]

    def get_ddns_domain_path(self, kind: str, domain: str) -> List[str]:
        return self.get_ddns_domain(kind, domain)

    def get_ddns_domain_key_name(self, kind: str, domain: str, key_name: str) -> List[str]:
        return self.get_ddns_domain(kind, domain) + ["key-name", key_name]

    def get_ddns_domain_key_name_path(self, kind: str, domain: str) -> List[str]:
        return self.get_ddns_domain(kind, domain) + ["key-name"]

    def get_ddns_domain_dns_server_address(
        self, kind: str, domain: str, server_id: str, address: str
    ) -> List[str]:
        return self.get_ddns_domain_dns_server_path(kind, domain, server_id) + [
            "address", address,
        ]

    def get_ddns_domain_dns_server_port(
        self, kind: str, domain: str, server_id: str, port: str
    ) -> List[str]:
        return self.get_ddns_domain_dns_server_path(kind, domain, server_id) + ["port", port]

    def get_ddns_domain_dns_server_port_path(
        self, kind: str, domain: str, server_id: str
    ) -> List[str]:
        return self.get_ddns_domain_dns_server_path(kind, domain, server_id) + ["port"]

    def get_ddns_domain_dns_server_path(
        self, kind: str, domain: str, server_id: str
    ) -> List[str]:
        return self.get_ddns_domain(kind, domain) + ["dns-server", server_id]

    # ==================== Client Class ====================

    def _class_value(self, value: str, label: str) -> str:
        cleaned = str(value or "").strip()
        if not cleaned:
            raise ValueError(f"{label} requires a value")
        if "|" in cleaned:
            raise ValueError(f"{label} value cannot contain '|'")
        return cleaned

    def get_client_class(self, name: str) -> List[str]:
        # The lab client-class tag regex is the route-map name regex.
        return ["service", "dhcp-server", "client-class", route_map_name("client-class name", name or "")]

    def get_client_class_path(self, name: str) -> List[str]:
        return self.get_client_class(name)

    def get_client_class_disable(self, name: str) -> List[str]:
        return self.get_client_class(name) + ["disable"]

    def get_client_class_disable_path(self, name: str) -> List[str]:
        return self.get_client_class(name) + ["disable"]

    def get_client_class_circuit_id(self, name: str, value: str) -> List[str]:
        cleaned = self._class_value(value, "circuit-id")
        return self.get_client_class(name) + [
            "relay-agent-information", "circuit-id", cleaned,
        ]

    def get_client_class_circuit_id_path(self, name: str) -> List[str]:
        return self.get_client_class(name) + ["relay-agent-information", "circuit-id"]

    def get_client_class_remote_id(self, name: str, value: str) -> List[str]:
        cleaned = self._class_value(value, "remote-id")
        return self.get_client_class(name) + [
            "relay-agent-information", "remote-id", cleaned,
        ]

    def get_client_class_remote_id_path(self, name: str) -> List[str]:
        return self.get_client_class(name) + ["relay-agent-information", "remote-id"]
