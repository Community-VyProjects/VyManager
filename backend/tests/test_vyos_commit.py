"""Rejected VyOS commits are status 400 at the one device call site.

pyvyos keeps HTTP 200 and sets error. commit_operations is the only caller
of device.configure_multiple_op, so execute_batch and config discard
see the same result.
"""

from pyvyos.core.rest_client import ApiResponse
from vyos_builders.nat import NATBatchBuilder
from vyos_service import VyOSDeviceConfig, VyOSService

recorded: list[str] = []


def _service() -> VyOSService:
    service = VyOSService(VyOSDeviceConfig(
        hostname="lab",
        apikey="key",
        version="1.5",
        instance_id="inst",
    ))
    service._record_managed_config = lambda instance_id: recorded.append(instance_id)
    # A failed commit re-reads the config; nothing changed on this stub router.
    service.get_full_config = lambda refresh=False: {}
    service._read_router_config = lambda refresh=False: {}
    return service


def _rejected() -> ApiResponse:
    return ApiResponse(
        status=200,
        request={},
        result={},
        error="translation requires address and/or port",
    )


def test_execute_batch_rejects_http_200_with_vyos_error():
    recorded.clear()
    service = _service()
    service.device.configure_multiple_op = lambda op_path: _rejected()
    batch = NATBatchBuilder("1.5")
    batch.set_destination_rule(10)

    response = service.execute_batch(batch)

    assert response.status == 400
    assert response.error == "translation requires address and/or port"
    assert recorded == []


def test_execute_batch_keeps_http_200_when_commit_applied():
    recorded.clear()
    service = _service()
    service.device.configure_multiple_op = lambda op_path: ApiResponse(
        status=200,
        request={},
        result={},
        error=False,
    )
    batch = NATBatchBuilder("1.5")
    batch.set_destination_rule(10)

    response = service.execute_batch(batch)

    assert response.status == 200
    assert recorded == ["inst"]
