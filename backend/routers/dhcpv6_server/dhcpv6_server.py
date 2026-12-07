"""DHCPv6 Server Router.

API endpoints for managing VyOS DHCPv6 server configuration.

Endpoints:
  GET  /vyos/dhcpv6-server/capabilities  — feature flags, option leaves, value lists, ranges and name patterns
  GET  /vyos/dhcpv6-server/config        — normalized server configuration
  POST /vyos/dhcpv6-server/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcpv6_server import DHCPv6ServerMapper
from vyos_builders.dhcpv6_server import DHCPv6ServerBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/dhcpv6-server", tags=["dhcpv6-server"])


# ============================================================================
# Pydantic Models
# ============================================================================


class DHCPv6Options(BaseModel):
    """Options of one scope (shared network, subnet, range, static mapping)."""

    name_servers: List[str] = []
    domain_search: List[str] = []
    info_refresh_time: Optional[int] = None
    capwap_controller: Optional[str] = None
    captive_portal: Optional[str] = None
    time_zone: Optional[str] = None
    nis_domain: Optional[str] = None
    nisplus_domain: Optional[str] = None
    nis_servers: List[str] = []
    nisplus_servers: List[str] = []
    sip_servers: List[str] = []
    sntp_servers: List[str] = []
    cisco_tftp_servers: List[str] = []


class DHCPv6StaticMapping(BaseModel):
    name: str
    disabled: bool = False
    duid: Optional[str] = None        # 1.4: identifier leaf, 1.5: duid leaf
    mac: Optional[str] = None
    ipv6_addresses: List[str] = []    # at most one on 1.4
    ipv6_prefixes: List[str] = []     # at most one on 1.4
    options: DHCPv6Options = Field(default_factory=DHCPv6Options)


class DHCPv6AddressRange(BaseModel):
    """A 1.5 named range, or a 1.4 address-range start or prefix entry."""

    range_id: str                     # range name (1.5), start_<ip> / prefix_<net> (1.4)
    start: Optional[str] = None
    stop: Optional[str] = None
    prefix: Optional[str] = None
    temporary: bool = False           # 1.4 address-range prefix temporary
    options: DHCPv6Options = Field(default_factory=DHCPv6Options)


class DHCPv6PrefixDelegation(BaseModel):
    """A 1.5 prefix entry, or a 1.4 start entry."""

    prefix: Optional[str] = None
    delegated_length: Optional[int] = None
    prefix_length: Optional[int] = None
    excluded_prefix: Optional[str] = None
    excluded_prefix_length: Optional[int] = None
    start: Optional[str] = None
    stop: Optional[str] = None


class DHCPv6Subnet(BaseModel):
    subnet: str
    subnet_id: Optional[int] = None
    interface: Optional[str] = None
    lease_default: Optional[int] = None
    lease_minimum: Optional[int] = None
    lease_maximum: Optional[int] = None
    options: DHCPv6Options = Field(default_factory=DHCPv6Options)
    address_ranges: List[DHCPv6AddressRange] = []
    prefix_delegations: List[DHCPv6PrefixDelegation] = []
    static_mappings: List[DHCPv6StaticMapping] = []


class DHCPv6SharedNetwork(BaseModel):
    name: str
    description: Optional[str] = None
    disabled: bool = False
    interface: Optional[str] = None
    options: DHCPv6Options = Field(default_factory=DHCPv6Options)
    subnets: List[DHCPv6Subnet] = []


class DHCPv6ServerConfig(BaseModel):
    configured: bool = False
    disabled: bool = False
    disable_route_autoinstall: bool = False
    preference: Optional[int] = None
    log_level: Optional[str] = None
    global_name_servers: List[str] = []
    listen_interfaces: List[str] = []
    shared_networks: List[DHCPv6SharedNetwork] = []
    total_subnets: int = 0
    total_static_mappings: int = 0


class DHCPv6ServerBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation. "
            "Single-arg methods: plain string. "
            "Multi-arg methods: comma-separated; the last argument keeps its commas."
        ),
    )


class DHCPv6ServerBatchRequest(BaseModel):
    operations: List[DHCPv6ServerBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_dhcpv6_server_capabilities(request: Request):
    """Return DHCPv6 server feature capabilities for this device."""
    await require_read_permission(request, FeatureGroup.DHCPV6_SERVER)
    try:
        service = get_session_vyos_service(request)
        builder = DHCPv6ServerBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_dhcpv6_server_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=DHCPv6ServerConfig)
async def get_dhcpv6_server_config(http_request: Request, refresh: bool = False):
    """Return the full DHCPv6 server configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.DHCPV6_SERVER)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(DHCPv6ServerMapper, CommandMapperRegistry.get_mapper("dhcpv6_server", version))
        return DHCPv6ServerConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_dhcpv6_server_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def dhcpv6_server_batch_configure(
    http_request: Request, body: DHCPv6ServerBatchRequest
):
    """Execute a batch of DHCPv6 server configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.DHCPV6_SERVER)
    try:
        service = get_session_vyos_service(http_request)
        builder = DHCPv6ServerBatchBuilder(version=service.get_version())

        try:
            for operation in body.operations:
                call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as exc:
            # The builder raises ValueError for a node or option leaf this
            # device lacks and for a value the device rejects.
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "DHCPv6 server configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in dhcpv6_server_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
