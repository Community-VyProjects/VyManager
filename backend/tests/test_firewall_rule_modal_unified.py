"""Firewall create and edit share one modal.

CreateFirewallRuleModal and EditFirewallRuleModal were the same form.
They are now FirewallRuleModal with existing?: FirewallRule | null.
"""

from pathlib import Path

from tests.en_message import en_message

REPO = Path(__file__).resolve().parents[2]
FW = REPO / "frontend/src/components/firewall"
PAGE = REPO / "frontend/src/app/firewall/policies/page.tsx"


def test_cloned_create_edit_files_are_gone():
    assert not (FW / "CreateFirewallRuleModal.tsx").exists()
    assert not (FW / "EditFirewallRuleModal.tsx").exists()


def test_unified_modal_has_existing_and_both_ops():
    text = (FW / "FirewallRuleModal.tsx").read_text()
    assert "existing: FirewallRule | null" in text
    assert "cloned: FirewallRule | null" in text
    # The policies modal and the zone panel save through one editor.
    for screen in ("FirewallRuleModal.tsx", "zones/ZoneRulePanel.tsx"):
        source = (FW / screen).read_text()
        assert "useFirewallRuleEditor(" in source, screen
        assert "<FirewallRuleForm" in source, screen
    editor = (FW / "use-firewall-rule-editor.ts").read_text()
    assert "service.createRule(" in editor
    assert "service.updateRule(" in editor
    assert en_message(REPO, "firewallRuleModal.json", "dialog.titleEdit") == "Edit Firewall Rule"


def test_policies_page_uses_unified_modal():
    page = PAGE.read_text()
    assert "FirewallRuleModal" in page
    assert "CreateFirewallRuleModal" not in page
    assert "EditFirewallRuleModal" not in page
