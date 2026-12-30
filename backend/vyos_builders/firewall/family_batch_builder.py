"""
Firewall address-family batch builder.

One implementation parameterized by family (ipv4 or ipv6). Every rule op is
``<set|delete>_rule_<leaf>(chain, rule_number[, value], is_custom)``; the
mapper raises ValueError for a node the chain, family or version lacks, and the
checks here raise it for a value the device refuses.

The ``icmp_*`` ops write ``icmp`` on IPv4 and ``icmpv6`` on IPv6, and the
``ttl`` ops write ``ttl`` and ``hop-limit``.
"""

import re
from typing import Any, Dict, List, Literal, Mapping, Self, Tuple, cast
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.family import (
    CHAIN_NAME_PATTERN,
    ETHERTYPE,
    FAMILIES,
    LIMIT_RATE_UNITS,
    NAMED_CHAIN,
    NEGATED_NUMBER_NODES,
    SPAN_NODES,
    STATES,
    TCP_FLAGS,
    WEEKDAYS,
    FirewallFamilyMapper,
)
from vyos_builders.base import BatchBuilder
from vyos_builders.value_checks import (
    IP_PROTOCOL,
    address_or_prefix,
    address_or_range,
    choice,
    clock_time,
    description,
    fqdn,
    iso_date,
    mac_address,
    number,
    number_or_span,
    port_list,
    stored_number,
    supported,
    word,
)


class FirewallFamilyBatchBuilder(BatchBuilder):
    """Batch builder for firewall ipv4 and ipv6 operations."""

    def __init__(self, version: str, family: str):
        choice("firewall family", family, FAMILIES)
        super().__init__(version)
        self.family: Literal["ipv4", "ipv6"] = cast(Literal["ipv4", "ipv6"], family)
        self.mapper_key = f"firewall_{family}"
        self.mappers = {self.mapper_key: CommandMapperRegistry.get_mapper(self.mapper_key, version)}

    # ========================================================================
    # Core Batch Operations
    # ========================================================================

    def _m(self) -> FirewallFamilyMapper:
        return cast(FirewallFamilyMapper, self.mappers[self.mapper_key])

    def _set_rule(self, chain: str, rule_number: int, is_custom: bool, node: str = "", *value: str) -> Self:
        stored_number("rule number", str(rule_number), self._m().ranges()["rule_number"])
        return self.add_set(self._m().rule_path(chain, rule_number, is_custom, node, *value))

    def _delete_rule(self, chain: str, rule_number: int, is_custom: bool, node: str = "", *value: str) -> Self:
        """Delete a rule, a leaf, or one value of a multi leaf.

        The value is only checked to be one CLI word: a stored value the set
        check would refuse must stay deletable.
        """
        stored_number("rule number", str(rule_number), self._m().ranges()["rule_number"])
        for part in value:
            word(node, part)
        return self.add_delete(self._m().rule_path(chain, rule_number, is_custom, node, *value))

    # Reorder helper the router calls itself, not a batch op.
    _INTERNAL_BUILDER_METHODS = frozenset({"restore_rule"})

    def restore_rule(self, chain: str, is_custom: bool, rule_number: int, tree: Any) -> Self:
        """Recreate a rule from the config subtree the device returned (reorder)."""
        stored_number("rule number", str(rule_number), self._m().ranges()["rule_number"])
        for path in self._m().rule_tree_paths(chain, rule_number, is_custom, tree):
            self.add_set(path)
        return self

    def clear(self) -> None:
        """Clear all operations from the batch."""
        self._operations = []

    def operation_count(self) -> int:
        """Get the number of operations in the batch."""
        return len(self._operations)

    # ========================================================================
    # Value checks (what both labs commit)
    # ========================================================================

    def _listed(self, node: str, table: Mapping[str, Any]) -> Any:
        return table[supported(f"firewall {self.family} rule", node, table)]

    def _action(self, chain: str, is_custom: bool, value: str) -> str:
        return choice("action", value, self._m().action_values(self._m().chain_key(chain, is_custom)))

    def _default_action(self, chain: str, is_custom: bool, value: str) -> str:
        return choice("default-action", value, self._m().default_action_values(self._m().chain_key(chain, is_custom)))

    def _chain_name(self, value: str) -> str:
        if not re.fullmatch(CHAIN_NAME_PATTERN, value, re.ASCII):
            raise ValueError(f"'{value}' is not a valid firewall chain name")
        return value

    def _choice(self, node: str, value: str) -> str:
        return choice(node, value, self._listed(node, self._m().rule_values()))

    def _number(self, node: str, value: str) -> str:
        """A number in the leaf's bounds; ``a-b`` and ``!`` where the leaf takes them."""
        bounds = self._listed(node, self._m().ranges())
        plain = value.removeprefix("!") if node in NEGATED_NUMBER_NODES else value
        (number_or_span if node in SPAN_NODES else number)(node, plain, bounds)
        return value

    def _address(self, label: str, value: str) -> str:
        """An address, prefix or range, each with an optional ``!``.

        An IPv6 prefix may have host bits set (``2001:db8::1/64``); an IPv4 one may not.
        """
        plain = value.removeprefix("!")
        if self.family == "ipv6" and "/" in plain:
            address, _, length = plain.partition("/")
            address_or_prefix(label, address, "ipv6")
            address_or_prefix(label, f"::/{length}", "ipv6")
            return value
        (address_or_range if "-" in plain else address_or_prefix)(label, plain, self.family)
        return value

    def _address_mask(self, label: str, value: str) -> str:
        """A wildcard mask is one address; a prefix length passes set and fails the commit."""
        if "/" in value:
            raise ValueError(f"{label} must be a mask such as 0.0.0.255 or ::ffff, without a prefix length")
        return address_or_prefix(label, value, self.family)

    def _mac_address(self, label: str, value: str) -> str:
        mac_address(label, value.removeprefix("!"))
        return value

    def _ports(self, label: str, value: str) -> str:
        """Comma-separated ports, ranges and service names; one leading ``!`` inverts them all."""
        port_list(label, value.removeprefix("!"))
        return value

    def _negatable_word(self, label: str, value: str) -> str:
        word(label, value.removeprefix("!"))
        return value

    def _group_name(self, label: str, value: str) -> str:
        word(label, value)
        if value.startswith("!"):
            raise ValueError(f"{label} must be a group name")
        return value

    def _group(self, label: str, value: str) -> str:
        """A group name with an optional ``!``."""
        self._group_name(label, value.removeprefix("!"))
        return value

    def _protocol(self, value: str) -> str:
        """A protocol name with an optional ``!``, or a number (which takes no ``!``)."""
        if value == "!all":
            raise ValueError("protocol all cannot be inverted")
        names = self._m().protocol_values()
        try:
            if value.isdecimal():
                return number("protocol", value, IP_PROTOCOL)
            choice("protocol", value.removeprefix("!"), names)
        except ValueError:
            raise ValueError(
                f"protocol must be a number from {IP_PROTOCOL['min']} to {IP_PROTOCOL['max']}, "
                f"or a name with an optional '!', one of: {', '.join(names)}"
            ) from None
        return value

    def _tcp_flag(self, value: str) -> List[str]:
        """One flag, or ``not`` and one flag."""
        *negation, flag = value.split(" ")
        try:
            choice("tcp flag", flag, TCP_FLAGS)
            if negation and negation != ["not"]:
                raise ValueError
        except ValueError:
            raise ValueError(f"tcp flag must be one of: {', '.join(TCP_FLAGS)}, or 'not' and one of them") from None
        return [*negation, flag]

    def _gre_inner_protocol(self, value: str) -> str:
        """A protocol name, or an ethertype number (``2048`` or ``0x0800``)."""
        if re.fullmatch(r"0x[0-9a-fA-F]{1,4}", value):
            return value
        names = self._listed("gre inner-proto", self._m().rule_values())
        try:
            if value.isdecimal():
                return number("gre inner-proto", value, ETHERTYPE)
            return choice("gre inner-proto", value, names)
        except ValueError:
            raise ValueError(
                f"gre inner-proto must be a number from {ETHERTYPE['min']} to {ETHERTYPE['max']}, "
                f"0x and one to four hex digits, or one of: {', '.join(names)}"
            ) from None

    def _route_type(self, value: str) -> str:
        self._choice("fib match route-type", value.removeprefix("!"))
        return value

    def _limit_rate(self, value: str) -> str:
        bounds = self._m().ranges()["limit_rate_count"]
        count, _, unit = value.partition("/")
        try:
            number("limit rate", count, bounds)
            choice("limit rate", unit, LIMIT_RATE_UNITS)
        except ValueError:
            raise ValueError(
                f"limit rate must be a number from {bounds['min']} to {bounds['max']}, "
                f"a slash and one of: {', '.join(LIMIT_RATE_UNITS)}"
            ) from None
        return value

    def _timeout(self, value: str) -> str:
        """A number and one unit (``30m``), in the unit's own bounds."""
        units = self._m().timeout_ranges()
        try:
            bounds = units[choice("timeout unit", value[-1:], tuple(units))]
        except ValueError:
            raise ValueError(
                f"timeout must be a number and one of the units {', '.join(units)}, such as 30m"
            ) from None
        number(f"timeout in {value[-1]}", value[:-1], bounds)
        return value

    def _weekdays(self, value: str) -> str:
        """Comma-separated full day names (a short name or an inverted day fails the commit)."""
        for day in value.split(","):
            choice("time weekdays", day, WEEKDAYS)
        return value

    # ========================================================================
    # Base chains (forward, input, output and the 1.5 raw chains)
    # ========================================================================

    def set_base_chain_rule(self, chain: str, rule_number: int) -> Self:
        """Create a rule in a base chain."""
        return self._set_rule(chain, rule_number, False)

    def delete_base_chain_rule(self, chain: str, rule_number: int) -> Self:
        """Delete a rule from a base chain."""
        return self._delete_rule(chain, rule_number, False)

    def set_base_chain_default_action(self, chain: str, value: str) -> Self:
        """Set the default action of a base chain."""
        return self.add_set(
            self._m().chain_path(chain, False, "default-action", self._default_action(chain, False, value))
        )

    def delete_base_chain_default_action(self, chain: str) -> Self:
        """Delete the default action of a base chain."""
        return self.add_delete(self._m().chain_path(chain, False, "default-action"))

    def set_base_chain_description(self, chain: str, value: str) -> Self:
        """Set the description of a base chain."""
        return self.add_set(self._m().chain_path(chain, False, "description", description(value)))

    def delete_base_chain_description(self, chain: str) -> Self:
        """Delete the description of a base chain."""
        return self.add_delete(self._m().chain_path(chain, False, "description"))

    def set_base_chain_default_log(self, chain: str) -> Self:
        """Log the packets the default action of a base chain handles."""
        return self.add_set(self._m().chain_path(chain, False, "default-log"))

    def delete_base_chain_default_log(self, chain: str) -> Self:
        """Stop logging the default action of a base chain."""
        return self.add_delete(self._m().chain_path(chain, False, "default-log"))

    def set_base_chain_default_jump_target(self, chain: str, value: str) -> Self:
        """Set the custom chain a base chain jumps to by default (1.5 prerouting raw)."""
        return self.add_set(self._m().chain_path(chain, False, "default-jump-target", self._chain_name(value)))

    def delete_base_chain_default_jump_target(self, chain: str) -> Self:
        """Delete the default jump target of a base chain."""
        return self.add_delete(self._m().chain_path(chain, False, "default-jump-target"))

    def set_base_chain_disable_conntrack(self, chain: str) -> Self:
        """Turn connection tracking off for a base chain (1.5)."""
        return self.add_set(self._m().chain_path(chain, False, "disable-conntrack"))

    def delete_base_chain_disable_conntrack(self, chain: str) -> Self:
        """Turn connection tracking on again for a base chain."""
        return self.add_delete(self._m().chain_path(chain, False, "disable-conntrack"))

    # ========================================================================
    # Custom chains
    # ========================================================================

    def set_custom_chain(self, chain_name: str) -> Self:
        """Create a custom chain."""
        return self.add_set(self._m().chain_path(chain_name, True))

    def delete_custom_chain(self, chain_name: str) -> Self:
        """Delete a custom chain and its rules."""
        return self.add_delete(self._m().chain_path(chain_name, True))

    def set_custom_chain_rule(self, chain_name: str, rule_number: int) -> Self:
        """Create a rule in a custom chain."""
        return self._set_rule(chain_name, rule_number, True)

    def delete_custom_chain_rule(self, chain_name: str, rule_number: int) -> Self:
        """Delete a rule from a custom chain."""
        return self._delete_rule(chain_name, rule_number, True)

    def set_custom_chain_default_action(self, chain_name: str, value: str) -> Self:
        """Set the default action of a custom chain."""
        return self.add_set(
            self._m().chain_path(chain_name, True, "default-action", self._default_action(chain_name, True, value))
        )

    def delete_custom_chain_default_action(self, chain_name: str) -> Self:
        """Delete the default action of a custom chain."""
        return self.add_delete(self._m().chain_path(chain_name, True, "default-action"))

    def set_custom_chain_description(self, chain_name: str, value: str) -> Self:
        """Set the description of a custom chain."""
        return self.add_set(self._m().chain_path(chain_name, True, "description", description(value)))

    def delete_custom_chain_description(self, chain_name: str) -> Self:
        """Delete the description of a custom chain."""
        return self.add_delete(self._m().chain_path(chain_name, True, "description"))

    def set_custom_chain_default_log(self, chain_name: str) -> Self:
        """Log the packets the default action of a custom chain handles."""
        return self.add_set(self._m().chain_path(chain_name, True, "default-log"))

    def delete_custom_chain_default_log(self, chain_name: str) -> Self:
        """Stop logging the default action of a custom chain."""
        return self.add_delete(self._m().chain_path(chain_name, True, "default-log"))

    def set_custom_chain_default_jump_target(self, chain_name: str, value: str) -> Self:
        """Set the custom chain a custom chain jumps to by default."""
        return self.add_set(self._m().chain_path(chain_name, True, "default-jump-target", self._chain_name(value)))

    def delete_custom_chain_default_jump_target(self, chain_name: str) -> Self:
        """Delete the default jump target of a custom chain."""
        return self.add_delete(self._m().chain_path(chain_name, True, "default-jump-target"))

    # ========================================================================
    # Rule: action and options
    # ========================================================================

    def set_rule_action(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the action."""
        return self._set_rule(chain, rule_number, is_custom, "action", self._action(chain, is_custom, value))

    def delete_rule_action(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the action."""
        return self._delete_rule(chain, rule_number, is_custom, "action")

    def set_rule_description(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the description."""
        return self._set_rule(chain, rule_number, is_custom, "description", description(value))

    def delete_rule_description(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the description."""
        return self._delete_rule(chain, rule_number, is_custom, "description")

    def set_rule_disable(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the disable flag."""
        return self._set_rule(chain, rule_number, is_custom, "disable")

    def delete_rule_disable(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the disable flag."""
        return self._delete_rule(chain, rule_number, is_custom, "disable")

    def set_rule_jump_target(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the jump target chain."""
        return self._set_rule(chain, rule_number, is_custom, "jump-target", self._chain_name(value))

    def delete_rule_jump_target(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the jump target chain."""
        return self._delete_rule(chain, rule_number, is_custom, "jump-target")

    def set_rule_offload_target(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the offload flowtable."""
        return self._set_rule(chain, rule_number, is_custom, "offload-target", word("offload-target", value))

    def delete_rule_offload_target(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the offload flowtable."""
        return self._delete_rule(chain, rule_number, is_custom, "offload-target")

    def set_rule_queue(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the queue number or range."""
        return self._set_rule(chain, rule_number, is_custom, "queue", self._number("queue", value))

    def delete_rule_queue(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the queue number or range."""
        return self._delete_rule(chain, rule_number, is_custom, "queue")

    def set_rule_queue_options(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one queue-options value."""
        return self._set_rule(chain, rule_number, is_custom, "queue-options", self._choice("queue-options", value))

    def delete_rule_queue_options(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one queue-options value."""
        return self._delete_rule(chain, rule_number, is_custom, "queue-options", value)

    def set_rule_synproxy_tcp_mss(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the synproxy TCP MSS."""
        return self._set_rule(
            chain, rule_number, is_custom, "synproxy tcp mss", self._number("synproxy tcp mss", value)
        )

    def delete_rule_synproxy_tcp_mss(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the synproxy TCP MSS."""
        return self._delete_rule(chain, rule_number, is_custom, "synproxy tcp mss")

    def set_rule_synproxy_tcp_window_scale(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the synproxy window scale."""
        return self._set_rule(
            chain, rule_number, is_custom, "synproxy tcp window-scale", self._number("synproxy tcp window-scale", value)
        )

    def delete_rule_synproxy_tcp_window_scale(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the synproxy window scale."""
        return self._delete_rule(chain, rule_number, is_custom, "synproxy tcp window-scale")

    def delete_rule_synproxy(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every synproxy option."""
        return self._delete_rule(chain, rule_number, is_custom, "synproxy")

    def set_rule_last_used(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the last-used marker."""
        return self._set_rule(chain, rule_number, is_custom, "last-used")

    def delete_rule_last_used(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the last-used marker."""
        return self._delete_rule(chain, rule_number, is_custom, "last-used")

    # ========================================================================
    # Rule: logging
    # ========================================================================

    def set_rule_log(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the log flag."""
        return self._set_rule(chain, rule_number, is_custom, "log")

    def delete_rule_log(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the log flag."""
        return self._delete_rule(chain, rule_number, is_custom, "log")

    def set_rule_log_options_group(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the NFLOG group."""
        return self._set_rule(
            chain, rule_number, is_custom, "log-options group", self._number("log-options group", value)
        )

    def delete_rule_log_options_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the NFLOG group."""
        return self._delete_rule(chain, rule_number, is_custom, "log-options group")

    def set_rule_log_options_queue_threshold(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the log queue threshold."""
        return self._set_rule(
            chain, rule_number, is_custom, "log-options queue-threshold",
            self._number("log-options queue-threshold", value),
        )

    def delete_rule_log_options_queue_threshold(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the log queue threshold."""
        return self._delete_rule(chain, rule_number, is_custom, "log-options queue-threshold")

    def set_rule_log_options_snapshot_length(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the logged packet length."""
        return self._set_rule(
            chain, rule_number, is_custom, "log-options snapshot-length",
            self._number("log-options snapshot-length", value),
        )

    def delete_rule_log_options_snapshot_length(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the logged packet length."""
        return self._delete_rule(chain, rule_number, is_custom, "log-options snapshot-length")

    def set_rule_log_options_level(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the log level."""
        return self._set_rule(
            chain, rule_number, is_custom, "log-options level", self._choice("log-options level", value)
        )

    def delete_rule_log_options_level(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the log level."""
        return self._delete_rule(chain, rule_number, is_custom, "log-options level")

    def delete_rule_log_options(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every log option."""
        return self._delete_rule(chain, rule_number, is_custom, "log-options")

    # ========================================================================
    # Rule: source
    # ========================================================================

    def set_rule_source_address(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source address."""
        return self._set_rule(chain, rule_number, is_custom, "source address", self._address("source address", value))

    def delete_rule_source_address(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source address."""
        return self._delete_rule(chain, rule_number, is_custom, "source address")

    def set_rule_source_address_mask(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source address mask."""
        return self._set_rule(
            chain, rule_number, is_custom, "source address-mask", self._address_mask("source address-mask", value)
        )

    def delete_rule_source_address_mask(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source address mask."""
        return self._delete_rule(chain, rule_number, is_custom, "source address-mask")

    def set_rule_source_fqdn(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source domain name."""
        return self._set_rule(chain, rule_number, is_custom, "source fqdn", fqdn("source fqdn", value))

    def delete_rule_source_fqdn(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source domain name."""
        return self._delete_rule(chain, rule_number, is_custom, "source fqdn")

    def set_rule_source_mac_address(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source MAC address."""
        return self._set_rule(
            chain, rule_number, is_custom, "source mac-address", self._mac_address("source mac-address", value)
        )

    def delete_rule_source_mac_address(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source MAC address."""
        return self._delete_rule(chain, rule_number, is_custom, "source mac-address")

    def set_rule_source_mac_address_mask(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the source MAC address mask."""
        return self._set_rule(
            chain, rule_number, is_custom, "source mac-address-mask", mac_address("source mac-address-mask", value)
        )

    def delete_rule_source_mac_address_mask(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source MAC address mask."""
        return self._delete_rule(chain, rule_number, is_custom, "source mac-address-mask")

    def set_rule_source_port(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source ports."""
        return self._set_rule(chain, rule_number, is_custom, "source port", self._ports("source port", value))

    def delete_rule_source_port(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source ports."""
        return self._delete_rule(chain, rule_number, is_custom, "source port")

    def set_rule_source_geoip_country(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one source country code value."""
        return self._set_rule(
            chain, rule_number, is_custom, "source geoip country-code", self._choice("source geoip country-code", value)
        )

    def delete_rule_source_geoip_country(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Delete one source country code value."""
        return self._delete_rule(chain, rule_number, is_custom, "source geoip country-code", value)

    def set_rule_source_geoip_asn(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one source AS number value."""
        return self._set_rule(
            chain, rule_number, is_custom, "source geoip asn", self._number("source geoip asn", value)
        )

    def delete_rule_source_geoip_asn(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one source AS number value."""
        return self._delete_rule(chain, rule_number, is_custom, "source geoip asn", value)

    def set_rule_source_geoip_inverse(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the inverted source GeoIP match."""
        return self._set_rule(chain, rule_number, is_custom, "source geoip inverse-match")

    def delete_rule_source_geoip_inverse(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the inverted source GeoIP match."""
        return self._delete_rule(chain, rule_number, is_custom, "source geoip inverse-match")

    def delete_rule_source_geoip(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every source GeoIP match."""
        return self._delete_rule(chain, rule_number, is_custom, "source geoip")

    def set_rule_source_group_address(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source address group."""
        return self._set_rule(
            chain, rule_number, is_custom, "source group address-group", self._group("address-group", value)
        )

    def delete_rule_source_group_address(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source address group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group address-group")

    def set_rule_source_group_dynamic_address(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the source dynamic-address group."""
        return self._set_rule(
            chain, rule_number, is_custom, "source group dynamic-address-group",
            self._group("dynamic-address-group", value),
        )

    def delete_rule_source_group_dynamic_address(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source dynamic-address group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group dynamic-address-group")

    def set_rule_source_group_domain(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source domain group."""
        return self._set_rule(
            chain, rule_number, is_custom, "source group domain-group", self._group("domain-group", value)
        )

    def delete_rule_source_group_domain(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source domain group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group domain-group")

    def set_rule_source_group_mac(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source mac group."""
        return self._set_rule(chain, rule_number, is_custom, "source group mac-group", self._group("mac-group", value))

    def delete_rule_source_group_mac(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source mac group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group mac-group")

    def set_rule_source_group_network(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source network group."""
        return self._set_rule(
            chain, rule_number, is_custom, "source group network-group", self._group("network-group", value)
        )

    def delete_rule_source_group_network(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source network group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group network-group")

    def set_rule_source_group_port(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source port group."""
        return self._set_rule(
            chain, rule_number, is_custom, "source group port-group", self._group("port-group", value)
        )

    def delete_rule_source_group_port(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source port group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group port-group")

    def set_rule_source_group_remote(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the source remote group."""
        return self._set_rule(
            chain, rule_number, is_custom, "source group remote-group", self._group("remote-group", value)
        )

    def delete_rule_source_group_remote(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source remote group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group remote-group")

    def delete_rule_source_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every source group."""
        return self._delete_rule(chain, rule_number, is_custom, "source group")

    def delete_rule_source(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every source match."""
        return self._delete_rule(chain, rule_number, is_custom, "source")

    # ========================================================================
    # Rule: destination
    # ========================================================================

    def set_rule_destination_address(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the destination address."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination address", self._address("destination address", value)
        )

    def delete_rule_destination_address(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination address."""
        return self._delete_rule(chain, rule_number, is_custom, "destination address")

    def set_rule_destination_address_mask(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination address mask."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination address-mask",
            self._address_mask("destination address-mask", value),
        )

    def delete_rule_destination_address_mask(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination address mask."""
        return self._delete_rule(chain, rule_number, is_custom, "destination address-mask")

    def set_rule_destination_fqdn(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the destination domain name."""
        return self._set_rule(chain, rule_number, is_custom, "destination fqdn", fqdn("destination fqdn", value))

    def delete_rule_destination_fqdn(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination domain name."""
        return self._delete_rule(chain, rule_number, is_custom, "destination fqdn")

    def set_rule_destination_mac_address(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination MAC address."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination mac-address",
            self._mac_address("destination mac-address", value),
        )

    def delete_rule_destination_mac_address(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination MAC address."""
        return self._delete_rule(chain, rule_number, is_custom, "destination mac-address")

    def set_rule_destination_mac_address_mask(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination MAC address mask."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination mac-address-mask",
            mac_address("destination mac-address-mask", value),
        )

    def delete_rule_destination_mac_address_mask(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination MAC address mask."""
        return self._delete_rule(chain, rule_number, is_custom, "destination mac-address-mask")

    def set_rule_destination_port(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the destination ports."""
        return self._set_rule(chain, rule_number, is_custom, "destination port", self._ports("destination port", value))

    def delete_rule_destination_port(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination ports."""
        return self._delete_rule(chain, rule_number, is_custom, "destination port")

    def set_rule_destination_geoip_country(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Add one destination country code value."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination geoip country-code",
            self._choice("destination geoip country-code", value),
        )

    def delete_rule_destination_geoip_country(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Delete one destination country code value."""
        return self._delete_rule(chain, rule_number, is_custom, "destination geoip country-code", value)

    def set_rule_destination_geoip_asn(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one destination AS number value."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination geoip asn", self._number("destination geoip asn", value)
        )

    def delete_rule_destination_geoip_asn(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Delete one destination AS number value."""
        return self._delete_rule(chain, rule_number, is_custom, "destination geoip asn", value)

    def set_rule_destination_geoip_inverse(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the inverted destination GeoIP match."""
        return self._set_rule(chain, rule_number, is_custom, "destination geoip inverse-match")

    def delete_rule_destination_geoip_inverse(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the inverted destination GeoIP match."""
        return self._delete_rule(chain, rule_number, is_custom, "destination geoip inverse-match")

    def delete_rule_destination_geoip(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every destination GeoIP match."""
        return self._delete_rule(chain, rule_number, is_custom, "destination geoip")

    def set_rule_destination_group_address(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination address group."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination group address-group", self._group("address-group", value)
        )

    def delete_rule_destination_group_address(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination address group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group address-group")

    def set_rule_destination_group_dynamic_address(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination dynamic-address group."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination group dynamic-address-group",
            self._group("dynamic-address-group", value),
        )

    def delete_rule_destination_group_dynamic_address(
        self, chain: str, rule_number: int, is_custom: bool = False
    ) -> Self:
        """Delete the destination dynamic-address group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group dynamic-address-group")

    def set_rule_destination_group_domain(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination domain group."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination group domain-group", self._group("domain-group", value)
        )

    def delete_rule_destination_group_domain(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination domain group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group domain-group")

    def set_rule_destination_group_mac(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the destination mac group."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination group mac-group", self._group("mac-group", value)
        )

    def delete_rule_destination_group_mac(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination mac group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group mac-group")

    def set_rule_destination_group_network(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination network group."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination group network-group", self._group("network-group", value)
        )

    def delete_rule_destination_group_network(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination network group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group network-group")

    def set_rule_destination_group_port(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination port group."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination group port-group", self._group("port-group", value)
        )

    def delete_rule_destination_group_port(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination port group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group port-group")

    def set_rule_destination_group_remote(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the destination remote group."""
        return self._set_rule(
            chain, rule_number, is_custom, "destination group remote-group", self._group("remote-group", value)
        )

    def delete_rule_destination_group_remote(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination remote group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group remote-group")

    def delete_rule_destination_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every destination group."""
        return self._delete_rule(chain, rule_number, is_custom, "destination group")

    def delete_rule_destination(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every destination match."""
        return self._delete_rule(chain, rule_number, is_custom, "destination")

    # ========================================================================
    # Rule: interfaces
    # ========================================================================

    def set_rule_inbound_interface_name(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the inbound interface."""
        return self._set_rule(
            chain, rule_number, is_custom, "inbound-interface name",
            self._negatable_word("inbound-interface name", value),
        )

    def delete_rule_inbound_interface_name(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the inbound interface."""
        return self._delete_rule(chain, rule_number, is_custom, "inbound-interface name")

    def set_rule_inbound_interface_group(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the inbound interface group."""
        return self._set_rule(
            chain, rule_number, is_custom, "inbound-interface group", self._group("interface-group", value)
        )

    def delete_rule_inbound_interface_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the inbound interface group."""
        return self._delete_rule(chain, rule_number, is_custom, "inbound-interface group")

    def delete_rule_inbound_interface(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the inbound interface match."""
        return self._delete_rule(chain, rule_number, is_custom, "inbound-interface")

    def set_rule_outbound_interface_name(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the outbound interface."""
        return self._set_rule(
            chain, rule_number, is_custom, "outbound-interface name",
            self._negatable_word("outbound-interface name", value),
        )

    def delete_rule_outbound_interface_name(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the outbound interface."""
        return self._delete_rule(chain, rule_number, is_custom, "outbound-interface name")

    def set_rule_outbound_interface_group(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the outbound interface group."""
        return self._set_rule(
            chain, rule_number, is_custom, "outbound-interface group", self._group("interface-group", value)
        )

    def delete_rule_outbound_interface_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the outbound interface group."""
        return self._delete_rule(chain, rule_number, is_custom, "outbound-interface group")

    def delete_rule_outbound_interface(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the outbound interface match."""
        return self._delete_rule(chain, rule_number, is_custom, "outbound-interface")

    # ========================================================================
    # Rule: protocol
    # ========================================================================

    def set_rule_protocol(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the protocol."""
        return self._set_rule(chain, rule_number, is_custom, "protocol", self._protocol(value))

    def delete_rule_protocol(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the protocol."""
        return self._delete_rule(chain, rule_number, is_custom, "protocol")

    def set_rule_tcp_flags(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Match one TCP flag (``syn``), or its absence (``not syn``)."""
        return self._set_rule(chain, rule_number, is_custom, "tcp flags", *self._tcp_flag(value))

    def delete_rule_tcp_flags(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every TCP flag match."""
        return self._delete_rule(chain, rule_number, is_custom, "tcp flags")

    def set_rule_tcp_mss(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the matched TCP MSS."""
        return self._set_rule(chain, rule_number, is_custom, "tcp mss", self._number("tcp mss", value))

    def delete_rule_tcp_mss(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the matched TCP MSS."""
        return self._delete_rule(chain, rule_number, is_custom, "tcp mss")

    def delete_rule_tcp(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every TCP match."""
        return self._delete_rule(chain, rule_number, is_custom, "tcp")

    def set_rule_icmp_code(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the ICMP code."""
        return self._set_rule(
            chain, rule_number, is_custom, f"{self._m().icmp_leaf} code",
            self._number(f"{self._m().icmp_leaf} code", value),
        )

    def delete_rule_icmp_code(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the ICMP code."""
        return self._delete_rule(chain, rule_number, is_custom, f"{self._m().icmp_leaf} code")

    def set_rule_icmp_type(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the ICMP type."""
        return self._set_rule(
            chain, rule_number, is_custom, f"{self._m().icmp_leaf} type",
            self._number(f"{self._m().icmp_leaf} type", value),
        )

    def delete_rule_icmp_type(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the ICMP type."""
        return self._delete_rule(chain, rule_number, is_custom, f"{self._m().icmp_leaf} type")

    def set_rule_icmp_type_name(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the ICMP type name."""
        return self._set_rule(
            chain, rule_number, is_custom, f"{self._m().icmp_leaf} type-name",
            self._choice(f"{self._m().icmp_leaf} type-name", value),
        )

    def delete_rule_icmp_type_name(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the ICMP type name."""
        return self._delete_rule(chain, rule_number, is_custom, f"{self._m().icmp_leaf} type-name")

    def delete_rule_icmp(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every ICMP match."""
        return self._delete_rule(chain, rule_number, is_custom, self._m().icmp_leaf)

    def set_rule_ttl_eq(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the match on a TTL or hop limit equal to the value."""
        return self._set_rule(
            chain, rule_number, is_custom, f"{self._m().hop_leaf} eq", self._number(f"{self._m().hop_leaf} eq", value)
        )

    def delete_rule_ttl_eq(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the match on a TTL or hop limit equal to the value."""
        return self._delete_rule(chain, rule_number, is_custom, f"{self._m().hop_leaf} eq")

    def set_rule_ttl_gt(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the match on a TTL or hop limit above the value."""
        return self._set_rule(
            chain, rule_number, is_custom, f"{self._m().hop_leaf} gt", self._number(f"{self._m().hop_leaf} gt", value)
        )

    def delete_rule_ttl_gt(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the match on a TTL or hop limit above the value."""
        return self._delete_rule(chain, rule_number, is_custom, f"{self._m().hop_leaf} gt")

    def set_rule_ttl_lt(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the match on a TTL or hop limit below the value."""
        return self._set_rule(
            chain, rule_number, is_custom, f"{self._m().hop_leaf} lt", self._number(f"{self._m().hop_leaf} lt", value)
        )

    def delete_rule_ttl_lt(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the match on a TTL or hop limit below the value."""
        return self._delete_rule(chain, rule_number, is_custom, f"{self._m().hop_leaf} lt")

    def delete_rule_ttl(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every TTL or hop limit match."""
        return self._delete_rule(chain, rule_number, is_custom, self._m().hop_leaf)

    def set_rule_gre_key(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the GRE key."""
        return self._set_rule(chain, rule_number, is_custom, "gre key", self._number("gre key", value))

    def delete_rule_gre_key(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the GRE key."""
        return self._delete_rule(chain, rule_number, is_custom, "gre key")

    def set_rule_gre_version(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the GRE version."""
        return self._set_rule(chain, rule_number, is_custom, "gre version", self._choice("gre version", value))

    def delete_rule_gre_version(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the GRE version."""
        return self._delete_rule(chain, rule_number, is_custom, "gre version")

    def set_rule_gre_inner_proto(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the GRE inner protocol."""
        return self._set_rule(chain, rule_number, is_custom, "gre inner-proto", self._gre_inner_protocol(value))

    def delete_rule_gre_inner_proto(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the GRE inner protocol."""
        return self._delete_rule(chain, rule_number, is_custom, "gre inner-proto")

    def set_rule_gre_flags_checksum(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the GRE checksum flag match."""
        return self._set_rule(chain, rule_number, is_custom, "gre flags checksum")

    def delete_rule_gre_flags_checksum(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the GRE checksum flag match."""
        return self._delete_rule(chain, rule_number, is_custom, "gre flags checksum")

    def set_rule_gre_flags_checksum_unset(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Match a clear GRE checksum flag."""
        return self._set_rule(chain, rule_number, is_custom, "gre flags checksum unset")

    def set_rule_gre_flags_key(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the GRE key flag match."""
        return self._set_rule(chain, rule_number, is_custom, "gre flags key")

    def delete_rule_gre_flags_key(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the GRE key flag match."""
        return self._delete_rule(chain, rule_number, is_custom, "gre flags key")

    def set_rule_gre_flags_key_unset(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Match a clear GRE key flag."""
        return self._set_rule(chain, rule_number, is_custom, "gre flags key unset")

    def set_rule_gre_flags_sequence(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the GRE sequence flag match."""
        return self._set_rule(chain, rule_number, is_custom, "gre flags sequence")

    def delete_rule_gre_flags_sequence(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the GRE sequence flag match."""
        return self._delete_rule(chain, rule_number, is_custom, "gre flags sequence")

    def set_rule_gre_flags_sequence_unset(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Match a clear GRE sequence flag."""
        return self._set_rule(chain, rule_number, is_custom, "gre flags sequence unset")

    def delete_rule_gre_flags(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every GRE flag match."""
        return self._delete_rule(chain, rule_number, is_custom, "gre flags")

    def delete_rule_gre(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every GRE match."""
        return self._delete_rule(chain, rule_number, is_custom, "gre")

    # ========================================================================
    # Rule: connection
    # ========================================================================

    def set_rule_state_established(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Match established connections."""
        return self._set_rule(chain, rule_number, is_custom, "state", "established")

    def delete_rule_state_established(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Stop matching established connections."""
        return self._delete_rule(chain, rule_number, is_custom, "state", "established")

    def set_rule_state_new(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Match new connections."""
        return self._set_rule(chain, rule_number, is_custom, "state", "new")

    def delete_rule_state_new(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Stop matching new connections."""
        return self._delete_rule(chain, rule_number, is_custom, "state", "new")

    def set_rule_state_related(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Match related connections."""
        return self._set_rule(chain, rule_number, is_custom, "state", "related")

    def delete_rule_state_related(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Stop matching related connections."""
        return self._delete_rule(chain, rule_number, is_custom, "state", "related")

    def set_rule_state_invalid(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Match invalid connections."""
        return self._set_rule(chain, rule_number, is_custom, "state", "invalid")

    def delete_rule_state_invalid(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Stop matching invalid connections."""
        return self._delete_rule(chain, rule_number, is_custom, "state", "invalid")

    def set_rule_connection_mark(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one connection mark value."""
        return self._set_rule(chain, rule_number, is_custom, "connection-mark", self._number("connection-mark", value))

    def delete_rule_connection_mark(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one connection mark value."""
        return self._delete_rule(chain, rule_number, is_custom, "connection-mark", value)

    def set_rule_connection_status_nat(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the NAT status."""
        return self._set_rule(
            chain, rule_number, is_custom, "connection-status nat", self._choice("connection-status nat", value)
        )

    def delete_rule_connection_status_nat(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the NAT status."""
        return self._delete_rule(chain, rule_number, is_custom, "connection-status nat")

    def delete_rule_connection_status(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the connection status match."""
        return self._delete_rule(chain, rule_number, is_custom, "connection-status")

    def set_rule_conntrack_helper(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one conntrack helper value."""
        return self._set_rule(
            chain, rule_number, is_custom, "conntrack-helper", self._choice("conntrack-helper", value)
        )

    def delete_rule_conntrack_helper(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one conntrack helper value."""
        return self._delete_rule(chain, rule_number, is_custom, "conntrack-helper", value)

    # ========================================================================
    # Rule: packet
    # ========================================================================

    def set_rule_dscp(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one DSCP value."""
        return self._set_rule(chain, rule_number, is_custom, "dscp", self._number("dscp", value))

    def delete_rule_dscp(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one DSCP value."""
        return self._delete_rule(chain, rule_number, is_custom, "dscp", value)

    def set_rule_dscp_exclude(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one excluded DSCP value."""
        return self._set_rule(chain, rule_number, is_custom, "dscp-exclude", self._number("dscp-exclude", value))

    def delete_rule_dscp_exclude(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one excluded DSCP value."""
        return self._delete_rule(chain, rule_number, is_custom, "dscp-exclude", value)

    def set_rule_fragment_match_frag(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the match on later fragments."""
        return self._set_rule(chain, rule_number, is_custom, "fragment match-frag")

    def delete_rule_fragment_match_frag(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the match on later fragments."""
        return self._delete_rule(chain, rule_number, is_custom, "fragment match-frag")

    def set_rule_fragment_match_non_frag(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the match on first fragments and whole packets."""
        return self._set_rule(chain, rule_number, is_custom, "fragment match-non-frag")

    def delete_rule_fragment_match_non_frag(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the match on first fragments and whole packets."""
        return self._delete_rule(chain, rule_number, is_custom, "fragment match-non-frag")

    def delete_rule_fragment(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the fragment match."""
        return self._delete_rule(chain, rule_number, is_custom, "fragment")

    def set_rule_mark(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the matched packet mark."""
        return self._set_rule(chain, rule_number, is_custom, "mark", self._number("mark", value))

    def delete_rule_mark(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the matched packet mark."""
        return self._delete_rule(chain, rule_number, is_custom, "mark")

    def set_rule_packet_length(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one packet length value."""
        return self._set_rule(chain, rule_number, is_custom, "packet-length", self._number("packet-length", value))

    def delete_rule_packet_length(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one packet length value."""
        return self._delete_rule(chain, rule_number, is_custom, "packet-length", value)

    def set_rule_packet_length_exclude(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one excluded packet length value."""
        return self._set_rule(
            chain, rule_number, is_custom, "packet-length-exclude", self._number("packet-length-exclude", value)
        )

    def delete_rule_packet_length_exclude(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Delete one excluded packet length value."""
        return self._delete_rule(chain, rule_number, is_custom, "packet-length-exclude", value)

    def set_rule_packet_type(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the packet type."""
        return self._set_rule(chain, rule_number, is_custom, "packet-type", self._choice("packet-type", value))

    def delete_rule_packet_type(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the packet type."""
        return self._delete_rule(chain, rule_number, is_custom, "packet-type")

    def set_rule_ipsec_match_ipsec(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the IPsec match-ipsec match."""
        return self._set_rule(chain, rule_number, is_custom, "ipsec match-ipsec")

    def delete_rule_ipsec_match_ipsec(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the IPsec match-ipsec match."""
        return self._delete_rule(chain, rule_number, is_custom, "ipsec match-ipsec")

    def set_rule_ipsec_match_none(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the IPsec match-none match."""
        return self._set_rule(chain, rule_number, is_custom, "ipsec match-none")

    def delete_rule_ipsec_match_none(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the IPsec match-none match."""
        return self._delete_rule(chain, rule_number, is_custom, "ipsec match-none")

    def set_rule_ipsec_match_ipsec_in(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the IPsec match-ipsec-in match."""
        return self._set_rule(chain, rule_number, is_custom, "ipsec match-ipsec-in")

    def delete_rule_ipsec_match_ipsec_in(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the IPsec match-ipsec-in match."""
        return self._delete_rule(chain, rule_number, is_custom, "ipsec match-ipsec-in")

    def set_rule_ipsec_match_none_in(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the IPsec match-none-in match."""
        return self._set_rule(chain, rule_number, is_custom, "ipsec match-none-in")

    def delete_rule_ipsec_match_none_in(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the IPsec match-none-in match."""
        return self._delete_rule(chain, rule_number, is_custom, "ipsec match-none-in")

    def set_rule_ipsec_match_ipsec_out(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the IPsec match-ipsec-out match."""
        return self._set_rule(chain, rule_number, is_custom, "ipsec match-ipsec-out")

    def delete_rule_ipsec_match_ipsec_out(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the IPsec match-ipsec-out match."""
        return self._delete_rule(chain, rule_number, is_custom, "ipsec match-ipsec-out")

    def set_rule_ipsec_match_none_out(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Set the IPsec match-none-out match."""
        return self._set_rule(chain, rule_number, is_custom, "ipsec match-none-out")

    def delete_rule_ipsec_match_none_out(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the IPsec match-none-out match."""
        return self._delete_rule(chain, rule_number, is_custom, "ipsec match-none-out")

    def delete_rule_ipsec(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every IPsec match."""
        return self._delete_rule(chain, rule_number, is_custom, "ipsec")

    def set_rule_fib_lookup(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Add one FIB lookup value."""
        return self._set_rule(chain, rule_number, is_custom, "fib lookup", self._choice("fib lookup", value))

    def delete_rule_fib_lookup(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Delete one FIB lookup value."""
        return self._delete_rule(chain, rule_number, is_custom, "fib lookup", value)

    def set_rule_fib_match_route_type(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the FIB route type."""
        return self._set_rule(chain, rule_number, is_custom, "fib match route-type", self._route_type(value))

    def delete_rule_fib_match_route_type(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the FIB route type."""
        return self._delete_rule(chain, rule_number, is_custom, "fib match route-type")

    def delete_rule_fib(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the FIB match."""
        return self._delete_rule(chain, rule_number, is_custom, "fib")

    # ========================================================================
    # Rule: rate and time
    # ========================================================================

    def set_rule_limit_rate(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the rate limit."""
        return self._set_rule(chain, rule_number, is_custom, "limit rate", self._limit_rate(value))

    def delete_rule_limit_rate(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the rate limit."""
        return self._delete_rule(chain, rule_number, is_custom, "limit rate")

    def set_rule_limit_burst(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the burst above the rate limit."""
        return self._set_rule(chain, rule_number, is_custom, "limit burst", self._number("limit burst", value))

    def delete_rule_limit_burst(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the burst above the rate limit."""
        return self._delete_rule(chain, rule_number, is_custom, "limit burst")

    def delete_rule_limit(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the rate limit."""
        return self._delete_rule(chain, rule_number, is_custom, "limit")

    def set_rule_recent_count(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the recent connection count."""
        return self._set_rule(chain, rule_number, is_custom, "recent count", self._number("recent count", value))

    def delete_rule_recent_count(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the recent connection count."""
        return self._delete_rule(chain, rule_number, is_custom, "recent count")

    def set_rule_recent_time(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the recent connection period."""
        return self._set_rule(chain, rule_number, is_custom, "recent time", self._choice("recent time", value))

    def delete_rule_recent_time(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the recent connection period."""
        return self._delete_rule(chain, rule_number, is_custom, "recent time")

    def delete_rule_recent(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the recent connection match."""
        return self._delete_rule(chain, rule_number, is_custom, "recent")

    def set_rule_time_startdate(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the start date."""
        return self._set_rule(chain, rule_number, is_custom, "time startdate", iso_date("time startdate", value))

    def delete_rule_time_startdate(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the start date."""
        return self._delete_rule(chain, rule_number, is_custom, "time startdate")

    def set_rule_time_stopdate(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the stop date."""
        return self._set_rule(chain, rule_number, is_custom, "time stopdate", iso_date("time stopdate", value))

    def delete_rule_time_stopdate(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the stop date."""
        return self._delete_rule(chain, rule_number, is_custom, "time stopdate")

    def set_rule_time_starttime(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the start time."""
        return self._set_rule(chain, rule_number, is_custom, "time starttime", clock_time("time starttime", value))

    def delete_rule_time_starttime(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the start time."""
        return self._delete_rule(chain, rule_number, is_custom, "time starttime")

    def set_rule_time_stoptime(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the stop time."""
        return self._set_rule(chain, rule_number, is_custom, "time stoptime", clock_time("time stoptime", value))

    def delete_rule_time_stoptime(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the stop time."""
        return self._delete_rule(chain, rule_number, is_custom, "time stoptime")

    def set_rule_time_weekdays(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the weekdays."""
        return self._set_rule(chain, rule_number, is_custom, "time weekdays", self._weekdays(value))

    def delete_rule_time_weekdays(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the weekdays."""
        return self._delete_rule(chain, rule_number, is_custom, "time weekdays")

    def delete_rule_time(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every time match."""
        return self._delete_rule(chain, rule_number, is_custom, "time")

    # ========================================================================
    # Rule: changes to the packet
    # ========================================================================

    def set_rule_set_connection_mark(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the connection mark to set."""
        return self._set_rule(
            chain, rule_number, is_custom, "set connection-mark", self._number("set connection-mark", value)
        )

    def delete_rule_set_connection_mark(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the connection mark to set."""
        return self._delete_rule(chain, rule_number, is_custom, "set connection-mark")

    def set_rule_set_dscp(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the DSCP to set."""
        return self._set_rule(chain, rule_number, is_custom, "set dscp", self._number("set dscp", value))

    def delete_rule_set_dscp(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the DSCP to set."""
        return self._delete_rule(chain, rule_number, is_custom, "set dscp")

    def set_rule_set_mark(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the packet mark to set."""
        return self._set_rule(chain, rule_number, is_custom, "set mark", self._number("set mark", value))

    def delete_rule_set_mark(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the packet mark to set."""
        return self._delete_rule(chain, rule_number, is_custom, "set mark")

    def set_rule_set_tcp_mss(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the TCP MSS to set."""
        return self._set_rule(chain, rule_number, is_custom, "set tcp-mss", self._number("set tcp-mss", value))

    def delete_rule_set_tcp_mss(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the TCP MSS to set."""
        return self._delete_rule(chain, rule_number, is_custom, "set tcp-mss")

    def set_rule_set_ttl(self, chain: str, rule_number: int, value: str, is_custom: bool = False) -> Self:
        """Set the TTL or hop limit to set."""
        return self._set_rule(
            chain, rule_number, is_custom, f"set {self._m().hop_leaf}", self._number(f"set {self._m().hop_leaf}", value)
        )

    def delete_rule_set_ttl(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the TTL or hop limit to set."""
        return self._delete_rule(chain, rule_number, is_custom, f"set {self._m().hop_leaf}")

    def delete_rule_set(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete every change to the packet."""
        return self._delete_rule(chain, rule_number, is_custom, "set")

    # ========================================================================
    # Rule: dynamic address groups
    # ========================================================================

    def set_rule_add_address_to_group_src_group(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the dynamic group the source address joins."""
        return self._set_rule(
            chain, rule_number, is_custom, "add-address-to-group source-address address-group",
            self._group_name("address-group", value),
        )

    def delete_rule_add_address_to_group_src_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the dynamic group the source address joins."""
        return self._delete_rule(chain, rule_number, is_custom, "add-address-to-group source-address address-group")

    def set_rule_add_address_to_group_src_timeout(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set how long the source address stays in the group."""
        return self._set_rule(
            chain, rule_number, is_custom, "add-address-to-group source-address timeout", self._timeout(value)
        )

    def delete_rule_add_address_to_group_src_timeout(
        self, chain: str, rule_number: int, is_custom: bool = False
    ) -> Self:
        """Delete how long the source address stays in the group."""
        return self._delete_rule(chain, rule_number, is_custom, "add-address-to-group source-address timeout")

    def delete_rule_add_address_to_group_src(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the source address entry."""
        return self._delete_rule(chain, rule_number, is_custom, "add-address-to-group source-address")

    def set_rule_add_address_to_group_dst_group(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set the dynamic group the destination address joins."""
        return self._set_rule(
            chain, rule_number, is_custom, "add-address-to-group destination-address address-group",
            self._group_name("address-group", value),
        )

    def delete_rule_add_address_to_group_dst_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the dynamic group the destination address joins."""
        return self._delete_rule(
            chain, rule_number, is_custom, "add-address-to-group destination-address address-group"
        )

    def set_rule_add_address_to_group_dst_timeout(
        self, chain: str, rule_number: int, value: str, is_custom: bool = False
    ) -> Self:
        """Set how long the destination address stays in the group."""
        return self._set_rule(
            chain, rule_number, is_custom, "add-address-to-group destination-address timeout", self._timeout(value)
        )

    def delete_rule_add_address_to_group_dst_timeout(
        self, chain: str, rule_number: int, is_custom: bool = False
    ) -> Self:
        """Delete how long the destination address stays in the group."""
        return self._delete_rule(chain, rule_number, is_custom, "add-address-to-group destination-address timeout")

    def delete_rule_add_address_to_group_dst(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete the destination address entry."""
        return self._delete_rule(chain, rule_number, is_custom, "add-address-to-group destination-address")

    def delete_rule_add_address_to_group(self, chain: str, rule_number: int, is_custom: bool = False) -> Self:
        """Delete both dynamic group entries."""
        return self._delete_rule(chain, rule_number, is_custom, "add-address-to-group")

    # ========================================================================
    # Capabilities
    # ========================================================================

    def get_capabilities(self) -> Dict[str, Any]:
        """Chains, rule nodes, value lists and bounds of this device and family.

        The screen shows a control when its node is listed for the chain;
        ``name`` holds the lists of every custom chain.
        """
        mapper = self._m()
        chains: Tuple[str, ...] = (*mapper.base_chains(), NAMED_CHAIN)
        return {
            "version": self.version,
            "family": self.family,
            "base_chains": list(mapper.base_chains()),
            "chain_nodes": {chain: sorted(mapper.chain_nodes(chain)) for chain in chains},
            "rule_nodes": {chain: sorted(mapper.rule_nodes(chain)) for chain in chains},
            "actions": {chain: list(mapper.action_values(chain)) for chain in chains},
            "default_actions": {chain: list(mapper.default_action_values(chain)) for chain in chains},
            "protocols": list(mapper.protocol_values()),
            "port_protocols": list(mapper.port_protocols()),
            "tcp_protocols": list(mapper.tcp_protocols()),
            "icmp_protocols": list(mapper.icmp_protocols()),
            "gre_protocols": list(mapper.gre_protocols()),
            "states": list(STATES),
            "tcp_flags": list(TCP_FLAGS),
            "weekdays": list(WEEKDAYS),
            "limit_rate_units": list(LIMIT_RATE_UNITS),
            "timeout_ranges": mapper.timeout_ranges(),
            "values": {node: list(values) for node, values in mapper.rule_values().items()},
            "ranges": mapper.ranges(),
            "span_nodes": list(SPAN_NODES),
            "chain_name_pattern": CHAIN_NAME_PATTERN,
        }
