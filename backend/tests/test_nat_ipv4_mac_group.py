"""IPv4 NAT modals must offer mac-group match.

The mapper already takes group_type. 1.4 and 1.5 accept mac-group under
source and destination NAT rule source/destination group. The IPv4 NAT
modals must expose that type the way NAT66 already does.
"""

from pathlib import Path

import pytest

from vyos_builders.nat import NATBatchBuilder

REPO = Path(__file__).resolve().parents[2]
MODALS = [
    REPO / "frontend/src/components/network/SourceNATModal.tsx",
    REPO / "frontend/src/components/network/DestinationNATModal.tsx",
]

CASES = [
    (
        "set_source_rule_source_group",
        (10, "mac-group", "FOO"),
        ["nat", "source", "rule", "10", "source", "group", "mac-group", "FOO"],
    ),
    (
        "set_source_rule_destination_group",
        (10, "mac-group", "FOO"),
        ["nat", "source", "rule", "10", "destination", "group", "mac-group", "FOO"],
    ),
    (
        "set_destination_rule_source_group",
        (10, "mac-group", "FOO"),
        ["nat", "destination", "rule", "10", "source", "group", "mac-group", "FOO"],
    ),
    (
        "set_destination_rule_destination_group",
        (10, "mac-group", "FOO"),
        ["nat", "destination", "rule", "10", "destination", "group", "mac-group", "FOO"],
    ),
]


@pytest.mark.parametrize("version", ["1.4", "1.5"])
@pytest.mark.parametrize("method, args, expected_path", CASES)
def test_nat_mac_group_paths(version, method, args, expected_path):
    builder = NATBatchBuilder(version)
    getattr(builder, method)(*args)
    operations = builder.get_operations()
    assert [(item["op"], item["path"]) for item in operations] == [("set", expected_path)]


@pytest.mark.parametrize("modal", MODALS, ids=lambda p: p.name)
def test_ipv4_nat_modal_offers_mac_group(modal):
    # Both modals render the shared rule dialog; its group-type pick lists the served
    # `values.group_types` (mac-group on both labs) and names mac groups on each side.
    assert "<NATRuleDialog" in modal.read_text()
    shared = (modal.parent / "NATRuleDialog.tsx").read_text()
    ops = (REPO / "frontend/src/lib/api/nat-save-ops.ts").read_text()
    assert "export function matchGroupTypes(" in ops
    assert "const groupTypes = matchGroupTypes(values?.group_types);" in shared
    # The group-type label and group-list lookups live in one shared module.
    groups = (modal.parent / "nat-groups.ts").read_text()
    assert '"mac-group": (config) => config.mac_groups' in groups
    assert '"mac-group": "form.macGroup"' in groups
    assert 'from "./nat-groups"' in shared
    assert "natGroupNames(groups, type)" in shared and "natGroupLabel(t, type)" in shared
    assert "[...groupTypes, match.groupType]" in shared
    side_map = shared.split('{(["source", "destination"] as const).map((side) => (', 1)
    assert len(side_map) == 2 and "<NATSideEditor" in side_map[1].split("))}", 1)[0]
