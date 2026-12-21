"""Tunnel create and edit share one modal.

CreateTunnelModal and EditTunnelModal were the same form.
They are now TunnelModal with existing?: TunnelInterface | null.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/tunnel"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreateTunnelModal.tsx").exists()
    assert not (COMP / "EditTunnelModal.tsx").exists()
    assert (COMP / "TunnelModal.tsx").exists()
    assert not (COMP / "DeleteTunnelModal.tsx").exists()


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/TunnelModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.tunnel" in page
    assert 'from "@/components/tunnel/' not in page
    assert "<TunnelModal" in page
    assert 'from "@/components/tunnel/CreateTunnelModal"' not in page
    assert "<CreateTunnelModal" not in page
    assert 'from "@/components/tunnel/EditTunnelModal"' not in page
    assert "<EditTunnelModal" not in page


def test_modal_uses_shared_mode_helpers():
    modal = (COMP / "TunnelModal.tsx").read_text()
    assert 'from "@/lib/modal-mode"' in modal
    # The name is locked through the shared helper, not an ad hoc flag.
    assert "lockedIdentity(existing, (i) => i.name, form.name)" in modal
    # The encapsulation changes on a live tunnel (lab: gre -> gretap, ipip -> ip6ip6 commit).
    assert "i.encapsulation" not in modal
    # The update target name comes from the stored record, not form state.
    assert "modalWriteKind(existing)" in modal
