"""Firewall create and edit share one modal.

CreateFirewallRuleModal and EditFirewallRuleModal were the same form.
They are now FirewallRuleModal with existing: FirewallRule | null.
"""

import re
from pathlib import Path

from tests.en_message import en_message
from vyos_mappers.firewall.family_versions import get_firewall_family_mapper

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
    assert page.count("<FirewallRuleModal") == 1
    assert "existing={ruleEditor.existing}" in page


def test_rule_form_places_every_leaf_of_the_node_tables():
    """The form's node lists and the mapper's tables name the same leaves."""
    source = (FW / "firewall-rule-form.ts").read_text()
    side_block, tab_block = source.split("const TAB_NODES", 1)
    side_block = side_block.split("const SIDE_NODES", 1)[1].split("] as const", 1)[0]
    tab_block = tab_block.split("\n};", 1)[0].split("= {", 1)[1]
    form = set(re.findall(r'"([^"]+)"', tab_block))
    form |= {f"{side} {node}" for side in ("source", "destination") for node in re.findall(r'"([^"]+)"', side_block)}

    known = set()
    for version in ("1.4", "1.5"):
        for family in ("ipv4", "ipv6"):
            mapper = get_firewall_family_mapper(version, family)
            for chain in [*mapper.base_chains(), "name"]:
                nodes = {node for node in mapper.rule_nodes(chain) if node}
                # `gre flags key` is a leaf and the parent of `gre flags key unset`.
                known |= {
                    node for node in nodes
                    if node.startswith("gre flags ") or not any(other.startswith(f"{node} ") for other in nodes)
                }
    assert form == known
