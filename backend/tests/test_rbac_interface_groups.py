"""Unit tests for the interface feature-group fallback (issues #428, #658, #2040).

Every interface router asks for one feature group:

- most types have a group of their own under INTERFACES, and
  ``_apply_parent_child_permissions`` passes an INTERFACES grant on to those
  groups: a dedicated grant works on its own, an INTERFACES-only role keeps
  access, and a role with neither is denied;
- L2TPv3 has no group of its own and asks for INTERFACES itself;
- OpenVPN and WireGuard have a group under VPN: an INTERFACES grant does not
  reach them, a VPN grant does.

These tests read the router sources and the pure permission-dict logic only:
no database or FastAPI app needed.
"""

import ast
from pathlib import Path

import pytest

from rbac_permissions import (
    FeatureGroup,
    PermissionLevel,
    _apply_parent_child_permissions,
)

ROUTERS_DIR = Path(__file__).resolve().parents[1] / "routers"

# The group each interface router asks for, by its path below routers/.
ROUTER_GROUPS = {
    "interfaces/bonding.py": FeatureGroup.BONDING,
    "interfaces/bridge.py": FeatureGroup.BRIDGE,
    "interfaces/dummy.py": FeatureGroup.DUMMY,
    "interfaces/ethernet.py": FeatureGroup.ETHERNET,
    "interfaces/geneve.py": FeatureGroup.GENEVE,
    "interfaces/input.py": FeatureGroup.INPUT_IFACE,
    "interfaces/l2tpv3.py": FeatureGroup.INTERFACES,
    "interfaces/loopback.py": FeatureGroup.LOOPBACK,
    "interfaces/macsec.py": FeatureGroup.MACSEC,
    "interfaces/openvpn.py": FeatureGroup.OPENVPN,
    "interfaces/pppoe.py": FeatureGroup.PPPOE,
    "interfaces/pseudo_ethernet.py": FeatureGroup.PSEUDO_ETHERNET,
    "interfaces/sstpc.py": FeatureGroup.SSTPC,
    "interfaces/tunnel.py": FeatureGroup.TUNNEL,
    "interfaces/virtual_ethernet.py": FeatureGroup.VIRTUAL_ETHERNET,
    "interfaces/vpp.py": FeatureGroup.VPP,
    "interfaces/vti.py": FeatureGroup.VTI,
    "interfaces/vxlan.py": FeatureGroup.VXLAN,
    "interfaces/wireless.py": FeatureGroup.WIRELESS,
    "interfaces/wwan.py": FeatureGroup.WWAN,
    "wireguard/wireguard.py": FeatureGroup.WIREGUARD,
}

# The interface types whose group is under VPN and not under INTERFACES.
VPN_INTERFACE_GROUPS = [FeatureGroup.OPENVPN, FeatureGroup.WIREGUARD]

DEDICATED_INTERFACE_GROUPS = [
    group
    for group in ROUTER_GROUPS.values()
    if group != FeatureGroup.INTERFACES and group not in VPN_INTERFACE_GROUPS
]


def all_none():
    """Fresh permission dict, everything NONE — the state before grants apply."""
    return {feature: PermissionLevel.NONE for feature in FeatureGroup}


def effective(permissions, feature, required):
    """Mirror check_permission's level comparison on a computed dict."""
    level = permissions.get(feature, PermissionLevel.NONE)
    if required == PermissionLevel.READ:
        return level in (PermissionLevel.READ, PermissionLevel.WRITE)
    return level == PermissionLevel.WRITE


def test_dedicated_grant_alone_grants_access():
    for group in DEDICATED_INTERFACE_GROUPS:
        permissions = all_none()
        permissions[group] = PermissionLevel.WRITE
        _apply_parent_child_permissions(permissions)

        assert effective(permissions, group, PermissionLevel.WRITE)
        # The dedicated grant must not leak upward or sideways
        assert permissions[FeatureGroup.INTERFACES] == PermissionLevel.NONE
        for other in DEDICATED_INTERFACE_GROUPS:
            if other != group:
                assert permissions[other] == PermissionLevel.NONE


def test_interfaces_only_grant_still_covers_all_dedicated():
    permissions = all_none()
    permissions[FeatureGroup.INTERFACES] = PermissionLevel.WRITE
    _apply_parent_child_permissions(permissions)

    for group in DEDICATED_INTERFACE_GROUPS:
        assert effective(permissions, group, PermissionLevel.WRITE), group


def test_interfaces_read_only_gives_read_not_write():
    permissions = all_none()
    permissions[FeatureGroup.INTERFACES] = PermissionLevel.READ
    _apply_parent_child_permissions(permissions)

    for group in DEDICATED_INTERFACE_GROUPS:
        assert effective(permissions, group, PermissionLevel.READ), group
        assert not effective(permissions, group, PermissionLevel.WRITE), group


def test_neither_grant_is_denied():
    permissions = all_none()
    _apply_parent_child_permissions(permissions)

    for group in DEDICATED_INTERFACE_GROUPS:
        assert not effective(permissions, group, PermissionLevel.READ), group


def test_dedicated_write_survives_interfaces_read():
    permissions = all_none()
    permissions[FeatureGroup.INTERFACES] = PermissionLevel.READ
    permissions[FeatureGroup.VTI] = PermissionLevel.WRITE
    _apply_parent_child_permissions(permissions)

    assert effective(permissions, FeatureGroup.VTI, PermissionLevel.WRITE)


def test_interfaces_write_upgrades_dedicated_read():
    permissions = all_none()
    permissions[FeatureGroup.INTERFACES] = PermissionLevel.WRITE
    permissions[FeatureGroup.WIRELESS] = PermissionLevel.READ
    _apply_parent_child_permissions(permissions)

    assert effective(permissions, FeatureGroup.WIRELESS, PermissionLevel.WRITE)


def test_interfaces_grant_reaches_the_dedicated_groups_and_no_other():
    """VLAN is the one child without a router: VLANs are written through their parent's."""
    permissions = all_none()
    permissions[FeatureGroup.INTERFACES] = PermissionLevel.WRITE
    _apply_parent_child_permissions(permissions)

    held = {feature for feature, level in permissions.items() if level != PermissionLevel.NONE}
    assert held == {FeatureGroup.INTERFACES, FeatureGroup.VLAN, *DEDICATED_INTERFACE_GROUPS}


@pytest.mark.parametrize("level", [PermissionLevel.READ, PermissionLevel.WRITE], ids=lambda level: level.value)
def test_vpn_grant_covers_the_vpn_interface_groups_but_not_interfaces(level):
    permissions = all_none()
    permissions[FeatureGroup.VPN] = level
    _apply_parent_child_permissions(permissions)

    for group in VPN_INTERFACE_GROUPS:
        assert permissions[group] == level, group
    assert permissions[FeatureGroup.INTERFACES] == PermissionLevel.NONE


@pytest.mark.parametrize("group", VPN_INTERFACE_GROUPS, ids=lambda group: group.value)
def test_vpn_interface_grant_alone_grants_only_itself(group):
    permissions = all_none()
    permissions[group] = PermissionLevel.WRITE
    _apply_parent_child_permissions(permissions)

    held = {feature for feature, level in permissions.items() if level != PermissionLevel.NONE}
    assert held == {group}


def _route_checks(path):
    """``{handler: (HTTP method, its permission checks)}`` of a router file.

    A check is the call as written, without its request argument:
    ``("require_read_permission", "FeatureGroup.ETHERNET")``.
    """
    routes = {}
    for handler in ast.parse(path.read_text(encoding="utf-8")).body:
        if not isinstance(handler, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for decorator in handler.decorator_list:
            if not (isinstance(decorator, ast.Call) and ast.unparse(decorator.func).startswith("router.")):
                continue
            checks = [
                (ast.unparse(node.value.func), *(ast.unparse(argument) for argument in node.value.args[1:]))
                for node in ast.walk(handler)
                if isinstance(node, ast.Await)
                and isinstance(node.value, ast.Call)
                and ast.unparse(node.value.func).startswith("require_")
            ]
            routes[handler.name] = (ast.unparse(decorator.func).removeprefix("router."), checks)
    return routes


def test_every_interface_router_is_listed():
    """A new interface router needs a row above, and with it a decision on its group."""
    routers = {
        f"interfaces/{path.name}"
        for path in (ROUTERS_DIR / "interfaces").glob("*.py")
        if "APIRouter(" in path.read_text(encoding="utf-8")
    }
    assert routers == {name for name in ROUTER_GROUPS if name.startswith("interfaces/")}


@pytest.mark.parametrize("name", ROUTER_GROUPS)
def test_every_route_asks_for_the_group_of_its_router(name):
    """Guard against a route regressing to another group, or to no check at all."""
    routes = _route_checks(ROUTERS_DIR / name)
    assert routes, name
    for handler, (method, checks) in routes.items():
        level = "read" if method == "get" else "write"
        assert checks == [(f"require_{level}_permission", f"FeatureGroup.{ROUTER_GROUPS[name].name}")], handler
