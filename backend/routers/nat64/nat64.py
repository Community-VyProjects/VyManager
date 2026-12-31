"""
NAT64 Router

API endpoints for managing VyOS NAT64 configuration.
Supports source NAT64 rules with IPv6-to-IPv4 translation pools.
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from batch_dispatch import call_item_batch_op
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from rule_number_field import rule_moves_field, rule_number_field
from session_vyos_service import get_session_vyos_service
from vyos_builders.nat64 import NAT64BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nat64.nat64 import RANGES, NAT64Mapper
from vyos_mappers.rule_tree import renumbered_rules

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/nat64", tags=["nat64"])

RuleNumberField = rule_number_field("rule number", RANGES["rule_number"])
RuleMovesField = rule_moves_field("rule number", RANGES["rule_number"])
PoolNumberField = rule_number_field("pool number", RANGES["pool_number"])


# ==================== Request/Response Models ====================

class NAT64BatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value")


class NAT64BatchRequest(BaseModel):
    """Model for batch NAT64 rule configuration."""
    rule_number: RuleNumberField = Field(..., description="NAT64 rule number")
    pool_number: Optional[PoolNumberField] = Field(None, description="Translation pool number (for pool operations)")
    operations: List[NAT64BatchOperation] = Field(..., description="List of operations to perform")

    model_config = ConfigDict(json_schema_extra={
        "example": {
            "rule_number": "100",
            "operations": [
                {"op": "set_source_rule"},
                {"op": "set_source_rule_description", "value": "Translate IPv6 to IPv4"},
                {"op": "set_source_rule_source_prefix", "value": "64:ff9b::/96"},
            ]
        }
    })


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ==================== Config Response Models ====================

class NAT64TranslationPoolProtocol(BaseModel):
    """Protocol flags for a translation pool."""
    tcp: bool = False
    udp: bool = False
    icmp: bool = False


class NAT64TranslationPool(BaseModel):
    """Translation pool within a NAT64 rule."""
    pool_number: str
    address: Optional[str] = None
    description: Optional[str] = None
    disable: bool = False
    port: Optional[str] = None
    protocol: Optional[NAT64TranslationPoolProtocol] = None


class NAT64SourceRule(BaseModel):
    """NAT64 source rule configuration."""
    rule_number: str
    description: Optional[str] = None
    disable: bool = False
    match_mark: Optional[str] = None
    source_prefix: Optional[str] = None
    translation_pools: List[NAT64TranslationPool] = []


class NAT64ConfigResponse(BaseModel):
    """Full NAT64 configuration response."""
    source_rules: List[NAT64SourceRule] = []
    total: int = 0


class ReorderNAT64Request(BaseModel):
    """New numbers for NAT64 source rules; rules left out keep theirs."""
    model_config = ConfigDict(extra="forbid")
    rules: RuleMovesField = Field(..., description="Current and new rule numbers")


# ==================== Endpoints ====================

@router.get("/capabilities")
async def get_capabilities(request: Request):
    """Get NAT64 capabilities for the current VyOS version."""
    await require_read_permission(request, FeatureGroup.NAT64)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        builder = NAT64BatchBuilder(version=version)
        return builder.get_capabilities()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/config", response_model=NAT64ConfigResponse)
async def get_config(request: Request, refresh: bool = False):
    """Get current NAT64 configuration."""
    await require_read_permission(request, FeatureGroup.NAT64)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)

        mapper = cast(NAT64Mapper, CommandMapperRegistry.get_mapper("nat64", version))
        return NAT64ConfigResponse(**mapper.parse_config(full_config))

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: NAT64BatchRequest):
    """Execute batch NAT64 operations in a single commit.

    Each op names a builder method. The first parameter is bound to
    ``rule_number`` and a ``pool_number`` parameter to the request's
    ``pool_number``; a remaining parameter takes ``value``. A rule-only or
    pool-only op takes no value, and a rule op takes no ``pool_number``.
    """
    await require_write_permission(http_request, FeatureGroup.NAT64)

    try:
        service = get_session_vyos_service(http_request)
        batch = NAT64BatchBuilder(version=service.get_version())

        for operation in request.operations:
            call_item_batch_op(
                batch,
                operation.op,
                request.rule_number,
                operation.value,
                bound={"pool_number": request.pool_number},
            )

        if batch.is_empty():
            return VyOSResponse(success=True, data={"message": "No operations to execute"})

        response = await run_in_threadpool(service.execute_batch, batch)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": "NAT64 configuration updated"} if ok else None,
            error=None if ok else response.error,
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/reorder", response_model=VyOSResponse)
async def reorder_nat64_rules(http_request: Request, request: ReorderNAT64Request):
    """
    Renumber or delete NAT64 source rules in one commit.

    Each moved rule is deleted and recreated under its new number from the
    config subtree the device holds, so no leaf is dropped.
    """
    await require_write_permission(http_request, FeatureGroup.NAT64)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        batch = NAT64BatchBuilder(version=version)
        mapper = cast(NAT64Mapper, CommandMapperRegistry.get_mapper("nat64", version))
        full_config = await run_in_threadpool(service.get_full_config, refresh=True)

        # ValueError is a number the rules do not allow.
        try:
            deleted, recreated = renumbered_rules(
                mapper.rule_trees(full_config),
                [(move.old_number, move.new_number) for move in request.rules],
                "NAT64 source",
            )
            for number in deleted:
                batch.delete_source_rule(number)
            for number, tree in recreated:
                batch.restore_rule(number, tree)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        message = f"Reordered {len(request.rules)} NAT64 rules"
        if batch.is_empty():
            return VyOSResponse(success=True, data={"message": message})

        response = await run_in_threadpool(service.execute_batch, batch)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": message} if ok else None,
            error=None if ok else response.error,
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")
