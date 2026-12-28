"""
IPSec VPN Router

API endpoints for managing VyOS IPSec VPN configuration.
Supports version-aware configuration for VyOS 1.4 and 1.5.

Uses session-based architecture - VyOS instance comes from user's active session.
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from typing import List, Dict, Optional, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_builders.ipsec import IPSecBatchBuilder
from vyos_mappers.ipsec import IPSecMapper
from vyos_mappers import CommandMapperRegistry
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from gql_show import gql_errors, gql_succeeded, op_field
from ipsec_status import IPSEC_ALIAS, ipsec_gql_fields, build_ipsec_status
import httpx
import inspect
import json
import logging
from batch_dispatch import resolve_batch_method

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/vpn/ipsec", tags=["ipsec"])


# ========================================================================
# Pydantic Models
# ========================================================================

class IPSecBatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Operation name (e.g., create_esp_group, set_s2s_peer_ike_group)")
    value: Optional[str] = Field(None, description="Operation value")
    item_name: Optional[str] = Field(None, description="Per-operation name. Overrides the request item_name.")


class IPSecBatchRequest(BaseModel):
    """Batch request for IPSec configuration changes."""
    item_name: str = Field(..., description="Primary item name (e.g., esp group name, peer name, connection name)")
    operations: List[IPSecBatchOperation]


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class IPSecResetPeerRequest(BaseModel):
    """Reset (bounce) one site-to-site peer, or a single tunnel of it."""
    peer: str = Field(..., description="Site-to-site peer name")
    tunnel: Optional[str] = Field(None, description="Optional tunnel id to bounce just that tunnel")


class IPSecResetRemoteAccessRequest(BaseModel):
    """Reset remote-access (IKEv2 road-warrior) sessions."""
    username: Optional[str] = Field(None, description="Optional username; omit to reset all RA sessions")


# ========================================================================
# Endpoint 1: Capabilities
# ========================================================================

@router.get("/capabilities")
async def get_ipsec_capabilities(request: Request):
    """
    Get IPSec capabilities based on device VyOS version.

    Returns feature flags for the leaves this device supports.
    """
    await require_read_permission(request, FeatureGroup.IPSEC)
    try:
        service = get_session_vyos_service(request)
        version = service.get_version()

        builder = IPSecBatchBuilder(version=version)
        return builder.get_capabilities()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ========================================================================
# Endpoint 2: Config (Generalized Data)
# ========================================================================

@router.get("/config")
async def get_ipsec_config(request: Request, refresh: bool = False):
    """
    Get all IPSec configurations from VyOS.

    Returns generalized IPSec configuration data including:
    - IKE groups
    - ESP groups
    - Site-to-site peers with tunnels
    - Remote access connections, pools, DHCP and RADIUS
    - Profiles
    - Authentication (PSK and PPK)
    - Global options and logging
    """
    await require_read_permission(request, FeatureGroup.IPSEC)
    try:
        service = get_session_vyos_service(request)
        version = service.get_version()

        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)

        mapper = cast(IPSecMapper, CommandMapperRegistry.get_mapper("ipsec", version))
        return mapper.parse_config(full_config)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ========================================================================
# Endpoint 3: Batch Operations
# ========================================================================

@router.post("/batch", response_model=VyOSResponse)
async def ipsec_batch_configure(http_request: Request, request: IPSecBatchRequest):
    """
    Execute a batch of IPSec configuration operations.

    All operations are executed in a single VyOS commit for atomicity.

    The item_name field serves as the primary identifier for the operations
    (e.g., ESP group name, peer name, connection name).

    Each operation's `op` field maps to a method on IPSecBatchBuilder.
    The `value` field provides additional parameters when needed.
    """
    await require_write_permission(http_request, FeatureGroup.IPSEC)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()

        builder = IPSecBatchBuilder(version=version)

        for operation in request.operations:

            method = resolve_batch_method(builder, operation.op)

            sig = inspect.signature(method)
            params = [p for p in sig.parameters.keys() if p != "self"]

            args = []
            effective_name = operation.item_name or request.item_name
            if len(params) >= 1:
                args.append(effective_name)
            if len(params) >= 2:
                if not operation.value:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Operation {operation.op} requires a value",
                    )
                if len(params) >= 3:
                    parts = operation.value.split("|", len(params) - 2)
                    if len(parts) != len(params) - 1:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Operation {operation.op} requires a value",
                        )
                    args.extend(parts)
                else:
                    args.append(operation.value)

            try:
                method(*args)
            except TypeError:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid parameters for operation {operation.op}",
                )
            except ValueError:
                raise HTTPException(
                    status_code=400,
                    detail=f"Operation {operation.op} is not supported on this device",
                )

        if builder.is_empty():
            return VyOSResponse(
                success=True,
                data={"message": "No operations to execute"},
            )

        response = await run_in_threadpool(service.execute_batch, builder)

        return VyOSResponse(
            success=response.status == 200,
            data={"message": "IPSec configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# ========================================================================
# Operational Commands (live status + reset/bounce)
#
# These are op-mode actions, not config changes, so they go through the VyOS
# GraphQL API directly (mirroring the DHCP lease-clear pattern) rather than the
# batch/config endpoint.
# ========================================================================

async def _ipsec_graphql(service, query: str) -> Dict[str, Any]:
    """POST a GraphQL query/mutation to VyOS and return its ``data`` by alias.

    Raises HTTPException(502) on transport/HTTP failure so callers can stay terse,
    without a detail: the page has its own words.
    """
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    try:
        async with httpx.AsyncClient(verify=service.config.verify, timeout=15.0) as client:
            resp = await client.post(url, json={"query": query}, auth=("vyos", api_key))
        if resp.status_code != 200:
            logger.error("IPSec GraphQL HTTP error %d", resp.status_code)
            raise HTTPException(status_code=502, detail="")
        body = resp.json()
    except HTTPException:
        raise
    except Exception:
        logger.exception("IPSec GraphQL request failed")
        raise HTTPException(status_code=502, detail="")
    if body.get("errors"):
        logger.warning("IPSec GraphQL errors: %s", body["errors"])
    return body.get("data") or {}


def _ipsec_mapper(service) -> IPSecMapper:
    return cast(IPSecMapper, CommandMapperRegistry.get_mapper("ipsec", service.get_version() or ""))


async def _reset(service, op: str, args: Dict[str, Any]) -> VyOSResponse:
    """Run one reset op. ``error`` is the router's text, or None when it gave none.

    Note: ResetPeerIpsec reports ``success: true`` even for a non-existent peer
    (strongSwan simply issues the reset), so this success flag confirms the
    command was accepted, not that a tunnel re-established. Callers should
    re-query status to confirm tunnel state.
    """
    field = op_field(op, op, json.dumps(str(service.config.apikey)), args, op_error=True)
    data = await _ipsec_graphql(service, "mutation { " + field + " }")
    if gql_succeeded(data, op):
        return VyOSResponse(success=True)
    return VyOSResponse(success=False, error=gql_errors(data, op) or None)


@router.get("/status")
async def get_ipsec_status(request: Request):
    """
    Live site-to-site tunnel status (on-demand refresh source for the IPSec page).

    Returns the same shape the dashboard pushes over SSE: per-tunnel up/down
    state with byte/packet counters and the negotiated ESP proposal, plus
    up/down/total counts. Returns empty/zero when strongSwan isn't running or
    no tunnel has established, and a 502 with the router's text when the read failed.
    """
    await require_read_permission(request, FeatureGroup.IPSEC)
    try:
        service = get_session_vyos_service(request)
        key_literal = json.dumps(str(service.config.apikey))
        query = "{ " + " ".join(ipsec_gql_fields(key_literal, _ipsec_mapper(service))) + " }"
        data = await _ipsec_graphql(service, query)
        status = build_ipsec_status(data)
        if status is None:
            # Without the router's text the page shows its own.
            raise HTTPException(status_code=502, detail=gql_errors(data, IPSEC_ALIAS))
        return status
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/reset/peer", response_model=VyOSResponse)
async def reset_ipsec_peer(http_request: Request, request: IPSecResetPeerRequest):
    """Bounce a single site-to-site peer (or just one of its tunnels)."""
    await require_write_permission(http_request, FeatureGroup.IPSEC)
    try:
        service = get_session_vyos_service(http_request)
        return await _reset(service, *_ipsec_mapper(service).get_reset_peer_op(request.peer, request.tunnel))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/reset/all", response_model=VyOSResponse)
async def reset_ipsec_all_peers(http_request: Request):
    """Bounce every configured site-to-site peer at once."""
    await require_write_permission(http_request, FeatureGroup.IPSEC)
    try:
        service = get_session_vyos_service(http_request)
        return await _reset(service, *_ipsec_mapper(service).get_reset_all_peers_op())
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/reset/remote-access", response_model=VyOSResponse)
async def reset_ipsec_remote_access(http_request: Request, request: IPSecResetRemoteAccessRequest):
    """Reset remote-access (IKEv2 road-warrior) sessions, optionally for one user."""
    await require_write_permission(http_request, FeatureGroup.IPSEC)
    try:
        service = get_session_vyos_service(http_request)
        return await _reset(service, *_ipsec_mapper(service).get_reset_remote_access_op(request.username))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")
