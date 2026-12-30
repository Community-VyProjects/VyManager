"""
NAT Router

API endpoints for managing VyOS NAT configuration.
Supports source, destination, static and CGNAT (1.5) rules.
"""

import inspect
import logging
from typing import Any, Callable, Dict, List, Literal, Optional, Type, Union, cast

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from starlette.concurrency import run_in_threadpool

from batch_dispatch import call_item_batch_op, resolve_batch_method
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.nat import NATBatchBuilder
from vyos_builders.value_checks import choice
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.nat.nat import NAT_GROUP_TYPES, RANGES, NATMapper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/nat", tags=["nat"])

NATType = Literal["source", "destination", "static", "cgnat"]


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
    rule_number: Optional[int] = Field(
        None, ge=RANGES["rule_number"]["min"], le=RANGES["rule_number"]["max"], description="NAT rule number (source/destination/static/cgnat rule ops)"
    )
    item_name: Optional[str] = Field(None, description="CGNAT pool name (cgnat pool ops)")
    nat_type: NATType = Field(..., description="NAT type: source, destination, static, or cgnat")
    operations: List[NATBatchOperation] = Field(..., description="List of operations to perform")

    model_config = ConfigDict(extra="forbid", json_schema_extra={
        "example": {
            "rule_number": 100,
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


# ==================== Rule Models (config response and reorder body) ====================

class NATRuleMatch(BaseModel):
    """Source or destination match of a source/destination rule."""
    model_config = ConfigDict(extra="forbid")
    address: Optional[str] = None
    fqdn: Optional[str] = None
    port: Optional[str] = None
    group: Optional[Dict[str, str]] = None  # {group-type: name}

    @field_validator("group")
    @classmethod
    def _group_types(cls, value: Optional[Dict[str, str]]) -> Optional[Dict[str, str]]:
        for group_type in value or ():
            choice("nat group type", group_type, NAT_GROUP_TYPES)
        return value


class NATRuleTranslationOptions(BaseModel):
    """Translation options configuration."""
    model_config = ConfigDict(extra="forbid")
    address_mapping: Optional[str] = None
    port_mapping: Optional[str] = None


class NATRuleTranslationRedirect(BaseModel):
    """Translation redirect configuration (destination rules)."""
    model_config = ConfigDict(extra="forbid")
    port: Optional[str] = None


class NATRuleTranslation(BaseModel):
    """Translation configuration for a source/destination rule."""
    model_config = ConfigDict(extra="forbid")
    address: Optional[str] = None
    port: Optional[str] = None
    options: Optional[NATRuleTranslationOptions] = None
    redirect: Optional[NATRuleTranslationRedirect] = None


class NATRuleLoadBalanceBackend(BaseModel):
    """Load balance backend with optional weight."""
    model_config = ConfigDict(extra="forbid")
    name: str
    weight: Optional[str] = None


class NATRuleLoadBalance(BaseModel):
    """Load balance configuration; ``hash`` is a ``multi:`` leaf."""
    model_config = ConfigDict(extra="forbid")
    hash: List[str] = []
    backends: List[NATRuleLoadBalanceBackend] = []


def _check_interface(interface: Optional[Dict[str, str]]) -> None:
    if interface is not None and set(interface) not in ({"name"}, {"group"}):
        raise ValueError("interface takes exactly one of 'name' or 'group'")


class SourceNATRuleData(BaseModel):
    """Leaves of one source rule, without its number (the reorder body)."""
    model_config = ConfigDict(extra="forbid")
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

    @model_validator(mode="after")
    def _source_leaves(self) -> "SourceNATRuleData":
        _check_interface(self.outbound_interface)
        if self.translation is not None and self.translation.redirect is not None:
            raise ValueError("a source rule has no translation redirect")
        return self


class DestinationNATRuleData(BaseModel):
    """Leaves of one destination rule, without its number (the reorder body)."""
    model_config = ConfigDict(extra="forbid")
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

    @model_validator(mode="after")
    def _destination_leaves(self) -> "DestinationNATRuleData":
        _check_interface(self.inbound_interface)
        return self


class StaticNATAddress(BaseModel):
    """``destination`` / ``translation`` of a static rule."""
    model_config = ConfigDict(extra="forbid")
    address: Optional[str] = None


class StaticNATRuleData(BaseModel):
    """Leaves of one static rule, without its number (the reorder body)."""
    model_config = ConfigDict(extra="forbid")
    description: Optional[str] = None
    destination: Optional[StaticNATAddress] = None
    inbound_interface: Optional[str] = None
    translation: Optional[StaticNATAddress] = None
    log: bool = False


class CGNATRuleData(BaseModel):
    """Leaves of one CGNAT rule, without its number (the reorder body)."""
    model_config = ConfigDict(extra="forbid")
    source_pool: Optional[str] = None
    translation_pool: Optional[str] = None


class SourceNATRule(SourceNATRuleData):
    """Source NAT rule configuration."""
    rule_number: int


class DestinationNATRule(DestinationNATRuleData):
    """Destination NAT rule configuration."""
    rule_number: int


class StaticNATRule(StaticNATRuleData):
    """Static NAT rule configuration."""
    rule_number: int


class CGNATRule(CGNATRuleData):
    """CGNAT rule configuration."""
    rule_number: int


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

NATRuleData = Union[SourceNATRuleData, DestinationNATRuleData, StaticNATRuleData, CGNATRuleData]

_RULE_DATA_MODELS: Dict[str, Type[BaseModel]] = {
    "source": SourceNATRuleData,
    "destination": DestinationNATRuleData,
    "static": StaticNATRuleData,
    "cgnat": CGNATRuleData,
}


class ReorderRuleItem(BaseModel):
    """Single rule item for reordering."""
    model_config = ConfigDict(extra="forbid")
    old_number: int = Field(..., ge=RANGES["rule_number"]["min"], le=RANGES["rule_number"]["max"])
    new_number: Optional[int] = Field(None, ge=RANGES["rule_number"]["min"], le=RANGES["rule_number"]["max"])  # None = delete-only
    rule_data: Optional[NATRuleData] = None

    @model_validator(mode="after")
    def _data_for_recreated_rule(self) -> "ReorderRuleItem":
        if self.new_number is not None and self.rule_data is None:
            raise ValueError("rule_data is required when new_number is set")
        return self


class ReorderNATRequest(BaseModel):
    """Request model for reordering NAT rules of one type."""
    model_config = ConfigDict(extra="forbid")
    nat_type: NATType = Field(..., description="NAT type: source, destination, static, or cgnat")
    rules: List[ReorderRuleItem] = Field(..., min_length=1, description="Rules with old and new numbers")

    @model_validator(mode="before")
    @classmethod
    def _type_rule_data(cls, data: Any) -> Any:
        """Validate each rule_data against the model of ``nat_type`` (the four shapes overlap)."""
        if not isinstance(data, dict):
            return data
        payload = cast(Dict[str, Any], data)
        model = _RULE_DATA_MODELS.get(str(payload.get("nat_type")))
        rules = payload.get("rules")
        if model is None or not isinstance(rules, list):
            return payload
        typed: List[Any] = []
        for item in cast(List[Any], rules):
            if isinstance(item, dict) and isinstance(item.get("rule_data"), dict):
                item = {**cast(Dict[str, Any], item), "rule_data": model.model_validate(item["rule_data"])}
            typed.append(item)
        return {**payload, "rules": typed}

    @model_validator(mode="after")
    def _rules_match_type(self) -> "ReorderNATRequest":
        old = [item.old_number for item in self.rules]
        new = [item.new_number for item in self.rules if item.new_number is not None]
        if len(set(old)) != len(old):
            raise ValueError("duplicate old_number")
        if len(set(new)) != len(new):
            raise ValueError("duplicate new_number")
        model = _RULE_DATA_MODELS[self.nat_type]
        for item in self.rules:
            if item.rule_data is not None and type(item.rule_data) is not model:
                raise ValueError(f"rule_data is not a {self.nat_type} rule")
        return self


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

        if hasattr(request.state, "instance") and request.state.instance:
            capabilities["instance_name"] = request.state.instance.get("name")
            capabilities["instance_id"] = request.state.instance.get("id")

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


# ==================== Reorder recreate helpers ====================

def _set_match(
    num: int,
    side: Optional[NATRuleMatch],
    set_address: Callable[[int, str], Any],
    set_fqdn: Callable[[int, str], Any],
    set_port: Callable[[int, str], Any],
    set_group: Callable[[int, str, str], Any],
) -> None:
    if side is None:
        return
    if side.address:
        set_address(num, side.address)
    if side.fqdn:
        set_fqdn(num, side.fqdn)  # ValueError on 1.4
    if side.port:
        set_port(num, side.port)
    for group_type, group_name in (side.group or {}).items():
        set_group(num, group_type, group_name)


def _set_interface(
    num: int,
    interface: Optional[Dict[str, str]],
    set_name: Callable[[int, str], Any],
    set_group: Callable[[int, str], Any],
) -> None:
    if not interface:
        return
    if interface.get("name"):
        set_name(num, interface["name"])
    if interface.get("group"):
        set_group(num, interface["group"])


def _set_translation(
    num: int,
    translation: Optional[NATRuleTranslation],
    set_address: Callable[[int, str], Any],
    set_port: Callable[[int, str], Any],
    set_address_mapping: Callable[[int, str], Any],
    set_port_mapping: Callable[[int, str], Any],
    set_redirect: Optional[Callable[[int], Any]] = None,
    set_redirect_port: Optional[Callable[[int, str], Any]] = None,
) -> None:
    if translation is None:
        return
    if translation.address:
        set_address(num, translation.address)
    if translation.port:
        set_port(num, translation.port)
    if translation.options is not None:
        if translation.options.address_mapping:
            set_address_mapping(num, translation.options.address_mapping)
        if translation.options.port_mapping:
            set_port_mapping(num, translation.options.port_mapping)
    # A redirect without a port is still a redirect: the bare node is rebuilt too.
    if set_redirect is not None and set_redirect_port is not None and translation.redirect is not None:
        if translation.redirect.port:
            set_redirect_port(num, translation.redirect.port)
        else:
            set_redirect(num)


def _set_load_balance(
    num: int,
    load_balance: Optional[NATRuleLoadBalance],
    set_hash: Callable[[int, str], Any],
    set_backend: Callable[[int, str], Any],
    set_backend_weight: Callable[[int, str, str], Any],
) -> None:
    if load_balance is None:
        return
    for hash_value in load_balance.hash:
        set_hash(num, hash_value)
    for backend in load_balance.backends:
        set_backend(num, backend.name)
        if backend.weight:
            set_backend_weight(num, backend.name, backend.weight)


def _recreate_source_rule(batch: NATBatchBuilder, num: int, rd: SourceNATRuleData) -> None:
    batch.set_source_rule(num)
    if rd.description:
        batch.set_source_rule_description(num, rd.description)
    _set_match(
        num, rd.source,
        batch.set_source_rule_source_address, batch.set_source_rule_source_fqdn,
        batch.set_source_rule_source_port, batch.set_source_rule_source_group,
    )
    _set_match(
        num, rd.destination,
        batch.set_source_rule_destination_address, batch.set_source_rule_destination_fqdn,
        batch.set_source_rule_destination_port, batch.set_source_rule_destination_group,
    )
    _set_interface(
        num, rd.outbound_interface,
        batch.set_source_rule_outbound_interface_name, batch.set_source_rule_outbound_interface_group,
    )
    if rd.protocol:
        batch.set_source_rule_protocol(num, rd.protocol)
    if rd.packet_type:
        batch.set_source_rule_packet_type(num, rd.packet_type)
    _set_translation(
        num, rd.translation,
        batch.set_source_rule_translation_address, batch.set_source_rule_translation_port,
        batch.set_source_rule_translation_options_address_mapping,
        batch.set_source_rule_translation_options_port_mapping,
    )
    _set_load_balance(
        num, rd.load_balance,
        batch.set_source_rule_load_balance_hash, batch.set_source_rule_load_balance_backend,
        batch.set_source_rule_load_balance_backend_weight,
    )
    if rd.disable:
        batch.set_source_rule_disable(num)
    if rd.exclude:
        batch.set_source_rule_exclude(num)
    if rd.log:
        batch.set_source_rule_log(num)


def _recreate_destination_rule(batch: NATBatchBuilder, num: int, rd: DestinationNATRuleData) -> None:
    batch.set_destination_rule(num)
    if rd.description:
        batch.set_destination_rule_description(num, rd.description)
    _set_match(
        num, rd.source,
        batch.set_destination_rule_source_address, batch.set_destination_rule_source_fqdn,
        batch.set_destination_rule_source_port, batch.set_destination_rule_source_group,
    )
    _set_match(
        num, rd.destination,
        batch.set_destination_rule_destination_address, batch.set_destination_rule_destination_fqdn,
        batch.set_destination_rule_destination_port, batch.set_destination_rule_destination_group,
    )
    _set_interface(
        num, rd.inbound_interface,
        batch.set_destination_rule_inbound_interface_name, batch.set_destination_rule_inbound_interface_group,
    )
    if rd.protocol:
        batch.set_destination_rule_protocol(num, rd.protocol)
    if rd.packet_type:
        batch.set_destination_rule_packet_type(num, rd.packet_type)
    _set_translation(
        num, rd.translation,
        batch.set_destination_rule_translation_address, batch.set_destination_rule_translation_port,
        batch.set_destination_rule_translation_options_address_mapping,
        batch.set_destination_rule_translation_options_port_mapping,
        batch.set_destination_rule_translation_redirect,
        batch.set_destination_rule_translation_redirect_port,
    )
    _set_load_balance(
        num, rd.load_balance,
        batch.set_destination_rule_load_balance_hash, batch.set_destination_rule_load_balance_backend,
        batch.set_destination_rule_load_balance_backend_weight,
    )
    if rd.disable:
        batch.set_destination_rule_disable(num)
    if rd.exclude:
        batch.set_destination_rule_exclude(num)
    if rd.log:
        batch.set_destination_rule_log(num)


def _recreate_static_rule(batch: NATBatchBuilder, num: int, rd: StaticNATRuleData) -> None:
    batch.set_static_rule(num)
    if rd.description:
        batch.set_static_rule_description(num, rd.description)
    if rd.destination is not None and rd.destination.address:
        batch.set_static_rule_destination_address(num, rd.destination.address)
    if rd.inbound_interface:
        batch.set_static_rule_inbound_interface(num, rd.inbound_interface)
    if rd.translation is not None and rd.translation.address:
        batch.set_static_rule_translation_address(num, rd.translation.address)
    if rd.log:
        batch.set_static_rule_log(num)


def _recreate_cgnat_rule(batch: NATBatchBuilder, num: int, rd: CGNATRuleData) -> None:
    batch.set_cgnat_rule(num)
    if rd.source_pool:
        batch.set_cgnat_rule_source_pool(num, rd.source_pool)
    if rd.translation_pool:
        batch.set_cgnat_rule_translation_pool(num, rd.translation_pool)


def _recreate_rule(batch: NATBatchBuilder, num: int, rd: NATRuleData) -> None:
    if isinstance(rd, SourceNATRuleData):
        _recreate_source_rule(batch, num, rd)
    elif isinstance(rd, DestinationNATRuleData):
        _recreate_destination_rule(batch, num, rd)
    elif isinstance(rd, StaticNATRuleData):
        _recreate_static_rule(batch, num, rd)
    else:
        _recreate_cgnat_rule(batch, num, rd)


_DELETE_RULE: Dict[str, Callable[[NATBatchBuilder, int], Any]] = {
    "source": NATBatchBuilder.delete_source_rule,
    "destination": NATBatchBuilder.delete_destination_rule,
    "static": NATBatchBuilder.delete_static_rule,
    "cgnat": NATBatchBuilder.delete_cgnat_rule,
}


@router.post("/reorder", response_model=VyOSResponse)
async def reorder_nat_rules(http_request: Request, request: ReorderNATRequest):
    """
    Reorder NAT rules by deleting and recreating them in a single commit.

    Requires: WRITE permission on NAT
    """
    await require_write_permission(http_request, FeatureGroup.NAT)

    try:
        service = get_session_vyos_service(http_request)
        batch = NATBatchBuilder(version=service.get_version())
        delete_rule = _DELETE_RULE[request.nat_type]

        try:
            # Step 1: delete every old rule; step 2: recreate under the new numbers.
            for item in request.rules:
                delete_rule(batch, item.old_number)
            for item in request.rules:
                if item.new_number is None or item.rule_data is None:
                    continue  # delete-only item: removed above, not recreated
                _recreate_rule(batch, item.new_number, item.rule_data)
        except ValueError as exc:
            # The builder refuses a 1.5-only node (fqdn, cgnat) on 1.4 and an unknown group type,
            # the mapper a value that is not an interface name.
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.execute_batch, batch)

        ok = response.status == 200 and not response.error

        return VyOSResponse(
            success=ok,
            data={"message": f"Reordered {len(request.rules)} {request.nat_type} NAT rules"} if ok else None,
            error=None if ok else response.error,
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error")
        raise HTTPException(status_code=500, detail="Internal server error")
