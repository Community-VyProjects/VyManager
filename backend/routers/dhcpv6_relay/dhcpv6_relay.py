"""DHCPv6 Relay Service Router.

API endpoints for managing VyOS DHCPv6 Relay configuration.
service dhcpv6-relay is the same on VyOS 1.4 and 1.5.

Endpoints:
  GET  /vyos/dhcpv6-relay/capabilities  — feature flags and ranges
  GET  /vyos/dhcpv6-relay/config        — normalized relay configuration
  POST /vyos/dhcpv6-relay/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcpv6_relay import DHCPv6RelayMapper
from vyos_builders.dhcpv6_relay import DHCPv6RelayBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/dhcpv6-relay", tags=["dhcpv6-relay"])


# ============================================================================
# Pydantic Models
# ============================================================================


class DHCPv6ListenInterface(BaseModel):
    interface: str
    address: Optional[str] = None


class DHCPv6UpstreamInterface(BaseModel):
    interface: str
    addresses: List[str] = []


class DHCPv6RelayConfig(BaseModel):
    """Full DHCPv6 relay service configuration."""
    configured: bool = False  # service dhcpv6-relay exists (a bare node counts)
    disabled: bool = False
    max_hop_count: Optional[int] = None
    use_interface_id_option: bool = False
    listen_interfaces: List[DHCPv6ListenInterface] = []
    upstream_interfaces: List[DHCPv6UpstreamInterface] = []


class DHCPv6RelayBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation: one value, or 'interface,address' "
            "for a two-argument op; none for a zero-arg op."
        ),
    )


class DHCPv6RelayBatchRequest(BaseModel):
    operations: List[DHCPv6RelayBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_dhcpv6_relay_capabilities(request: Request):
    """Return DHCPv6 relay feature capabilities."""
    await require_read_permission(request, FeatureGroup.DHCPV6_RELAY)
    try:
        service = get_session_vyos_service(request)
        builder = DHCPv6RelayBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_dhcpv6_relay_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=DHCPv6RelayConfig)
async def get_dhcpv6_relay_config(http_request: Request, refresh: bool = False):
    """Return the full DHCPv6 relay configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.DHCPV6_RELAY)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(DHCPv6RelayMapper, CommandMapperRegistry.get_mapper("dhcpv6_relay", version))
        return DHCPv6RelayConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_dhcpv6_relay_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def dhcpv6_relay_batch_configure(
    http_request: Request, body: DHCPv6RelayBatchRequest
):
    """Execute a batch of DHCPv6 relay configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.DHCPV6_RELAY)
    try:
        service = get_session_vyos_service(http_request)
        builder = DHCPv6RelayBatchBuilder(version=service.get_version())

        try:
            for operation in body.operations:
                # Each comma part is trimmed, so a blank part counts as missing (400).
                value = (
                    ",".join(part.strip() for part in operation.value.split(","))
                    if operation.value
                    else operation.value
                )
                call_comma_batch_op(builder, operation.op, value)
        except ValueError as exc:
            # The mapper refuses a value that is not an interface name. execute_batch raises
            # ValueError for an empty batch, so it stays outside this block.
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "DHCPv6 Relay configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in dhcpv6_relay_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
