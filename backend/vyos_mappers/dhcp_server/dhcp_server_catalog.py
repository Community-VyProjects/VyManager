"""Version-aware catalog of DHCP server leaves the dedicated methods do not cover.

Path placement comes from the 1.4 and 1.5 lab template trees. A leaf that a
version never had raises on set and on delete. Leaves that already have a
dedicated subnet or shared-network method stay out of that scope so the
existing form does not grow a second control for the same node.

The catalog carries no display text. The screen names a leaf by its token
(``catalog.labels`` in the ``dhcpServer`` message catalog) and a group by its
key (the ``groupLabels`` table of ``DhcpCatalogFields.tsx``), so every locale
has them.
"""

from typing import Any, Dict, List, Optional, Sequence, Tuple

from vyos_builders.value_checks import choice, supported
from vyos_mappers.system.time_zones import TIME_ZONES

VersionKey = str
Scope = str
RelPath = Tuple[str, ...]

SCOPES = ("global", "shared-network", "subnet", "range", "static-mapping")

# Subnet leaves the Create/Edit form already writes. Still offered on range
# and static-mapping, where those forms have no option fields.
_SUBNET_ALREADY_WIRED = frozenset({
    "bootfile-name",
    "bootfile-server",
    "client-prefix-length",
    "default-router",
    "domain-name",
    "domain-search",
    "name-server",
    "ntp-server",
    "tftp-server-name",
    "time-offset",
    "time-server",
    "wins-server",
    "wpad-url",
})

# Shared-network leaves with dedicated methods. The network editor writes
# those through the existing ops, not the catalog.
_NETWORK_ALREADY_WIRED = frozenset({
    "name-server",
    "domain-name",
    "domain-search",
})


class CatalogLeaf:
    def __init__(
        self,
        token: str,
        kind: str,
        paths: Dict[VersionKey, Dict[Scope, RelPath]],
        choices: Tuple[str, ...] = (),
        group: str = "options",
        sample: Tuple[str, ...] = (),
    ) -> None:
        self.token = token
        self.kind = kind
        self.paths = paths
        self.choices = choices
        self.group = group
        self.sample = sample

    def rel(self, key: VersionKey, scope: str) -> Optional[RelPath]:
        return self.paths.get(key, {}).get(scope)


def _opt(name: str) -> Dict[VersionKey, Dict[Scope, RelPath]]:
    """1.5 option child at every named scope. No 1.4 path."""
    rel = ("option", name)
    return {
        "1.5": {
            "shared-network": rel,
            "subnet": rel,
            "range": rel,
            "static-mapping": rel,
        }
    }


def _both_subnet_direct(name: str, *, network_14: bool = False) -> Dict[VersionKey, Dict[Scope, RelPath]]:
    """1.4 direct child of subnet (and shared-network when that tree has it).

    1.5 puts the same token under option at every scope.
    """
    paths: Dict[VersionKey, Dict[Scope, RelPath]] = {
        "1.4": {"subnet": (name,)},
        "1.5": {
            "shared-network": ("option", name),
            "subnet": ("option", name),
            "range": ("option", name),
            "static-mapping": ("option", name),
        },
    }
    if network_14:
        paths["1.4"]["shared-network"] = (name,)
    return paths


def _nested_unifi() -> Dict[VersionKey, Dict[Scope, RelPath]]:
    tail = ("vendor-option", "ubiquiti", "unifi-controller")
    return {
        "1.4": {"subnet": tail},
        "1.5": {
            "shared-network": ("option",) + tail,
            "subnet": ("option",) + tail,
            "range": ("option",) + tail,
            "static-mapping": ("option",) + tail,
        },
    }


def _ddns(field: str) -> Dict[VersionKey, Dict[Scope, RelPath]]:
    rel = ("dynamic-dns-update", field)
    return {"1.5": {"shared-network": rel, "subnet": rel}}


def _leaf(
    token: str,
    kind: str,
    paths: Dict[VersionKey, Dict[Scope, RelPath]],
    choices: Tuple[str, ...] = (),
    group: str = "options",
    sample: Tuple[str, ...] = (),
) -> CatalogLeaf:
    return CatalogLeaf(token, kind, paths, choices, group, sample)


ENABLE = ("enable", "disable")

# Numeric bounds from the lab validators, the same in every scope that has the leaf.
# time-offset takes any signed number, so it has no bounds.
LEAF_RANGES: Dict[str, Dict[str, int]] = {
    "bootfile-size": {"min": 1, "max": 16},
    "ipv6-only-preferred": {"min": 0, "max": 4294967295},
    "interface-mtu": {"min": 576, "max": 16000},
    "client-prefix-length": {"min": 0, "max": 32},
    "ttl-percent": {"min": 1, "max": 100},
}

LEAVES: Tuple[CatalogLeaf, ...] = (
    _leaf(
        "ignore-client-id",
        "flag",
        {"1.5": {"subnet": ("ignore-client-id",)}},
        group="subnet",
    ),
    _leaf(
        "client-class",
        "text",
        {
            "1.5": {
                "subnet": ("client-class",),
                "range": ("client-class",),
            }
        },
        sample=("LAN",),
    ),
    _leaf(
        "ip-forwarding",
        "flag",
        _both_subnet_direct("ip-forwarding"),
    ),
    _leaf(
        "bootfile-size",
        "text",
        _both_subnet_direct("bootfile-size"),
        sample=("4",),
    ),
    _leaf(
        "ipv6-only-preferred",
        "text",
        _both_subnet_direct("ipv6-only-preferred"),
        sample=("3600",),
    ),
    _leaf(
        "pop-server",
        "multi",
        _both_subnet_direct("pop-server"),
        sample=("192.0.2.10",),
    ),
    _leaf(
        "smtp-server",
        "multi",
        _both_subnet_direct("smtp-server"),
        sample=("192.0.2.11",),
    ),
    _leaf(
        "server-identifier",
        "text",
        _both_subnet_direct("server-identifier"),
        sample=("192.0.2.1",),
    ),
    _leaf(
        "static-route",
        "route",
        _both_subnet_direct("static-route"),
        sample=("10.0.0.0/24", "192.0.2.1"),
    ),
    _leaf(
        "unifi-controller",
        "text",
        _nested_unifi(),
        sample=("192.0.2.20",),
    ),
    _leaf(
        "captive-portal",
        "text",
        _opt("captive-portal"),
        sample=("http://portal.example/api",),
    ),
    _leaf(
        "capwap-controller",
        "text",
        _opt("capwap-controller"),
        sample=("192.0.2.30",),
    ),
    _leaf(
        "interface-mtu",
        "text",
        _opt("interface-mtu"),
        sample=("1500",),
    ),
    _leaf(
        "time-zone",
        "text",
        _opt("time-zone"),
        # Lab ``allowed:`` is ``timedatectl list-timezones``, the list ``system time-zone`` takes.
        choices=TIME_ZONES,
        sample=("UTC",),
    ),
    _leaf(
        "bootfile-name",
        "text",
        _opt("bootfile-name"),
        sample=("pxelinux.0",),
    ),
    _leaf(
        "bootfile-server",
        "text",
        _opt("bootfile-server"),
        sample=("192.0.2.40",),
    ),
    _leaf(
        "client-prefix-length",
        "text",
        _opt("client-prefix-length"),
        sample=("24",),
    ),
    _leaf(
        "default-router",
        "text",
        _opt("default-router"),
        sample=("192.0.2.1",),
    ),
    _leaf(
        "domain-name",
        "text",
        _opt("domain-name"),
        sample=("example.com",),
    ),
    _leaf(
        "domain-search",
        "multi",
        _opt("domain-search"),
        sample=("example.com",),
    ),
    _leaf(
        "name-server",
        "multi",
        _opt("name-server"),
        sample=("192.0.2.53",),
    ),
    _leaf(
        "ntp-server",
        "multi",
        _both_subnet_direct("ntp-server", network_14=True),
        sample=("192.0.2.123",),
    ),
    _leaf(
        "tftp-server-name",
        "text",
        _opt("tftp-server-name"),
        sample=("tftp.example.com",),
    ),
    _leaf(
        "time-offset",
        "text",
        _opt("time-offset"),
        sample=("3600",),
    ),
    _leaf(
        "time-server",
        "multi",
        _opt("time-server"),
        sample=("192.0.2.123",),
    ),
    _leaf(
        "wins-server",
        "multi",
        _opt("wins-server"),
        sample=("192.0.2.12",),
    ),
    _leaf(
        "wpad-url",
        "text",
        _opt("wpad-url"),
        sample=("http://wpad.example/wpad.dat",),
    ),
    _leaf(
        "subnet-parameters",
        "multi",
        {"1.4": {"subnet": ("subnet-parameters",)}},
        group="parameters",
        sample=("ping-timeout",),
    ),
    _leaf(
        "shared-network-parameters",
        "multi",
        {"1.4": {"shared-network": ("shared-network-parameters",)}},
        group="parameters",
        sample=("authoritative",),
    ),
    _leaf(
        "static-mapping-parameters",
        "multi",
        {"1.4": {"static-mapping": ("static-mapping-parameters",)}},
        group="parameters",
        sample=("ddns-hostname",),
    ),
    _leaf(
        "global-parameters",
        "multi",
        {"1.4": {"global": ("global-parameters",)}},
        group="parameters",
        sample=("authoritative",),
    ),
    _leaf(
        "log-level",
        "text",
        {"1.5": {"global": ("log-level",)}},
        choices=("fatal", "error", "warn", "info", "debug"),
        group="server",
        sample=("info",),
    ),
    _leaf(
        "send-updates",
        "text",
        _ddns("send-updates"),
        choices=ENABLE,
        group="dynamic-dns",
        sample=("enable",),
    ),
    _leaf(
        "conflict-resolution",
        "text",
        _ddns("conflict-resolution"),
        choices=ENABLE,
        group="dynamic-dns",
        sample=("enable",),
    ),
    _leaf(
        "override-client-update",
        "text",
        _ddns("override-client-update"),
        choices=ENABLE,
        group="dynamic-dns",
        sample=("disable",),
    ),
    _leaf(
        "override-no-update",
        "text",
        _ddns("override-no-update"),
        choices=ENABLE,
        group="dynamic-dns",
        sample=("disable",),
    ),
    _leaf(
        "update-on-renew",
        "text",
        _ddns("update-on-renew"),
        choices=ENABLE,
        group="dynamic-dns",
        sample=("enable",),
    ),
    _leaf(
        "replace-client-name",
        "text",
        _ddns("replace-client-name"),
        choices=("never", "always", "when-present", "when-not-present"),
        group="dynamic-dns",
        sample=("never",),
    ),
    _leaf(
        "ttl-percent",
        "text",
        _ddns("ttl-percent"),
        group="dynamic-dns",
        sample=("50",),
    ),
    _leaf(
        "generated-prefix",
        "text",
        _ddns("generated-prefix"),
        group="dynamic-dns",
        sample=("dyn",),
    ),
    _leaf(
        "qualifying-suffix",
        "text",
        _ddns("qualifying-suffix"),
        group="dynamic-dns",
        sample=("example.com",),
    ),
    _leaf(
        "hostname-char-replacement",
        "text",
        _ddns("hostname-char-replacement"),
        group="dynamic-dns",
        sample=("x",),
    ),
    _leaf(
        "hostname-char-set",
        "text",
        _ddns("hostname-char-set"),
        group="dynamic-dns",
        sample=("a",),
    ),
)

_BY_TOKEN = {leaf.token: leaf for leaf in LEAVES}


def leaf_for(token: str) -> CatalogLeaf:
    """The leaf of a token some version has under some scope."""
    return _BY_TOKEN[supported("dhcp option", token, _BY_TOKEN)]


def leaves_for(key: VersionKey, scope: str) -> List[CatalogLeaf]:
    found = []
    for leaf in LEAVES:
        if scope not in leaf.paths.get(key, {}):
            continue
        if scope == "subnet" and leaf.token in _SUBNET_ALREADY_WIRED:
            continue
        if scope == "shared-network" and leaf.token in _NETWORK_ALREADY_WIRED:
            continue
        found.append(leaf)
    return found


def catalog_payload(key: VersionKey) -> Dict[str, List[Dict[str, Any]]]:
    payload: Dict[str, List[Dict[str, Any]]] = {}
    for scope in SCOPES:
        payload[scope.replace("-", "_")] = [
            {
                "token": leaf.token,
                "kind": leaf.kind,
                "choices": list(leaf.choices),
                "group": leaf.group,
                "range": dict(LEAF_RANGES[leaf.token]) if leaf.token in LEAF_RANGES else None,
            }
            for leaf in leaves_for(key, scope)
        ]
    return payload


def option_ranges(key: VersionKey) -> Dict[str, Dict[str, int]]:
    """Bounds of the 1.5 ``option`` leaves, which every scope has; none on 1.4."""
    return {
        leaf.token.replace("-", "_"): dict(LEAF_RANGES[leaf.token])
        for leaf in leaves_for(key, "range")
        if leaf.token in LEAF_RANGES
    }


def _anchor(scope: str, anchors: Sequence[str]) -> List[str]:
    base = ["service", "dhcp-server"]
    if scope == "global":
        if anchors:
            raise ValueError("global DHCP options do not take a name")
        return base
    if scope == "shared-network":
        if len(anchors) != 1 or not anchors[0]:
            raise ValueError("shared-network option requires a network name")
        return base + ["shared-network-name", anchors[0]]
    if scope == "subnet":
        if len(anchors) != 2 or not all(anchors):
            raise ValueError("subnet option requires a network name and subnet")
        return base + ["shared-network-name", anchors[0], "subnet", anchors[1]]
    if scope == "range":
        if len(anchors) != 3 or not all(anchors):
            raise ValueError("range option requires a network, subnet, and range")
        return base + [
            "shared-network-name", anchors[0], "subnet", anchors[1], "range", anchors[2],
        ]
    # static-mapping: _require has checked the scope.
    if len(anchors) != 3 or not all(anchors):
        raise ValueError("static-mapping option requires a network, subnet, and name")
    return base + [
        "shared-network-name", anchors[0], "subnet", anchors[1],
        "static-mapping", anchors[2],
    ]


def _require(key: VersionKey, scope: str, token: str) -> CatalogLeaf:
    """The leaf of a token this version has under the scope."""
    choice("dhcp option scope", scope, SCOPES)
    offered = {leaf.token for leaf in LEAVES if leaf.rel(key, scope) is not None}
    return _BY_TOKEN[supported("dhcp option", token, offered)]


def _check_value(leaf: CatalogLeaf, value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{leaf.token} requires a value")
    if "|" in cleaned:
        raise ValueError(f"{leaf.token} value cannot contain '|'")
    if leaf.choices:
        choice(leaf.token, cleaned, leaf.choices)
    return cleaned


def set_path(
    key: VersionKey,
    scope: str,
    token: str,
    anchors: Sequence[str],
    values: Sequence[str] = (),
) -> List[str]:
    leaf = _require(key, scope, token)
    rel = list(leaf.rel(key, scope) or ())
    path = _anchor(scope, anchors) + rel
    if leaf.kind == "flag":
        if values:
            raise ValueError(f"{token} does not take a value")
        return path
    if leaf.kind == "route":
        if len(values) != 2:
            raise ValueError("static-route requires a prefix and a next hop")
        prefix = _check_value(leaf, values[0])
        hop = _check_value(leaf, values[1])
        return path + [prefix, "next-hop", hop]
    if len(values) != 1:
        raise ValueError(f"{token} requires a value")
    return path + [_check_value(leaf, values[0])]


def delete_path(
    key: VersionKey,
    scope: str,
    token: str,
    anchors: Sequence[str],
    values: Sequence[str] = (),
) -> List[str]:
    leaf = _require(key, scope, token)
    rel = list(leaf.rel(key, scope) or ())
    path = _anchor(scope, anchors) + rel
    if leaf.kind == "flag":
        return path
    if leaf.kind == "route":
        if len(values) != 1:
            raise ValueError("static-route delete requires a prefix")
        return path + [_check_value(leaf, values[0])]
    if leaf.kind == "multi":
        if len(values) != 1:
            raise ValueError(f"{token} delete requires a value")
        return path + [_check_value(leaf, values[0])]
    return path


def _as_list(node: Any) -> List[str]:
    if isinstance(node, dict):
        return [str(key) for key in node.keys()]
    if isinstance(node, list):
        return [str(item) for item in node]
    if node is None or node == "":
        return []
    return [str(node)]


def _as_text(node: Any) -> Optional[str]:
    if node is None or isinstance(node, (dict, list)):
        return None
    text = str(node).strip()
    return text or None


def _as_routes(node: Any) -> List[Dict[str, str]]:
    if not isinstance(node, dict):
        return []
    routes = []
    for prefix, body in node.items():
        hop = ""
        if isinstance(body, dict):
            raw_hop = body.get("next-hop")
            hop = "" if raw_hop is None else str(raw_hop)
        elif isinstance(body, str):
            hop = body
        routes.append({"prefix": str(prefix), "next_hop": hop})
    return routes


def parse_scope(cfg: Any, key: VersionKey, scope: str) -> Dict[str, Any]:
    if not isinstance(cfg, dict):
        return {}
    parsed: Dict[str, Any] = {}
    for leaf in leaves_for(key, scope):
        rel = leaf.rel(key, scope)
        if not rel:
            continue
        node: Any = cfg
        missing = False
        for seg in rel[:-1]:
            if not isinstance(node, dict) or seg not in node:
                missing = True
                break
            node = node[seg]
        if missing or not isinstance(node, dict) or rel[-1] not in node:
            if leaf.kind == "flag":
                parsed[leaf.token] = False
            continue
        raw = node[rel[-1]]
        if leaf.kind == "flag":
            parsed[leaf.token] = True
        elif leaf.kind == "multi":
            parsed[leaf.token] = _as_list(raw)
        elif leaf.kind == "route":
            parsed[leaf.token] = _as_routes(raw)
        else:
            text = _as_text(raw)
            if text is not None:
                parsed[leaf.token] = text
    return parsed


def parse_client_classes(dhcp_config: Any) -> List[Dict[str, Any]]:
    raw = dhcp_config.get("client-class") if isinstance(dhcp_config, dict) else None
    if not isinstance(raw, dict):
        return []
    classes = []
    for name, body in raw.items():
        data = body if isinstance(body, dict) else {}
        relay = data.get("relay-agent-information")
        relay = relay if isinstance(relay, dict) else {}
        classes.append({
            "name": str(name),
            "disable": "disable" in data,
            "circuit_id": _as_text(relay.get("circuit-id")),
            "remote_id": _as_text(relay.get("remote-id")),
        })
    return classes
