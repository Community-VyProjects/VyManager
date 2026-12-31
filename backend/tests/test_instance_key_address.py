"""The stored API key of an instance goes to no other address (#2630).

An update that changed only the host kept the stored key, so the next call sent it to the new
host. A change of host or port, or from HTTPS to HTTP, takes the key in the same request.
"""

import pytest
from fastapi import HTTPException

from routers.session import session as session_router
from tests.test_session_update_cleared_fields import INSTANCE_ROW, NOT_SET, _update_instance

HTTP_ROW = {**INSTANCE_ROW, "protocol": "http"}
ELSEWHERE = [{"host": "198.51.100.9"}, {"port": 8443}, {"protocol": "http"}]


@pytest.fixture(autouse=True)
def _one_organization_and_no_ssh_pin(monkeypatch):
    async def nothing(*_args, **_kwargs):
        return None

    monkeypatch.setattr(session_router, "assert_row_in_acting_org", nothing)
    monkeypatch.setattr(session_router, "forget_replaced_router_pin", nothing)


@pytest.mark.parametrize("fields", [*ELSEWHERE, {"host": "198.51.100.9", "name": "edge-2"}, {"host": "192.0.2.1", "port": 8443}])
def test_another_address_without_the_key_is_refused(fields):
    with pytest.raises(HTTPException) as refused:
        _update_instance(**fields)
    assert refused.value.status_code == 400
    assert refused.value.detail == (
        "Changing the host or port, or HTTPS to HTTP, needs the instance's API key in the same request")


@pytest.mark.parametrize("fields", ELSEWHERE)
def test_another_address_with_the_key_is_written(fields):
    conn = _update_instance(api_key="typed", **fields)
    [(column, value)] = fields.items()
    assert conn.written(column) == value
    assert conn.written("apiKey") == "typed"


@pytest.mark.parametrize("row, fields, column", [
    (INSTANCE_ROW, {"name": "edge-2"}, "name"),
    (INSTANCE_ROW, {"site_id": "site-2"}, "siteId"),
    (INSTANCE_ROW, {"host": "192.0.2.1", "port": 443, "protocol": "https", "timeout": 20}, "timeout"),
    (INSTANCE_ROW, {"ssh_port": 2222}, "sshPort"),
    (HTTP_ROW, {"protocol": "http", "timeout": 20}, "timeout"),
    (HTTP_ROW, {"protocol": "https"}, "protocol"),
], ids=["name", "move", "same address", "ssh port", "still http", "http to https"])
def test_the_same_address_needs_no_key(row, fields, column):
    conn = _update_instance(row, **fields)
    assert conn.written(column) != NOT_SET
    assert conn.written("apiKey") == NOT_SET


def test_a_row_with_no_protocol_is_https():
    with pytest.raises(HTTPException) as refused:
        _update_instance({**INSTANCE_ROW, "protocol": None}, protocol="http")
    assert refused.value.status_code == 400
