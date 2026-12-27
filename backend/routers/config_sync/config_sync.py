"""Config-Sync Service Router.

API endpoints for managing VyOS primary/secondary configuration synchronization.
``section system login`` exists only on 1.5.

Endpoints:
  GET  /vyos/config-sync/capabilities  — version-aware feature flags
  GET  /vyos/config-sync/config        — normalized config-sync configuration
  POST /vyos/config-sync/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.config_sync import ConfigSyncMapper
from vyos_builders.config_sync import ConfigSyncBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/config-sync", tags=["config-sync"])


# ============================================================================
# Pydantic Models
# ============================================================================


class ConfigSyncSecondary(BaseModel):
    address: Optional[str] = None
    # "***" when a key is set; the key itself is never returned.
    key: Optional[str] = None
    port: Optional[int] = None
    timeout: Optional[int] = None


class ConfigSyncConfig(BaseModel):
    """Full config-sync configuration."""
    configured: bool = False
    mode: Optional[str] = None
    secondary: ConfigSyncSecondary = Field(default_factory=ConfigSyncSecondary)
    # Section name -> the children that narrow it; an empty list syncs all of it.
    sections: Dict[str, List[str]] = Field(default_factory=dict)


class ConfigSyncBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation. "
            "Single-arg methods: plain string. "
            "Multi-arg methods: comma-separated (e.g., 'interfaces,ethernet')."
        ),
    )


class ConfigSyncBatchRequest(BaseModel):
    operations: List[ConfigSyncBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_config_sync_capabilities(request: Request):
    """Return config-sync feature capabilities based on the VyOS version."""
    await require_read_permission(request, FeatureGroup.CONFIG_SYNC)
    try:
        service = get_session_vyos_service(request)
        builder = ConfigSyncBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config_sync_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=ConfigSyncConfig)
async def get_config_sync_config(http_request: Request, refresh: bool = False):
    """Return the full config-sync configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.CONFIG_SYNC)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(ConfigSyncMapper, CommandMapperRegistry.get_mapper("config_sync", version))
        return ConfigSyncConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config_sync_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def config_sync_batch_configure(
    http_request: Request, body: ConfigSyncBatchRequest
):
    """Execute a batch of config-sync configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.CONFIG_SYNC)
    try:
        service = get_session_vyos_service(http_request)
        builder = ConfigSyncBatchBuilder(version=service.get_version())

        try:
            for operation in body.operations:
                call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as exc:
            # The builder raises ValueError for an unknown section, for
            # section system login on 1.4, and for the masked key.
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "Config-Sync configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in config_sync_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
