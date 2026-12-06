"""OpenFabric Router.

API endpoints for managing VyOS OpenFabric configuration.

``protocols openfabric`` exists only on VyOS 1.5. Capabilities report it
unsupported on 1.4, and the builder rejects every op there with a 400.

Endpoints:
  GET  /vyos/openfabric/capabilities  — version-aware feature flags and ranges
  GET  /vyos/openfabric/config        — normalized OpenFabric configuration
  POST /vyos/openfabric/batch         — atomic set/delete operations
"""

import logging
from typing import Any, Dict, List, Optional, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from batch_dispatch import call_comma_batch_op
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.openfabric import OpenfabricBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.openfabric import OpenfabricMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/openfabric", tags=["openfabric"])


# ============================================================================
# Pydantic Models
# ============================================================================


class OpenfabricInterfaceConfig(BaseModel):
    name: str
    address_family_ipv4: bool = False
    address_family_ipv6: bool = False
    csnp_interval: Optional[int] = None
    hello_interval: Optional[int] = None
    hello_multiplier: Optional[int] = None
    psnp_interval: Optional[int] = None
    metric: Optional[int] = None
    passive: bool = False
    password_type: Optional[str] = None
    password_value: Optional[str] = None


class OpenfabricDomainConfig(BaseModel):
    name: str
    fabric_tier: Optional[int] = None
    log_adjacency_changes: bool = False
    purge_originator: bool = False
    set_overload_bit: bool = False
    lsp_gen_interval: Optional[int] = None
    lsp_refresh_interval: Optional[int] = None
    max_lsp_lifetime: Optional[int] = None
    spf_interval: Optional[int] = None
    domain_password_type: Optional[str] = None
    domain_password_value: Optional[str] = None
    interfaces: List[OpenfabricInterfaceConfig] = Field(default_factory=list)


class OpenfabricConfig(BaseModel):
    enabled: bool = False
    net: Optional[str] = None
    domains: List[OpenfabricDomainConfig] = Field(default_factory=list)


class OpenfabricBatchOperation(BaseModel):
    op: str = Field(..., description="Operation name on the batch builder")
    value: Optional[str] = Field(None, description="Comma-separated arguments")


class OpenfabricBatchRequest(BaseModel):
    operations: List[OpenfabricBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_capabilities(request: Request):
    """Return version-aware OpenFabric feature flags."""
    await require_read_permission(request, FeatureGroup.OPENFABRIC)
    try:
        service = get_session_vyos_service(request)
        builder = OpenfabricBatchBuilder(version=service.get_version())
        return builder.get_capabilities()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in openfabric get_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=OpenfabricConfig)
async def get_config(http_request: Request, refresh: bool = False):
    """Return normalised OpenFabric configuration (passwords masked)."""
    await require_read_permission(http_request, FeatureGroup.OPENFABRIC)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(OpenfabricMapper, CommandMapperRegistry.get_mapper("openfabric", version))
        return OpenfabricConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in openfabric get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# FRR on 1.5 fails to apply a domain password removed on its own, and its
# error echoes the stored password. A delete must come with a new password
# for the domain, or with the removal of the domain or of OpenFabric.
LONE_DOMAIN_PASSWORD_DELETE = (
    "A domain password cannot be removed on its own: set a new one or delete the domain"
)
_DOMAIN_PASSWORD_SETS = ("set_domain_password_md5", "set_domain_password_plaintext")


def _has_lone_domain_password_delete(operations: List[OpenfabricBatchOperation]) -> bool:
    """True when the batch leaves a domain without the password it deletes.

    Ops apply in order. Follow each domain's password through the batch: a
    delete_domain_password leaves it without one, a password set gives it one,
    delete_domain / delete_openfabric remove the domain, and any later set
    under a removed domain creates it again without a password. A domain that
    had a delete_domain_password and ends present without a password would be
    removed on its own. Run after the builder checked the values: a domain
    name has no comma, so the first comma part is the domain.
    """
    state: Dict[str, str] = {}
    password_deleted: set[str] = set()
    protocol_deleted = False
    for operation in operations:
        domain = (operation.value or "").split(",", 1)[0]
        if operation.op == "delete_openfabric":
            state = {name: "gone" for name in state}
            protocol_deleted = True
        elif operation.op == "delete_domain":
            state[domain] = "gone"
        elif operation.op == "delete_domain_password":
            state[domain] = "none"
            password_deleted.add(domain)
        elif operation.op in _DOMAIN_PASSWORD_SETS:
            state[domain] = "set"
        elif operation.op.startswith("set_") and operation.op != "set_net":
            if state.get(domain, "gone" if protocol_deleted else "kept") == "gone":
                state[domain] = "none"
    return any(state.get(domain) == "none" for domain in password_deleted)


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def openfabric_batch_configure(http_request: Request, body: OpenfabricBatchRequest):
    """Execute a batch of OpenFabric configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.OPENFABRIC)
    try:
        service = get_session_vyos_service(http_request)
        builder = OpenfabricBatchBuilder(version=service.get_version())

        try:
            for operation in body.operations:
                call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as exc:
            # The builder raises ValueError on 1.4 and for a value the device rejects.
            raise HTTPException(status_code=400, detail=str(exc))
        if _has_lone_domain_password_delete(body.operations):
            raise HTTPException(status_code=400, detail=LONE_DOMAIN_PASSWORD_DELETE)

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "OpenFabric configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in openfabric_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
