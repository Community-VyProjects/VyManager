"""Virtual-ethernet modals live with the other interface types."""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/virtual-ethernet"
SAVE_OPS = REPO / "frontend/src/lib/api/virtual-ethernet-save-ops.ts"
CLIENT = REPO / "frontend/src/lib/api/virtual-ethernet.ts"


def test_virtual_ethernet_modals_live_under_interfaces():
    assert not OLD.exists()
    # One modal creates and edits.
    assert (COMP / "VirtualEthernetModal.tsx").exists()
    assert not (COMP / "CreateVirtualEthernetModal.tsx").exists()
    assert not (COMP / "EditVirtualEthernetModal.tsx").exists()
    assert not (COMP / "DeleteVirtualEthernetModal.tsx").exists()


def test_interfaces_page_imports_virtual_ethernet_from_interfaces():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/VirtualEthernetModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.virtualEthernet" in page
    assert "CreateVirtualEthernetModal" not in page
    assert "EditVirtualEthernetModal" not in page
    assert 'from "@/components/virtual-ethernet/' not in page


def test_screen_gates_version_only_leaves_on_capabilities():
    modal = (COMP / "VirtualEthernetModal.tsx").read_text()
    save_ops = SAVE_OPS.read_text()
    assert 'virtualEthernetSupports(capabilities, "netns") && (' in modal
    # The shared sections hide the other 1.5 leaves from the adapter's flags.
    assert "virtualEthernetSubCapabilities(capabilities)" in modal
    for feature in (
        "netns",
        "address_ipv6_network",
        "dhcpv6_no_request_dns",
        "dhcpv6_no_request_domain_name",
        "ipv6_interface_identifier",
    ):
        assert f'"{feature}"' in save_ops
    sources = (modal, save_ops, CLIENT.read_text(), PAGE.read_text(), (COMP / "useInterfaceDeleteActions.tsx").read_text())
    for source in sources:
        assert "version_info" not in source
        assert "is_1_5" not in source
        assert "refreshConfig" not in source
