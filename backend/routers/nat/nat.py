"""
NAT Router

API endpoints for managing VyOS NAT configuration.
Supports source, destination, static and CGNAT (1.5) rules.
"""

import inspect
import logging
from typing import Any, Callable, Dict, List, Literal, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from batch_dispatch import call_item_batch_op, resolve_batch_method
from fastapi_permissions import require_read_permission, require_write_permission
from middleware.session import add_instance_identity
from rbac_permissions import FeatureGroup
from rule_number_field import rule_moves_field, rule_number_field
from session_vyos_service import get_session_vyos_service
from vyos_builders.nat import NATBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nat.nat import RANGES, NATMapper
from vyos_mappers.rule_tree import renumbered_rules

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/nat", tags=["nat"])

NATType = Literal["source", "destination", "static", "cgnat"]
RuleNumberField = rule_number_field("rule number", RANGES["rule_number"])
RuleMovesField = rule_moves_field("rule number", RANGES["rule_number"])


# Builder op names per NAT type: ``set_<scope>...`` / ``delete_<scope>...``.
_OP_SCOPES: Dict[str, str] = {
    "source": "source_rule",
    "destination": "destination_rule",
    "static": "static_rule",
    "cgnat": "cgnat",
}


# ==================== Batch Request/Response Models ====================

class NATBatchOperation(BaseModel):
    """Single operation in a batch request."""
    model_config = ConfigDict(extra="forbid")
    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value; several values are joined with '|'")


class NATBatchRequest(BaseModel):
    """Model for batch NAT configuration."""
    rule_number: Optional[RuleNumberField] = Field(None, description="NAT rule number (source/destination/static/cgnat rule ops)")
    item_name: Optional[str] = Field(None, description="CGNAT pool name (cgnat pool ops)")
    nat_type: NATType = Field(..., description="NAT type: source, destination, static, or cgnat")
    operations: List[NATBatchOperation] = Field(..., description="List of operations to perform")

    model_config = ConfigDict(extra="forbid", json_schema_extra={
        "example": {
            "rule_number": "100",
            "nat_type": "source",
            "operations": [
                {"op": "set_source_rule"},
                {"op": "set_source_rule_description", "value": "Masquerade LAN"},
                {"op": "set_source_rule_outbound_interface_name", "value": "eth0"},
                {"op": "set_source_rule_source_address", "value": "192.168.1.0/24"},
                {"op": "set_source_rule_destination_group", "value": "address-group|SERVERS"},
                {"op": "set_source_rule_translation_address", "value": "masquerade"},
            ]
        }
    })


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ==================== Config Response Models ====================

class NATRuleMatch(BaseModel):
    """Source or destination match of a source/destination rule."""
    address: Optional[str] = None
    fqdn: Optional[str] = None
    port: Optional[str] = None
    group: Optional[Dict[str, str]] = None  # {group-type: name}


class NATRuleTranslationOptions(BaseModel):
    """Translation options configuration."""
    address_mapping: Optional[str] = None
    port_mapping: Optional[str] = None


class NATRuleTranslationRedirect(BaseModel):
    """Translation redirect configuration (destination rules)."""
    port: Optional[str] = None


class NATRuleTranslation(BaseModel):
    """Translation configuration for a source/destination rule."""
    address: Optional[str] = None
    port: Optional[str] = None
    options: Optional[NATRuleTranslationOptions] = None
    redirect: Optional[NATRuleTranslationRedirect] = None


class NATRuleLoadBalanceBackend(BaseModel):
    """Load balance backend with optional weight."""
    name: str
    weight: Optional[str] = None


class NATRuleLoadBalance(BaseModel):
    """Load balance configuration; ``hash`` is a ``multi:`` leaf."""
    hash: List[str] = []
    backends: List[NATRuleLoadBalanceBackend] = []


class SourceNATRule(BaseModel):
    """Source NAT rule configuration."""
    rule_number: str
    description: Optional[str] = None
    source: Optional[NATRuleMatch] = None
    destination: Optional[NATRuleMatch] = None
    outbound_interface: Optional[Dict[str, str]] = None  # {name|group: value}
    protocol: Optional[str] = None
    packet_type: Optional[str] = None
    translation: Optional[NATRuleTranslation] = None
    load_balance: Optional[NATRuleLoadBalance] = None
    disable: bool = False
    exclude: bool = False
    log: bool = False


class DestinationNATRule(BaseModel):
    """Destination NAT rule configuration."""
    rule_number: str
    description: Optional[str] = None
    source: Optional[NATRuleMatch] = None
    destination: Optional[NATRuleMatch] = None
    inbound_interface: Optional[Dict[str, str]] = None  # {name|group: value}
    protocol: Optional[str] = None
    packet_type: Optional[str] = None
    translation: Optional[NATRuleTranslation] = None
    load_balance: Optional[NATRuleLoadBalance] = None
    disable: bool = False
    exclude: bool = False
    log: bool = False


class StaticNATAddress(BaseModel):
    """``destination`` / ``translation`` of a static rule."""
    address: Optional[str] = None


class StaticNATRule(BaseModel):
    """Static NAT rule configuration."""
    rule_number: str
    description: Optional[str] = None
    destination: Optional[StaticNATAddress] = None
    inbound_interface: Optional[str] = None
    translation: Optional[StaticNATAddress] = None
    log: bool = False


class CGNATRule(BaseModel):
    """CGNAT rule configuration."""
    rule_number: str
    source_pool: Optional[str] = None
    translation_pool: Optional[str] = None


class CGNATExternalPoolRange(BaseModel):
    """CGNAT external pool range entry."""
    range: str
    seq: Optional[str] = None


class CGNATExternalPool(BaseModel):
    """CGNAT external pool configuration."""
    name: str
    external_port_range: Optional[str] = None
    per_user_limit_port: Optional[str] = None
    ranges: List[CGNATExternalPoolRange] = []


class CGNATInternalPool(BaseModel):
    """CGNAT internal pool configuration."""
    name: str
    ranges: List[str] = []


class CGNATConfig(BaseModel):
    """CGNAT configuration."""
    log_allocation: bool = False
    external_pools: List[CGNATExternalPool] = []
    internal_pools: List[CGNATInternalPool] = []
    rules: List[CGNATRule] = []


class NATConfigResponse(BaseModel):
    """Response containing all NAT configurations."""
    source_rules: List[SourceNATRule] = []
    destination_rules: List[DestinationNATRule] = []
    static_rules: List[StaticNATRule] = []
    cgnat: Optional[CGNATConfig] = None
    total: int = 0
    by_type: Dict[str, int] = {}


# ==================== Reorder Models ====================

class ReorderNATRequest(BaseModel):
    """New numbers for NAT rules of one type; rules left out keep theirs."""
    model_config = ConfigDict(extra="forbid")
    nat_type: NATType = Field(..., description="NAT type: source, destination, static, or cgnat")
    rules: RuleMovesField = Field(..., description="Current and new rule numbers")


# ==================== Endpoints ====================

@router.get("/capabilities")
async def get_nat_capabilities(request: Request):
    """
    Get NAT capabilities based on device VyOS version.

    Requires: READ permission on NAT
    """
    await require_read_permission(request, FeatureGroup.NAT)

    try:
        service = get_session_vyos_service(request)
        builder = NATBatchBuilder(version=service.get_version())
        capabilities = builder.get_capabilities()

        add_instance_identity(capabilities, request)

        return capabilities
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/config", response_model=NATConfigResponse)
async def get_nat_config(http_request: Request, refresh: bool = False):
    """
    Get all NAT configurations from VyOS.

    Requires: READ permission on NAT
    """
    await require_read_permission(http_request, FeatureGroup.NAT)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)

        mapper = cast(NATMapper, CommandMapperRegistry.get_mapper("nat", version))
        return NATConfigResponse(**mapper.parse_config(full_config))

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


def _apply_operation(batch: NATBatchBuilder, request: NATBatchRequest, operation: NATBatchOperation) -> None:
    """Queue one op of ``request.nat_type``.

    A CGNAT pool op (first parameter ``pool_name``) binds ``item_name``;
    every other op with parameters binds ``rule_number``. Further parameters
    come from ``value``, split on ``|``. A global op (``delete_cgnat``,
    ``set_cgnat_log_allocation``) takes no id and no value.
    """
    op = operation.op
    verb, _, rest = op.partition("_")
    if verb not in ("set", "delete") or not rest.startswith(_OP_SCOPES[request.nat_type]):
        raise HTTPException(status_code=400, detail=f"Operation {op} is not a {request.nat_type} NAT operation")

    method = resolve_batch_method(batch, op)
    params = list(inspect.signature(method).parameters)
    item_name = (request.item_name or "").strip()  # a blank item_name counts as absent
    has_item = bool(item_name)
    has_rule = request.rule_number is not None

    if not params:
        if has_rule or has_item:
            raise HTTPException(
                status_code=400, detail=f"Operation {op} takes no {'rule_number' if has_rule else 'item_name'}"
            )
        if operation.value:
            raise HTTPException(status_code=400, detail=f"Operation {op} takes no value")
        method()
        return

    if params[0] == "pool_name":
        if has_rule:
            raise HTTPException(status_code=400, detail=f"Operation {op} takes no rule_number")
        if not has_item:
            raise HTTPException(status_code=400, detail=f"Operation {op} requires item_name")
        call_item_batch_op(batch, op, item_name, operation.value)
        return

    if has_item:
        raise HTTPException(status_code=400, detail=f"Operation {op} takes no item_name")
    if request.rule_number is None:
        raise HTTPException(status_code=400, detail=f"Operation {op} requires rule_number")
    call_item_batch_op(batch, op, request.rule_number, operation.value)


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure_nat(http_request: Request, request: NATBatchRequest):
    """
    Execute batch NAT operations in a single commit.

    Each op must belong to ``nat_type``. Multi-value ops join their values
    with ``|``: ``<group_type>|<group_name>``, ``<backend>|<weight>``,
    ``<range>|<seq>``.

    Requires: WRITE permission on NAT
    """
    await require_write_permission(http_request, FeatureGroup.NAT)

    try:
        service = get_session_vyos_service(http_request)
        batch = NATBatchBuilder(version=service.get_version())

        try:
            for operation in request.operations:
                _apply_operation(batch, request, operation)
        except ValueError as exc:
            # The builder refuses a 1.5-only node (fqdn, cgnat) on 1.4 and an unknown group type,
            # the mapper a value that is not an interface name.
            raise HTTPException(status_code=400, detail=str(exc))

        if batch.is_empty():
            return VyOSResponse(success=True, data={"message": "No operations to execute"})

        response = await run_in_threadpool(service.execute_batch, batch)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": f"NAT {request.nat_type} configuration updated"} if ok else None,
            error=None if ok else response.error,
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ==================== Reorder ====================

_DELETE_RULE: Dict[str, Callable[[NATBatchBuilder, str], Any]] = {
    "source": NATBatchBuilder.delete_source_rule,
    "destination": NATBatchBuilder.delete_destination_rule,
    "static": NATBatchBuilder.delete_static_rule,
    "cgnat": NATBatchBuilder.delete_cgnat_rule,
}


@router.post("/reorder", response_model=VyOSResponse)
async def reorder_nat_rules(http_request: Request, request: ReorderNATRequest):
    """
    Renumber or delete NAT rules of one type in one commit.

    Each moved rule is deleted and recreated under its new number from the
    config subtree the device holds, so no leaf is dropped.

    Requires: WRITE permission on NAT
    """
    await require_write_permission(http_request, FeatureGroup.NAT)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        batch = NATBatchBuilder(version=version)
        mapper = cast(NATMapper, CommandMapperRegistry.get_mapper("nat", version))
        full_config = await run_in_threadpool(service.get_full_config, refresh=True)

        # ValueError is a number the rules do not allow, or ``cgnat`` on 1.4.
        try:
            deleted, recreated = renumbered_rules(
                mapper.rule_trees(full_config, request.nat_type),
                [(move.old_number, move.new_number) for move in request.rules],
                f"NAT {request.nat_type}",
            )
            for number in deleted:
                _DELETE_RULE[request.nat_type](batch, number)
            for number, tree in recreated:
                batch.restore_rule(request.nat_type, number, tree)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        message = f"Reordered {len(request.rules)} {request.nat_type} NAT rules"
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
