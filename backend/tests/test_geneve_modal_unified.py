"""GENEVE create and edit share one modal.

CreateGeneveModal and EditGeneveModal were the same form.
They are now GeneveModal with existing?: GeneveInterface | null.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/geneve"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreateGeneveModal.tsx").exists()
    assert not (COMP / "EditGeneveModal.tsx").exists()
    assert (COMP / "GeneveModal.tsx").exists()
    assert not (COMP / "DeleteGeneveModal.tsx").exists()


def test_unified_modal_has_existing_and_both_ops():
    text = (COMP / "GeneveModal.tsx").read_text()
    assert "existing?: GeneveInterface | null" in text
    assert "const isEdit = !!existing" in text
    assert "createInterface" in text
    assert "updateInterface" in text
    # The name is locked on edit through the shared identity helper.
    assert "const lockedName = lockedIdentity(existing, (i) => i.name, form.name)" in text
    assert "value={lockedName.value}" in text
    assert "disabled={lockedName.disabled}" in text


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/GeneveModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.geneve" in page
    assert 'from "@/components/geneve/' not in page
    assert "GeneveModal" in page
    assert 'from "@/components/geneve/CreateGeneveModal"' not in page
    assert "<CreateGeneveModal" not in page
    assert 'from "@/components/geneve/EditGeneveModal"' not in page
    assert "<EditGeneveModal" not in page
