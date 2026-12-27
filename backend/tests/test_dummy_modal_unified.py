"""Dummy create and edit share one modal.

CreateDummyModal and EditDummyModal were the same form.
They are now DummyModal with existing?: DummyInterface | null.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/dummy"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreateDummyModal.tsx").exists()
    assert not (COMP / "EditDummyModal.tsx").exists()
    assert (COMP / "DummyModal.tsx").exists()
    assert not (COMP / "DeleteDummyModal.tsx").exists()


def test_unified_modal_has_existing_and_both_ops():
    text = (COMP / "DummyModal.tsx").read_text()
    assert "existing?: DummyInterface | null" in text
    assert "const isEdit = !!existing" in text
    assert "createInterface" in text
    assert "updateInterface" in text
    # The name is locked on edit through the shared identity helper.
    assert "const lockedName = lockedIdentity(existing, (i) => i.name, form.name)" in text
    assert "value={lockedName.value}" in text
    assert "disabled={lockedName.disabled}" in text


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/DummyModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.dummy" in page
    assert 'from "@/components/dummy/' not in page
    assert "DummyModal" in page
    assert 'from "@/components/dummy/CreateDummyModal"' not in page
    assert "<CreateDummyModal" not in page
    assert 'from "@/components/dummy/EditDummyModal"' not in page
    assert "<EditDummyModal" not in page
