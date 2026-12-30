"""
DHCP Server Router

API endpoints for managing VyOS DHCP server configuration.
Supports shared networks, subnets, ranges, static mappings, and options.
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field
from typing import List, Dict, Optional, Any, cast
from session_vyos_service import get_session_vyos_service
from vyos_builders.dhcp_server import DHCPServerBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.dhcp_server import DHCPServerMapper
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
import inspect
import ipaddress
import httpx
from datetime import datetime, timezone
import logging
from batch_dispatch import resolve_batch_method


def split_packed_value(value: str, count: int) -> List[str]:
    """Split a pipe-packed batch value into `count` args.

    Extra segments stay on the last argument so a value that itself contains
    '|' is rejected by the mapper instead of being silently truncated.
    """
    parts = str(value).split("|")
    if count <= 1:
        return [str(value)]
    if len(parts) <= count:
        return parts
    return parts[: count - 1] + ["|".join(parts[count - 1 :])]


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/dhcp-server", tags=["dhcp-server"])


# ============================================================================
# Request/Response Models
# ============================================================================


class DHCPRange(BaseModel):
    """DHCP range configuration."""

    range_id: str = Field(..., description="Range identifier (numeric)")
    start: Optional[str] = None
    stop: Optional[str] = None
    catalog: Dict[str, Any] = Field(default_factory=dict)


class DHCPStaticMapping(BaseModel):
    """DHCP static mapping configuration."""

    name: str = Field(..., description="Static mapping name")
    ip_address: Optional[str] = None
    mac_address: Optional[str] = None
    duid: Optional[str] = None
    description: Optional[str] = None
    disable: bool = False
    catalog: Dict[str, Any] = Field(default_factory=dict)


class DHCPSubnet(BaseModel):
    """DHCP subnet configuration."""

    subnet: str = Field(..., description="Subnet CIDR (e.g., 192.168.1.0/24)")
    subnet_id: Optional[int] = Field(
        None, description="Subnet ID (required in VyOS 1.5)"
    )
    description: Optional[str] = None
    disable: bool = False
    default_router: Optional[str] = None
    name_servers: List[str] = []
    domain_name: Optional[str] = None
    domain_search: List[str] = []
    lease: Optional[str] = None
    ranges: List[DHCPRange] = []
    excludes: List[str] = []
    static_mappings: List[DHCPStaticMapping] = []
    ping_check: bool = False
    enable_failover: bool = False
    # Additional options
    bootfile_name: Optional[str] = None
    bootfile_server: Optional[str] = None
    tftp_server_name: Optional[str] = None
    time_servers: List[str] = []
    ntp_servers: List[str] = []
    wins_servers: List[str] = []
    time_offset: Optional[str] = None
    client_prefix_length: Optional[str] = None
    wpad_url: Optional[str] = None
    catalog: Dict[str, Any] = Field(default_factory=dict)


class DHCPSharedNetwork(BaseModel):
    """DHCP shared network configuration."""

    name: str = Field(..., description="Shared network name")
    description: Optional[str] = None
    disable: bool = False
    authoritative: bool = False
    name_servers: List[str] = []
    domain_name: Optional[str] = None
    domain_search: List[str] = []
    ping_check: bool = False
    subnets: List[DHCPSubnet] = []
    catalog: Dict[str, Any] = Field(default_factory=dict)


class DHCPFailoverConfig(BaseModel):
    """DHCP failover/high availability configuration."""

    mode: Optional[str] = None  # active-active or active-passive
    name: Optional[str] = None
    source_address: Optional[str] = None
    remote: Optional[str] = None
    status: Optional[str] = None  # primary or secondary
    certificate: Optional[str] = None
    ca_certificate: Optional[str] = None


class DHCPDdnsDnsServer(BaseModel):
    id: str
    address: Optional[str] = None
    port: Optional[str] = None


class DHCPDdnsDomain(BaseModel):
    name: str
    key_name: Optional[str] = None
    dns_servers: List[DHCPDdnsDnsServer] = []


class DHCPDdnsTsigKey(BaseModel):
    name: str
    algorithm: Optional[str] = None
    secret: Optional[str] = None


class DHCPDdnsConfig(BaseModel):
    present: bool = False
    send_updates: Optional[str] = None
    conflict_resolution: Optional[str] = None
    override_client_update: Optional[str] = None
    override_no_update: Optional[str] = None
    update_on_renew: Optional[str] = None
    replace_client_name: Optional[str] = None
    ttl_percent: Optional[str] = None
    generated_prefix: Optional[str] = None
    qualifying_suffix: Optional[str] = None
    hostname_char_replacement: Optional[str] = None
    hostname_char_set: Optional[str] = None
    tsig_keys: List[DHCPDdnsTsigKey] = []
    forward_domains: List[DHCPDdnsDomain] = []
    reverse_domains: List[DHCPDdnsDomain] = []


class DHCPGlobalConfig(BaseModel):
    """DHCP global configuration."""

    listen_addresses: List[str] = []
    listen_interfaces: List[str] = []
    hostfile_update: bool = False
    host_decl_name: bool = False
    disable: bool = False
    catalog: Dict[str, Any] = Field(default_factory=dict)


class DHCPClientClass(BaseModel):
    name: str
    disable: bool = False
    circuit_id: Optional[str] = None
    remote_id: Optional[str] = None


class DHCPConfigResponse(BaseModel):
    """Response containing all DHCP configurations."""

    shared_networks: List[DHCPSharedNetwork] = []
    failover: Optional[DHCPFailoverConfig] = None
    ddns: DHCPDdnsConfig = DHCPDdnsConfig()
    global_config: DHCPGlobalConfig = DHCPGlobalConfig()
    client_classes: List[DHCPClientClass] = []
    total_subnets: int = 0
    total_static_mappings: int = 0


class DHCPBatchOperation(BaseModel):
    """Single operation in a batch request."""

    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value")


class DHCPBatchRequest(BaseModel):
    """Model for batch DHCP configuration."""

    network_name: str = Field(..., description="Shared network name")
    subnet: Optional[str] = Field(None, description="Subnet (if operation is subnet-specific)")
    operations: List[DHCPBatchOperation] = Field(
        ..., description="List of operations to perform"
    )

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "network_name": "LAN",
                "subnet": "192.168.1.0/24",
                "operations": [
                    {"op": "set_subnet_default_router", "value": "192.168.1.1"},
                    {"op": "set_subnet_name_server", "value": "8.8.8.8"},
                    {"op": "set_subnet_domain_name", "value": "local.lan"},
                    {"op": "set_subnet_lease", "value": "86400"},
                ],
            }
        }
    )


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""

    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class DHCPLease(BaseModel):
    """DHCP active lease information."""

    ip_address: str = Field(..., description="IP address leased")
    mac_address: str = Field(..., description="MAC address of client")
    state: str = Field(..., description="Lease state (active, expired, etc.)")
    lease_start: str = Field(..., description="Lease start time")
    lease_expiration: str = Field(..., description="Lease expiration time")
    remaining: str = Field(..., description="Remaining lease time")
    pool: str = Field(..., description="Pool name")
    hostname: Optional[str] = Field(None, description="Client hostname")
    origin: str = Field(..., description="Lease origin (local, remote)")


class DHCPLeasesResponse(BaseModel):
    """Response containing DHCP leases."""

    leases: List[DHCPLease] = []
    total: int = 0


class DHCPClearLeaseRequest(BaseModel):
    """Request to clear/release a single DHCP lease."""

    ip_address: str = Field(..., description="IPv4 address of the lease to clear")


# ============================================================================
# API Endpoints
# ============================================================================


@router.get("/capabilities")
async def get_dhcp_capabilities(request: Request):
    """
    Get DHCP capabilities based on device VyOS version.

    Returns feature flags indicating which DHCP features are supported.
    This allows frontends to conditionally enable/disable features based on version.
    """
    # Check RBAC permission
    await require_read_permission(request, FeatureGroup.DHCP)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        builder = DHCPServerBatchBuilder(version=version)
        capabilities = builder.get_capabilities()

        # Add instance info
        if hasattr(request.state, "instance") and request.state.instance:
            capabilities["instance_name"] = request.state.instance.get("name")
            capabilities["instance_id"] = request.state.instance.get("id")

        return capabilities
    except HTTPException:
        raise
    except KeyError:
        raise HTTPException(status_code=404, detail="Device not found in registry")
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/config", response_model=DHCPConfigResponse)
async def get_dhcp_config(http_request: Request, refresh: bool = False):
    """
    Get all DHCP server configurations from VyOS.

    Args:
        refresh: If True, force refresh from VyOS. If False, use cache if available.

    Returns:
        Configuration details for all DHCP shared networks, subnets, and options
    """
    # Check RBAC permission
    await require_read_permission(http_request, FeatureGroup.DHCP)

    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(
            DHCPServerMapper,
            CommandMapperRegistry.get_mapper("dhcp_server", service.get_version()),
        )
        return DHCPConfigResponse(**mapper.parse_config(full_config))

    except HTTPException:
        raise
    except KeyError:
        raise HTTPException(status_code=404, detail="Device not found in registry")
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


def _format_lease_time(value: Any) -> str:
    """Format a lease timestamp from the GraphQL op (epoch seconds) to a string."""
    if value is None:
        return ""
    # GraphQL returns epoch seconds (float); fall back to str for anything else.
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(float(value), tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        except (ValueError, OSError, OverflowError):
            return str(value)
    return str(value)


def _normalize_hostname(value: Any) -> Optional[str]:
    """VyOS reports an unknown hostname as '-'; normalize that to None."""
    if value is None:
        return None
    text = str(value).strip()
    if not text or text == "-":
        return None
    return text


def _parse_gql_lease_rows(rows: Any) -> List[DHCPLease]:
    """Convert the JSON rows from ShowServerLeasesDhcp into DHCPLease models."""
    leases: List[DHCPLease] = []
    if not isinstance(rows, list):
        return leases
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            leases.append(DHCPLease(
                ip_address=str(row.get("ip", "")),
                mac_address=str(row.get("mac", "")),
                state=str(row.get("state", "")),
                lease_start=_format_lease_time(row.get("start")),
                lease_expiration=_format_lease_time(row.get("end")),
                remaining=str(row.get("remaining") or ""),
                pool=str(row.get("pool") or ""),
                hostname=_normalize_hostname(row.get("hostname")),
                origin=str(row.get("origin") or "local"),
            ))
        except ValueError as e:
            logger.warning("Could not parse GraphQL lease row %s: %s", row, e)
    return leases


class _GraphQLUnavailable(Exception):
    """The GraphQL endpoint itself failed, so the lease read falls back to REST."""


def _op_refusal_text(node: Dict[str, Any]) -> Optional[str]:
    """Device text of a refused GraphQL op: the op-mode message, else its errors."""
    op_error = node.get("op_mode_error") or {}
    if op_error.get("message"):
        return str(op_error["message"])
    errors = [str(e) for e in (node.get("errors") or []) if str(e) != "op_mode_error"]
    return "; ".join(errors) or None


async def _fetch_leases_graphql(service, mapper: DHCPServerMapper) -> List[DHCPLease]:
    """Fetch IPv4 DHCP server leases via the VyOS GraphQL API.

    The mapper's query asks for each origin; rows are deduped by IP+MAC so the
    result is correct on both versions. An origin refused because no DHCP server
    is configured reads as no leases. Any other refusal is a 502 with the
    device text: the REST read answers those with HTTP 200 text, so it cannot
    stand in for them. Only a failure of the GraphQL endpoint itself raises
    ``_GraphQLUnavailable`` for the REST fallback.
    """
    api_key = str(service.config.apikey)
    url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
    payload = {"query": mapper.lease_list_query(), "variables": {"key": api_key}}

    try:
        async with httpx.AsyncClient(verify=service.config.verify, timeout=15.0) as client:
            resp = await client.post(url, json=payload, auth=("vyos", api_key))
        if resp.status_code != 200:
            raise _GraphQLUnavailable(f"GraphQL HTTP {resp.status_code}")
        body = resp.json()
    except (httpx.HTTPError, ValueError) as e:
        raise _GraphQLUnavailable(str(e)) from e
    if body.get("errors"):
        raise _GraphQLUnavailable(f"GraphQL errors: {body['errors']}")

    data = body.get("data") or {}
    deduped: Dict[tuple, DHCPLease] = {}
    for alias in mapper.LEASE_LIST_ALIASES:
        node = data.get(alias) or {}
        if not node.get("success"):
            op_error = node.get("op_mode_error") or {}
            if op_error.get("name") == mapper.LEASE_READ_UNCONFIGURED:
                continue
            text = _op_refusal_text(node)
            logger.error("GraphQL lease op %s refused: %s", alias, text)
            raise HTTPException(status_code=502, detail=text or "Failed to read DHCP leases")
        rows = (node.get("data") or {}).get("result")
        for lease in _parse_gql_lease_rows(rows):
            deduped.setdefault((lease.ip_address, lease.mac_address), lease)
    return list(deduped.values())


def _fetch_leases_rest(service, mapper: DHCPServerMapper) -> List[DHCPLease]:
    """Fallback: fetch leases via the REST 'show dhcp server leases' text output.

    A reply the device refused (non-200, or an error on HTTP 200) raises a 502, so a
    failed read is not reported as a server with no leases. The op answers an
    op-mode refusal as HTTP 200 text, so any text without the lease table
    (other than the no-server text) is a 502 with that text.
    """
    response = service.device.show(path=mapper.lease_show_path())
    if response.status != 200 or response.error:
        logger.error("DHCP lease show failed: status %s, error %s", response.status, response.error)
        raise HTTPException(status_code=502, detail=response.error or "Failed to read DHCP leases")

    output = response.result if isinstance(response.result, str) else ""
    text = output.strip()
    if not text or text == mapper.LEASE_SHOW_UNCONFIGURED_TEXT:
        return []
    lines = text.split('\n')
    # A stopped server prints a WARNING line above the table; the table starts at its header.
    header = next(
        (i for i, line in enumerate(lines) if line.startswith(mapper.LEASE_SHOW_HEADER)), None
    )
    if header is None:
        logger.error("DHCP lease show refused: %s", text)
        raise HTTPException(status_code=502, detail=text)

    leases: List[DHCPLease] = []
    data_lines = [
        line for line in lines[header + 1:]
        if line.strip() and not line.startswith('-')
    ]
    for line in data_lines:
        parts = line.split()
        if len(parts) < 9:
            continue
        try:
            leases.append(DHCPLease(
                ip_address=parts[0],
                mac_address=parts[1],
                state=parts[2],
                lease_start=f"{parts[3]} {parts[4]}",
                lease_expiration=f"{parts[5]} {parts[6]}",
                remaining=parts[7],
                pool=parts[8],
                hostname=_normalize_hostname(parts[9]) if len(parts) > 9 else None,
                origin=parts[10] if len(parts) > 10 else "local",
            ))
        except (IndexError, ValueError) as e:
            logger.warning("Could not parse lease line %r: %s", line, e)
    return leases


@router.get("/leases", response_model=DHCPLeasesResponse)
async def get_dhcp_leases(request: Request):
    """
    Get the IPv4 DHCP leases from VyOS, in every state.

    Uses the GraphQL ``ShowServerLeasesDhcp`` op (faster than the REST text
    output and returns structured JSON). Falls back to parsing the REST
    'show dhcp server leases' output only when the GraphQL endpoint itself
    fails; a refused read is a 502.

    Returns:
        List of DHCP leases with details like IP, MAC, state, hostname, expiration, etc.
    """
    # Check RBAC permission
    await require_read_permission(request, FeatureGroup.DHCP)

    try:
        service = get_session_vyos_service(request)
        mapper = cast(
            DHCPServerMapper,
            CommandMapperRegistry.get_mapper("dhcp_server", service.get_version()),
        )

        try:
            leases = await _fetch_leases_graphql(service, mapper)
        except _GraphQLUnavailable as e:
            logger.warning("GraphQL lease fetch failed (%s); falling back to REST", e)
            leases = await run_in_threadpool(_fetch_leases_rest, service, mapper)

        return DHCPLeasesResponse(leases=leases, total=len(leases))

    except HTTPException:
        raise
    except KeyError:
        raise HTTPException(status_code=404, detail="Device not found in registry")
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


async def _lease_still_held(service, mapper: DHCPServerMapper, address: str) -> bool:
    """Whether a lease the device said it cleared is still there.

    1.5 removes the lease, so any row counts; 1.4 only releases an active
    lease, so only a row still ``active`` counts. A failed re-read keeps the
    device's answer.
    """
    try:
        leases = await _fetch_leases_graphql(service, mapper)
    except (_GraphQLUnavailable, HTTPException) as e:
        logger.warning("Could not re-read DHCP leases after a clear: %s", e)
        return False
    return any(
        lease.ip_address == address
        and (mapper.CLEARS_INACTIVE_LEASES or lease.state == "active")
        for lease in leases
    )


@router.post("/leases/clear", response_model=VyOSResponse)
async def clear_dhcp_lease(http_request: Request, request: DHCPClearLeaseRequest):
    """
    Clear (release) a single DHCP lease: 1.4 releases an active lease, 1.5 clears one in any state.

    This is an operational command, not a configuration change, so it is issued
    via the VyOS GraphQL API rather than the batch/config endpoint. The mutation
    differs between VyOS versions:

    - 1.4: ``ClearReleaseLeaseDhcp(data: {key, ip_address})``
           (only active leases can be released)
    - 1.5: ``ClearDhcpServerLeaseDhcp(data: {key, family: inet, address})``

    Only IPv4 leases are cleared here: a 1.5 ``inet6`` clear reaches the DHCPv6
    server, which has its own permission. Both versions answer success for a
    lease they did not clear, so the leases are read again afterwards.

    Args:
        request: The IPv4 address of the lease to clear.

    Returns:
        Success status and any error reported by VyOS.
    """
    await require_write_permission(http_request, FeatureGroup.DHCP)

    try:
        service = get_session_vyos_service(http_request)
        mapper = cast(
            DHCPServerMapper,
            CommandMapperRegistry.get_mapper("dhcp_server", service.get_version()),
        )

        try:
            ip_obj = ipaddress.ip_address(request.ip_address)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid IP address")
        if ip_obj.version != 4:
            raise HTTPException(status_code=400, detail="Only IPv4 leases can be cleared")
        address = str(ip_obj)

        api_key = str(service.config.apikey)
        url = f"{service.config.protocol}://{service.config.hostname}:{service.config.port}/graphql"
        query, variables = mapper.lease_clear_request(address)
        payload = {"query": query, "variables": {"key": api_key, **variables}}

        try:
            async with httpx.AsyncClient(verify=service.config.verify, timeout=15.0) as client:
                resp = await client.post(url, json=payload, auth=("vyos", api_key))
            if resp.status_code != 200:
                logger.error("Clear DHCP lease GraphQL HTTP error %d", resp.status_code)
                raise HTTPException(status_code=502, detail="Failed to clear DHCP lease")
            body = resp.json()
        except (httpx.HTTPError, ValueError) as e:
            logger.error("Clear DHCP lease GraphQL request failed: %s", e)
            raise HTTPException(status_code=502, detail="Failed to clear DHCP lease")
        # Top-level errors mean the mutation never ran (schema or auth failure).
        if body.get("errors"):
            logger.error("Clear DHCP lease GraphQL errors: %s", body["errors"])
            raise HTTPException(status_code=502, detail="Failed to clear DHCP lease")

        node = (body.get("data") or {}).get(mapper.LEASE_CLEAR_MUTATION) or {}
        if not node.get("success"):
            # No device text leaves error empty, so the screen shows its own translated one.
            return VyOSResponse(success=False, error=_op_refusal_text(node))

        if await _lease_still_held(service, mapper, address):
            logger.warning("DHCP lease %s still held after a clear the device accepted", address)
            return VyOSResponse(success=False, error=None)
        return VyOSResponse(success=True)

    except HTTPException:
        raise
    except KeyError:
        raise HTTPException(status_code=404, detail="Device not found in registry")
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch")
async def dhcp_batch_configure(http_request: Request, request: DHCPBatchRequest):
    """
    Execute a batch of DHCP configuration operations.

    This endpoint allows multiple DHCP configuration changes to be applied
    in a single VyOS commit operation for efficiency.

    Args:
        request: Batch request containing network name, optional subnet, and operations list

    Returns:
        Success status and any relevant data
    """
    # Check RBAC permission
    await require_write_permission(http_request, FeatureGroup.DHCP)

    try:
        service = get_session_vyos_service(http_request)
        builder = DHCPServerBatchBuilder(version=service.get_version())

        try:
            for operation in request.operations:
                op_name = operation.op
                op_value = operation.value
                method = resolve_batch_method(builder, op_name)
                parameters = inspect.signature(method).parameters
                params = list(parameters)
                args: List[str] = []

                if "network_name" in params:
                    args.append(request.network_name)

                remaining = [p for p in params if p not in ("network_name", "subnet")]
                if "subnet" in params:
                    if request.subnet:
                        args.append(request.subnet)
                    elif op_value and not remaining:
                        args.append(op_value)
                    else:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Operation {op_name} requires a subnet",
                        )

                if remaining:
                    if not op_value:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Operation {op_name} requires a value",
                        )
                    # Trailing parameters with a default (the values of a catalog
                    # option, whose number depends on the option) may be left out.
                    required = sum(1 for p in remaining if parameters[p].default is inspect.Parameter.empty)
                    values = split_packed_value(op_value, len(remaining))
                    if len(values) < required or not all(values):
                        raise HTTPException(
                            status_code=400,
                            detail=f"Operation {op_name} requires {required} values",
                        )
                    args.extend(values)

                method(*args)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

        if builder.is_empty():
            return VyOSResponse(success=True, data={"message": "No operations to execute"})

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "DHCP configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )

    except HTTPException:
        raise
    except KeyError:
        raise HTTPException(status_code=404, detail="Device not found in registry")
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")
