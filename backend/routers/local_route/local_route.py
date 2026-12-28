"""
Local Route Router

API endpoints for managing VyOS local route policy configuration.
Supports both IPv4 (local-route) and IPv6 (local-route6) rules.
"""

import logging
from typing import Any, Dict, List, Literal, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import run_in_threadpool

from batch_dispatch import call_item_batch_op, resolve_batch_method
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.local_route import LocalRouteBatchBuilder
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.local_route.local_route import RANGES, LocalRouteMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/local-route", tags=["local-route"])

RuleType = Literal["ipv4", "ipv6"]


# ============================================================================
# Pydantic Models
# ============================================================================


class LocalRouteRule(BaseModel):
    """A local route rule (IPv4 or IPv6)."""

    rule_number: int = Field(..., description="Rule number (1-32765)")
    source_addresses: List[str] = Field([], description="Source addresses and prefixes")
    destination_addresses: List[str] = Field([], description="Destination addresses and prefixes")
    inbound_interface: Optional[str] = Field(None, description="Inbound interface name")
    fwmark: Optional[str] = Field(None, description="Firewall mark to match")
    protocol: Optional[str] = Field(None, description="IP protocol name or number")
    source_port: Optional[str] = Field(None, description="Source port")
    destination_port: Optional[str] = Field(None, description="Destination port")
    table: Optional[str] = Field(None, description="Routing table (1-200 or 'main')")
    vrf: Optional[str] = Field(None, description="VRF instance name (VyOS 1.5+ only)")


class LocalRouteConfigResponse(BaseModel):
    """Response containing all local route rules."""

    ipv4_rules: List[LocalRouteRule] = []
    ipv6_rules: List[LocalRouteRule] = []
    total_ipv4: int = 0
    total_ipv6: int = 0


class LocalRouteCapabilitiesResponse(BaseModel):
    """Feature flags, value lists and numeric ranges for this device."""

    version: str
    features: Dict[str, Dict[str, bool]]
    values: Dict[str, List[str]]
    ranges: Dict[str, Dict[str, int]]


class LocalRouteBatchOperation(BaseModel):
    """Single operation in a batch request."""

    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value")


class LocalRouteBatchRequest(BaseModel):
    """Model for batch configuration."""

    rule_number: int = Field(..., ge=RANGES["rule"]["min"], le=RANGES["rule"]["max"], description="Rule number")
    rule_type: RuleType = Field(..., description="Rule type: 'ipv4' or 'ipv6'")
    operations: List[LocalRouteBatchOperation]


class LocalRouteReorderRequest(BaseModel):
    """New order of a family's rules; each listed number takes the next sorted slot."""

    rule_type: RuleType = Field(..., description="Rule type: 'ipv4' or 'ipv6'")
    rule_numbers: List[int] = Field(..., min_length=1, description="Every rule number, in the new order")

    @field_validator("rule_numbers")
    @classmethod
    def no_duplicates(cls, value: List[int]) -> List[int]:
        if len(set(value)) != len(value):
            raise ValueError("rule_numbers must not repeat")
        return value


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""

    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


def _mapper(version: str) -> LocalRouteMapper:
    return cast(LocalRouteMapper, CommandMapperRegistry.get_mapper("local_route", version))


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities", response_model=LocalRouteCapabilitiesResponse)
async def get_local_route_capabilities(http_request: Request):
    """
    Get feature capabilities based on device VyOS version.

    Returns feature flags, value lists and numeric ranges.
    """
    # Check RBAC permission
    await require_read_permission(http_request, FeatureGroup.LOCAL_ROUTE)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        builder = LocalRouteBatchBuilder(version=version)
        return builder.get_capabilities()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config (Generalized Data)
# ============================================================================


@router.get("/config", response_model=LocalRouteConfigResponse)
async def get_local_route_config(http_request: Request, refresh: bool = False):
    """
    Get all local route configurations in a generalized format.

    Args:
        refresh: If True, force refresh from VyOS. If False, use cache.

    Returns:
        Generalized configuration data for IPv4 and IPv6 rules
    """
    # Check RBAC permission
    await require_read_permission(http_request, FeatureGroup.LOCAL_ROUTE)

    try:
        service = get_session_vyos_service(http_request)
        mapper = _mapper(service.get_version())
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        return LocalRouteConfigResponse(**mapper.parse_config(full_config or {}))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def local_route_batch_configure(http_request: Request, body: LocalRouteBatchRequest):
    """
    Execute a batch of configuration operations for a local route rule.

    Each op names a builder method of this rule type. The first parameter is
    bound to ``rule_number`` and the value fills the second; a rule-only op
    takes no value.
    """
    # Check RBAC permission
    await require_write_permission(http_request, FeatureGroup.LOCAL_ROUTE)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        builder = LocalRouteBatchBuilder(version=version)

        try:
            for operation in body.operations:
                # Resolve first so an unknown or internal op reports itself, not the family.
                resolve_batch_method(builder, operation.op)
                if ("local_route6" in operation.op) != (body.rule_type == "ipv6"):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Operation {operation.op} does not match rule type {body.rule_type}",
                    )
                call_item_batch_op(builder, operation.op, body.rule_number, operation.value)
        except ValueError as e:
            # A node this version does not have, or a value the device refuses.
            raise HTTPException(status_code=400, detail=str(e))

        response = await run_in_threadpool(service.execute_batch, builder)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": "Configuration updated"} if ok else None,
            error=None if ok else response.error,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 4: Reorder Rules
# ============================================================================


@router.post("/reorder", response_model=VyOSResponse)
async def local_route_reorder_rules(http_request: Request, body: LocalRouteReorderRequest):
    """
    Renumber a family's rules in one commit.

    The listed rules must be exactly the family's rules. Each moved rule is
    deleted and recreated from its own config subtree under its new number, so
    no address or leaf is dropped.
    """
    # Check RBAC permission
    await require_write_permission(http_request, FeatureGroup.LOCAL_ROUTE)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        mapper = _mapper(version)
        builder = LocalRouteBatchBuilder(version=version)

        full_config = await run_in_threadpool(service.get_full_config, refresh=True)
        trees = mapper.rule_trees(full_config or {}, body.rule_type)
        if set(trees) != set(body.rule_numbers):
            raise HTTPException(status_code=400, detail="rule_numbers must list every rule of the family")

        targets = sorted(body.rule_numbers)
        moves = [(old, new) for old, new in zip(body.rule_numbers, targets) if old != new]
        if not moves:
            return VyOSResponse(success=True, data={"message": "Rules reordered"})

        delete_rule = (
            builder.delete_local_route_rule if body.rule_type == "ipv4" else builder.delete_local_route6_rule
        )
        for old, _ in moves:
            delete_rule(old)
        for old, new in moves:
            builder.restore_rule(body.rule_type, new, trees[old])

        response = await run_in_threadpool(service.execute_batch, builder)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": "Rules reordered"} if ok else None,
            error=None if ok else response.error,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")
