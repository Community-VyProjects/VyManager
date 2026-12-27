"""DNS Dynamic Service Router.

API endpoints for managing VyOS Dynamic DNS (ddclient) configuration.
service dns dynamic has the same leaves on VyOS 1.4 and 1.5; the protocol
list and the password length differ and come from the mapper.

Endpoints:
  GET  /vyos/dns-dynamic/capabilities  — ranges and allowed values
  GET  /vyos/dns-dynamic/config        — normalized dynamic DNS configuration
  GET  /vyos/dns-dynamic/status        — resolved addresses from the ddclient cache
  POST /vyos/dns-dynamic/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dns_dynamic import DNSDynamicMapper
from vyos_builders.dns_dynamic import DNSDynamicBatchBuilder
from dns_dynamic_status import DynamicDnsStatusResponse, fetch_dynamic_dns_status
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
import re
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/dns-dynamic", tags=["dns-dynamic"])

# Lab `name` regex (both versions), checked on the first argument of the
# entry ops (`set_name_*`, `delete_name*`). Global ops take an interval or a
# VRF name, which the lab validates by its own rules.
NAME_PATTERN = re.compile(r"[-_a-zA-Z0-9]+")
ENTRY_OP_PREFIXES = ("set_name_", "delete_name")


# ============================================================================
# Pydantic Models
# ============================================================================


class DynamicAddressConfig(BaseModel):
    interface: Optional[str] = None
    web: bool = False  # `address web` exists (a bare node counts)
    web_url: Optional[str] = None
    web_skip: Optional[str] = None


class DynamicNameEntry(BaseModel):
    name: str
    protocol: Optional[str] = None
    server: Optional[str] = None
    username: Optional[str] = None
    password: Optional[str] = None  # "***" when stored; never the secret
    hostnames: List[str] = []
    ip_version: Optional[str] = None
    address: DynamicAddressConfig = Field(default_factory=DynamicAddressConfig)
    description: Optional[str] = None
    ttl: Optional[int] = None
    key: Optional[str] = None
    expiry_time: Optional[int] = None
    wait_time: Optional[int] = None
    zone: Optional[str] = None


class DNSDynamicConfig(BaseModel):
    configured: bool = False  # service dns dynamic exists (a bare node counts)
    interval: Optional[int] = None
    vrf: Optional[str] = None
    entries: List[DynamicNameEntry] = []


class DNSDynamicBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation, comma-separated (\"name,value\"); "
            "the last argument keeps any further commas. None for a zero-arg op."
        ),
    )


class DNSDynamicBatchRequest(BaseModel):
    operations: List[DNSDynamicBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_dns_dynamic_capabilities(request: Request):
    """Return DNS dynamic ranges and the allowed values for this device."""
    await require_read_permission(request, FeatureGroup.DNS_DYNAMIC)
    try:
        service = get_session_vyos_service(request)
        builder = DNSDynamicBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_dns_dynamic_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=DNSDynamicConfig)
async def get_dns_dynamic_config(http_request: Request, refresh: bool = False):
    """Return the full DNS dynamic configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.DNS_DYNAMIC)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(DNSDynamicMapper, CommandMapperRegistry.get_mapper("dns_dynamic", version))
        return DNSDynamicConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_dns_dynamic_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/status", response_model=DynamicDnsStatusResponse)
async def get_dns_dynamic_status(request: Request):
    """Resolved addresses from the ddclient cache (``ShowDynamicStatusDns``).

    A missed read returns ``available: false`` and an empty host list. The
    page keeps the last sample. An unconfigured service is an empty cache.
    """
    await require_read_permission(request, FeatureGroup.DNS_DYNAMIC)
    try:
        service = get_session_vyos_service(request)
        return await fetch_dynamic_dns_status(service)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_dns_dynamic_status")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def dns_dynamic_batch_configure(
    http_request: Request, body: DNSDynamicBatchRequest
):
    """Execute a batch of DNS dynamic configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.DNS_DYNAMIC)
    try:
        service = get_session_vyos_service(http_request)
        builder = DNSDynamicBatchBuilder(version=service.get_version())

        for operation in body.operations:
            # Not stripped: a password or description may hold spaces.
            entry_op = operation.op.startswith(ENTRY_OP_PREFIXES)
            call_comma_batch_op(
                builder,
                operation.op,
                operation.value,
                name_pattern=NAME_PATTERN if entry_op else None,
            )

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "DNS dynamic configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in dns_dynamic_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
