"""
NAT66 Router

API endpoints for managing VyOS NAT66 configuration.
Supports source and destination NAT66 rules for IPv6-to-IPv6 translation.
"""

import logging
from typing import Any, Dict, List, Literal, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from batch_dispatch import call_item_batch_op
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from rule_number_field import rule_moves_field, rule_number_field
from session_vyos_service import get_session_vyos_service
from vyos_builders.nat66 import NAT66BatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nat66.nat66 import RANGES, NAT66Mapper
from vyos_mappers.rule_tree import renumbered_rules

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/nat66", tags=["nat66"])

RuleType = Literal["source", "destination"]
RuleNumberField = rule_number_field("rule number", RANGES["rule_number"])
RuleMovesField = rule_moves_field("rule number", RANGES["rule_number"])


# ==================== Request/Response Models ====================

class NAT66BatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value; several values are joined with ':'")


class NAT66BatchRequest(BaseModel):
    """Model for batch NAT66 rule configuration."""
    rule_number: RuleNumberField = Field(..., description="NAT66 rule number")
    rule_type: RuleType = Field(..., description="Rule type: 'source' or 'destination'")
    operations: List[NAT66BatchOperation] = Field(..., description="List of operations to perform")

    model_config = ConfigDict(json_schema_extra={
        "example": {
            "rule_number": "100",
            "rule_type": "source",
            "operations": [
                {"op": "set_source_rule"},
                {"op": "set_source_rule_description", "value": "IPv6 masquerade"},
                {"op": "set_source_rule_outbound_interface_name", "value": "eth0"},
                {"op": "set_source_rule_translation_address", "value": "masquerade"},
                {"op": "set_source_rule_destination_group", "value": "address-group:SERVERS"},
            ]
        }
    })


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ==================== Config Response Models ====================

class NAT66RuleGroup(BaseModel):
    """Firewall group matches on one side of a rule (VyOS 1.5 only)."""
    address_group: Optional[str] = None
    domain_group: Optional[str] = None
    mac_group: Optional[str] = None
    network_group: Optional[str] = None
    port_group: Optional[str] = None


class NAT66RuleMatch(BaseModel):
    """Source or destination match. Source rules use ``prefix``, destination rules ``address``."""
    address: Optional[str] = None
    prefix: Optional[str] = None
    port: Optional[str] = None
    group: Optional[NAT66RuleGroup] = None


class NAT66RuleTranslation(BaseModel):
    """Translation configuration for a NAT66 rule."""
    address: Optional[str] = None
    port: Optional[str] = None


class NAT66SourceRule(BaseModel):
    """NAT66 source rule configuration."""
    rule_number: str
    description: Optional[str] = None
    disable: bool = False
    exclude: bool = False
    log: bool = False
    protocol: Optional[str] = None
    outbound_interface: Optional[str] = None
    source: Optional[NAT66RuleMatch] = None
    destination: Optional[NAT66RuleMatch] = None
    translation: Optional[NAT66RuleTranslation] = None


class NAT66DestinationRule(BaseModel):
    """NAT66 destination rule configuration."""
    rule_number: str
    description: Optional[str] = None
    disable: bool = False
    exclude: bool = False
    log: bool = False
    protocol: Optional[str] = None
    inbound_interface: Optional[str] = None
    source: Optional[NAT66RuleMatch] = None
    destination: Optional[NAT66RuleMatch] = None
    translation: Optional[NAT66RuleTranslation] = None


class NAT66ConfigResponse(BaseModel):
    """Full NAT66 configuration response."""
    source_rules: List[NAT66SourceRule] = []
    destination_rules: List[NAT66DestinationRule] = []
    total: int = 0


class ReorderNAT66Request(BaseModel):
    """New numbers for NAT66 rules of one type; rules left out keep theirs."""
    model_config = ConfigDict(extra="forbid")
    rule_type: RuleType = Field(..., description="Rule type: 'source' or 'destination'")
    rules: RuleMovesField = Field(..., description="Current and new rule numbers")


# ==================== Endpoints ====================

@router.get("/capabilities")
async def get_capabilities(request: Request):
    """Get NAT66 capabilities for the current VyOS version."""
    await require_read_permission(request, FeatureGroup.NAT66)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        builder = NAT66BatchBuilder(version=version)
        return builder.get_capabilities()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/config", response_model=NAT66ConfigResponse)
async def get_config(request: Request, refresh: bool = False):
    """Get current NAT66 configuration."""
    await require_read_permission(request, FeatureGroup.NAT66)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)

        mapper = cast(NAT66Mapper, CommandMapperRegistry.get_mapper("nat66", version))
        return NAT66ConfigResponse(**mapper.parse_config(full_config))

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: NAT66BatchRequest):
    """Execute batch NAT66 operations in a single commit.

    Each op names a builder method of this rule type. The first parameter is
    bound to ``rule_number``; further parameters come from ``value``, split on
    ``:`` (``group_type:name`` for a group match). A rule-only op takes no value.
    """
    await require_write_permission(http_request, FeatureGroup.NAT66)

    try:
        service = get_session_vyos_service(http_request)
        batch = NAT66BatchBuilder(version=service.get_version())

        prefixes = (f"set_{request.rule_type}_rule", f"delete_{request.rule_type}_rule")
        try:
            for operation in request.operations:
                if not operation.op.startswith(prefixes):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Operation {operation.op} is not a {request.rule_type} rule operation",
                    )
                call_item_batch_op(
                    batch, operation.op, request.rule_number, operation.value, separator=":"
                )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        if batch.is_empty():
            return VyOSResponse(success=True, data={"message": "No operations to execute"})

        response = await run_in_threadpool(service.execute_batch, batch)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": "NAT66 configuration updated"} if ok else None,
            error=None if ok else response.error,
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/reorder", response_model=VyOSResponse)
async def reorder_nat66_rules(http_request: Request, request: ReorderNAT66Request):
    """
    Renumber or delete NAT66 rules of one type in one commit.

    Each moved rule is deleted and recreated under its new number from the
    config subtree the device holds, so no leaf is dropped.
    """
    await require_write_permission(http_request, FeatureGroup.NAT66)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        batch = NAT66BatchBuilder(version=version)
        mapper = cast(NAT66Mapper, CommandMapperRegistry.get_mapper("nat66", version))
        full_config = await run_in_threadpool(service.get_full_config, refresh=True)

        delete_rule = batch.delete_source_rule if request.rule_type == "source" else batch.delete_destination_rule
        # ValueError is a number the rules do not allow.
        try:
            deleted, recreated = renumbered_rules(
                mapper.rule_trees(full_config, request.rule_type),
                [(move.old_number, move.new_number) for move in request.rules],
                f"NAT66 {request.rule_type}",
            )
            for number in deleted:
                delete_rule(number)
            for number, tree in recreated:
                batch.restore_rule(request.rule_type, number, tree)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        message = f"Reordered {len(request.rules)} NAT66 {request.rule_type} rules"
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
