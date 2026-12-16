"""OpenVPN create and edit share one modal, on capability-gated diff saves.

CreateOpenvpnModal and EditOpenvpnModal were the same form.
They are now OpenvpnModal with existing?: OpenvpnInterface | null.
The modal and the wizard build one form and save through openvpn-save-ops;
every version-only leaf is gated on a capability feature flag.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/openvpn"
API = REPO / "frontend/src/lib/api"
PAGE = REPO / "frontend/src/app/vpn/openvpn/page.tsx"

# The leaves only one of the two versions has, by capability feature flag.
VERSION_FLAGS = (
    "encryption_ncp_ciphers",
    "encryption_data_ciphers",
    "encryption_data_ciphers_fallback",
    "ipv6_address_interface_identifier",
    "ip_version",
)


def _screen_sources() -> dict[str, str]:
    files = [*sorted(COMP.glob("*.tsx")), PAGE, API / "openvpn.ts", API / "openvpn-save-ops.ts"]
    return {str(path.relative_to(REPO)): path.read_text() for path in files}


def test_cloned_create_edit_files_are_gone():
    assert not (COMP / "CreateOpenvpnModal.tsx").exists()
    assert not (COMP / "EditOpenvpnModal.tsx").exists()


def test_openvpn_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/openvpn/OpenvpnModal"' in page
    assert "<OpenvpnModal" in page
    assert 'from "@/components/openvpn/CreateOpenvpnModal"' not in page
    assert "<CreateOpenvpnModal" not in page
    assert 'from "@/components/openvpn/EditOpenvpnModal"' not in page
    assert "<EditOpenvpnModal" not in page


def test_wizard_is_not_folded_into_the_modal():
    assert (COMP / "OpenvpnWizard.tsx").exists()
    page = PAGE.read_text()
    assert "<OpenvpnWizard" in page


def test_modal_locks_the_name_and_picks_the_write_from_the_stored_record():
    modal = (COMP / "OpenvpnModal.tsx").read_text()
    assert 'import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";' in modal
    assert "lockedIdentity(existing, (i) => i.name, form.name)" in modal
    assert "modalWriteKind(existing)" in modal
    # The feature-local copy of those helpers is gone.
    assert not (COMP / "openvpn-modal-mode.ts").exists()


def test_modal_and_wizard_save_one_form_through_the_save_ops():
    modal = (COMP / "OpenvpnModal.tsx").read_text()
    wizard = (COMP / "OpenvpnWizard.tsx").read_text()
    client = (API / "openvpn.ts").read_text()
    for source in (modal, wizard):
        assert "openvpnForm(" in source
    assert "openvpnProblem(original, form, capabilities, { existingNames })" in modal
    # The wizard reads every problem of the form, to stop on the one its current step holds.
    assert "openvpnProblems(null, form, capabilities, { existingNames })" in wizard
    assert "openvpnService.updateInterface(original, form, capabilities)" in modal
    assert "openvpnService.createInterface(form, capabilities)" in wizard
    assert "openvpnCreateOps(form, caps)" in client
    assert "openvpnUpdateOps(original, form, caps)" in client
    assert "openvpnDeleteOps()" in client


def test_screens_never_read_the_version():
    for name, source in _screen_sources().items():
        assert "version_info" not in source, name
        assert "is_1_5" not in source, name
        assert "is_1_4" not in source, name
        assert "capabilities.version" not in source, name
        assert "caps.version" not in source, name
        assert "?? true" not in source, name


def test_version_only_leaves_are_gated_on_capability_feature_flags():
    save_ops = (API / "openvpn-save-ops.ts").read_text()
    # One reader of the flags: supported only when the device says so.
    assert "return caps?.features?.[flag]?.supported === true;" in save_ops
    for flag in VERSION_FLAGS:
        assert f'| "{flag}"' in save_ops or f'  | "{flag}"' in save_ops, flag
    for gate in (
        'ncpCiphers: openvpnSupports(caps, "encryption_ncp_ciphers")',
        'dataCiphers: openvpnSupports(caps, "encryption_data_ciphers")',
        'dataCiphersFallback: openvpnSupports(caps, "encryption_data_ciphers_fallback")',
        'ipVersion: openvpnSupports(caps, "ip_version")',
        'interfaceIdentifier: openvpnSupports(caps, "ipv6_address_interface_identifier")',
    ):
        assert gate in save_ops, gate
    # The emit reads each of those leaves through the same gate the dialogs render on.
    for gated in (
        'gate("ncpCiphers", ',
        'gate("dataCiphers", ',
        'gateText("dataCiphersFallback", "data_ciphers_fallback")',
        'gateText("ipVersion", "ip_version")',
        'gateText("interfaceIdentifier", "ipv6_address_interface_identifier")',
    ):
        assert gated in save_ops, gated
    fields = "".join(path.read_text() for path in COMP.glob("Openvpn*Fields.tsx"))
    for shown in (
        "{shows.ncpCiphers && (",
        "{shows.dataCiphers && (",
        "{shows.dataCiphersFallback && (",
        "{shows.ipVersion && (",
        # The IP tab is the shared section: it is told whether the device has the leaf.
        "supports: { ipv6_interface_identifier: shows.interfaceIdentifier },",
    ):
        assert shown in fields, shown
