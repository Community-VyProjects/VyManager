"""Pseudo-ethernet modals live with the other interface types."""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/pseudo-ethernet"
SAVE_OPS = REPO / "frontend/src/lib/api/pseudo-ethernet-save-ops.ts"
CLIENT = REPO / "frontend/src/lib/api/pseudo-ethernet.ts"


def test_pseudo_ethernet_modals_live_under_interfaces():
    assert not OLD.exists()
    # One modal creates and edits.
    assert (COMP / "PseudoEthernetModal.tsx").exists()
    assert not (COMP / "CreatePseudoEthernetModal.tsx").exists()
    assert not (COMP / "EditPseudoEthernetModal.tsx").exists()
    assert not (COMP / "DeletePseudoEthernetModal.tsx").exists()


def test_interfaces_page_imports_pseudo_ethernet_from_interfaces():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/PseudoEthernetModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.pseudoEthernet" in page
    assert "CreatePseudoEthernetModal" not in page
    assert "EditPseudoEthernetModal" not in page
    assert 'from "@/components/pseudo-ethernet/' not in page


def test_screen_gates_version_only_leaves_on_capabilities():
    modal = (COMP / "PseudoEthernetModal.tsx").read_text()
    save_ops = SAVE_OPS.read_text()
    assert 'pseudoEthernetSupports(capabilities, "anycast_gateway") && (' in modal
    # The shared sections hide the other 1.5 leaves from the adapter's flags.
    assert "pseudoEthernetSubCapabilities(capabilities)" in modal
    for feature in (
        "anycast_gateway",
        "dhcpv6_no_request_dns",
        "dhcpv6_no_request_domain_name",
        "ipv6_interface_identifier",
    ):
        assert f'"{feature}"' in save_ops
    for source in (modal, save_ops, CLIENT.read_text(), PAGE.read_text()):
        assert "version_info" not in source
        assert "is_1_5" not in source
        assert "mode_values" not in source
