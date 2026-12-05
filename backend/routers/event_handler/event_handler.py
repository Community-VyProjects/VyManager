"""Event Handler Service Router.

API endpoints for managing VyOS event handler configuration.

Endpoints:
  GET  /vyos/event-handler/capabilities  — version-aware feature flags
  GET  /vyos/event-handler/config        — normalized event handler configuration
  POST /vyos/event-handler/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.event_handler import EventHandlerMapper
from vyos_builders.event_handler import EventHandlerBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/event-handler", tags=["event-handler"])


# ============================================================================
# Pydantic Models
# ============================================================================


class EventFilter(BaseModel):
    pattern: Optional[str] = None
    syslog_identifier: Optional[str] = None


class EventEnvironmentVar(BaseModel):
    name: str
    value: Optional[str] = None


class EventScript(BaseModel):
    path: Optional[str] = None
    arguments: Optional[str] = None
    environment: List[EventEnvironmentVar] = []


class EventHandlerEntry(BaseModel):
    name: str
    filter: EventFilter = Field(default_factory=EventFilter)
    script: EventScript = Field(default_factory=EventScript)


class EventHandlerConfig(BaseModel):
    configured: bool = False
    events: List[EventHandlerEntry] = []


class EventHandlerBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description=(
            "Argument(s) for the operation. "
            "Zero-arg methods: omit (a value is rejected). "
            "Single-arg methods: plain string. "
            "Multi-arg methods: comma-separated; the last argument keeps any commas."
        ),
    )


class EventHandlerBatchRequest(BaseModel):
    operations: List[EventHandlerBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_event_handler_capabilities(request: Request):
    """Return event handler feature capabilities based on the VyOS version."""
    await require_read_permission(request, FeatureGroup.EVENT_HANDLER)
    try:
        service = get_session_vyos_service(request)
        builder = EventHandlerBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_event_handler_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=EventHandlerConfig)
async def get_event_handler_config(http_request: Request, refresh: bool = False):
    """Return the full event handler configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.EVENT_HANDLER)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(
            EventHandlerMapper,
            CommandMapperRegistry.get_mapper("event_handler", service.get_version()),
        )
        return EventHandlerConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_event_handler_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def event_handler_batch_configure(
    http_request: Request, body: EventHandlerBatchRequest
):
    """Execute a batch of event handler configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.EVENT_HANDLER)
    try:
        service = get_session_vyos_service(http_request)
        builder = EventHandlerBatchBuilder(version=service.get_version())

        for operation in body.operations:
            call_comma_batch_op(
                builder,
                operation.op,
                operation.value,
                # The device commits an environment variable with an empty value.
                may_be_empty=("value",),
            )

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "Event handler configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in event_handler_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")


