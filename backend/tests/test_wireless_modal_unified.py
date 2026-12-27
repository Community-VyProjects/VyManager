"""Wireless create and edit share one modal.

CreateWirelessModal and EditWirelessModal were the same form.
They are now WirelessModal with existing?: WirelessInterface | null.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/wireless"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreateWirelessModal.tsx").exists()
    assert not (COMP / "EditWirelessModal.tsx").exists()
    assert (COMP / "WirelessModal.tsx").exists()
    assert not (COMP / "DeleteWirelessModal.tsx").exists()


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/WirelessModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.wireless" in page
    assert 'from "@/components/wireless/' not in page
    assert "<WirelessModal" in page
    assert 'from "@/components/wireless/CreateWirelessModal"' not in page
    assert "<CreateWirelessModal" not in page
    assert 'from "@/components/wireless/EditWirelessModal"' not in page
    assert "<EditWirelessModal" not in page


def test_modal_uses_shared_mode_helpers():
    modal = (COMP / "WirelessModal.tsx").read_text()
    assert 'from "@/lib/modal-mode"' in modal
    # Identity field is locked through the shared helper, not an ad hoc flag.
    assert "lockedIdentity(original, (i) => i.name, form.name)" in modal
    # The update target name comes from the stored record, not form state.
    assert "modalWriteKind(original)" in modal
    # The stored record is the one the dialog opened with, kept for the whole edit.
    assert "const [original] = useState<WirelessInterface | null>(existing ?? null);" in modal


def test_name_input_is_bound_to_the_locked_identity():
    modal = (COMP / "WirelessModal.tsx").read_text()
    # A raw `value={form.name}` on the name field would let edit rename the record.
    assert "value={lockedName.value}" in modal
    assert "disabled={lockedName.disabled || loading}" in modal
    assert "value={form.name}" not in modal


def test_version_only_leaves_are_gated_on_capabilities():
    screen = {
        name: (COMP / name).read_text()
        for name in (
            "WirelessModal.tsx",
            "WirelessSecurityFields.tsx",
            "WirelessCapabilityFields.tsx",
            "../network/ValueFieldControls.tsx",
            "useInterfaceDeleteActions.tsx",
        )
    }
    api = REPO / "frontend/src/lib/api"
    sources = {**screen, "wireless.ts": (api / "wireless.ts").read_text(), "wireless-save-ops.ts": (api / "wireless-save-ops.ts").read_text()}
    # The version string decides nothing: the served feature flags do.
    for name, source in sources.items():
        assert "version_info" not in source, name
        assert "is_1_5" not in source and "is_1_4" not in source, name
        assert ".version" not in source, name
    modal = screen["WirelessModal.tsx"]
    assert 'wirelessSupports(capabilities, "bssid") && (' in modal
    assert 'wirelessSupports(capabilities, "country_code") && (' in modal
    assert 'wirelessSupports(capabilities, "wpa_username") && (' in screen["WirelessSecurityFields.tsx"]
    # The shared sections gate the DHCPv6 and interface-identifier leaves on the same capabilities.
    save_ops = sources["wireless-save-ops.ts"]
    for feature in ("dhcpv6_no_request_dns", "dhcpv6_no_request_domain_name", "ipv6_interface_identifier"):
        assert f'{feature}: wirelessSupports(caps, "{feature}")' in save_ops, feature
    # The emit leaves out every leaf the device lacks.
    for feature in ("country_code", "bssid", "wpa_username", "dhcpv6_no_request_dns", "ipv6_interface_identifier"):
        assert f'has("{feature}")' in save_ops, feature
    assert "return caps?.features?.[feature]?.supported === true;" in save_ops
