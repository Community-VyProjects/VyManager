"""The READ that CONFIGURATION WRITE implies reaches the children of the parent features (#2285).

``_apply_special_rules`` grants READ on FIREWALL, ROUTING_POLICIES and INTERFACES
to a user who may write the configuration. Those are parent features: the routes
and pages check the children. ``get_user_permissions`` therefore applies the
special rules before the parent-child inheritance.
"""

import asyncio

import pytest

import org_scope
from rbac_permissions import (
    FeatureGroup,
    PermissionLevel,
    _INSTANCE_ADMIN_FEATURES,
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

    def __init__(self, site_role="USER", grants=(), org_role=None):
        self.site_role = site_role
        # One grant is (role, {feature name: (canEdit, canView)}).
        self.grants = list(grants)
        # The user's role in the organization the instance belongs to.
        self.org_role = org_role

    async def fetchval(self, query, *args):
        if "FROM org_memberships" in query:
            return self.org_role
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


def test_the_implied_read_never_lowers_a_write_on_a_feature_it_names():
    """A configuration writer granted WRITE on an implied feature keeps it, and its children inherit that WRITE."""
    permissions = _none_but(
        CONFIGURATION=PermissionLevel.WRITE,
        FIREWALL=PermissionLevel.WRITE,
        NAT=PermissionLevel.WRITE,
        SYSTEM=PermissionLevel.WRITE,
    )
    _apply_derived_permissions(permissions)
    written = {feature for feature, level in permissions.items() if level == PermissionLevel.WRITE}
    assert written == {
        FeatureGroup.CONFIGURATION,
        FeatureGroup.FIREWALL,
        *FIREWALL_CHILDREN,
        FeatureGroup.NAT,
        FeatureGroup.SYSTEM,
    }
    assert set(_held(permissions)) == READ_WITH_CONFIGURATION_WRITE | {FeatureGroup.CONFIGURATION}


@pytest.mark.parametrize(
    "parent, children",
    [("FIREWALL", FIREWALL_CHILDREN), ("ROUTING_POLICIES", ROUTING_POLICY_CHILDREN), ("INTERFACES", INTERFACE_CHILDREN)],
    ids=["FIREWALL", "ROUTING_POLICIES", "INTERFACES"],
)
@pytest.mark.parametrize("edit, level", [(False, PermissionLevel.READ), (True, PermissionLevel.WRITE)], ids=["read", "write"])
def test_a_granted_parent_reaches_its_children_for_a_user_who_may_not_save(parent, children, edit, level):
    """Through the resolver, without CONFIGURATION: the menu and the pages ask the children alone."""
    permissions = _resolved(_Conn(grants=[("OPERATOR", {parent: (edit, True)})]))
    assert _held(permissions) == {feature: level for feature in [FeatureGroup[parent], *children]}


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


@pytest.mark.parametrize("order", [0, 1], ids=["write first", "view first"])
def test_two_grants_of_one_feature_keep_the_higher_level_in_either_order(order):
    grants = [("OPERATOR", {"SNMP": (True, True), "NTP": (False, True)}), ("VIEWER", {"SNMP": (False, True), "NTP": (False, False)})]
    permissions = _resolved(_Conn(grants=grants if order == 0 else grants[::-1]))
    assert _held(permissions) == {FeatureGroup.SNMP: PermissionLevel.WRITE, FeatureGroup.NTP: PermissionLevel.READ}


def test_the_can_edit_rows_of_a_viewer_grant_give_read_only():
    """A VIEWER grant never resolves above READ (#2289), on the children of a parent too."""
    permissions = _resolved(_Conn(grants=[("VIEWER", {"FIREWALL": (True, True), "SNMP": (True, False)})]))
    assert _held(permissions) == {
        feature: PermissionLevel.READ for feature in [FeatureGroup.FIREWALL, *FIREWALL_CHILDREN, FeatureGroup.SNMP]
    }


@pytest.mark.parametrize("order", [0, 1], ids=["operator first", "viewer first"])
def test_a_viewer_grant_does_not_lower_the_write_of_another_grant(order):
    grants = [("OPERATOR", {"SNMP": (True, True)}), ("VIEWER", {"SNMP": (True, True)})]
    permissions = _resolved(_Conn(grants=grants if order == 0 else grants[::-1]))
    assert _held(permissions) == {FeatureGroup.SNMP: PermissionLevel.WRITE}


def test_a_user_with_no_grant_holds_nothing():
    assert _held(_resolved(_Conn())) == {}


def test_a_system_administrator_writes_every_feature_there_is():
    """The full-access path skips the derivation, so it names nothing itself: a feature left out of a list
    (TUNNEL once was) is hidden in the interface, though the routes let a site ADMIN through unasked."""
    permissions = _resolved(_Conn(site_role="ADMIN"))
    assert permissions == {feature: PermissionLevel.WRITE for feature in FeatureGroup}


@pytest.mark.parametrize("org_role", ["ADMIN", "OWNER"])
def test_an_organization_admin_writes_every_feature_there_is(monkeypatch, org_role):
    """Not a site ADMIN, so every route asks this answer: a feature left out here is a refusal."""
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", True)
    permissions = _resolved(_Conn(org_role=org_role))
    assert permissions == {feature: PermissionLevel.WRITE for feature in FeatureGroup}


@pytest.mark.parametrize("org_role, enforced", [("MEMBER", True), (None, True), ("ADMIN", False), ("OWNER", False)])
def test_no_other_organization_role_and_no_role_without_enforcement_gives_full_access(monkeypatch, org_role, enforced):
    monkeypatch.setattr(org_scope, "ORG_ENFORCEMENT", enforced)
    assert _held(_resolved(_Conn(org_role=org_role))) == {}


def test_an_instance_admin_writes_the_vyos_features_and_their_children_and_nothing_else():
    """The instance ADMIN list names the parents; the inheritance supplies the children it does not name.
    It is not the full access of a site ADMIN: users, sites and instances stay out."""
    permissions = _resolved(_Conn(grants=[("ADMIN", {})]))
    assert _held(permissions) == {
        feature: PermissionLevel.WRITE for feature in [*_INSTANCE_ADMIN_FEATURES, FeatureGroup.TUNNEL]
    }
    assert permissions[FeatureGroup.USER_MANAGEMENT] == PermissionLevel.NONE
    assert permissions[FeatureGroup.SITES_INSTANCES] == PermissionLevel.NONE
    for feature in [FeatureGroup.INTERFACES, *INTERFACE_CHILDREN, *FIREWALL_CHILDREN, *ROUTING_POLICY_CHILDREN]:
        assert permissions[feature] == PermissionLevel.WRITE, feature
