"""
Router Setup Router

The first-run setup of the active instance's router (``router_setup``): whether
it is offered and what it can be picked from, what one choice would send, and
sending it. The setup writes settings of many pages, so every route needs the
permission on all of them (``router_setup.FEATURES``).
"""

import logging
import re
from datetime import datetime
from ipaddress import IPv4Address, IPv4Interface
from typing import Annotated, Any, Callable, Dict, List, Optional, Union, cast

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import AfterValidator, BaseModel, Field, model_validator
from starlette.concurrency import run_in_threadpool

import router_access
import router_setup
import wan_access
from commit_confirm_state import Actor, supports_commit_confirm
from config_candidate import kinds, masking
from fastapi_permissions import require_every_permission
from org_scope import org_id_from_state
from rbac_permissions import PermissionLevel
from session_vyos_service import get_session_vyos_service
from vyos_builders.value_checks import choice as listed_value
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.pppoe import PppoeInterfaceMapper
from vyos_mappers.system.system import SystemMapper
from vyos_mappers.system.time_zones import TIME_ZONES
from vyos_service import VyOSService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/router-setup", tags=["router-setup"])

# ``vif``: 0 is the untagged port's own.
VLAN_RANGE = {"min": 1, "max": 4094}
# The LAN's prefix lengths that leave room for a DHCP range.
LAN_PREFIX_RANGE = {"min": 8, "max": 29}
PREFIX_LENGTH_RANGE = {"min": 32, "max": 64}
# The node.def of ``system host-name`` on both labs, within one DNS label's and a name's length.
HOST_NAME = re.compile(r"[A-Za-z0-9][-.A-Za-z0-9]{0,61}[A-Za-z0-9]")
# A PPPoE account the router takes on every version: ASCII, and no quote or backslash. VyOS writes
# it between quotes in pppd's options file as it is: either would end the value or change it.
CREDENTIAL = re.compile(r"[\x20\x21\x23-\x26\x28-\x5b\x5d-\x7e]+")
NAME_SERVERS_MAX = 8


# ============================================================================
# Models
# ============================================================================


class RouterSetupPort(BaseModel):
    name: str
    description: Optional[str] = None
    # As configured, ``dhcp`` among them, and as the router has them now.
    configured: List[str]
    addresses: List[str]


class RouterSetupAddress(BaseModel):
    interface: str
    address: str


class RouterSetupOffer(BaseModel):
    """Whether the setup is offered, and with it what to pick from and to start from."""

    offered: bool
    ports: List[RouterSetupPort] = []
    # The addresses of its Ethernet and PPPoE interfaces, to keep the LAN off their networks. The
    # router's other networks belong to pages the user may not see; a LAN on one of them is refused.
    addresses: List[RouterSetupAddress] = []
    # The interface an appliance publishes VyManager on: the LAN has to be that one.
    published_on: Optional[str] = None
    host_name: Optional[str] = None
    time_zone: Optional[str] = None
    time_zones: List[str] = []
    name_servers: List[str] = []
    default_gateway: Optional[str] = None
    # Numeric bounds, and the longest PPPoE account values.
    ranges: Dict[str, Dict[str, int]] = {}
    limits: Dict[str, int] = {}
    # The commit gets a rollback timer: it is taken back unless it is confirmed.
    rollback: bool = False


class RouterSetupHardwareOffload(BaseModel):
    available: bool


def _matching(pattern: "re.Pattern[str]", text: str) -> Callable[[str], str]:
    def check(value: str) -> str:
        if not pattern.fullmatch(value):
            raise ValueError(text)
        return value

    return check


Credential = Annotated[str, AfterValidator(_matching(CREDENTIAL, "must be ASCII with no quote or backslash"))]


def _host(value: IPv4Interface) -> IPv4Interface:
    if value.network.prefixlen < 31 and value.ip in (value.network.network_address, value.network.broadcast_address):
        raise ValueError("not an address of a host")
    return value


def _lan(value: IPv4Interface) -> IPv4Interface:
    if not LAN_PREFIX_RANGE["min"] <= value.network.prefixlen <= LAN_PREFIX_RANGE["max"]:
        raise ValueError(f"the prefix length must be {LAN_PREFIX_RANGE['min']} to {LAN_PREFIX_RANGE['max']}")
    return _host(value)


def _time_zone(value: str) -> str:
    return listed_value("time zone", value, TIME_ZONES)


class RouterSetupWan(BaseModel):
    port: str = Field(min_length=1)
    mode: router_setup.WanMode
    vlan: Optional[int] = Field(None, ge=VLAN_RANGE["min"], le=VLAN_RANGE["max"])
    # A static WAN: all three.
    address: Optional[Annotated[IPv4Interface, AfterValidator(_host)]] = None
    gateway: Optional[IPv4Address] = None
    name_servers: List[Annotated[str, AfterValidator(wan_access.normalized)]] = Field([], max_length=NAME_SERVERS_MAX)
    # A PPPoE WAN: both.
    username: Optional[Credential] = None
    password: Optional[Credential] = None
    # The length of the IPv6 prefix to ask the provider for; without one the setup leaves IPv6 out.
    prefix_length: Optional[int] = Field(None, ge=PREFIX_LENGTH_RANGE["min"], le=PREFIX_LENGTH_RANGE["max"])

    @model_validator(mode="after")
    def _complete(self) -> "RouterSetupWan":
        static = self.address is not None or self.gateway is not None or bool(self.name_servers)
        if self.mode is router_setup.WanMode.STATIC:
            if self.address is None or self.gateway is None or not self.name_servers:
                raise ValueError("a static WAN needs an address, a gateway and a name server")
            if self.gateway not in self.address.network or self.gateway == self.address.ip:
                raise ValueError("the gateway must be another address in the WAN's network")
        elif static:
            raise ValueError("only a static WAN has an address, a gateway and name servers")
        if (self.mode is router_setup.WanMode.PPPOE) != (self.username is not None and self.password is not None):
            raise ValueError("a PPPoE WAN, and no other, needs a username and a password")
        return self


class RouterSetupRequest(BaseModel):
    wan: RouterSetupWan
    lan_port: str = Field(min_length=1)
    lan_address: Annotated[IPv4Interface, AfterValidator(_lan)]
    host_name: Annotated[str, AfterValidator(_matching(HOST_NAME, "not a host name"))]
    time_zone: Annotated[str, AfterValidator(_time_zone)]
    # False: rules on the input and forward filters. True: zones.
    zones: bool = False
    hardware_offload: bool = False

    @property
    def choice(self) -> router_setup.Choice:
        wan = self.wan
        return router_setup.Choice(
            wan=router_setup.Wan(
                port=wan.port, mode=wan.mode, vlan=wan.vlan, address=wan.address,
                gateway=None if wan.gateway is None else str(wan.gateway),
                name_servers=tuple(dict.fromkeys(wan.name_servers)),
                username=wan.username or "", password=wan.password or "", prefix_length=wan.prefix_length,
            ),
            lan_port=self.lan_port, lan_address=self.lan_address, host_name=self.host_name,
            time_zone=self.time_zone, zones=self.zones, hardware_offload=self.hardware_offload,
        )


class RouterSetupSection(BaseModel):
    id: str
    # The commands as text, secrets masked.
    commands: List[str]


class RouterSetupPreview(BaseModel):
    """What a choice would send, or why it is not set: a reason code of ``router_setup`` or ``router_access``."""

    sections: List[RouterSetupSection] = []
    reason: Optional[str] = None
    detail: Optional[str] = None


class RouterSetupResult(BaseModel):
    success: bool
    reason: Optional[str] = None
    detail: Optional[str] = None
    # When the router takes the setup back unless it is confirmed; None without a rollback timer.
    confirm_until: Optional[datetime] = None


# ============================================================================
# The router. These wait for it.
# ============================================================================


def _router_now(service: VyOSService, config: router_access.Config) -> Union[router_setup.Router, router_access.Failure]:
    """The router with this config, and what it says of its interfaces."""
    shown = router_setup.read_interfaces(service)
    if shown is None:
        return router_access.Failure(router_access.UNREACHABLE)
    return router_setup.Router(config, service.get_version(), *shown, wan_access.api_connection(service, config))


def _decided(
    service: VyOSService, config: router_access.Config, choice: router_setup.Choice,
) -> Union[List[router_setup.Section], router_access.Failure]:
    found = _router_now(service, config)
    if isinstance(found, router_access.Failure):
        return found
    sections = router_setup.sections(found, choice)
    if isinstance(sections, router_setup.Refusal):
        return router_access.Failure(sections.reason, sections.detail)
    if choice.hardware_offload:
        available = router_setup.hardware_offload(service, (choice.wan.port, choice.lan_port))
        if not available:
            return router_access.Failure(
                router_access.UNREACHABLE if available is None else router_setup.NO_HARDWARE_OFFLOAD,
            )
    return sections


def _pppoe(version: str) -> PppoeInterfaceMapper:
    return cast(PppoeInterfaceMapper, CommandMapperRegistry.get_mapper("interface_pppoe", version))


def _refuse_long_account(service: VyOSService, wan: RouterSetupWan) -> None:
    """The longest account is the version's to say, so the model cannot: a 422 all the same."""
    limits = _pppoe(service.get_version()).limits()
    for name, value in (("username", wan.username), ("password", wan.password)):
        longest = limits[f"authentication_{name}"]
        if value is not None and len(value) > longest:
            raise HTTPException(status_code=422, detail=f"The PPPoE {name} can be at most {longest} characters")


def _offer(service: VyOSService) -> RouterSetupOffer:
    version = service.get_version()
    config = router_access.read_config(service)
    if isinstance(config, router_access.Failure) or not router_setup.unconfigured(config, version):
        return RouterSetupOffer(offered=False)
    shown = router_setup.read_interfaces(service)
    if shown is None:
        return RouterSetupOffer(offered=False)
    found = router_setup.Router(config, version, *shown)
    if not router_setup.offered(found):
        return RouterSetupOffer(offered=False)
    system = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", version)).parse_config(config)
    return RouterSetupOffer(
        offered=True,
        ports=[
            RouterSetupPort(
                name=port.name, description=port.description, configured=port.configured, addresses=port.addresses,
            )
            for port in router_setup.ports(found)
        ],
        addresses=[
            RouterSetupAddress(interface=name, address=address)
            for name, addresses in found.shown.items() for address in addresses if router_setup.of_the_setup(name)
        ],
        published_on=router_setup.published_on(config, version),
        host_name=system["hostname"],
        time_zone=system["time_zone"],
        time_zones=list(TIME_ZONES),
        name_servers=router_setup.name_server_addresses(system["name_servers"]),
        default_gateway=router_setup.default_gateway(config),
        ranges={
            "vlan": VLAN_RANGE, "lan_prefix": LAN_PREFIX_RANGE, "prefix_length": PREFIX_LENGTH_RANGE,
        },
        limits={**_pppoe(version).limits(), "name_servers": NAME_SERVERS_MAX},
        rollback=supports_commit_confirm(version),
    )


def _preview(service: VyOSService, choice: router_setup.Choice) -> RouterSetupPreview:
    config = router_access.read_config(service)
    decided = config if isinstance(config, router_access.Failure) else _decided(service, config, choice)
    if isinstance(decided, router_access.Failure):
        return RouterSetupPreview(reason=decided.reason, detail=decided.detail)
    train = kinds.train_for(service.get_version())
    return RouterSetupPreview(sections=[
        RouterSetupSection(id=section.id, commands=router_access.command_lines([
            {**operation, "path": masking.masked(operation["path"], train)} for operation in section.operations
        ]))
        for section in decided
    ])


def _apply(service: VyOSService, actor: Actor, choice: router_setup.Choice) -> RouterSetupResult:
    """Commit the choice as one staged change. Its rollback timer is left for the user to confirm."""

    def decide(config: router_access.Config) -> Union[router_access.Operations, router_access.Failure]:
        decided = _decided(service, config, choice)
        if isinstance(decided, router_access.Failure):
            return decided
        return [operation for section in decided for operation in section.operations]

    committed = router_access.commit_change(service, actor, decide, router_setup.FEATURE, rollback=True)
    if isinstance(committed, router_access.Failure):
        return RouterSetupResult(success=False, reason=committed.reason, detail=committed.detail)
    return RouterSetupResult(success=True, confirm_until=committed.confirm_until if committed else None)


def _actor(request: Request) -> Actor:
    user: Any = request.state.user
    return Actor(
        user_id=user.get("id"), name=user.get("name") or user.get("email"), org_id=org_id_from_state(request),
    )


# ============================================================================
# Endpoints
# ============================================================================


@router.get("", response_model=RouterSetupOffer)
async def get_router_setup(request: Request):
    """
    Whether the first-run setup is offered for the active router, and what it can be picked from.

    A router that does not answer is not offered it.
    """
    await require_every_permission(request, router_setup.FEATURES, PermissionLevel.READ)
    try:
        return await run_in_threadpool(_offer, get_session_vyos_service(request))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_router_setup")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/hardware-offload", response_model=RouterSetupHardwareOffload)
async def get_hardware_offload(
    request: Request, port: Annotated[List[Annotated[str, Field(pattern=r"^eth[0-9]+$")]], Query(min_length=1, max_length=2)],
):
    """Whether the network cards of these ports can forward in hardware."""
    await require_every_permission(request, router_setup.FEATURES, PermissionLevel.READ)
    try:
        service = get_session_vyos_service(request)
        available = await run_in_threadpool(router_setup.hardware_offload, service, port)
        return RouterSetupHardwareOffload(available=available is True)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_hardware_offload")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/preview", response_model=RouterSetupPreview)
async def preview_router_setup(request: Request, body: RouterSetupRequest):
    """The commands this choice would send, part by part; nothing is written."""
    await require_every_permission(request, router_setup.FEATURES, PermissionLevel.READ)
    try:
        service = get_session_vyos_service(request)
        _refuse_long_account(service, body.wan)
        return await run_in_threadpool(_preview, service, body.choice)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in preview_router_setup")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("", response_model=RouterSetupResult)
async def apply_router_setup(request: Request, body: RouterSetupRequest):
    """
    Set the router up: commit this choice as one change.

    On a version with commit-confirm the router takes it back unless it is
    confirmed (``POST /vyos/config/commit-confirm/confirm``). While another
    run for the router is in progress nothing is started (``busy``).
    """
    await require_every_permission(request, router_setup.FEATURES, PermissionLevel.WRITE)
    try:
        service = get_session_vyos_service(request)
        _refuse_long_account(service, body.wan)
        with router_access.exclusive(service.config.instance_id) as free:
            if not free:
                return RouterSetupResult(success=False, reason=router_access.BUSY)
            return await run_in_threadpool(_apply, service, _actor(request), body.choice)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in apply_router_setup")
        raise HTTPException(status_code=500, detail="Internal server error")
