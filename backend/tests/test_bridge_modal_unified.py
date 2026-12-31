"""Bridge create/edit share one modal; bridge VIFs use the shared VLAN dialogs.

CreateBridgeModal/EditBridgeModal were the same form. They are now one
BridgeModal with existing or null, whose interface name is locked on edit.
The bridge VIF modals (CreateBridgeVifModal/EditBridgeVifModal, then
BridgeVifModal/DeleteBridgeVifModal) are gone: the bridge row opens the
shared ComprehensiveVLANModal at the vif level and the page's VLAN delete confirm instead.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/bridge"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreateBridgeModal.tsx").exists()
    assert not (COMP / "EditBridgeModal.tsx").exists()
    assert not (COMP / "CreateBridgeVifModal.tsx").exists()
    assert not (COMP / "EditBridgeVifModal.tsx").exists()
    assert not (COMP / "BridgeVifModal.tsx").exists()
    assert not (COMP / "DeleteBridgeVifModal.tsx").exists()
    assert (COMP / "BridgeModal.tsx").exists()
    assert not (COMP / "DeleteBridgeModal.tsx").exists()


def test_unified_bridge_modal_has_existing_and_one_save():
    text = (COMP / "BridgeModal.tsx").read_text()
    assert "existing: BridgeInterface | null" in text
    assert "const isEdit = !!original" in text
    # One save for both modes: a create diffs against null, an edit against the loaded bridge.
    assert "const write = modalWriteKind(original);" in text
    assert 'bridgeService.saveInterface(write.kind === "update" ? original : null, saved, capabilities)' in text
    # The interface name is locked on edit.
    assert "lockedIdentity(original, (i) => i.name, form.name)" in text
    assert "disabled={lockedName.disabled || loading}" in text


def test_interfaces_page_uses_unified_modal_and_shared_vlan_dialogs():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/BridgeModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.bridge" in page
    assert "BridgeVifModal" not in page
    assert 'from "@/components/bridge/' not in page
    assert "<CreateBridgeModal" not in page
    assert "<EditBridgeModal" not in page
    assert "<CreateBridgeVifModal" not in page
    assert "<EditBridgeVifModal" not in page
    # The bridge row's VIF buttons open the shared VLAN dialogs on that bridge alone, at the vif level.
    vifs = page[page.index("{/* Bridge VIF Modals") :]
    edit = vifs[vifs.index("<ComprehensiveVLANModal") : vifs.index("/>")]
    assert 'level="vif"' in edit
    assert "parents={[bridgeAsVlanParent(bridgeVif.bridge)]}" in edit
    assert "service={bridgeService}" in edit
    assert "capabilities={bridgeSubCapabilities(bridgeCapabilities)}" in edit
    # Their delete is the page's shared VLAN confirm on the bridge.
    assert 'openDelete({ kind: "vlan", parentType: "bridge", target })' in page
    assert "bridge: { parents: bridgeInterfaces, service: bridgeService }," in page
