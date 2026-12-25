"""The READ that CONFIGURATION WRITE implies reaches the children of the parent features (#2285).

``_apply_special_rules`` grants READ on FIREWALL, ROUTING_POLICIES and INTERFACES
to a user who may write the configuration. Those are parent features: the routes
and pages check the children. The special rules therefore run before the
parent-child inheritance, in ``_apply_derived_permissions``.
"""

import inspect

import pytest

from rbac_permissions import (
    FeatureGroup,
    PermissionLevel,
    _apply_derived_permissions,
    _apply_parent_child_permissions,
    _apply_special_rules,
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
INTERFACE_CHILDREN = [FeatureGroup.ETHERNET, FeatureGroup.BONDING, FeatureGroup.VXLAN, FeatureGroup.TUNNEL]
IMPLIED_DIRECTLY = [FeatureGroup.NAT, FeatureGroup.DHCP, FeatureGroup.STATIC_ROUTES, FeatureGroup.SYSTEM]


def _none_but(**granted: PermissionLevel) -> dict:
    permissions = {feature: PermissionLevel.NONE for feature in FeatureGroup}
    for name, level in granted.items():
        permissions[FeatureGroup[name]] = level
    return permissions


@pytest.mark.parametrize(
    "child",
    FIREWALL_CHILDREN + ROUTING_POLICY_CHILDREN + INTERFACE_CHILDREN,
    ids=lambda child: child.value,
)
def test_configuration_write_reads_the_children_of_the_implied_parents(child):
    permissions = _none_but(CONFIGURATION=PermissionLevel.WRITE)
    _apply_derived_permissions(permissions)
    assert permissions[child] == PermissionLevel.READ


@pytest.mark.parametrize("feature", IMPLIED_DIRECTLY, ids=lambda feature: feature.value)
def test_configuration_write_still_reads_the_features_named_directly(feature):
    permissions = _none_but(CONFIGURATION=PermissionLevel.WRITE)
    _apply_derived_permissions(permissions)
    assert permissions[feature] == PermissionLevel.READ


@pytest.mark.parametrize("level", [PermissionLevel.NONE, PermissionLevel.READ], ids=lambda level: level.value)
def test_without_configuration_write_nothing_is_implied(level):
    permissions = _none_but(CONFIGURATION=level)
    _apply_derived_permissions(permissions)
    granted = {feature for feature, held in permissions.items() if held != PermissionLevel.NONE}
    assert granted <= {FeatureGroup.CONFIGURATION}


def test_the_implied_read_never_lowers_a_write_grant():
    permissions = _none_but(
        CONFIGURATION=PermissionLevel.WRITE,
        FIREWALL_GROUPS=PermissionLevel.WRITE,
        ROUTE_MAP=PermissionLevel.WRITE,
        ETHERNET=PermissionLevel.WRITE,
    )
    _apply_derived_permissions(permissions)
    assert permissions[FeatureGroup.FIREWALL_GROUPS] == PermissionLevel.WRITE
    assert permissions[FeatureGroup.ROUTE_MAP] == PermissionLevel.WRITE
    assert permissions[FeatureGroup.ETHERNET] == PermissionLevel.WRITE
    # And it stays a read: the siblings are not written through it.
    assert permissions[FeatureGroup.FIREWALL_POLICIES] == PermissionLevel.READ
    assert permissions[FeatureGroup.ACCESS_LIST] == PermissionLevel.READ
    assert permissions[FeatureGroup.BONDING] == PermissionLevel.READ


def test_the_old_order_left_the_children_unreadable():
    """What this locks against: inheritance first, then the special rules."""
    permissions = _none_but(CONFIGURATION=PermissionLevel.WRITE)
    _apply_parent_child_permissions(permissions)
    _apply_special_rules(permissions)
    assert permissions[FeatureGroup.FIREWALL] == PermissionLevel.READ
    assert permissions[FeatureGroup.FIREWALL_POLICIES] == PermissionLevel.NONE


def test_get_user_permissions_derives_through_the_one_helper():
    source = inspect.getsource(get_user_permissions)
    assert "_apply_derived_permissions(permissions)" in source
    assert "_apply_special_rules" not in source
    assert "_apply_parent_child_permissions" not in source
