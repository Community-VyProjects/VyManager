"""Read-model for ``service dhcpv6-server``.

Mappers own the VyOS tree shape. The router returns ``parse_config`` as the
GET /vyos/dhcpv6-server/config payload and does not walk the tree.

Option containers come from the mapper (1.4 ``common-options`` and direct
subnet options, 1.5 ``option``). Leaves with ``multi:`` on either lab parse as
lists, so a 1.4 static-mapping address is a list of at most one element.
"""

from typing import Any, Dict, List, Optional, Sequence

from .dhcpv6_server import RANGE, SHARED_NETWORK, STATIC_MAPPING, SUBNET


def parse_multi(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, dict):
        return sorted(value.keys())
    return [str(value)]


def parse_int(value: Any) -> Optional[int]:
    if value is None:
        return None
    try:
        return int(value)
    except (ValueError, TypeError):
        return None


def parse_scalar(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, list):
        return str(value[0]) if value else None
    return str(value)


def _dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _tagged(value: Any) -> List[Any]:
    """(tag, children) pairs of a tag node, children always a dict."""
    return [(tag, _dict(children)) for tag, children in _dict(value).items()]


def _container(node: Dict[str, Any], prefix: Optional[Sequence[str]]) -> Dict[str, Any]:
    """The option container below ``node``; empty when the scope has none."""
    if prefix is None:
        return {}
    current = node
    for part in prefix:
        current = _dict(current.get(part))
    return current


def parse_options(container: Dict[str, Any]) -> Dict[str, Any]:
    tftp = _dict(_dict(container.get("vendor-option")).get("cisco")).get("tftp-server")
    return {
        "name_servers": parse_multi(container.get("name-server")),
        "domain_search": parse_multi(container.get("domain-search")),
        "info_refresh_time": parse_int(container.get("info-refresh-time")),
        "capwap_controller": parse_scalar(container.get("capwap-controller")),
        "captive_portal": parse_scalar(container.get("captive-portal")),
        "time_zone": parse_scalar(container.get("time-zone")),
        "nis_domain": parse_scalar(container.get("nis-domain")),
        "nisplus_domain": parse_scalar(container.get("nisplus-domain")),
        "nis_servers": parse_multi(container.get("nis-server")),
        "nisplus_servers": parse_multi(container.get("nisplus-server")),
        "sip_servers": parse_multi(container.get("sip-server")),
        "sntp_servers": parse_multi(container.get("sntp-server")),
        "cisco_tftp_servers": parse_multi(tftp),
    }


def _address_ranges(mapper: Any, subnet: Dict[str, Any]) -> List[Dict[str, Any]]:
    """1.5 named ranges and 1.4 address-range entries, one list."""
    prefix = mapper.OPTION_CONTAINERS.get(RANGE)
    ranges = []
    for range_id, data in _tagged(subnet.get("range")):
        ranges.append(
            {
                "range_id": range_id,
                "start": parse_scalar(data.get("start")),
                "stop": parse_scalar(data.get("stop")),
                "prefix": parse_scalar(data.get("prefix")),
                "temporary": False,
                "options": parse_options(_container(data, prefix)),
            }
        )
    classic = _dict(subnet.get("address-range"))
    empty = parse_options({})
    for start, data in _tagged(classic.get("start")):
        ranges.append(
            {
                "range_id": f"start_{start}",
                "start": start,
                "stop": parse_scalar(data.get("stop")),
                "prefix": None,
                "temporary": False,
                "options": dict(empty),
            }
        )
    for prefix_value, data in _tagged(classic.get("prefix")):
        ranges.append(
            {
                "range_id": f"prefix_{prefix_value}",
                "start": None,
                "stop": None,
                "prefix": prefix_value,
                "temporary": "temporary" in data,
                "options": dict(empty),
            }
        )
    return ranges


def _prefix_delegations(subnet: Dict[str, Any]) -> List[Dict[str, Any]]:
    """1.5 ``prefix`` entries and 1.4 ``start`` entries, one list."""
    pd = _dict(subnet.get("prefix-delegation"))
    rows = []
    for prefix, data in _tagged(pd.get("prefix")):
        rows.append(
            {
                "prefix": prefix,
                "delegated_length": parse_int(data.get("delegated-length")),
                "prefix_length": parse_int(data.get("prefix-length")),
                "excluded_prefix": parse_scalar(data.get("excluded-prefix")),
                "excluded_prefix_length": parse_int(data.get("excluded-prefix-length")),
                "start": None,
                "stop": None,
            }
        )
    for start, data in _tagged(pd.get("start")):
        rows.append(
            {
                "prefix": None,
                "delegated_length": None,
                "prefix_length": parse_int(data.get("prefix-length")),
                "excluded_prefix": None,
                "excluded_prefix_length": None,
                "start": start,
                "stop": parse_scalar(data.get("stop")),
            }
        )
    return rows


def _static_mappings(mapper: Any, subnet: Dict[str, Any]) -> List[Dict[str, Any]]:
    prefix = mapper.OPTION_CONTAINERS.get(STATIC_MAPPING)
    return [
        {
            "name": name,
            "disabled": "disable" in data,
            "duid": parse_scalar(data.get(mapper.DUID_LEAF)),
            "mac": parse_scalar(data.get("mac")),
            "ipv6_addresses": parse_multi(data.get("ipv6-address")),
            "ipv6_prefixes": parse_multi(data.get("ipv6-prefix")),
            "options": parse_options(_container(data, prefix)),
        }
        for name, data in _tagged(subnet.get("static-mapping"))
    ]


def _subnet(mapper: Any, cidr: str, data: Dict[str, Any]) -> Dict[str, Any]:
    lease = _dict(data.get("lease-time"))
    return {
        "subnet": cidr,
        "subnet_id": parse_int(data.get("subnet-id")),
        "interface": parse_scalar(data.get("interface")),
        "lease_default": parse_int(lease.get("default")),
        "lease_minimum": parse_int(lease.get("minimum")),
        "lease_maximum": parse_int(lease.get("maximum")),
        "options": parse_options(_container(data, mapper.OPTION_CONTAINERS.get(SUBNET))),
        "address_ranges": _address_ranges(mapper, data),
        "prefix_delegations": _prefix_delegations(data),
        "static_mappings": _static_mappings(mapper, data),
    }


def _shared_network(mapper: Any, name: str, data: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": name,
        "description": parse_scalar(data.get("description")),
        "disabled": "disable" in data,
        "interface": parse_scalar(data.get("interface")),
        "options": parse_options(_container(data, mapper.OPTION_CONTAINERS.get(SHARED_NETWORK))),
        "subnets": [_subnet(mapper, cidr, sub) for cidr, sub in _tagged(data.get("subnet"))],
    }


def _empty() -> Dict[str, Any]:
    return {
        "configured": False,
        "disabled": False,
        "disable_route_autoinstall": False,
        "preference": None,
        "log_level": None,
        "global_name_servers": [],
        "listen_interfaces": [],
        "shared_networks": [],
        "total_subnets": 0,
        "total_static_mappings": 0,
    }


def parse_config(mapper: Any, full_config: Dict[str, Any]) -> Dict[str, Any]:
    """Normalise the full VyOS config into the GET /vyos/dhcpv6-server/config payload."""
    service = _dict(_dict(full_config).get("service"))
    if "dhcpv6-server" not in service:
        return _empty()
    raw = _dict(service.get("dhcpv6-server"))
    networks = [_shared_network(mapper, name, data) for name, data in _tagged(raw.get("shared-network-name"))]
    subnets = [subnet for network in networks for subnet in network["subnets"]]
    return {
        "configured": True,
        "disabled": "disable" in raw,
        "disable_route_autoinstall": "disable-route-autoinstall" in raw,
        "preference": parse_int(raw.get("preference")),
        "log_level": parse_scalar(raw.get("log-level")),
        "global_name_servers": parse_multi(_dict(raw.get("global-parameters")).get("name-server")),
        "listen_interfaces": parse_multi(raw.get("listen-interface")),
        "shared_networks": networks,
        "total_subnets": len(subnets),
        "total_static_mappings": sum(len(subnet["static_mappings"]) for subnet in subnets),
    }
