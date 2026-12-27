"""Policy rule create and edit share one modal per pair.

Route rules, local routes, and the list-rule pairs were the same form twice.
They are now one modal each with existing?: T | null. List-container create
(first-rule wizard) stays separate from description-only list edit. The AS
path, community, extcommunity and large-community lists share one screen
(PolicyListContent) and one rule modal (PolicyListRuleModal).
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/policies"
PAGES = REPO / "frontend/src/app/policies"

MODALS = (
    "RouteRuleModal.tsx",
    "LocalRouteModal.tsx",
    "PolicyListRuleModal.tsx",
    "AccessListRuleModal.tsx",
    "PrefixListRuleModal.tsx",
    "RouteMapRuleModal.tsx",
)

GONE = (
    "CreateRouteRuleModal.tsx",
    "EditRouteRuleModal.tsx",
    "CreateLocalRouteModal.tsx",
    "EditLocalRouteModal.tsx",
    "CreateAsPathListRuleModal.tsx",
    "EditAsPathListRuleModal.tsx",
    "CreateCommunityListRuleModal.tsx",
    "EditCommunityListRuleModal.tsx",
    "CreateLargeCommunityListRuleModal.tsx",
    "EditLargeCommunityListRuleModal.tsx",
    "CreateExtCommunityListRuleModal.tsx",
    "EditExtCommunityListRuleModal.tsx",
    "AddAccessListRuleModal.tsx",
    "EditAccessListRuleModal.tsx",
    "AddPrefixListRuleModal.tsx",
    "EditPrefixListRuleModal.tsx",
    "AddRouteMapRuleModal.tsx",
    "EditRouteMapRuleModal.tsx",
    # The four policy list families share the PolicyList* files.
    "AsPathListRuleModal.tsx",
    "CommunityListRuleModal.tsx",
    "LargeCommunityListRuleModal.tsx",
    "ExtCommunityListRuleModal.tsx",
    "CreateAsPathListModal.tsx",
    "CreateCommunityListModal.tsx",
    "CreateLargeCommunityListModal.tsx",
    "CreateExtCommunityListModal.tsx",
    "EditAsPathListModal.tsx",
    "EditCommunityListModal.tsx",
    "EditLargeCommunityListModal.tsx",
    "EditExtCommunityListModal.tsx",
    "DeleteAsPathListModal.tsx",
    "DeleteCommunityListModal.tsx",
    "DeleteLargeCommunityListModal.tsx",
    "DeleteExtCommunityListModal.tsx",
    "DeleteAsPathListRuleModal.tsx",
    "DeleteCommunityListRuleModal.tsx",
    "DeleteLargeCommunityListRuleModal.tsx",
    "DeleteExtCommunityListRuleModal.tsx",
    "AsPathListReorderBanner.tsx",
    "CommunityListReorderBanner.tsx",
    "LargeCommunityListReorderBanner.tsx",
    "ExtCommunityListReorderBanner.tsx",
    "policy-list-rule-form.ts",
    # The prefix-list, access-list, route-map, policy route and local route pages confirm a delete in the shared dialog.
    "DeleteAccessListModal.tsx",
    "DeleteLocalRouteModal.tsx",
    "DeleteAccessListRuleModal.tsx",
    "DeletePrefixListModal.tsx",
    "DeletePrefixListRuleModal.tsx",
    "DeleteRouteMapModal.tsx",
    "DeleteRouteMapRuleModal.tsx",
    "DeleteRoutePolicyModal.tsx",
    "DeleteRouteRuleModal.tsx",
    # Every rule-list screen shows the one RuleReorderBanner.
    "AccessListReorderBanner.tsx",
    "LocalRouteReorderBanner.tsx",
    "PrefixListReorderBanner.tsx",
    "RouteMapReorderBanner.tsx",
    "RouteReorderBanner.tsx",
    "PolicyListReorderBanner.tsx",
)

PAGE_IMPORTS = (
    (PAGES / "route/page.tsx", "RouteRuleModal"),
    (PAGES / "local-route/page.tsx", "LocalRouteModal"),
    (PAGES / "access-list/page.tsx", "AccessListRuleModal"),
    (PAGES / "prefix-list/page.tsx", "PrefixListRuleModal"),
    (PAGES / "route-map/page.tsx", "RouteMapRuleModal"),
)

# The four policy list pages render one screen, which holds the one rule modal.
POLICY_LIST_PAGES = (
    (PAGES / "as-path-list/page.tsx", "as-path-list"),
    (PAGES / "community-list/page.tsx", "community-list"),
    (PAGES / "large-community-list/page.tsx", "large-community-list"),
    (PAGES / "extcommunity-list/page.tsx", "extcommunity-list"),
)

FORMS = (
    "local-route-form.ts",
    "prefix-list-rule-form.ts",
    "access-list-rule-form.ts",
    "route-rule-form.ts",
    "route-map-rule-form.ts",
    "policy-rules-form.test.ts",
)


def test_cloned_create_edit_files_are_gone():
    for name in GONE:
        assert not (COMP / name).exists(), name


def test_rule_list_screens_share_one_reorder_banner():
    assert (COMP / "RuleReorderBanner.tsx").exists()
    hosts = [page for page, _ in PAGE_IMPORTS] + [COMP / "PolicyListContent.tsx"]
    for host in hosts:
        assert "<RuleReorderBanner" in host.read_text(), host


def test_pages_use_unified_modals():
    for page, modal in PAGE_IMPORTS:
        src = page.read_text()
        assert f'from "@/components/policies/{modal}"' in src
        assert f"<{modal}" in src
        gone_names = [g.rsplit(".", 1)[0] for g in GONE]
        for gone in gone_names:
            assert f'from "@/components/policies/{gone}"' not in src
            assert f"<{gone}" not in src


def test_policy_list_pages_use_the_shared_screen_and_its_unified_modal():
    gone_names = [g.rsplit(".", 1)[0] for g in GONE]
    for page, kind in POLICY_LIST_PAGES:
        src = page.read_text()
        assert 'from "@/components/policies/PolicyListContent"' in src
        assert f'<PolicyListContent kind="{kind}" />' in src
        for gone in gone_names:
            assert f'from "@/components/policies/{gone}"' not in src
            assert f"<{gone}" not in src
    content = (COMP / "PolicyListContent.tsx").read_text()
    assert 'from "./PolicyListRuleModal"' in content
    assert "<PolicyListRuleModal" in content
    for gone in gone_names:
        assert f'/{gone}"' not in content
        assert f"<{gone}" not in content


def test_modals_use_shared_mode_helpers():
    for name in MODALS:
        modal = (COMP / name).read_text()
        assert 'from "@/lib/modal-mode"' in modal
        assert "lockedIdentity(existing, (r) => String(r.rule_number)" in modal
        assert "modalWriteKind(existing ? { name: String(existing.rule_number) } : null)" in modal


def test_form_logic_lives_in_a_tested_module():
    for name in FORMS:
        assert (COMP / name).exists(), name
    # The policy list rule form (draft, checks, emit) lives in the save-ops module with its test.
    save_ops = REPO / "frontend/src/lib/api/policy-list-save-ops.ts"
    assert save_ops.exists()
    assert save_ops.with_name("policy-list-save-ops.test.ts").exists()
    assert 'from "@/lib/api/policy-list-save-ops"' in (COMP / "PolicyListRuleModal.tsx").read_text()
    assert 'from "./local-route-form"' in (COMP / "LocalRouteModal.tsx").read_text()
    assert 'from "./route-rule-form"' in (COMP / "RouteRuleModal.tsx").read_text()
    assert 'from "./route-map-rule-form"' in (COMP / "RouteMapRuleModal.tsx").read_text()
    assert 'from "./prefix-list-rule-form"' in (COMP / "PrefixListRuleModal.tsx").read_text()
    assert 'from "./access-list-rule-form"' in (COMP / "AccessListRuleModal.tsx").read_text()


def test_config_ui_shows_no_version_numbers():
    for name in MODALS:
        src = (COMP / name).read_text()
        for banned in ("VyOS 1.5", "VyOS 1.4", "1.5+ only", "1.4 only"):
            assert banned not in src


def test_list_container_create_edit_were_not_merged():
    assert (COMP / "CreateAccessListModal.tsx").exists()
    assert (COMP / "EditAccessListModal.tsx").exists()
    assert (COMP / "CreatePrefixListModal.tsx").exists()
    assert (COMP / "EditPrefixListModal.tsx").exists()
    assert (COMP / "CreatePolicyListModal.tsx").exists()
    assert (COMP / "EditPolicyListModal.tsx").exists()
    assert (COMP / "CreateRouteMapModal.tsx").exists()
    assert (COMP / "EditRouteMapModal.tsx").exists()
