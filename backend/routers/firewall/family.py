"""
Firewall address-family router.

One implementation parameterized by family (ipv4 or ipv6).
"""

import inspect
import logging
from typing import Any, Dict, List, Literal, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.concurrency import run_in_threadpool

from batch_dispatch import resolve_batch_method
from fastapi_permissions import FeatureGroup, require_read_permission, require_write_permission
from middleware.session import add_instance_identity
from rule_number_field import rule_moves_field, rule_number_field
from session_vyos_service import get_session_vyos_service
from vyos_builders.firewall.family_batch_builder import FirewallFamilyBatchBuilder
from vyos_builders.value_checks import choice
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.family import FAMILIES, RULE_NUMBER, FirewallFamilyMapper
from vyos_mappers.rule_tree import renumbered_rules

logger = logging.getLogger(__name__)

RuleNumberField = rule_number_field("rule number", RULE_NUMBER)
RuleMovesField = rule_moves_field("rule number", RULE_NUMBER)


# ========================================================================
# Pydantic Models
# ========================================================================

class FirewallRule(BaseModel):
    """One rule: its leaves keyed by node name (``source address``)."""
    rule_number: str
    nodes: Dict[str, List[str]]  # an empty list is a leaf without a value (``log``)


class FirewallChain(BaseModel):
    """A base chain or a custom chain."""
    name: str
    description: Optional[str]
    default_action: Optional[str]
    default_jump_target: Optional[str]
    default_log: bool
    disable_conntrack: bool
    rules: List[FirewallRule]


class FirewallConfigResponse(BaseModel):
    """Base chains in device order, custom chains by name."""
    base_chains: List[FirewallChain]
    custom_chains: List[FirewallChain]


class FirewallBatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value")


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("chain must not be blank")
    return value


class FirewallBatchRequest(BaseModel):
    """Model for batch firewall rule configuration."""
    chain: str = Field(..., description="Base chain name (see capabilities) or custom chain name")
    rule_number: Optional[RuleNumberField] = Field(None, description="Rule number (not needed for chain operations)")
    is_custom_chain: bool = Field(False, description="Whether this is a custom chain")
    operations: List[FirewallBatchOperation] = Field(..., description="List of operations to perform")

    _chain_not_blank = field_validator("chain")(_not_blank)


class ReorderFirewallRequest(BaseModel):
    """New numbers for rules of one chain; rules left out keep theirs."""
    model_config = ConfigDict(extra="forbid")
    chain: str = Field(..., description="Base chain name (see capabilities) or custom chain name")
    is_custom_chain: bool = Field(False, description="Whether this is a custom chain")
    rules: RuleMovesField = Field(..., description="Current and new rule numbers")

    _chain_not_blank = field_validator("chain")(_not_blank)


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


def _call_op(builder: FirewallFamilyBatchBuilder, request: FirewallBatchRequest, operation: FirewallBatchOperation):
    """Bind chain, rule number, value and the custom flag to the op by parameter name."""
    method = resolve_batch_method(builder, operation.op)
    arguments: Dict[str, Any] = {}
    for name in inspect.signature(method).parameters:
        if name in ("chain", "chain_name"):
            arguments[name] = request.chain
        elif name == "rule_number":
            if request.rule_number is None:
                raise HTTPException(status_code=400, detail=f"{operation.op} requires a rule number")
            arguments[name] = request.rule_number
        elif name == "value":
            if not operation.value:
                raise HTTPException(status_code=400, detail=f"{operation.op} requires a value")
            arguments[name] = operation.value
        elif name == "is_custom":
            arguments[name] = request.is_custom_chain
    # Running the op anyway would drop what it does not take and, for a delete, remove more than was asked.
    if operation.value and "value" not in arguments:
        raise HTTPException(status_code=400, detail=f"{operation.op} takes no value")
    if request.rule_number is not None and "rule_number" not in arguments:
        raise HTTPException(status_code=400, detail=f"{operation.op} takes no rule number")
    method(**arguments)


# ========================================================================
# Endpoints
# ========================================================================


def build_router(family: Literal["ipv4", "ipv6"]) -> APIRouter:
    choice("firewall family", family, FAMILIES)
    router = APIRouter(prefix=f"/vyos/firewall/{family}", tags=[f"firewall_{family}"])

    @router.get("/capabilities", operation_id=f"get_firewall_{family}_capabilities")
    async def get_capabilities(request: Request):
        """
        Get the chains, rule nodes, value lists and bounds of this device.

        Requires READ permission on FIREWALL_POLICIES feature.
        """
        await require_read_permission(request, FeatureGroup.FIREWALL_POLICIES)

        try:
            service = get_session_vyos_service(request)
            builder = FirewallFamilyBatchBuilder(version=service.get_version(), family=family)
            capabilities = builder.get_capabilities()

            add_instance_identity(capabilities, request)

            return capabilities
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    @router.get("/config", response_model=FirewallConfigResponse, operation_id=f"get_firewall_{family}_config")
    async def get_config(http_request: Request, refresh: bool = False):
        """
        Get every chain and rule of this address family.

        Args:
            refresh: If True, force refresh from VyOS. If False, use cache.

        Requires READ permission on FIREWALL_POLICIES feature.
        """
        await require_read_permission(http_request, FeatureGroup.FIREWALL_POLICIES)

        try:
            service = get_session_vyos_service(http_request)
            mapper = cast(
                FirewallFamilyMapper,
                CommandMapperRegistry.get_mapper(f"firewall_{family}", service.get_version()),
            )
            full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
            return FirewallConfigResponse(**mapper.parse_config(full_config))
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    @router.post("/batch", operation_id=f"firewall_{family}_batch_configure")
    async def batch_configure(http_request: Request, request: FirewallBatchRequest):
        """
        Execute a batch of firewall configuration operations in a single commit.

        Requires WRITE permission on FIREWALL_POLICIES feature.
        """
        await require_write_permission(http_request, FeatureGroup.FIREWALL_POLICIES)

        try:
            service = get_session_vyos_service(http_request)
            builder = FirewallFamilyBatchBuilder(version=service.get_version(), family=family)

            # ValueError is a node the chain or version lacks, an unknown base
            # chain or a bad value; the catch does not wrap execute_batch, so an
            # empty batch stays a 500.
            try:
                for operation in request.operations:
                    _call_op(builder, request, operation)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))

            response = await run_in_threadpool(service.execute_batch, builder)
            committed = response.status == 200 and not response.error

            return VyOSResponse(
                success=committed,
                data={"message": "Firewall configuration updated"} if committed else None,
                error=response.error or None,
            )
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    @router.post("/reorder", operation_id=f"firewall_{family}_reorder_rules")
    async def reorder_rules(http_request: Request, request: ReorderFirewallRequest):
        """
        Renumber or delete rules of a chain in one commit.

        Each moved rule is deleted and recreated under its new number from the
        config subtree the device holds, so no leaf is dropped.

        Requires WRITE permission on FIREWALL_POLICIES feature.
        """
        await require_write_permission(http_request, FeatureGroup.FIREWALL_POLICIES)

        try:
            service = get_session_vyos_service(http_request)
            version = service.get_version()
            builder = FirewallFamilyBatchBuilder(version=version, family=family)
            mapper = cast(FirewallFamilyMapper, CommandMapperRegistry.get_mapper(f"firewall_{family}", version))
            full_config = await run_in_threadpool(service.get_full_config, refresh=True)

            at = (request.chain, request.is_custom_chain)
            delete_rule = (
                builder.delete_custom_chain_rule if request.is_custom_chain else builder.delete_base_chain_rule
            )
            try:
                deleted, recreated = renumbered_rules(
                    mapper.rule_trees(full_config or {}, *at),
                    [(move.old_number, move.new_number) for move in request.rules],
                    f"chain {request.chain}",
                )
                for number in deleted:
                    delete_rule(request.chain, number)
                for number, tree in recreated:
                    builder.restore_rule(*at, number, tree)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))

            if builder.is_empty():
                return VyOSResponse(success=True, data={"message": "Rules reordered successfully"})

            response = await run_in_threadpool(service.execute_batch, builder)
            committed = response.status == 200 and not response.error

            return VyOSResponse(
                success=committed,
                data={"message": "Rules reordered successfully"} if committed else None,
                error=response.error or None,
            )
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    return router
