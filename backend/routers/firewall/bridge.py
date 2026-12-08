"""
Bridge Firewall Router

API endpoints for managing VyOS bridge (layer 2) firewall.
Supports version-aware configuration for VyOS 1.4 and 1.5.
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import List, Dict, Optional, Any
from session_vyos_service import get_session_vyos_service
from batch_dispatch import call_item_batch_op
from vyos_builders.firewall import BridgeFirewallBatchBuilder
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.firewall.bridge import BridgeFirewallMapper
from fastapi_permissions import require_read_permission, require_write_permission, FeatureGroup
import logging
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/firewall/bridge", tags=["firewall-bridge"])


# Request/Response Models
class BridgeBatchOperation(BaseModel):
    """Single operation in a batch request."""
    op: str = Field(..., description="Operation name")
    value: Optional[str] = Field(None, description="Operation value")


class BridgeBatchRequest(BaseModel):
    """Model for batch bridge firewall configuration."""
    chain: str = Field(..., description="Base chain (forward, input, output, prerouting) or a named chain")
    rule_number: Optional[int] = Field(None, description="Rule number (required for rule operations)")
    operations: List[BridgeBatchOperation] = Field(..., description="List of operations to perform")

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "chain": "forward",
                "rule_number": 10,
                "operations": [
                    {"op": "set_rule"},
                    {"op": "set_rule_action", "value": "accept"},
                    {"op": "set_rule_source_mac", "value": "00:11:22:33:44:55"},
                    {"op": "set_rule_source_group", "value": "mac-group|TRUSTED"},
                ]
            }
        }
    )


class VyOSResponse(BaseModel):
    """Standard response from VyOS operations."""
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class BridgeRule(BaseModel):
    """Bridge firewall rule, as ``parse_config`` returns it."""
    rule_number: int
    action: Optional[str] = None
    description: Optional[str] = None
    disabled: bool = False
    log: bool = False
    # Source
    source_mac: Optional[str] = None
    source_address: Optional[str] = None
    source_address_mask: Optional[str] = None
    source_mac_mask: Optional[str] = None
    source_port: Optional[str] = None
    source_group_ipv4_address: Optional[str] = None
    source_group_ipv4_network: Optional[str] = None
    source_group_ipv6_address: Optional[str] = None
    source_group_ipv6_network: Optional[str] = None
    source_group_mac: Optional[str] = None
    source_group_port: Optional[str] = None
    # Destination
    destination_mac: Optional[str] = None
    destination_address: Optional[str] = None
    destination_address_mask: Optional[str] = None
    destination_mac_mask: Optional[str] = None
    destination_port: Optional[str] = None
    destination_group_ipv4_address: Optional[str] = None
    destination_group_ipv4_network: Optional[str] = None
    destination_group_ipv6_address: Optional[str] = None
    destination_group_ipv6_network: Optional[str] = None
    destination_group_mac: Optional[str] = None
    destination_group_port: Optional[str] = None
    # VLAN
    vlan_id: Optional[str] = None
    vlan_priority: Optional[str] = None
    vlan_ethernet_type: Optional[str] = None
    # Interfaces
    inbound_interface: Optional[str] = None
    inbound_interface_group: Optional[str] = None
    outbound_interface: Optional[str] = None
    outbound_interface_group: Optional[str] = None
    # Protocol
    protocol: Optional[str] = None
    ethernet_type: Optional[str] = None
    # ICMP
    icmp_type: Optional[str] = None
    icmp_code: Optional[str] = None
    icmp_type_name: Optional[str] = None
    icmpv6_type: Optional[str] = None
    icmpv6_code: Optional[str] = None
    icmpv6_type_name: Optional[str] = None
    # TCP
    tcp_flags: List[str] = []
    tcp_flags_not: List[str] = []
    tcp_mss: Optional[str] = None
    # Rate limit
    limit_rate: Optional[str] = None
    limit_burst: Optional[str] = None
    # Time
    time_startdate: Optional[str] = None
    time_stopdate: Optional[str] = None
    time_starttime: Optional[str] = None
    time_stoptime: Optional[str] = None
    time_weekdays: Optional[str] = None
    # Marks, connection status, state, DSCP
    mark: Optional[str] = None
    connection_mark: List[str] = []
    connection_status_nat: Optional[str] = None
    state: List[str] = []
    last_used: bool = False
    dscp: List[str] = []
    dscp_exclude: List[str] = []
    # TTL / hop-limit
    ttl_eq: Optional[str] = None
    ttl_gt: Optional[str] = None
    ttl_lt: Optional[str] = None
    hop_limit_eq: Optional[str] = None
    hop_limit_gt: Optional[str] = None
    hop_limit_lt: Optional[str] = None
    # Packet
    packet_type: Optional[str] = None
    packet_length: List[str] = []
    packet_length_exclude: List[str] = []
    # Fragment / IPsec
    fragment_match_frag: bool = False
    fragment_match_non_frag: bool = False
    ipsec_match_ipsec_in: bool = False
    ipsec_match_ipsec_out: bool = False
    ipsec_match_none_in: bool = False
    ipsec_match_none_out: bool = False
    # Log options
    log_options_level: Optional[str] = None
    log_options_group: Optional[str] = None
    log_options_queue_threshold: Optional[str] = None
    log_options_snapshot_length: Optional[str] = None
    # Jump / queue
    jump_target: Optional[str] = None
    queue: Optional[str] = None
    queue_options: List[str] = []
    # set (packet modifications)
    set_dscp: Optional[str] = None
    set_mark: Optional[str] = None
    set_connection_mark: Optional[str] = None
    set_ttl: Optional[str] = None
    set_hop_limit: Optional[str] = None
    set_tcp_mss: Optional[str] = None


class BridgeChain(BaseModel):
    """Bridge firewall chain configuration."""
    name: str
    default_action: Optional[str] = None
    default_jump_target: Optional[str] = None
    default_log: bool = False
    description: Optional[str] = None
    rules: List[BridgeRule] = []
    rule_count: int = 0


class BridgeConfigResponse(BaseModel):
    """Response containing bridge firewall configuration."""
    chains: List[BridgeChain] = []
    custom_chains: List[BridgeChain] = []
    total_rules: int = 0


class InterfaceOption(BaseModel):
    """Interface option for dropdowns."""
    name: str
    type: str
    description: Optional[str] = None


class InterfaceListResponse(BaseModel):
    """Response containing available interfaces."""
    interfaces: List[InterfaceOption] = []
    total: int = 0


@router.get("/capabilities")
async def get_bridge_capabilities(request: Request):
    """
    Get bridge firewall capabilities based on device VyOS version.

    Returns feature flags, value lists and per-chain rule node exclusions.

    Requires READ permission on FIREWALL_BRIDGE feature.
    """
    await require_read_permission(request, FeatureGroup.FIREWALL_BRIDGE)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        builder = BridgeFirewallBatchBuilder(version=version)
        capabilities = builder.get_capabilities()

        # Add instance info
        if hasattr(request.state, "instance") and request.state.instance:
            capabilities["instance_name"] = request.state.instance.get("name")
            capabilities["instance_id"] = request.state.instance.get("id")

        return capabilities
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/interfaces", response_model=InterfaceListResponse)
async def get_available_interfaces(request: Request):
    """
    Get available interfaces for inbound/outbound interface dropdowns.

    Requires READ permission on FIREWALL_BRIDGE feature.
    """
    await require_read_permission(request, FeatureGroup.FIREWALL_BRIDGE)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=False)
        mapper = CommandMapperRegistry.get_mapper("firewall_bridge", version)
        if not isinstance(mapper, BridgeFirewallMapper):
            raise HTTPException(status_code=500, detail="Internal server error")
        rows = mapper.interface_options(full_config)
        interfaces = [InterfaceOption(**row) for row in rows]
        return InterfaceListResponse(interfaces=interfaces, total=len(interfaces))

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/config", response_model=BridgeConfigResponse)
async def get_bridge_config(request: Request, refresh: bool = False):
    """
    Get bridge firewall configuration from VyOS.

    Requires READ permission on FIREWALL_BRIDGE feature.
    """
    await require_read_permission(request, FeatureGroup.FIREWALL_BRIDGE)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = CommandMapperRegistry.get_mapper("firewall_bridge", version)
        if not isinstance(mapper, BridgeFirewallMapper):
            raise HTTPException(status_code=500, detail="Internal server error")
        parsed = mapper.parse_config(full_config)
        return BridgeConfigResponse(
            chains=[BridgeChain(**row) for row in parsed["chains"]],
            custom_chains=[BridgeChain(**row) for row in parsed["custom_chains"]],
            total_rules=parsed["total_rules"],
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def configure_bridge_batch(request: Request, body: BridgeBatchRequest):
    """
    Configure bridge firewall using batch operations.

    Every ``set_*`` / ``delete_*`` op of ``BridgeFirewallBatchBuilder`` is
    accepted. The first argument is ``chain`` (a base chain or a named
    chain); rule ops also take the request's ``rule_number``. The op's
    remaining arguments come from ``value``, split on ``|`` when there are
    several (``set_rule_source_group``: ``<group-type>|<group-name>``).
    A node this device or chain lacks is a 400.

    Requires WRITE permission on FIREWALL_BRIDGE feature.
    """
    await require_write_permission(request, FeatureGroup.FIREWALL_BRIDGE)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        batch = BridgeFirewallBatchBuilder(version=version)

        # ValueError is a missing node. It does not wrap execute_batch: an
        # empty batch stays a 500.
        try:
            for operation in body.operations:
                call_item_batch_op(
                    batch,
                    operation.op,
                    body.chain,
                    operation.value,
                    bound={"rule_number": body.rule_number},
                )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, batch)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": "Bridge firewall updated"} if ok else None,
            error=None if ok else response.error,
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")


# Reorder request models
class ReorderRuleItem(BaseModel):
    """Single rule in a reorder request."""
    old_number: int
    new_number: int
    rule_data: BridgeRule


class ReorderRequest(BaseModel):
    """Request model for reordering rules."""
    chain: str = Field(..., description="Chain name")
    rules: List[ReorderRuleItem] = Field(..., min_length=1, description="Rules with old and new numbers")

    @model_validator(mode="after")
    def _numbers_are_unique(self) -> "ReorderRequest":
        """Two rules on one number would merge their leaves in the commit."""
        olds = [rule.old_number for rule in self.rules]
        if len(olds) != len(set(olds)):
            raise ValueError("old_number values must be unique")
        news = [rule.new_number for rule in self.rules]
        if len(news) != len(set(news)):
            raise ValueError("new_number values must be unique")
        return self


@router.post("/reorder", response_model=VyOSResponse)
async def reorder_bridge_rules(request: Request, body: ReorderRequest):
    """
    Reorder rules in a bridge firewall chain.

    Deletes every listed rule and recreates each one under its new number
    with all of its fields, in one commit.

    Requires WRITE permission on FIREWALL_BRIDGE feature.
    """
    await require_write_permission(request, FeatureGroup.FIREWALL_BRIDGE)

    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        batch = BridgeFirewallBatchBuilder(version=version)

        try:
            for old_number in sorted((item.old_number for item in body.rules), reverse=True):
                batch.delete_rule(body.chain, old_number)
            for item in body.rules:
                batch.restore_rule(body.chain, item.new_number, item.rule_data.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, batch)
        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": "Rules reordered"} if ok else None,
            error=None if ok else response.error,
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")
