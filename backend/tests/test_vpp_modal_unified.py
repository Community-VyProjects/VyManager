"""VPP create and edit share one modal.

CreateVppModal and EditVppModal were the same 800-line form.
They are now VppModal with existing?: VppAnyConfig | null.
"""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/vpp"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"


def test_cloned_create_edit_files_are_gone():
    assert not (COMP / "CreateVppModal.tsx").exists()
    assert not (COMP / "EditVppModal.tsx").exists()


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/vpp/VppModal"' in page
    assert "<VppModal" in page
    for gone in ("CreateVppModal", "EditVppModal"):
        assert f'from "@/components/vpp/{gone}"' not in page
        assert f"<{gone}" not in page


def test_modal_uses_shared_mode_helpers():
    modal = (COMP / "VppModal.tsx").read_text()
    assert 'from "@/lib/modal-mode"' in modal
    # Identity field is locked through the shared helper, not an ad hoc flag.
    assert "lockedIdentity(existing, (i) => i.name, draft.name)" in modal
    # The update target name comes from the stored record, not form state.
    assert "modalWriteKind(existing)" in modal


def test_form_logic_lives_in_a_tested_module():
    """The form, save checks and emitted ops have their own tests.

    The save ops and checks live in `lib/api/vpp-save-ops.ts`; the screen-only
    helpers (tabs, problem tab, next free name) in `vpp-form.ts`. Both test
    files run in CI through `npm run test:vpp-save`.
    """
    api = REPO / "frontend/src/lib/api"
    assert (api / "vpp-save-ops.ts").exists()
    assert (api / "vpp-save-ops.test.ts").exists()
    assert (COMP / "vpp-form.ts").exists()
    assert (COMP / "vpp-form.test.ts").exists()
    modal = (COMP / "VppModal.tsx").read_text()
    assert 'from "./vpp-form"' in modal
    assert 'from "@/lib/api/vpp-save-ops"' in modal
    package = (REPO / "frontend/package.json").read_text()
    assert (
        '"test:vpp-save": "tsx --test src/lib/api/vpp-save-ops.test.ts '
        'src/components/vpp/vpp-form.test.ts"'
    ) in package
    lint = next(line for line in package.splitlines() if '"lint":' in line)
    assert "npm run test:vpp-save" in lint


def test_config_ui_shows_no_version_numbers():
    modal = (COMP / "VppModal.tsx").read_text()
    for banned in ("VyOS 1.5", "VyOS 1.4", "1.5+ only", "1.4 only"):
        assert banned not in modal
