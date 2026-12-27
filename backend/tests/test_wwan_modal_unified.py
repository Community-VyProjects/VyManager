"""WWAN create and edit share one modal.

CreateWwanModal and EditWwanModal were the same form.
They are now WwanModal with existing?: WwanInterface | null.
"""

from pathlib import Path

from tests.en_message import en_message

REPO = Path(__file__).resolve().parents[2]
COMP = REPO / "frontend/src/components/interfaces"
PAGE = REPO / "frontend/src/app/network/interfaces/page.tsx"
OLD = REPO / "frontend/src/components/wwan"
SAVE_OPS = REPO / "frontend/src/lib/api/wwan-save-ops.ts"
CLIENT = REPO / "frontend/src/lib/api/wwan.ts"


def test_cloned_create_edit_files_are_gone():
    assert not OLD.exists()
    assert not (COMP / "CreateWwanModal.tsx").exists()
    assert not (COMP / "EditWwanModal.tsx").exists()
    assert (COMP / "WwanModal.tsx").exists()
    assert not (COMP / "DeleteWwanModal.tsx").exists()


def test_interfaces_page_uses_unified_modal():
    page = PAGE.read_text()
    assert 'from "@/components/interfaces/WwanModal"' in page
    # The delete goes through the page's one shared confirm.
    assert "deleteActions.wwan" in page
    assert 'from "@/components/wwan/' not in page
    assert "<WwanModal" in page
    assert 'from "@/components/wwan/CreateWwanModal"' not in page
    assert "<CreateWwanModal" not in page
    assert 'from "@/components/wwan/EditWwanModal"' not in page
    assert "<EditWwanModal" not in page


def test_modal_uses_shared_mode_helpers():
    modal = (COMP / "WwanModal.tsx").read_text()
    assert 'from "@/lib/modal-mode"' in modal
    # The form and the save diff start from the interface as loaded at open.
    assert "const [original] = useState<WwanInterface | null>(existing ?? null);" in modal
    # Identity field is locked through the shared helper, not an ad hoc flag.
    assert "lockedIdentity(original, (i) => i.name, form.name)" in modal
    # The update target name comes from the stored record, not form state.
    assert "modalWriteKind(original)" in modal
    client = CLIENT.read_text()
    assert "const name = original ? original.name : form.name.trim();" in client


def test_name_input_is_bound_to_the_locked_identity():
    modal = (COMP / "WwanModal.tsx").read_text()
    # A raw `value={form.name}` on the name field would let edit rename the record.
    assert "value={lockedName.value}" in modal
    assert "disabled={lockedName.disabled || loading}" in modal
    assert "value={form.name}" not in modal


def test_create_only_name_validation_does_not_run_on_edit():
    """The create rules reject any name already in use.

    Running them on edit would reject every edit of a name the page lists as
    configured.
    """
    save_ops = SAVE_OPS.read_text()
    check = save_ops.split("export function wwanProblem", 1)[1]
    create_only = check.split("if (!original) {", 1)[1].split("\n  }", 1)[0]
    assert "NAME_RE.test(n.name)" in create_only
    assert 'own("alreadyConfigured", { name: n.name })' in create_only
    # Neither name rule is applied outside the create branch.
    rest = check.replace(create_only, "")
    assert "NAME_RE" not in rest
    assert "alreadyConfigured" not in rest
    modal = (COMP / "WwanModal.tsx").read_text()
    assert 'tc("alreadyConfigured", { name: p.values?.name ?? "" })' in modal
    assert en_message(REPO, "common.json", "alreadyConfigured") == "{name} is already configured."


def test_screen_gates_version_only_leaves_on_capabilities():
    modal = (COMP / "WwanModal.tsx").read_text()
    save_ops = SAVE_OPS.read_text()
    # The shared sections hide the 1.5 leaves from the adapter's flags.
    assert "wwanSubCapabilities(capabilities)" in modal
    for feature in (
        "address_ipv6_network",
        "dhcpv6_no_request_dns",
        "dhcpv6_no_request_domain_name",
        "ipv6_interface_identifier",
    ):
        assert f'wwanSupports(caps, "{feature}")' in save_ops or f'has("{feature}")' in save_ops
    for source in (
        modal,
        save_ops,
        CLIENT.read_text(),
        PAGE.read_text(),
        (COMP / "useInterfaceDeleteActions.tsx").read_text(),
    ):
        assert "version_info" not in source
        assert "is_1_5" not in source
