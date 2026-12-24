"""GET /vyos/operations/<feature>: the batch vocabulary a generic client reads."""

import asyncio
import inspect
from typing import cast

import pytest
from fastapi import Request

from batch_dispatch import INTERNAL_BUILDER_METHODS
from routers.operations.operations import _BUILDER_REGISTRY, _SUBJECT_FIELDS, get_feature_operations
from vyos_builders.interfaces import BondingInterfaceBuilderMixin


def _vocabulary(feature: str) -> dict:
    return asyncio.run(get_feature_operations(feature, cast(Request, None)))


def _builder_ops(builder_cls: type) -> set[str]:
    return {
        name
        for name, _ in inspect.getmembers(builder_cls, inspect.isfunction)
        if name.startswith(("set_", "delete_", "create_")) and name not in INTERNAL_BUILDER_METHODS
    }


def test_bonding_vocabulary_lists_every_builder_op():
    body = _vocabulary("bonding")
    assert body["subject_field"] == "interface"
    listed = {row["op"] for row in body["operations"]}
    assert _builder_ops(BondingInterfaceBuilderMixin) <= listed
    pd = {row["op"]: row for row in body["operations"]}["set_vif_c_dhcpv6_options_pd_interface_address"]
    assert pd["arg_count"] == 6


def test_firewall_groups_vocabulary_names_the_subject():
    body = _vocabulary("firewall/groups")
    assert body["subject_field"] == "group_name"
    rows = {row["op"]: row for row in body["operations"]}
    assert rows["set_address_group_address"]["args"] == ["group_name", "address"]


@pytest.mark.parametrize("feature", sorted(_SUBJECT_FIELDS))
def test_subject_feature_vocabulary_lists_every_builder_op(feature):
    listed = {row["op"] for row in _vocabulary(feature)["operations"]}
    assert _builder_ops(_BUILDER_REGISTRY[feature]) <= listed
