"""The READ that CONFIGURATION WRITE implies reaches the children of the parent features (#2285).

``_apply_special_rules`` grants READ on FIREWALL, ROUTING_POLICIES and INTERFACES
to a user who may write the configuration. Those are parent features: the routes
and pages check the children. ``get_user_permissions`` therefore applies the
special rules before the parent-child inheritance.
"""

import asyncio

import pytest

from rbac_permissions import (
    FeatureGroup,
    PermissionLevel,
    _apply_derived_permissions,
    get_user_permissions,
)

FIREWALL_CHILDREN = [
    FeatureGroup.FIREWALL_GROUPS,
    FeatureGroup.FIREWALL_POLICIES,
    FeatureGroup.FIREWALL_ZONES,
    FeatureGroup.FIREWALL_GLOBAL_OPTIONS,
    FeatureGroup.FIREWALL_BRIDGE,
    FeatureGroup.FIREWALL_FLOWTABLES,
]
ROUTING_POLICY_CHILDREN = [
    FeatureGroup.ACCESS_LIST,
    FeatureGroup.PREFIX_LIST,
    FeatureGroup.ROUTE_POLICY,
    FeatureGroup.ROUTE_MAP,
    FeatureGroup.LOCAL_ROUTE,
    FeatureGroup.BGP_AS_PATH,
    FeatureGroup.BGP_COMMUNITY,
    FeatureGroup.BGP_EXTENDED_COMMUNITY,
    FeatureGroup.BGP_LARGE_COMMUNITY,
]
INTERFACE_CHILDREN = [
    FeatureGroup.VXLAN,
    FeatureGroup.TUNNEL,
    FeatureGroup.PPPOE,
    FeatureGroup.SSTPC,
    FeatureGroup.BONDING,
    FeatureGroup.BRIDGE,
    FeatureGroup.DUMMY,
    FeatureGroup.ETHERNET,
    FeatureGroup.VLAN,
    FeatureGroup.GENEVE,
    FeatureGroup.INPUT_IFACE,
    FeatureGroup.LOOPBACK,
    FeatureGroup.MACSEC,
    FeatureGroup.PSEUDO_ETHERNET,
    FeatureGroup.VIRTUAL_ETHERNET,
    FeatureGroup.VPP,
    FeatureGroup.VTI,
    FeatureGroup.WIRELESS,
    FeatureGroup.WWAN,
]
# What the special rule names itself; three of them are the parents above.
IMPLIED = [
    FeatureGroup.FIREWALL,
    FeatureGroup.NAT,
    FeatureGroup.DHCP,
    FeatureGroup.INTERFACES,
    FeatureGroup.STATIC_ROUTES,
    FeatureGroup.ROUTING_POLICIES,
    FeatureGroup.SYSTEM,
]
# Everything a user reads who was granted CONFIGURATION WRITE and nothing else.
READ_WITH_CONFIGURATION_WRITE = set(IMPLIED + FIREWALL_CHILDREN + ROUTING_POLICY_CHILDREN + INTERFACE_CHILDREN)


def _none_but(**granted: PermissionLevel) -> dict:
    permissions = {feature: PermissionLevel.NONE for feature in FeatureGroup}
    for name, level in granted.items():
        permissions[FeatureGroup[name]] = level
    return permissions


class _Conn:
    """A connection that answers the three reads of ``get_user_permissions``."""

    def __init__(self, site_role="USER", grants=()):
        self.site_role = site_role
        # One grant is (role, {feature name: (canEdit, canView)}).
        self.grants = list(grants)

    async def fetchval(self, query, *args):
        assert "FROM users" in query, query
        return self.site_role

    async def fetch(self, query, *args):
        if "FROM user_instance_roles" in query:
            return [{"role": role, "assignment_id": index} for index, (role, _) in enumerate(self.grants)]
        assert "FROM user_feature_permissions" in query, query
        rows = self.grants[args[0]][1]
        return [{"feature": feature, "canEdit": edit, "canView": view} for feature, (edit, view) in rows.items()]


def _resolved(conn: _Conn) -> dict:
    return asyncio.run(get_user_permissions(conn, "user", "instance"))


def _held(permissions: dict) -> dict:
    return {feature: level for feature, level in permissions.items() if level != PermissionLevel.NONE}


def test_configuration_write_implies_read_on_exactly_these_features():
    """The whole set, so the rule neither stops at the parents nor widens to other features."""
    permissions = _none_but(CONFIGURATION=PermissionLevel.WRITE)
    _apply_derived_permissions(permissions)
    held = _held(permissions)
    assert held.pop(FeatureGroup.CONFIGURATION) == PermissionLevel.WRITE
    assert set(held) == READ_WITH_CONFIGURATION_WRITE
    assert set(held.values()) == {PermissionLevel.READ}


@pytest.mark.parametrize("level", [PermissionLevel.NONE, PermissionLevel.READ], ids=lambda level: level.value)
def test_without_configuration_write_nothing_is_implied(level):
    permissions = _none_but(CONFIGURATION=level)
    _apply_derived_permissions(permissions)
    assert set(_held(permissions)) <= {FeatureGroup.CONFIGURATION}


def test_the_implied_read_never_lowers_a_write_grant_and_writes_no_sibling():
    permissions = _none_but(
        CONFIGURATION=PermissionLevel.WRITE,
        FIREWALL_GROUPS=PermissionLevel.WRITE,
        ROUTE_MAP=PermissionLevel.WRITE,
        ETHERNET=PermissionLevel.WRITE,
    )
    _apply_derived_permissions(permissions)
    written = {feature for feature, level in permissions.items() if level == PermissionLevel.WRITE}
    assert written == {
        FeatureGroup.CONFIGURATION,
        FeatureGroup.FIREWALL_GROUPS,
        FeatureGroup.ROUTE_MAP,
        FeatureGroup.ETHERNET,
    }
    assert set(_held(permissions)) == READ_WITH_CONFIGURATION_WRITE | {FeatureGroup.CONFIGURATION}


def test_an_operator_who_may_save_reads_what_the_save_shows():
    """Through the resolver itself: a grant whose only row is CONFIGURATION canEdit."""
    permissions = _resolved(_Conn(grants=[("OPERATOR", {"CONFIGURATION": (True, True)})]))
    held = _held(permissions)
    assert held.pop(FeatureGroup.CONFIGURATION) == PermissionLevel.WRITE
    assert set(held) == READ_WITH_CONFIGURATION_WRITE
    assert set(held.values()) == {PermissionLevel.READ}


def test_a_site_grant_and_an_instance_grant_merge_before_the_implied_read():
    """CONFIGURATION WRITE from one grant, a child WRITE from the other: both hold, and the rest is READ."""
    permissions = _resolved(
        _Conn(
            grants=[
                ("OPERATOR", {"CONFIGURATION": (True, True)}),
                ("OPERATOR", {"FIREWALL_ZONES": (True, True), "SNMP": (False, True)}),
            ]
        )
    )
    assert permissions[FeatureGroup.FIREWALL_ZONES] == PermissionLevel.WRITE
    assert permissions[FeatureGroup.FIREWALL_POLICIES] == PermissionLevel.READ
    assert permissions[FeatureGroup.SNMP] == PermissionLevel.READ
    assert set(_held(permissions)) == READ_WITH_CONFIGURATION_WRITE | {FeatureGroup.CONFIGURATION, FeatureGroup.SNMP}


def test_a_user_with_no_grant_holds_nothing():
    assert _held(_resolved(_Conn())) == {}


def test_a_system_administrator_writes_every_feature_there_is():
    """The full-access path skips the derivation, so it names nothing itself: a feature left out of a list
    (TUNNEL once was) is refused by its routes."""
    permissions = _resolved(_Conn(site_role="ADMIN"))
    assert permissions == {feature: PermissionLevel.WRITE for feature in FeatureGroup}


def test_an_instance_admin_writes_every_interface_type():
    """The instance ADMIN list names the parents; the inheritance supplies the children it does not name."""
    permissions = _resolved(_Conn(grants=[("ADMIN", {})]))
    for feature in [FeatureGroup.INTERFACES, *INTERFACE_CHILDREN, *FIREWALL_CHILDREN, *ROUTING_POLICY_CHILDREN]:
        assert permissions[feature] == PermissionLevel.WRITE, feature
