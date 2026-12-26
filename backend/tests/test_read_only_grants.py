"""A VIEWER grant is read-only everywhere a grant's feature rows are stored or read (#2289).

One rule, `grant_row_flags` in ``rbac_permissions``: a row of a read-only grant
never edits, and one stored with canEdit counts as a view row. The permission
resolver, the grant lists of user management and the SSO role mapping read rows
through it; the routes that store a grant refuse an edit row for a read-only role.
"""

import asyncio
import json
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from rbac_permissions import (
    FeatureGroup,
    PermissionLevel,
    get_user_permissions,
    grant_feature_rows,
    grant_role_is_read_only,
    grant_row_flags,
    read_only_grant_refuses,
)
from routers import user_management
from routers.internal.sso_reconcile import resolve_role_mapping
from routers.oauth_config import oauth_config

BACKEND = Path(__file__).resolve().parent.parent
EDIT = {"feature": "FIREWALL", "canEdit": True, "canView": True}
VIEW = {"feature": "NAT", "canEdit": False, "canView": True}


# ---------------------------------------------------------------------------
# The rule
# ---------------------------------------------------------------------------

def test_only_a_viewer_grant_is_read_only():
    assert grant_role_is_read_only("VIEWER") is True
    for role in ["ADMIN", "OPERATOR", "EDITOR", None, ""]:
        assert grant_role_is_read_only(role) is False, role


@pytest.mark.parametrize("stored", [(True, True), (True, False), (False, True), (False, False)])
def test_a_row_of_a_read_only_grant_never_edits_and_views_when_it_stored_either_flag(stored):
    assert grant_row_flags("VIEWER", *stored) == (False, stored[0] or stored[1])


@pytest.mark.parametrize("role", ["OPERATOR", "EDITOR"])
@pytest.mark.parametrize("stored", [(True, True), (True, False), (False, True), (False, False)])
def test_a_row_of_another_grant_stands_for_what_it_stores(role, stored):
    assert grant_row_flags(role, *stored) == stored


def test_the_rows_of_a_grant_keep_their_other_fields_and_their_order():
    rows = [EDIT, VIEW, {"feature": "SNMP", "canEdit": True, "canView": False, "note": "kept"}]
    assert grant_feature_rows("OPERATOR", rows) == rows
    assert grant_feature_rows("VIEWER", rows) == [
        {"feature": "FIREWALL", "canEdit": False, "canView": True},
        VIEW,
        {"feature": "SNMP", "canEdit": False, "canView": True, "note": "kept"},
    ]
    assert rows[0]["canEdit"] is True, "the stored rows are not changed in place"
    assert grant_feature_rows("VIEWER", None) == []


@pytest.mark.parametrize("role", ["VIEWER", "OPERATOR", None])
def test_what_is_no_row_of_a_feature_grants_nothing_for_any_reader(role):
    """The role-mapping column once took any JSON."""
    stored = ["NAT", None, 3, {"canEdit": True, "canView": True}, {"feature": 7, "canEdit": True}, VIEW, {"feature": "SNMP"}]
    assert grant_feature_rows(role, stored) == [VIEW, {"feature": "SNMP", "canEdit": False, "canView": False}]
    for column in ({"feature": "NAT", "canEdit": True, "canView": True}, "NAT", 3):
        assert grant_feature_rows(role, column) == []


def test_a_read_only_grant_is_refused_any_edit_flag_and_another_grant_none():
    assert read_only_grant_refuses("VIEWER", [False, True]) is True
    assert read_only_grant_refuses("VIEWER", [False, False]) is False
    assert read_only_grant_refuses("VIEWER", iter([])) is False
    for role in ["OPERATOR", "EDITOR", "ADMIN", None]:
        assert read_only_grant_refuses(role, [True]) is False, role


# ---------------------------------------------------------------------------
# The resolver
# ---------------------------------------------------------------------------

class _GrantConn:
    """Answers the reads of ``get_user_permissions`` for a user who is no administrator."""

    def __init__(self, *grants):
        # One grant is (role, {feature name: (canEdit, canView)}).
        self.grants = grants

    async def fetchval(self, query, *args):
        return "VIEWER" if "FROM users" in query else None

    async def fetch(self, query, *args):
        if "FROM user_instance_roles" in query:
            return [{"role": role, "assignment_id": index} for index, (role, _) in enumerate(self.grants)]
        assert "FROM user_feature_permissions" in query, query
        return [
            {"feature": feature, "canEdit": edit, "canView": view}
            for feature, (edit, view) in self.grants[args[0]][1].items()
        ]


def _held(*grants):
    permissions = asyncio.run(get_user_permissions(_GrantConn(*grants), "user", "instance"))
    return {feature: level for feature, level in permissions.items() if level != PermissionLevel.NONE}


def test_a_viewer_grant_holds_read_on_each_row_that_stored_a_flag_and_nothing_else():
    held = _held(("VIEWER", {"SNMP": (True, True), "NTP": (True, False), "LLDP": (False, True), "SSH": (False, False)}))
    assert held == {
        FeatureGroup.SNMP: PermissionLevel.READ,
        FeatureGroup.NTP: PermissionLevel.READ,
        FeatureGroup.LLDP: PermissionLevel.READ,
    }


def test_the_edit_row_of_a_parent_feature_gives_its_children_read():
    held = _held(("VIEWER", {"FIREWALL": (True, True)}))
    children = {
        FeatureGroup.FIREWALL_GROUPS, FeatureGroup.FIREWALL_POLICIES, FeatureGroup.FIREWALL_ZONES,
        FeatureGroup.FIREWALL_GLOBAL_OPTIONS, FeatureGroup.FIREWALL_BRIDGE, FeatureGroup.FIREWALL_FLOWTABLES,
    }
    assert held == {feature: PermissionLevel.READ for feature in {FeatureGroup.FIREWALL, *children}}


@pytest.mark.parametrize("order", [0, 1], ids=["operator first", "viewer first"])
@pytest.mark.parametrize("viewer_rows", [(True, True), (False, True)])
def test_a_viewer_grant_does_not_lower_the_write_of_another_grant(order, viewer_rows):
    grants = [("OPERATOR", {"SNMP": (True, True)}), ("VIEWER", {"SNMP": viewer_rows, "NTP": (True, True)})]
    held = _held(*(grants if order == 0 else grants[::-1]))
    assert held == {FeatureGroup.SNMP: PermissionLevel.WRITE, FeatureGroup.NTP: PermissionLevel.READ}


@pytest.mark.parametrize("feature", ["CONFIGURATION", "MONITORING", "SSH_CONSOLE", "DASHBOARD", "POWER"])
def test_a_viewer_grant_passes_no_write_check_of_the_features_that_only_act_with_write(feature):
    """Also no READ that CONFIGURATION WRITE would imply elsewhere: the grant holds the one row."""
    assert _held(("VIEWER", {feature: (True, True)})) == {FeatureGroup[feature]: PermissionLevel.READ}


@pytest.mark.parametrize("role", ["OPERATOR", "EDITOR"])
def test_the_same_rows_under_an_operator_grant_still_write(role):
    held = _held((role, {"SNMP": (True, True), "NTP": (True, False), "LLDP": (False, True)}))
    assert held == {
        FeatureGroup.SNMP: PermissionLevel.WRITE,
        FeatureGroup.NTP: PermissionLevel.WRITE,
        FeatureGroup.LLDP: PermissionLevel.READ,
    }


def test_the_resolver_reads_every_row_through_the_rule(monkeypatch):
    seen = []

    def flags(role, can_edit, can_view):
        seen.append((role, can_edit, can_view))
        return False, False

    monkeypatch.setattr("rbac_permissions.grant_row_flags", flags)
    assert _held(("OPERATOR", {"SNMP": (True, True)}), ("VIEWER", {"NTP": (False, True)})) == {}
    assert seen == [("OPERATOR", True, True), ("VIEWER", False, True)]


# ---------------------------------------------------------------------------
# User management: storing a grant, and the two grant lists
# ---------------------------------------------------------------------------

class _StoreConn:
    """Takes the statements of ``assign_user_to_instances`` for one instance of the acting organization."""

    def __init__(self):
        self.stored = []
        self.touched = False

    async def fetchval(self, query, *args):
        self.touched = True
        if "SELECT id FROM users" in query:
            return args[0]
        if 'SELECT s."orgId"' in query:
            return "org"
        if "INSERT INTO user_instance_roles" in query:
            return "grant-1"
        assert "FROM user_instance_roles" in query, query
        return None

    async def execute(self, query, *args):
        self.touched = True
        assert "INSERT INTO user_feature_permissions" in query, query
        self.stored.append(args)


def _request():
    return SimpleNamespace(state=SimpleNamespace(user={"id": "admin"}))


@pytest.fixture
def as_administrator(monkeypatch):
    async def allowed(*args, **kwargs):
        return None

    for module in (user_management, oauth_config):
        monkeypatch.setattr(module, "require_super_admin", allowed)
    monkeypatch.setattr(user_management, "assert_row_in_acting_org", allowed)


def _assign(role, rows, conn):
    body = user_management.AssignUserRequest(
        user_id="user",
        instance_ids=["instance"],
        role=role,
        feature_permissions=[
            user_management.FeaturePermissionItem(feature=feature, can_edit=edit, can_view=view)
            for feature, edit, view in rows
        ],
    )
    return asyncio.run(user_management.assign_user_to_instances(_request(), body, conn))


def test_a_viewer_grant_with_an_edit_row_is_refused_before_anything_is_read_or_stored(as_administrator):
    conn = _StoreConn()
    with pytest.raises(HTTPException) as refused:
        _assign("VIEWER", [("NAT", False, True), ("FIREWALL", True, True)], conn)
    assert refused.value.status_code == 400
    assert refused.value.detail == "A VIEWER grant is read-only: none of its features can have can_edit set"
    assert conn.touched is False


def test_a_viewer_grant_of_view_rows_is_stored_as_sent(as_administrator):
    conn = _StoreConn()
    assert _assign("VIEWER", [("NAT", False, True)], conn).assignments_created == 1
    assert conn.stored == [("grant-1", "NAT", False, True)]


def test_an_operator_grant_stores_its_edit_rows(as_administrator):
    conn = _StoreConn()
    assert _assign("OPERATOR", [("FIREWALL", True, True)], conn).assignments_created == 1
    assert conn.stored == [("grant-1", "FIREWALL", True, True)]


class _ListConn:
    """The grants that reach one instance, each (role, stored rows), for both grant lists."""

    def __init__(self, *grants, site_admin=False):
        self.grants = grants
        self.site_admin = site_admin

    async def fetchval(self, query, *args):
        return args[0]

    async def fetch(self, query, *args):
        if "FROM user_feature_permissions" in query:
            assert "ORDER BY feature" in query
            rows = self.grants[int(args[0].removeprefix("grant-"))][1]
            return [{"feature": feature, "canEdit": edit, "canView": view} for feature, edit, view in sorted(rows)]
        if "UNION ALL" in query:
            reaching = [
                {"user_id": "user", "user_name": None, "user_email": "user@t.test",
                 "instance_role": role, "assignment_id": f"grant-{index}"}
                for index, (role, _) in enumerate(self.grants)
            ]
            if self.site_admin:
                reaching.append({"user_id": "user", "user_name": None, "user_email": "user@t.test",
                                 "instance_role": "ADMIN", "assignment_id": None})
            return reaching
        assert "FROM user_instance_roles uir" in query, query
        return [{
            "id": f"grant-{index}", "user_id": "user", "instance_id": "instance", "instance_name": "r1",
            "site_id": "site", "site_name": "Site", "is_site_grant": False, "role": role,
            "assigned_at": datetime(2026, 1, 1), "assigned_by": "admin",
        } for index, (role, _) in enumerate(self.grants)]


STORED = [("FIREWALL", True, True), ("NAT", False, True), ("SNMP", True, False)]


def _shown(items):
    return None if items is None else [(item.feature, item.can_edit, item.can_view) for item in items]


def _instance_users(*grants, **kwargs):
    (user,) = asyncio.run(user_management.get_instance_users(_request(), "instance", _ListConn(*grants, **kwargs)))
    return user.role, _shown(user.feature_permissions)


@pytest.mark.parametrize("role, shown", [
    ("VIEWER", [("FIREWALL", False, True), ("NAT", False, True), ("SNMP", False, True)]),
    ("OPERATOR", STORED),
    ("EDITOR", STORED),
])
def test_both_grant_lists_show_the_rows_as_the_grant_holds_them(as_administrator, role, shown):
    conn = _ListConn((role, STORED))
    (of_user,) = asyncio.run(user_management.get_user_assignments(_request(), "user", conn))
    assert (of_user.role, _shown(of_user.feature_permissions)) == (role, shown)
    assert _instance_users((role, STORED)) == (role, shown)


def test_a_grant_without_rows_lists_none_for_the_instance(as_administrator):
    conn = _ListConn(("VIEWER", []))
    assert asyncio.run(user_management.get_user_assignments(_request(), "user", conn))[0].feature_permissions == []
    assert _instance_users(("VIEWER", [])) == ("VIEWER", None)


@pytest.mark.parametrize("order", [0, 1], ids=["operator first", "viewer first"])
def test_the_instance_list_merges_the_grants_that_reach_it_as_the_resolver_does(as_administrator, order):
    """An instance grant and a site grant: the higher role, and each feature at the most either holds."""
    grants = [
        ("OPERATOR", [("FIREWALL", True, True), ("NAT", False, True), ("NTP", True, False)]),
        ("VIEWER", [("FIREWALL", False, True), ("NAT", True, True), ("NTP", False, True), ("SNMP", True, False)]),
    ]
    assert _instance_users(*(grants if order == 0 else grants[::-1])) == (
        "OPERATOR", [("FIREWALL", True, True), ("NAT", False, True), ("NTP", True, True), ("SNMP", False, True)],
    )


def test_the_instance_list_orders_the_merged_features_by_name(as_administrator):
    assert _instance_users(("OPERATOR", [("SNMP", True, True)]), ("VIEWER", [("NAT", False, True), ("VRF", False, True)])) == (
        "OPERATOR", [("NAT", False, True), ("SNMP", True, True), ("VRF", False, True)],
    )


@pytest.mark.parametrize("order", [0, 1], ids=["operator first", "editor first"])
def test_operator_is_the_name_shown_for_a_user_who_also_holds_its_old_name(as_administrator, order):
    grants = [("OPERATOR", [("NAT", False, True)]), ("EDITOR", [("SNMP", True, True)])]
    assert _instance_users(*(grants if order == 0 else grants[::-1]))[0] == "OPERATOR"


def test_the_old_name_of_operator_outranks_viewer_in_the_instance_list(as_administrator):
    assert _instance_users(("VIEWER", [("NAT", False, True)]), ("EDITOR", [("SNMP", True, True)])) == (
        "EDITOR", [("NAT", False, True), ("SNMP", True, True)],
    )


@pytest.mark.parametrize("grants, site_admin", [
    ([("ADMIN", [("NAT", True, True)]), ("VIEWER", [("SNMP", False, True)])], False),
    ([("VIEWER", [("SNMP", False, True)])], True),
])
def test_an_administrator_of_the_instance_or_the_site_lists_no_features(as_administrator, grants, site_admin):
    assert _instance_users(*grants, site_admin=site_admin) == ("ADMIN", None)


# ---------------------------------------------------------------------------
# SSO role mapping: the rules as stored and listed, and as a login resolves them
# ---------------------------------------------------------------------------

def _mapping_row(**fields):
    row = {
        "id": "m1", "providerId": "idp", "claimValue": "ops", "siteRole": None, "instanceId": "i1",
        "siteId": None, "instanceRole": "OPERATOR", "featurePermissions": json.dumps([EDIT, VIEW]),
        "priority": 0, "createdAt": datetime(2026, 1, 1), "updatedAt": datetime(2026, 1, 1),
    }
    return {**row, **fields}


class _MappingConn:
    """Holds one stored rule, and answers a create or an update with the row it was sent."""

    def __init__(self, existing=None):
        self.existing = existing
        self.written = None
        self.looked_up = []

    async def fetchval(self, query, *args):
        self.looked_up.append(query)
        return 1

    async def fetchrow(self, query, *args):
        if query.strip().startswith("SELECT"):
            return self.existing
        self.written = args
        if "INSERT INTO oauth_role_mappings" in query:
            _, provider, claim, site_role, instance, site, role, rows, priority = args
        else:
            _, claim, site_role, instance, site, role, rows, priority = args
            provider = "idp"
        return _mapping_row(providerId=provider, claimValue=claim, siteRole=site_role, instanceId=instance,
                            siteId=site, instanceRole=role, featurePermissions=rows, priority=priority)


def _rule(**fields):
    return oauth_config.RoleMappingInput(**fields)


def _create(conn, **fields):
    body = _rule(claimValue="ops", instanceId="i1", **fields)
    return asyncio.run(oauth_config.create_role_mapping("idp", body, _request(), conn))


def _update(conn, **fields):
    return asyncio.run(oauth_config.update_role_mapping("idp", "m1", _rule(**fields), _request(), conn))


REFUSAL = "A VIEWER grant is read-only: none of its featurePermissions can have canEdit set"


def test_a_viewer_rule_with_an_edit_row_is_not_created(as_administrator):
    conn = _MappingConn()
    with pytest.raises(HTTPException) as refused:
        _create(conn, instanceRole="VIEWER", featurePermissions=[VIEW, EDIT])
    assert (refused.value.status_code, refused.value.detail) == (400, REFUSAL)
    assert conn.written is None


def test_a_viewer_rule_of_view_rows_and_an_operator_rule_of_edit_rows_are_created(as_administrator):
    conn = _MappingConn()
    assert _create(conn, instanceRole="VIEWER", featurePermissions=[VIEW])["mapping"]["featurePermissions"] == [VIEW]
    assert json.loads(conn.written[7]) == [VIEW]
    assert _create(conn, instanceRole="OPERATOR", featurePermissions=[EDIT])["mapping"]["featurePermissions"] == [EDIT]
    assert json.loads(conn.written[7]) == [EDIT]


def test_a_rule_changed_to_viewer_over_its_stored_edit_rows_is_refused(as_administrator):
    """The update keeps the stored rows when it is sent none, so the role alone would leave them."""
    conn = _MappingConn(existing=_mapping_row())
    with pytest.raises(HTTPException) as refused:
        _update(conn, instanceRole="VIEWER")
    assert (refused.value.status_code, refused.value.detail) == (400, REFUSAL)
    assert conn.written is None


def test_edit_rows_sent_to_a_stored_viewer_rule_are_refused(as_administrator):
    conn = _MappingConn(existing=_mapping_row(instanceRole="VIEWER", featurePermissions=json.dumps([VIEW])))
    with pytest.raises(HTTPException) as refused:
        _update(conn, featurePermissions=[EDIT])
    assert (refused.value.status_code, refused.value.detail) == (400, REFUSAL)
    assert conn.written is None


def test_a_rule_changed_to_viewer_with_view_rows_is_stored(as_administrator):
    conn = _MappingConn(existing=_mapping_row())
    mapping = _update(conn, instanceRole="VIEWER", featurePermissions=[VIEW])["mapping"]
    assert (mapping["instanceRole"], mapping["featurePermissions"]) == ("VIEWER", [VIEW])
    assert json.loads(conn.written[6]) == [VIEW]


def test_an_update_that_sends_neither_keeps_an_operator_rule_and_its_rows(as_administrator):
    conn = _MappingConn(existing=_mapping_row())
    mapping = _update(conn, priority=5)["mapping"]
    assert (mapping["instanceRole"], mapping["featurePermissions"], mapping["priority"]) == ("OPERATOR", [EDIT, VIEW], 5)


LEGACY = json.dumps([EDIT, VIEW])
HELD = [{"feature": "FIREWALL", "canEdit": False, "canView": True}, VIEW]


def test_another_field_of_a_viewer_rule_stored_with_an_edit_row_can_be_updated(as_administrator):
    """The rule is listed as view rows, so it is one that holds them: nothing to refuse."""
    conn = _MappingConn(existing=_mapping_row(instanceRole="VIEWER", featurePermissions=LEGACY))
    mapping = _update(conn, priority=5)["mapping"]
    assert (mapping["instanceRole"], mapping["featurePermissions"], mapping["priority"]) == ("VIEWER", HELD, 5)
    assert json.loads(conn.written[6]) == HELD


def test_a_viewer_rule_stored_with_an_edit_row_changed_to_operator_keeps_view_rows(as_administrator):
    """What was listed as view does not turn into edit because only the role was sent."""
    conn = _MappingConn(existing=_mapping_row(instanceRole="VIEWER", featurePermissions=LEGACY))
    mapping = _update(conn, instanceRole="OPERATOR")["mapping"]
    assert (mapping["instanceRole"], mapping["featurePermissions"]) == ("OPERATOR", HELD)
    assert json.loads(conn.written[6]) == HELD


def test_an_update_keeps_a_rule_without_rows_without_rows_and_looks_no_target_up(as_administrator):
    conn = _MappingConn(existing=_mapping_row(instanceId=None, instanceRole=None, siteRole="VIEWER", featurePermissions=None))
    assert _update(conn, priority=2)["mapping"]["featurePermissions"] is None
    assert conn.written[6] is None
    # A rule whose instance or site is gone can still be edited: an update checks no target.
    assert conn.looked_up == []


@pytest.mark.parametrize("sent, detail", [
    ({"siteRole": "OWNER"}, "Invalid siteRole: OWNER"),
    ({"instanceRole": "ROOT"}, "Invalid instanceRole: ROOT"),
    ({"claimValue": ""}, "claimValue is required"),
    ({"siteId": "s1"}, "A grant targets an instance or a site, not both"),
    ({"instanceRole": ""}, "instanceRole is required for an instance/site grant"),
    ({"instanceId": "", "instanceRole": ""}, "A rule must grant a site role and/or an instance/site role"),
])
def test_an_update_refuses_what_would_leave_a_rule_a_create_refuses(as_administrator, sent, detail):
    """The rule as it will be stored: the sent fields with the kept ones."""
    conn = _MappingConn(existing=_mapping_row())
    with pytest.raises(HTTPException) as refused:
        _update(conn, **sent)
    assert (refused.value.status_code, refused.value.detail) == (400, detail)
    assert (conn.written, conn.looked_up) == (None, [])


@pytest.mark.parametrize("target, detail", [({"instanceId": "gone"}, "Instance not found"), ({"siteId": "gone"}, "Site not found")])
def test_a_rule_is_not_created_for_a_target_that_does_not_exist(as_administrator, target, detail):
    class _NoTarget(_MappingConn):
        async def fetchval(self, query, *args):
            return 1 if "oauth_providers" in query else None

    conn = _NoTarget()
    body = _rule(claimValue="ops", instanceRole="OPERATOR", **target)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(oauth_config.create_role_mapping("idp", body, _request(), conn))
    assert (refused.value.status_code, refused.value.detail) == (400, detail)
    assert conn.written is None


def test_a_viewer_rule_stored_with_an_edit_row_is_listed_as_view_rows():
    listed = oauth_config._serialize(_mapping_row(instanceRole="VIEWER"))
    assert listed["featurePermissions"] == [{"feature": "FIREWALL", "canEdit": False, "canView": True}, VIEW]
    assert oauth_config._serialize(_mapping_row())["featurePermissions"] == [EDIT, VIEW]
    # A rule of a site role alone has no rows, and an unreadable column lists none.
    assert oauth_config._serialize(_mapping_row(instanceRole=None, featurePermissions=None))["featurePermissions"] is None
    assert oauth_config._serialize(_mapping_row(featurePermissions="{not json"))["featurePermissions"] is None
    # What is no row of a feature, which the column once took, is not listed; the rows beside it are.
    mixed = json.dumps(["NAT", EDIT])
    assert oauth_config._serialize(_mapping_row(instanceRole="VIEWER", featurePermissions=mixed))["featurePermissions"] == [HELD[0]]
    assert oauth_config._serialize(_mapping_row(featurePermissions='{"feature": "NAT"}'))["featurePermissions"] == []


@pytest.mark.parametrize("rows", [
    [{"feature": "NAT"}],
    [{"feature": "NAT", "canEdit": True}],
    [{"canEdit": True, "canView": True}],
    ["NAT"],
    {"feature": "NAT", "canEdit": False, "canView": True},
    "[]",
])
def test_a_rule_takes_feature_rows_of_the_stored_shape_only(rows):
    with pytest.raises(ValidationError):
        _rule(featurePermissions=rows)


def _sso_rule(role, rows, **target):
    return {"claimValue": "staff", "siteRole": None, "instanceId": None, "siteId": None,
            "instanceRole": role, "featurePermissions": rows, **target}


def _by_feature(grant):
    return {row["feature"]: (row["canEdit"], row["canView"]) for row in grant["featurePermissions"]}


def test_a_login_reads_a_stored_viewer_rule_with_an_edit_row_as_view():
    resolved = resolve_role_mapping(True, [_sso_rule("VIEWER", [EDIT, VIEW], instanceId="i1")], ["staff"])
    (grant,) = resolved["instanceGrants"]
    assert grant["instanceRole"] == "VIEWER"
    assert _by_feature(grant) == {"FIREWALL": (False, True), "NAT": (False, True)}


@pytest.mark.parametrize("target", ["instanceId", "siteId"])
@pytest.mark.parametrize("order", [0, 1], ids=["viewer first", "operator first"])
def test_the_edit_rows_of_a_viewer_rule_do_not_write_under_another_rule_of_the_same_target(target, order):
    """Two rules of one target merge into one grant of the higher role: only the operator's rows edit."""
    rules = [
        _sso_rule("VIEWER", [EDIT, {"feature": "SNMP", "canEdit": True, "canView": False}], **{target: "t1"}),
        _sso_rule("OPERATOR", [{"feature": "NAT", "canEdit": True, "canView": True}, {"feature": "FIREWALL", "canEdit": False, "canView": False}], **{target: "t1"}),
    ]
    resolved = resolve_role_mapping(True, rules if order == 0 else rules[::-1], ["staff"])
    (grant,) = resolved["instanceGrants" if target == "instanceId" else "siteGrants"]
    assert grant["instanceRole"] == "OPERATOR"
    assert _by_feature(grant) == {"FIREWALL": (False, True), "SNMP": (False, True), "NAT": (True, True)}


def test_a_login_passes_over_what_is_no_row_of_a_feature_in_a_stored_rule():
    rules = [_sso_rule("OPERATOR", ["NAT", {"canEdit": True}, EDIT], instanceId="i1"), _sso_rule("VIEWER", "NAT", instanceId="i1")]
    (grant,) = resolve_role_mapping(True, rules, ["staff"])["instanceGrants"]
    assert (grant["instanceRole"], _by_feature(grant)) == ("OPERATOR", {"FIREWALL": (True, True)})


def test_two_operator_rules_of_one_target_still_add_up():
    rules = [
        _sso_rule("OPERATOR", [EDIT], instanceId="i1"),
        _sso_rule("OPERATOR", [{"feature": "FIREWALL", "canEdit": False, "canView": True}, VIEW], instanceId="i1"),
    ]
    (grant,) = resolve_role_mapping(True, rules, ["staff"])["instanceGrants"]
    assert _by_feature(grant) == {"FIREWALL": (True, True), "NAT": (False, True)}


# ---------------------------------------------------------------------------
# Every backend module that handles the stored flag goes through the rule
# ---------------------------------------------------------------------------

RULE = ("grant_row_flags", "grant_feature_rows", "grant_role_is_read_only")


def _modules():
    for path in sorted(BACKEND.rglob("*.py")):
        relative = path.relative_to(BACKEND)
        if relative.parts[0] in {"tests", "venv", ".venv", "lib", "bin", "include", "scripts"}:
            continue
        yield relative.as_posix(), path.read_text()


def test_every_module_that_handles_the_edit_flag_of_a_grant_row_uses_the_rule():
    handling = {name: source for name, source in _modules() if "canEdit" in source}
    # The scan finds the modules known to handle it, so it is not passing on nothing.
    assert {
        "rbac_permissions.py",
        "routers/internal/sso_reconcile.py",
        "routers/oauth_config/oauth_config.py",
        "routers/user_management.py",
    } <= set(handling)
    for name, source in handling.items():
        assert any(rule in source for rule in RULE), name
