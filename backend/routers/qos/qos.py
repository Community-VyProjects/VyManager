"""QoS (Quality of Service) Router.

API endpoints for managing VyOS QoS configuration (config tree root: ``qos``).
Version differences (1.5-only nodes, the cake flow-isolation shape, ranges)
come from the mapper through capabilities.

Endpoints:
  GET  /vyos/qos/capabilities  — feature flags, value lists and leaf tables
  GET  /vyos/qos/config        — normalized QoS configuration
  POST /vyos/qos/batch         — atomic set/delete operations
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_builders.qos import QoSBatchBuilder
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import logging
from batch_dispatch import call_comma_batch_op
from vyos_mappers.base import CommandMapperRegistry
from vyos_mappers.qos.qos import QoSMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/qos", tags=["qos"])


# ============================================================================
# Pydantic Models
# ============================================================================


class QoSMatchAddr(BaseModel):
    """IP/IPv6 match fields (identical shape for ip and ipv6)."""
    destination_address: Optional[str] = None
    destination_port: Optional[str] = None
    source_address: Optional[str] = None
    source_port: Optional[str] = None
    dscp: Optional[str] = None
    max_length: Optional[str] = None
    protocol: Optional[str] = None
    tcp_ack: bool = False
    tcp_syn: bool = False


class QoSMatchEther(BaseModel):
    destination: Optional[str] = None
    source: Optional[str] = None
    protocol: Optional[str] = None


class QoSMatchRule(BaseModel):
    name: str
    description: Optional[str] = None
    interface: Optional[str] = None
    mark: Optional[str] = None
    vif: Optional[str] = None
    ether: Optional[QoSMatchEther] = None
    ip: Optional[QoSMatchAddr] = None
    ipv6: Optional[QoSMatchAddr] = None


class QoSServiceCurve(BaseModel):
    """HFSC service curve (linkshare / realtime / upperlimit)."""
    d: Optional[str] = None
    m1: Optional[str] = None
    m2: Optional[str] = None


class QoSClass(BaseModel):
    """A class (or the default node when class_id == 'default').

    Carries the union of all class fields across policy types; only the
    relevant ones are populated for a given type.
    """
    class_id: str
    description: Optional[str] = None
    average_packet: Optional[str] = None
    bandwidth: Optional[str] = None
    burst: Optional[str] = None
    ceiling: Optional[str] = None
    codel_quantum: Optional[str] = None
    exceed: Optional[str] = None
    flows: Optional[str] = None
    interval: Optional[str] = None
    mark_probability: Optional[str] = None
    maximum_threshold: Optional[str] = None
    minimum_threshold: Optional[str] = None
    mtu: Optional[str] = None
    not_exceed: Optional[str] = None
    priority: Optional[str] = None
    quantum: Optional[str] = None
    queue_limit: Optional[str] = None
    queue_type: Optional[str] = None
    set_dscp: Optional[str] = None
    target: Optional[str] = None
    linkshare: Optional[QoSServiceCurve] = None
    realtime: Optional[QoSServiceCurve] = None
    upperlimit: Optional[QoSServiceCurve] = None
    match_groups: List[str] = []
    matches: List[QoSMatchRule] = []


class QoSPrecedence(BaseModel):
    """random-detect precedence entry."""
    precedence: str
    average_packet: Optional[str] = None
    mark_probability: Optional[str] = None
    maximum_threshold: Optional[str] = None
    minimum_threshold: Optional[str] = None
    queue_limit: Optional[str] = None


class QoSPolicy(BaseModel):
    """A named QoS policy of a given type."""
    type: str
    name: str
    description: Optional[str] = None
    # Direct scalar fields (subset relevant per type)
    bandwidth: Optional[str] = None
    rtt: Optional[str] = None
    queue_limit: Optional[str] = None
    hash_interval: Optional[str] = None
    codel_quantum: Optional[str] = None
    flows: Optional[str] = None
    interval: Optional[str] = None
    target: Optional[str] = None
    corruption: Optional[str] = None
    delay: Optional[str] = None
    duplicate: Optional[str] = None
    loss: Optional[str] = None
    reordering: Optional[str] = None
    burst: Optional[str] = None
    latency: Optional[str] = None
    # cake flow isolation: one mode on 1.5; 1.4 can hold several
    flow_isolation_modes: List[str] = []
    flow_isolation_nat: bool = False
    ack_filter: Optional[str] = None
    no_split_gso: bool = False
    # class-based
    classes: List[QoSClass] = []
    default: Optional[QoSClass] = None
    # random-detect
    precedences: List[QoSPrecedence] = []


class QoSInterface(BaseModel):
    name: str
    ingress: Optional[str] = None
    egress: Optional[str] = None


class QoSTrafficMatchGroup(BaseModel):
    name: str
    description: Optional[str] = None
    match_groups: List[str] = []
    matches: List[QoSMatchRule] = []


class QoSConfig(BaseModel):
    configured: bool = False
    interfaces: List[QoSInterface] = []
    policies: List[QoSPolicy] = []
    traffic_match_groups: List[QoSTrafficMatchGroup] = []


class QoSBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description="Comma-separated argument(s); the trailing value absorbs extra commas.",
    )


class QoSBatchRequest(BaseModel):
    operations: List[QoSBatchOperation]


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# ============================================================================
# Endpoint 1: Capabilities
# ============================================================================


@router.get("/capabilities")
async def get_qos_capabilities(request: Request):
    """Return QoS feature capabilities based on the VyOS version."""
    await require_read_permission(request, FeatureGroup.QOS)
    try:
        service = get_session_vyos_service(request)
        builder = QoSBatchBuilder(version=service.get_version())
        caps = builder.get_capabilities()
        if hasattr(request.state, "instance") and request.state.instance:
            caps["instance_name"] = request.state.instance.get("name")
            caps["instance_id"] = request.state.instance.get("id")
        return caps
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_qos_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 2: Config
# ============================================================================


@router.get("/config", response_model=QoSConfig)
async def get_qos_config(http_request: Request, refresh: bool = False):
    """Return the full QoS configuration in a normalized format."""
    await require_read_permission(http_request, FeatureGroup.QOS)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(QoSMapper, CommandMapperRegistry.get_mapper("qos", service.get_version()))
        return QoSConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_qos_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# ============================================================================
# Endpoint 3: Batch Operations
# ============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def qos_batch_configure(http_request: Request, body: QoSBatchRequest):
    """Execute a batch of QoS configuration operations atomically."""
    await require_write_permission(http_request, FeatureGroup.QOS)
    try:
        service = get_session_vyos_service(http_request)
        builder = QoSBatchBuilder(version=service.get_version())

        try:
            for operation in body.operations:
                call_comma_batch_op(builder, operation.op, operation.value)
        except ValueError as e:
            # The mapper raises ValueError for a value it refuses or a node this device lacks.
            raise HTTPException(status_code=400, detail=str(e))

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "QoS configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in qos_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")
