"""PPPoE create and edit share one modal.

CreatePppoeModal and EditPppoeModal were the same form.
They are now PppoeModal with existing?: PppoeInterface | null.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
SAVE_OPS = REPO / "frontend/src/lib/api/pppoe-save-ops.ts"
CLIENT = REPO / "frontend/src/lib/api/pppoe.ts"
OLD = REPO / "frontend/src/components/pppoe"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreatePppoeModal.tsx").exists()
    assert not (COMP / "EditPppoeModal.tsx").exists()
    assert (COMP / "PppoeModal.tsx").exists()
    assert not (COMP / "DeletePppoeModal.tsx").exists()
    # The shared @/lib/modal-mode helpers replaced the PPPoE copies.
    assert not (COMP / "pppoe-modal-mode.ts").exists()
    assert not (COMP / "pppoe-modal-mode.test.ts").exists()


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/PppoeModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.pppoe" in page
    assert 'from "@/components/pppoe/' not in page
    assert "<PppoeModal" in page
    assert 'from "@/components/pppoe/CreatePppoeModal"' not in page
    assert "<CreatePppoeModal" not in page
    assert 'from "@/components/pppoe/EditPppoeModal"' not in page
    assert "<EditPppoeModal" not in page


def test_modal_uses_the_shared_mode_helpers_and_the_save_ops():
    modal = (COMP / "PppoeModal.tsx").read_text()
    assert 'import { lockedIdentity, modalWriteKind } from "@/lib/modal-mode";' in modal
    assert "lockedIdentity(existing, (i) => i.name, form.name)" in modal
    assert "modalWriteKind(existing)" in modal
    assert "pppoeProblem(original, form, capabilities" in modal
    assert "pppoeService.updateInterface(original, form, capabilities)" in modal
    assert "pppoeService.createInterface(form, capabilities)" in modal
    client = CLIENT.read_text()
    for name in ("pppoeCreateOps", "pppoeUpdateOps", "pppoeDeleteOps"):
        assert name in client
    # Saves no longer re-read the whole config behind the page's back.
    assert "/vyos/config/refresh" not in client
    assert "refreshConfig" not in client


def test_modal_and_save_ops_gate_the_1_5_leaves_on_capabilities():
    modal = (COMP / "PppoeModal.tsx").read_text()
    save_ops = SAVE_OPS.read_text()
    client = CLIENT.read_text()
    # Each 1.5-only control renders only when its own flag is on.
    assert "const dhcpv6Address = pppoeDhcpv6Address(capabilities);" in modal
    assert "{dhcpv6Address && checkField(" in modal
    assert 'pppoeSupports(capabilities, "ipv6_address_interface_identifier")' in modal
    assert "{identifierSupported && (" in modal
    assert 'pppoeSupports(capabilities, "dhcpv6_no_request_dns")' in modal
    assert "{noRequestDnsSupported && checkField(" in modal
    assert 'pppoeSupports(capabilities, "dhcpv6_no_request_domain_name")' in modal
    assert "{noRequestDomainNameSupported && checkField(" in modal
    # The save ops keep a hidden leaf at its stored value, so it is never sent.
    for flag in (
        "address_dhcpv6",
        "dhcpv6_no_request_dns",
        "dhcpv6_no_request_domain_name",
        "ipv6_address_interface_identifier",
    ):
        assert f'pppoeSupports(caps, "{flag}")' in save_ops
    assert "caps?.features?.[flag]?.supported === true" in save_ops
    for source in (modal, save_ops, client):
        assert "version_info" not in source
        assert "is_1_4" not in source
        assert "is_1_5" not in source
        assert "?? true" not in source
