"""Bonding create and edit share one modal.

CreateBondingModal and EditBondingModal were the same form.
They are now BondingModal with existing: BondingInterface | null, saving
through the shared ethernet save-ops.
"""

from pathlib import Path

from tests.en_message import en_message

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/bonding"
SAVE_OPS = REPO / "frontend/src/lib/api/bonding-save-ops.ts"
CLIENT = REPO / "frontend/src/lib/api/bonding.ts"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreateBondingModal.tsx").exists()
    assert not (COMP / "EditBondingModal.tsx").exists()
    assert (COMP / "BondingModal.tsx").exists()
    assert (COMP / "DeleteBondingModal.tsx").exists()


def test_unified_modal_has_existing_and_both_writes():
    text = (COMP / "BondingModal.tsx").read_text()
    assert "existing: BondingInterface | null" in text
    # The form and the save diff start from the interface as loaded at open.
    assert "const [original] = useState<BondingInterface | null>(existing ?? null);" in text
    assert "const isEdit = !!original" in text
    # One save: a create diffs against nothing, an edit against the loaded interface.
    assert 'bondingService.saveInterface(write.kind === "update" ? original : null, saved, capabilities)' in text
    client = CLIENT.read_text()
    assert "const name = original ? original.name : form.name.trim();" in client


def test_name_is_locked_on_edit_through_the_shared_helper():
    text = (COMP / "BondingModal.tsx").read_text()
    assert 'from "@/lib/modal-mode"' in text
    assert "lockedIdentity(original, (i) => i.name, form.name)" in text
    assert "modalWriteKind(original)" in text
    assert "value={lockedName.value}" in text
    assert "disabled={lockedName.disabled || loading}" in text
    assert "value={form.name}" not in text
    assert 'tc("alreadyConfigured", { name: p.values?.name ?? "" })' in text
    assert en_message(REPO, "common.json", "alreadyConfigured") == "{name} is already configured."


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/BondingModal"' in page
    assert 'from "@/components/interfaces/DeleteBondingModal"' in page
    assert 'from "@/components/bonding/' not in page
    assert "<BondingModal" in page
    assert 'from "@/components/bonding/CreateBondingModal"' not in page
    assert "<CreateBondingModal" not in page
    assert 'from "@/components/bonding/EditBondingModal"' not in page
    assert "<EditBondingModal" not in page
    # Each open remounts the dialogs.
    assert "key={bondingModalKey}" in page
    assert "key={deleteBondingKey}" in page


def test_screen_gates_version_only_leaves_on_capabilities():
    modal = (COMP / "BondingModal.tsx").read_text()
    save_ops = SAVE_OPS.read_text()
    assert 'bondingSupports(capabilities, "eapol")' in modal
    # The shared sections hide the other 1.5 leaves from the adapter's flags.
    assert "bondingSubCapabilities(capabilities)" in modal
    for feature in (
        "address_ipv6_network",
        "eapol",
        "dhcpv6_no_request_dns",
        "dhcpv6_no_request_domain_name",
        "ipv6_interface_identifier",
    ):
        assert f'"{feature}"' in save_ops
    for source in (
        modal,
        save_ops,
        CLIENT.read_text(),
        PAGE.read_text(),
        (COMP / "DeleteBondingModal.tsx").read_text(),
    ):
        assert "version_info" not in source
        assert "is_1_5" not in source
        assert "is_1_4" not in source


def test_client_posts_without_a_config_refresh():
    client = CLIENT.read_text()
    assert "/vyos/config/refresh" not in client
    assert "refreshConfig" not in client
    assert '"/vyos/bonding/batch"' in client
    assert "interface: interfaceName" in client
