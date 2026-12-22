"""Policy list router parameterized by list family (as-path and community lists)."""

from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, create_model, field_validator
from starlette.concurrency import run_in_threadpool

from batch_dispatch import resolve_batch_method
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.as_path_list.as_path_list_batch_builder import AsPathListBatchBuilder
from vyos_builders.community_list.community_list_batch_builder import CommunityListBatchBuilder
from vyos_builders.extcommunity_list.extcommunity_list_batch_builder import ExtCommunityListBatchBuilder
from vyos_builders.large_community_list.large_community_list_batch_builder import LargeCommunityListBatchBuilder
from vyos_builders.policy_list.policy_list_batch_builder import RANGES
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.policy_list import KIND_SPEC, POLICY_LIST_KINDS, PolicyListMapper
import inspect
import logging

logger = logging.getLogger(__name__)

KIND_FEATURE = {
    "as-path-list": FeatureGroup.BGP_AS_PATH,
    "community-list": FeatureGroup.BGP_COMMUNITY,
    "extcommunity-list": FeatureGroup.BGP_EXTENDED_COMMUNITY,
    "large-community-list": FeatureGroup.BGP_LARGE_COMMUNITY,
}

KIND_BUILDER = {
    "as-path-list": AsPathListBatchBuilder,
    "community-list": CommunityListBatchBuilder,
    "extcommunity-list": ExtCommunityListBatchBuilder,
    "large-community-list": LargeCommunityListBatchBuilder,
}


class PolicyListRule(BaseModel):
    rule_number: int
    description: Optional[str] = None
    action: Optional[str] = None
    regex: Optional[str] = None


class PolicyList(BaseModel):
    name: str
    description: Optional[str] = None
    rules: List[PolicyListRule] = []


class PolicyListBatchOperation(BaseModel):
    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value")


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("name must not be blank")
    return value


class PolicyListBatchRequest(BaseModel):
    name: str = Field(..., min_length=1, description="List name")
    _name_not_blank = field_validator("name")(_not_blank)
    rule_number: Optional[int] = Field(
        None,
        ge=0,
        le=RANGES["rule"]["max"],
        description="Rule number for rule ops; omitted or 0 for list ops",
    )
    operations: List[PolicyListBatchOperation]


class PolicyListReorderRequest(BaseModel):
    """New order of a list's rules; each listed number takes the next sorted slot."""
    name: str = Field(..., min_length=1, description="List name")
    rule_numbers: List[int] = Field(..., min_length=1)

    _name_not_blank = field_validator("name")(_not_blank)

    @field_validator("rule_numbers")
    @classmethod
    def no_duplicates(cls, value: List[int]) -> List[int]:
        if len(set(value)) != len(value):
            raise ValueError("rule_numbers must not repeat")
        return value


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


def build_router(kind: str) -> APIRouter:
    if kind not in POLICY_LIST_KINDS:
        raise ValueError(f"unsupported policy list kind: {kind}")
    spec = KIND_SPEC[kind]
    feature = KIND_FEATURE[kind]
    lists_field = spec["lists_field"]
    ident = spec["ident"]
    label = spec["label"]

    ConfigModel = create_model(
        f"{ident}_Config",
        **{lists_field: (List[PolicyList], []), "total": (int, 0)},
    )
    router = APIRouter(prefix=f"/vyos/{kind}", tags=[kind])

    @router.get("/capabilities", operation_id=f"get_{ident}_capabilities")
    async def get_capabilities(request: Request):
        await require_read_permission(request, feature)
        try:
            service = get_session_vyos_service(request)
            version = service.get_version()
            builder = KIND_BUILDER[kind](version=version)
            capabilities = builder.get_capabilities()
            if hasattr(request.state, "instance") and request.state.instance:
                capabilities["instance_name"] = request.state.instance.get("name")
                capabilities["instance_id"] = request.state.instance.get("id")
            return capabilities
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    @router.get("/config", response_model=ConfigModel, operation_id=f"get_{ident}_config")
    async def get_config(http_request: Request, refresh: bool = False):
        await require_read_permission(http_request, feature)
        try:
            service = get_session_vyos_service(http_request)
            full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
            mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper(ident, service.get_version()))
            return ConfigModel(**mapper.parse_config(full_config))
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    @router.post("/batch", operation_id=f"{ident}_batch_configure")
    async def batch_configure(http_request: Request, body: PolicyListBatchRequest):
        await require_write_permission(http_request, feature)
        try:
            service = get_session_vyos_service(http_request)
            builder = KIND_BUILDER[kind](version=service.get_version())
            try:
                for operation in body.operations:
                    method = resolve_batch_method(builder, operation.op)
                    params = list(inspect.signature(method).parameters)
                    args = [body.name]
                    if "rule" in params:
                        if not body.rule_number:
                            raise HTTPException(status_code=400, detail=f"Operation {operation.op} requires rule_number")
                        args.append(str(body.rule_number))
                    if len(params) > len(args):
                        if not operation.value or not operation.value.strip():
                            raise HTTPException(status_code=400, detail=f"Operation {operation.op} requires a value")
                        args.append(operation.value)
                    elif operation.value:
                        raise HTTPException(status_code=400, detail=f"Operation {operation.op} takes no value")
                    method(*args)
            except ValueError as exc:
                # The builder raises ValueError for a name or value the lab rejects.
                raise HTTPException(status_code=400, detail=str(exc))
            response = await run_in_threadpool(service.execute_batch, builder)
            return VyOSResponse(
                success=response.status == 200,
                data={"message": "Configuration updated"} if response.status == 200 else None,
                error=response.error if response.error else None,
            )
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    @router.post("/reorder", operation_id=f"reorder_{ident}_rules")
    async def reorder_rules(http_request: Request, body: PolicyListReorderRequest):
        """Renumber a list's rules in one commit.

        The listed rules must be exactly the list's rules. Each moved rule is
        deleted and recreated from its own config subtree under its new number,
        so no leaf is dropped.
        """
        await require_write_permission(http_request, feature)
        try:
            service = get_session_vyos_service(http_request)
            version = service.get_version()
            mapper = cast(PolicyListMapper, CommandMapperRegistry.get_mapper(ident, version))
            builder = KIND_BUILDER[kind](version=version)

            full_config = await run_in_threadpool(service.get_full_config, refresh=True)
            trees = mapper.rule_trees(full_config or {}, body.name)
            if trees is None:
                raise HTTPException(status_code=404, detail=f"{label} {body.name} not found")
            if set(trees) != set(body.rule_numbers):
                raise HTTPException(status_code=400, detail="rule_numbers must list every rule of the list")

            targets = sorted(body.rule_numbers)
            moves = [(old, new) for old, new in zip(body.rule_numbers, targets) if old != new]
            if not moves:
                return VyOSResponse(success=True, data={"message": "Rules reordered"})

            try:
                for old, _ in moves:
                    builder.delete_rule(body.name, str(old))
                for old, new in moves:
                    builder.restore_rule(body.name, str(new), trees[old])
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))

            response = await run_in_threadpool(service.execute_batch, builder)
            return VyOSResponse(
                success=response.status == 200,
                data={"message": "Rules reordered"} if response.status == 200 else None,
                error=response.error if response.error else None,
            )
        except HTTPException:
            raise
        except Exception:
            logger.exception("Unhandled error")
            raise HTTPException(status_code=500, detail="Internal server error")

    return router
