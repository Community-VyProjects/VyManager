"""
MPLS Protocol Router

API endpoints for managing VyOS MPLS (Multiprotocol Label Switching) and
LDP (Label Distribution Protocol) configuration. protocols mpls has the same
leaves on VyOS 1.4 and 1.5.

Endpoints:
  GET  /vyos/mpls/capabilities  — feature flags, allowed values and ranges
  GET  /vyos/mpls/config        — normalized MPLS/LDP configuration (password masked)
  POST /vyos/mpls/batch         — atomic set/delete operations
"""

import logging
import re
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from batch_dispatch import call_comma_batch_op
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.mpls import MplsBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.mpls import MplsMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/mpls", tags=["mpls"])

# The object each op names comes first in its value. An LDP neighbor is the
# lab's ipv4-address (dotted quad, no leading zeros); an interface name is
# refused only when empty or holding whitespace, a comma or a quote (the lab
# accepts any existing interface besides its name regex).
_OCTET = r"(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])"
NEIGHBOR_ADDRESS = re.compile(rf"{_OCTET}(?:\.{_OCTET}){{3}}")
INTERFACE_NAME = re.compile(r"[^\s,'\"]+")


def _name_pattern(op: str) -> Optional["re.Pattern[str]"]:
    if op.startswith(("set_ldp_neighbor", "delete_ldp_neighbor")):
        return NEIGHBOR_ADDRESS
    if op in ("set_interface", "delete_interface") or op.startswith(
        ("set_ldp_interface", "delete_ldp_interface")
    ):
        return INTERFACE_NAME
    return None


# ============================================================================
# Pydantic Models
# ============================================================================


class MplsParameters(BaseModel):
    """Global MPLS parameters."""
    maximum_ttl: Optional[int] = None
    no_propagate_ttl: bool = False


class MplsLdpDiscovery(BaseModel):
    """LDP discovery timer and transport address settings."""
    hello_ipv4_holdtime: Optional[int] = None
    hello_ipv4_interval: Optional[int] = None
    hello_ipv6_holdtime: Optional[int] = None
    hello_ipv6_interval: Optional[int] = None
    session_ipv4_holdtime: Optional[int] = None
    session_ipv6_holdtime: Optional[int] = None
    transport_ipv4_address: Optional[str] = None
    transport_ipv6_address: Optional[str] = None


class MplsLdpAllocation(BaseModel):
    """LDP FEC allocation filtering."""
    ipv4_access_list: Optional[str] = None
    ipv6_access_list: Optional[str] = None


class MplsLdpExportFilter(BaseModel):
    """LDP export filter (FEC + neighbor ACLs)."""
    filter_access_list: Optional[str] = None
    neighbor_access_list: Optional[str] = None


class MplsLdpExport(BaseModel):
    """LDP label export configuration."""
    ipv4_explicit_null: bool = False
    ipv4_export_filter: MplsLdpExportFilter = Field(default_factory=MplsLdpExportFilter)
    ipv6_explicit_null: bool = False
    ipv6_export_filter: MplsLdpExportFilter = Field(default_factory=MplsLdpExportFilter)


class MplsLdpImportFilter(BaseModel):
    """LDP import filter (FEC + neighbor ACLs)."""
    filter_access_list: Optional[str] = None
    neighbor_access_list: Optional[str] = None


class MplsLdpImportConfig(BaseModel):
    """LDP label import configuration."""
    ipv4_import_filter: MplsLdpImportFilter = Field(default_factory=MplsLdpImportFilter)
    ipv6_import_filter: MplsLdpImportFilter = Field(default_factory=MplsLdpImportFilter)


class MplsLdpNeighbor(BaseModel):
    """LDP neighbor-specific settings. A stored password is returned as ***."""
    address: str
    password: Optional[str] = None
    session_holdtime: Optional[int] = None
    ttl_security: Optional[str] = None


class MplsLdpInterface(BaseModel):
    """LDP interface configuration."""
    name: str
    disable_establish_hello: bool = False


class MplsLdpTargetedNeighbor(BaseModel):
    """LDP targeted neighbor settings for one address family."""
    enable: bool = False
    addresses: List[str] = []
    hello_holdtime: Optional[int] = None
    hello_interval: Optional[int] = None


class MplsLdpParameters(BaseModel):
    """LDP miscellaneous parameters."""
    cisco_interop_tlv: bool = False
    ordered_control: bool = False
    transport_prefer_ipv4: bool = False


class MplsLdpConfig(BaseModel):
    """Complete LDP configuration."""
    router_id: Optional[str] = None
    interfaces: List[MplsLdpInterface] = []
    neighbors: List[MplsLdpNeighbor] = []
    discovery: MplsLdpDiscovery = Field(default_factory=MplsLdpDiscovery)
    allocation: MplsLdpAllocation = Field(default_factory=MplsLdpAllocation)
    export: MplsLdpExport = Field(default_factory=MplsLdpExport)
    ldp_import: MplsLdpImportConfig = Field(default_factory=MplsLdpImportConfig)
    targeted_neighbor_ipv4: MplsLdpTargetedNeighbor = Field(default_factory=MplsLdpTargetedNeighbor)
    targeted_neighbor_ipv6: MplsLdpTargetedNeighbor = Field(default_factory=MplsLdpTargetedNeighbor)
    parameters: MplsLdpParameters = Field(default_factory=MplsLdpParameters)


class MplsConfig(BaseModel):
    """Complete MPLS configuration."""
    enabled: bool = False
    interfaces: List[str] = []
    parameters: MplsParameters = Field(default_factory=MplsParameters)
    ldp: Optional[MplsLdpConfig] = None


class MplsBatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation, comma-separated for multi-argument "
            "methods ('192.0.2.1,30'); the last argument keeps further commas."
        ),
    )


class MplsBatchRequest(BaseModel):
    """Batch configuration request."""
    operations: List[MplsBatchOperation]


class VyOSResponse(BaseModel):
    """Standard VyOS operation response."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_mpls_capabilities(request: Request):
    """Return MPLS feature flags, allowed values and ranges for the connected router."""
    await require_read_permission(request, FeatureGroup.MPLS)
    try:
        service = get_session_vyos_service(request)
        builder = MplsBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_mpls_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=MplsConfig)
async def get_mpls_config(http_request: Request, refresh: bool = False):
    """Return the full MPLS/LDP configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.MPLS)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(MplsMapper, CommandMapperRegistry.get_mapper("mpls", service.get_version()))
        return MplsConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_mpls_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def mpls_batch_configure(http_request: Request, body: MplsBatchRequest):
    """Execute a batch of MPLS/LDP configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.MPLS)
    try:
        service = get_session_vyos_service(http_request)
        builder = MplsBatchBuilder(version=service.get_version())

        for operation in body.operations:
            call_comma_batch_op(
                builder,
                operation.op,
                operation.value,
                name_pattern=_name_pattern(operation.op),
            )

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "MPLS configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in mpls_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
