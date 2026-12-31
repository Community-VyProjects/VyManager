"""
System Configuration Endpoints

API endpoints for managing VyOS system configuration:
  - GET  /vyos/system/capabilities          — version flags, value lists, ranges
  - GET  /vyos/system/config                — full system config (all subsections)
  - POST /vyos/system/batch                 — atomic batch operations
  - POST /vyos/system/conntrack/reorder     — renumber conntrack ignore/timeout rules
  - GET  /vyos/system/config/archive-files  — backups at a commit-archive location
  - GET  /vyos/system/config/archive-diff   — running config vs one backup
  - POST /vyos/system/config/restore        — load one backup
  - GET  /vyos/system/info                  — instance/connection info (legacy)

Commit-archive locations are shown masked (``scheme://user:***@host/path``);
the archive routes and the location delete op take the masked or the real
form and resolve it against the device's locations.
"""

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, field_validator
from typing import Optional, Dict, List, Any, Literal, Tuple, cast
import re
import unicodedata
from urllib.parse import quote, unquote
import logging

from routers.config.config import shown_changes
from rule_number_field import rule_order_field
from session_vyos_service import get_live_vyos_service, get_session_vyos_service
from fastapi_permissions import require_instance, require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system.archive_location import mask_archive_location, resolve_archive_location
from vyos_mappers.system.system import RANGES, SystemMapper
from vyos_builders.system import SystemBatchBuilder
from vyos_builders.system.system_batch_builder import GLOBAL_ITEM
from utils.archive_url import (
    ArchiveError,
    ArchiveFileTooLarge,
    list_archive_files as _list_archive_files,
    fetch_archive_file_content,
    transform_archive_to_load_url,
    validate_filename,
)
from utils.ssh import SshHostKeyRejected
from org_scope import independent_org_conn
from utils.vyos_config_parser import parse_vyos_config
from batch_dispatch import call_item_batch_op

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/system", tags=["system"])

ConntrackOrderField = rule_order_field("conntrack rule number", RANGES["conntrack_rule"])

# A config.boot of a large router is a few MB; anything far above that is not a
# backup the diff should parse. The archive fetch stops reading at this size.
MAX_ARCHIVE_DIFF_BYTES = 16 * 1024 * 1024
# No VyOS config nests anywhere near this deep; a deeper backup is refused
# before the diff and the response encoder walk it recursively.
MAX_ARCHIVE_DIFF_DEPTH = 64
# The diff hides secrets by looking up the whole path of every node and of
# every value, each part of it and each character. A backup is not our own
# data, so that work is bounded before it starts. A node or a value costs
# about as much as four parts however short its path is, and is counted so. A
# config with fifty thousand leaves has less than a million parts by this
# count and a few million characters in its paths and values.
MAX_ARCHIVE_DIFF_PATH_PARTS = 2_000_000
_ENTRY_PARTS = 4
MAX_ARCHIVE_DIFF_PATH_CHARS = 24_000_000
# Text is normalized a slice at a time while its length is counted, so that no
# single call runs long and the counting can stop.
_READ_SLICE_CHARS = 4096
# What a router answers when it cannot load a backup may quote the URL it was
# told to load, with the login in it. A proxy's error page is answered the
# same way, so the text does not say the load failed.
RESTORE_ERROR_WITHHELD = (
    "The restore was answered with an error. It is not shown, because it may hold the archive login."
)


def _read_length(text: str, most: int) -> int:
    """The length of ``text`` as the masking reads it, NFKC-normalized; counted until it passes ``most``.

    One character can stand for eighteen, so the written length says little.
    """
    if text.isascii():
        return len(text)
    length = 0
    for start in range(0, len(text), _READ_SLICE_CHARS):
        length += len(unicodedata.normalize("NFKC", text[start:start + _READ_SLICE_CHARS]))
        if length > most:
            break
    return length


def _tree_size(tree: Any) -> Tuple[int, int, int]:
    """(deepest nesting, path parts, path characters) of a config tree.

    The parts and the characters are those of the full path of every node and
    of every value, added up: a name is counted once for each node and value
    under it, a value of a multi leaf like any other. Each node and value adds
    ``_ENTRY_PARTS`` for itself. The characters are counted as the masking
    reads them. The counting stops where the parts or the characters pass their
    limit: what it returns is then over that limit, not the size. Iterative, so
    any depth is safe; only blocks and lists that hold something wait on the
    stack, values and valueless nodes are counted where they are met.
    """
    deepest = parts = chars = 0
    # A block or a list with the number of parts and of characters of the path to it.
    stack = [(tree, 0, 0)]

    def within() -> bool:
        return parts <= MAX_ARCHIVE_DIFF_PATH_PARTS and chars <= MAX_ARCHIVE_DIFF_PATH_CHARS

    while stack and within():
        node, depth, length = stack.pop()
        if isinstance(node, dict):
            deepest = max(deepest, depth + 1)
            children = ((child, depth + 1, length, name) for name, child in node.items())
        else:
            children = ((item, depth, length, None) for item in node)
        for child, below, here, name in children:
            if name is not None:
                here += _read_length(str(name), MAX_ARCHIVE_DIFF_PATH_CHARS - chars)
                parts += below + _ENTRY_PARTS
                chars += here
            elif isinstance(child, dict):
                # The parser gives a node that is there twice as a list of its blocks.
                parts += below + _ENTRY_PARTS
                chars += here
            if isinstance(child, (dict, list)):
                if child:
                    stack.append((child, below, here))
                elif isinstance(child, dict):
                    deepest = max(deepest, below + 1)
            else:
                parts += below + 1 + _ENTRY_PARTS
                chars += here + _read_length(str(child), MAX_ARCHIVE_DIFF_PATH_CHARS - chars)
            if not within():
                break
    return deepest, parts, chars


# What a login is written in when every reader of a URL ends it at the same
# place: RFC 3986's userinfo. Anything else ("/", a backslash, "?", "#", "@",
# a space, a character that is not ASCII) is cut or respelled by one of them.
_PLAIN_LOGIN = re.compile(r"[A-Za-z0-9\-._~!$&'()*+,;=%]*(:[A-Za-z0-9\-._~!$&'()*+,;=%:]*)?", re.ASCII)


def _load_error(error: str, location: str) -> str:
    """A router's error of a failed load from ``location`` as clients are shown it.

    VyOS 1.4 quotes the URL it could not load, and an HTTP error quotes the
    URL that was asked for in the end: after a redirect, with the path
    normalized and percent-encoded its own way, and cut where the reply was.
    No rewriting finds every form. So for a location with a login, an error
    naming any URL, or holding the login's secret in any spelling, is
    withheld. The secret is the password, or the user name when the login is
    a token alone (``mask_archive_location``).

    The login is what the masking hides: everything up to the last ``@``.
    The router's readers of a URL end it elsewhere when it holds more than a
    plain login does, and parts of the secret are then the host, the port
    and the path they ask for. Every error of such a location is withheld.
    """
    rest = location.partition("://")[2]
    if "@" not in rest:
        return error
    login = rest.rpartition("@")[0]
    if not _PLAIN_LOGIN.fullmatch(login):
        return RESTORE_ERROR_WITHHELD
    username, colon, password = login.partition(":")
    secret = password if colon else username
    spellings = {secret, unquote(secret), quote(secret), quote(secret, safe="")} if secret else set()
    if "://" in error or any(spelling in text for spelling in spellings for text in (error, unquote(error))):
        return RESTORE_ERROR_WITHHELD
    return error


def _diff_backup_against_running(content: str, full_config: Dict[str, Any], version: str) -> JSONResponse:
    """Strict-parse a backup file and diff it against the running config, the secrets hidden.

    CPU-bound; the handler runs it in the threadpool. It returns the response
    already written, because FastAPI would encode a dict on the event loop and
    the diff of a large backup is a large one. Raises ValueError for text
    that is not well formed, and for a tree no VyOS config has: blocks nested
    deeper than ``MAX_ARCHIVE_DIFF_DEPTH``, more nodes or more text in their
    paths than the diff is given time for.
    """
    try:
        backup_config = parse_vyos_config(content, strict=True)
    except RecursionError:
        raise ValueError("blocks are nested too deeply") from None
    deepest, parts, chars = _tree_size(backup_config)
    if deepest > MAX_ARCHIVE_DIFF_DEPTH:
        raise ValueError("blocks are nested too deeply")
    if parts > MAX_ARCHIVE_DIFF_PATH_PARTS:
        raise ValueError("it has too many nodes")
    if chars > MAX_ARCHIVE_DIFF_PATH_CHARS:
        raise ValueError("its names and values are too long")
    return JSONResponse(shown_changes(backup_config, full_config, version))


def _resolve_location(service: Any, full_config: Dict[str, Any], given: str) -> str:
    """The device's real archive location ``given`` names (masked or real); HTTP 400 otherwise."""
    mapper = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", service.get_version()))
    try:
        return resolve_archive_location(given, mapper.archive_locations(full_config.get("system", {}) or {}))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# =============================================================================
# Pydantic models — Response
# =============================================================================


class SystemInfo(BaseModel):
    """System information response model."""
    instance_id: str
    instance_name: str
    site_name: str
    vyos_version: str
    connection_host: str
    connected: bool


class LoginSshKey(BaseModel):
    key_name: str
    key_type: Optional[str] = None
    options: Optional[str] = None


class LoginOtp(BaseModel):
    key: Optional[str] = None  # "***" when stored; never the secret
    rate_limit: Optional[int] = None
    rate_time: Optional[int] = None
    window_size: Optional[int] = None


class LoginUser(BaseModel):
    username: str
    full_name: Optional[str] = None
    has_password: bool = False
    ssh_keys: List[LoginSshKey] = Field(default_factory=list)
    disabled: bool = False
    home_directory: Optional[str] = None
    otp: Optional[LoginOtp] = None
    principals: List[str] = Field(default_factory=list)  # 1.5 only
    operator_groups: List[str] = Field(default_factory=list)  # 1.5 only


class LoginBanners(BaseModel):
    pre_login: Optional[str] = None
    post_login: Optional[str] = None


class OperatorGroup(BaseModel):
    name: str
    allow: List[str] = Field(default_factory=list)


class LoginConfig(BaseModel):
    users: List[LoginUser] = Field(default_factory=list)
    timeout: Optional[int] = None
    banners: LoginBanners = Field(default_factory=LoginBanners)
    operator_groups: List[OperatorGroup] = Field(default_factory=list)


class SyslogFacility(BaseModel):
    facility: str
    level: str


class SyslogRemoteTls(BaseModel):
    """1.5 only. Present whenever the ``tls`` node is, a bare one included."""
    auth_mode: Optional[str] = None
    ca_certificate: Optional[str] = None
    certificate: Optional[str] = None
    permitted_peers: List[str] = Field(default_factory=list)


class SyslogRemoteHost(BaseModel):
    host: str
    facilities: List[SyslogFacility] = Field(default_factory=list)
    port: Optional[int] = None
    protocol: Optional[str] = None
    source_address: Optional[str] = None
    # 1.5 only
    vrf: Optional[str] = None
    tls: Optional[SyslogRemoteTls] = None
    format_include_timezone: bool = False
    format_octet_counted: bool = False


class SyslogFileEntry(BaseModel):
    filename: str
    facilities: List[SyslogFacility] = Field(default_factory=list)
    archive_file: Optional[int] = None
    archive_size: Optional[int] = None


class SyslogUserEntry(BaseModel):
    username: str
    facilities: List[SyslogFacility] = Field(default_factory=list)


class SyslogConfig(BaseModel):
    """Normalised syslog config — local/global mapped to 'local_facilities'."""
    local_facilities: List[SyslogFacility] = Field(default_factory=list)
    preserve_fqdn: bool = False
    remote_hosts: List[SyslogRemoteHost] = Field(default_factory=list)
    console_facilities: List[SyslogFacility] = Field(default_factory=list)
    # 1.4 only
    files: List[SyslogFileEntry] = Field(default_factory=list)
    users: List[SyslogUserEntry] = Field(default_factory=list)
    vrf: Optional[str] = None


class ConntrackConfig(BaseModel):
    modules: List[str] = Field(default_factory=list)
    table_size: Optional[int] = None
    hash_size: Optional[int] = None
    expect_table_size: Optional[int] = None
    tcp_loose: Optional[str] = None
    tcp_half_open_connections: Optional[int] = None
    tcp_max_retrans: Optional[int] = None
    flow_accounting: bool = False


class ConfigManagement(BaseModel):
    commit_revisions: Optional[int] = None
    archive_locations: List[str] = Field(default_factory=list)


class StaticHostEntry(BaseModel):
    hostname: str
    inet: List[str] = Field(default_factory=list)
    aliases: List[str] = Field(default_factory=list)


class ConsoleDevice(BaseModel):
    device: str
    speed: Optional[str] = None


class SysctlParameter(BaseModel):
    parameter: str
    value: str


class WatchdogConfig(BaseModel):
    timeout: Optional[int] = None
    reboot_timeout: Optional[int] = None
    shutdown_timeout: Optional[int] = None
    module: Optional[str] = None


class SyslogMarker(BaseModel):
    interval: Optional[int] = None
    disabled: bool = False


class RadiusServer(BaseModel):
    """The required ``key`` is a secret and is never returned."""
    server: str
    port: Optional[int] = None
    priority: Optional[int] = None
    timeout: Optional[int] = None
    disable: bool = False


class RadiusConfig(BaseModel):
    servers: List[RadiusServer] = Field(default_factory=list)
    security_mode: Optional[str] = None
    source_addresses: List[str] = Field(default_factory=list)
    vrf: Optional[str] = None


class TacacsServer(BaseModel):
    """The required ``key`` is a secret and is never returned."""
    server: str
    port: Optional[int] = None
    disable: bool = False


class TacacsConfig(BaseModel):
    servers: List[TacacsServer] = Field(default_factory=list)
    security_mode: Optional[str] = None
    source_address: Optional[str] = None
    timeout: Optional[int] = None
    vrf: Optional[str] = None


class ConntrackLogEntry(BaseModel):
    event: str
    protocol: str


class ConntrackLog(BaseModel):
    entries: List[ConntrackLogEntry] = Field(default_factory=list)
    level: Optional[str] = None
    queue_size: Optional[int] = None
    timestamp: bool = False


class ConntrackIgnoreRule(BaseModel):
    rule_id: str
    ip_version: str = "ipv4"
    description: Optional[str] = None
    protocol: Optional[str] = None
    source_address: Optional[str] = None
    source_port: Optional[str] = None
    destination_address: Optional[str] = None
    destination_port: Optional[str] = None
    inbound_interface: Optional[str] = None
    # Group name (a leading ``!`` inverts) by CLI leaf: ``address-group``, ``port-group``, ...
    source_groups: Dict[str, str] = Field(default_factory=dict)
    destination_groups: Dict[str, str] = Field(default_factory=dict)
    # ``syn``, or ``not syn`` for a flag matched as not set.
    tcp_flags: List[str] = Field(default_factory=list)


class ConntrackTcpTimeouts(BaseModel):
    close: Optional[int] = None
    close_wait: Optional[int] = None
    established: Optional[int] = None
    fin_wait: Optional[int] = None
    last_ack: Optional[int] = None
    syn_recv: Optional[int] = None
    syn_sent: Optional[int] = None
    time_wait: Optional[int] = None


class ConntrackUdpTimeouts(BaseModel):
    other: Optional[int] = None
    stream: Optional[int] = None


class ConntrackGlobalTimeouts(BaseModel):
    icmp: Optional[int] = None
    other: Optional[int] = None
    tcp: ConntrackTcpTimeouts = Field(default_factory=ConntrackTcpTimeouts)
    udp: ConntrackUdpTimeouts = Field(default_factory=ConntrackUdpTimeouts)


class ConntrackRuleUdpTimeouts(BaseModel):
    replied: Optional[int] = None
    unreplied: Optional[int] = None


class ConntrackTimeoutCustomRule(BaseModel):
    rule_id: str
    ip_version: str = "ipv4"
    description: Optional[str] = None
    source_address: Optional[str] = None
    source_port: Optional[str] = None
    destination_address: Optional[str] = None
    destination_port: Optional[str] = None
    inbound_interface: Optional[str] = None
    tcp: Optional[ConntrackTcpTimeouts] = None
    udp: Optional[ConntrackRuleUdpTimeouts] = None


class IpSettings(BaseModel):
    arp_ndp_table_size: Optional[int] = None
    disable_forwarding: bool = False
    import_tables: List[str] = Field(default_factory=list)
    multipath_ignore_unreachable: bool = False
    multipath_layer4_hashing: bool = False
    nht_no_resolve_via_default: bool = False
    tcp_mss_base: Optional[int] = None
    tcp_mss_floor: Optional[int] = None
    tcp_mss_probing: Optional[str] = None


class Ipv6Settings(BaseModel):
    disable_forwarding: bool = False
    multipath_layer4_hashing: bool = False
    nht_no_resolve_via_default: bool = False
    strict_dad: bool = False
    neighbor_table_size: Optional[int] = None


class LcdConfig(BaseModel):
    device: Optional[str] = None
    model: Optional[str] = None


class LogrotateConfig(BaseModel):
    max_size: Optional[int] = None
    rotate_count: Optional[int] = None


class LogsConfig(BaseModel):
    atop: Optional[LogrotateConfig] = None
    messages: Optional[LogrotateConfig] = None


class KernelCpuOptions(BaseModel):
    disable_nmi_watchdog: bool = False
    isolate_cpus: Optional[str] = None
    nohz_full: Optional[str] = None
    rcu_no_cbs: Optional[str] = None


class HugepageSize(BaseModel):
    size: str
    count: Optional[int] = None


class KernelMemoryOptions(BaseModel):
    default_hugepage_size: Optional[str] = None
    disable_numa_balancing: bool = False
    hugepage_sizes: List[HugepageSize] = Field(default_factory=list)


class KernelOptions(BaseModel):
    quiet: bool = False
    disable_mitigations: bool = False
    disable_power_saving: bool = False
    debug_wireguard: bool = False
    amd_pstate_driver: Optional[str] = None
    disable_hpet: bool = False
    disable_mce: bool = False
    disable_softlockup: bool = False
    cpu: Optional[KernelCpuOptions] = None
    memory: Optional[KernelMemoryOptions] = None


class ResourceLimits(BaseModel):
    """Each leaf takes a number or ``auto``."""
    max_map_count: Optional[str] = None
    shmmax: Optional[str] = None


class HttpClientOptions(BaseModel):
    source_address: Optional[str] = None
    source_interface: Optional[str] = None


class SshClientOptions(BaseModel):
    source_address: Optional[str] = None
    source_interface: Optional[str] = None


class SystemOptions(BaseModel):
    keyboard_layout: Optional[str] = None
    time_format: Optional[str] = None
    ctrl_alt_delete: Optional[str] = None
    startup_beep: bool = False
    disable_usb_autosuspend: bool = False
    reboot_on_panic: bool = False
    root_partition_auto_resize: bool = False
    reboot_on_upgrade_failure: Optional[int] = None
    resource_limits: Optional[ResourceLimits] = None
    kernel: Optional[KernelOptions] = None
    http_client: Optional[HttpClientOptions] = None
    ssh_client: Optional[SshClientOptions] = None


class ProxyConfig(BaseModel):
    url: Optional[str] = None
    port: Optional[int] = None
    username: Optional[str] = None
    password: Optional[str] = None  # "***" when stored; never the secret


class NetflowServer(BaseModel):
    server: str
    port: Optional[int] = None
    # 1.5 only
    source_address: Optional[str] = None
    source_interface: Optional[str] = None


class NetflowTimeouts(BaseModel):
    expiry_interval: Optional[int] = None
    flow_generic: Optional[int] = None
    icmp: Optional[int] = None
    max_active_life: Optional[int] = None
    tcp_fin: Optional[int] = None
    tcp_generic: Optional[int] = None
    tcp_rst: Optional[int] = None
    udp: Optional[int] = None


class NetflowConfig(BaseModel):
    engine_id: Optional[str] = None
    max_flows: Optional[int] = None
    sampling_rate: Optional[int] = None
    version: Optional[str] = None
    servers: List[NetflowServer] = Field(default_factory=list)
    # 1.4 only
    source_address: Optional[str] = None
    timeouts: Optional[NetflowTimeouts] = None
    # 1.5 only
    active_timeout: Optional[int] = None
    inactive_timeout: Optional[int] = None


class SflowServer(BaseModel):
    server: str
    port: Optional[int] = None


class FlowAccountingSflow(BaseModel):
    """``flow-accounting sflow`` (1.4): the export leaves the 1.4 sFlow ops write."""
    agent_address: Optional[str] = None
    sampling_rate: Optional[int] = None
    source_address: Optional[str] = None
    servers: List[SflowServer] = Field(default_factory=list)


class SflowConfig(BaseModel):
    """``system sflow`` (both labs)."""
    agent_address: Optional[str] = None
    agent_interface: Optional[str] = None
    drop_monitor_limit: Optional[int] = None
    interfaces: List[str] = Field(default_factory=list)
    polling: Optional[int] = None
    sampling_rate: Optional[int] = None
    servers: List[SflowServer] = Field(default_factory=list)
    vrf: Optional[str] = None
    # 1.5 only
    enable_egress: bool = False
    vpp: bool = False


class FlowAccountingConfig(BaseModel):
    interfaces: List[str] = Field(default_factory=list)
    enable_egress: bool = False
    vrf: Optional[str] = None
    netflow: Optional[NetflowConfig] = None
    # 1.4 only
    buffer_size: Optional[int] = None
    disable_imt: bool = False
    packet_length: Optional[int] = None
    syslog_facility: Optional[str] = None
    sflow: Optional[FlowAccountingSflow] = None


class TaskSchedulerTask(BaseModel):
    name: str
    crontab_spec: Optional[str] = None
    interval: Optional[str] = None
    executable_path: Optional[str] = None
    executable_arguments: Optional[str] = None


class UpdateCheckConfig(BaseModel):
    url: Optional[str] = None
    auto_check: bool = False


class FrrConfig(BaseModel):
    # 1.5 only
    profile: Optional[str] = None
    bmp: bool = False
    descriptors: Optional[int] = None
    irdp: bool = False
    snmp: List[str] = Field(default_factory=list)


class AccelerationConfig(BaseModel):
    qat: bool = False


class SystemConfig(BaseModel):
    """Full system configuration across all subsections."""
    hostname: Optional[str] = None
    domain_name: Optional[str] = None
    domain_search: List[str] = Field(default_factory=list)
    name_servers: List[str] = Field(default_factory=list)
    time_zone: Optional[str] = None
    performance: List[str] = Field(default_factory=list)
    # Login
    login: LoginConfig = Field(default_factory=LoginConfig)
    max_login_session: Optional[int] = None
    login_radius: Optional[RadiusConfig] = None
    login_tacacs: Optional[TacacsConfig] = None
    # Syslog
    syslog: SyslogConfig = Field(default_factory=SyslogConfig)
    syslog_marker: Optional[SyslogMarker] = None
    # Conntrack
    conntrack: ConntrackConfig = Field(default_factory=ConntrackConfig)
    conntrack_log: Optional[ConntrackLog] = None
    conntrack_ignore: List[ConntrackIgnoreRule] = Field(default_factory=list)
    conntrack_global_timeouts: Optional[ConntrackGlobalTimeouts] = None
    conntrack_timeout_custom: List[ConntrackTimeoutCustomRule] = Field(default_factory=list)
    # Network IP settings
    ip: Optional[IpSettings] = None
    ipv6: Optional[Ipv6Settings] = None
    # Config management
    config_management: ConfigManagement = Field(default_factory=ConfigManagement)
    static_host_mapping: List[StaticHostEntry] = Field(default_factory=list)
    console_devices: List[ConsoleDevice] = Field(default_factory=list)
    console_powersave: bool = False
    sysctl_parameters: List[SysctlParameter] = Field(default_factory=list)
    # Watchdog (1.5 only)
    watchdog: Optional[WatchdogConfig] = None
    # Wireless (1.5 only)
    wireless_country_code: Optional[str] = None
    # FRR
    frr: Optional[FrrConfig] = None
    # LCD
    lcd: Optional[LcdConfig] = None
    # Logs / logrotate
    logs: Optional[LogsConfig] = None
    # System options (kernel, resource-limits, http/ssh-client)
    options: Optional[SystemOptions] = None
    # Proxy
    proxy: Optional[ProxyConfig] = None
    # Flow accounting
    flow_accounting: Optional[FlowAccountingConfig] = None
    # sFlow (system sflow, both versions)
    sflow: Optional[SflowConfig] = None
    # Task scheduler
    task_scheduler: List[TaskSchedulerTask] = Field(default_factory=list)
    # Update check
    update_check: Optional[UpdateCheckConfig] = None
    # Acceleration (QAT)
    acceleration: Optional[AccelerationConfig] = None


# =============================================================================
# Pydantic models — Batch request
# =============================================================================


class SystemBatchOperation(BaseModel):
    op: str = Field(..., description="Builder method name")
    value: Optional[str] = Field(
        None,
        description="The op's parameters after the first, comma-separated: 'arg1,arg2'.",
    )


class SystemBatchRequest(BaseModel):
    item_name: str = Field(
        ...,
        description=f"The first parameter of every op: an entry name, or '{GLOBAL_ITEM}' for a global op",
    )
    operations: List[SystemBatchOperation]

    @field_validator("item_name")
    @classmethod
    def _item_name_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("item_name must not be blank")
        return value


class VyOSResponse(BaseModel):
    success: bool
    data: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class ConfigRestoreRequest(BaseModel):
    """Request to restore config from an archive location."""
    archive_location: str = Field(..., description="Archive URL as GET /config shows it (masked) or the real one")
    filename: str = Field(..., description="Backup filename to restore")


class ConntrackReorderRequest(BaseModel):
    """New order of one conntrack rule table: every configured rule number, once."""
    table: Literal["ignore", "timeout"]
    family: Literal["ipv4", "ipv6"]
    order: ConntrackOrderField = Field(..., description="The configured rule numbers in the new order")



# =============================================================================
# Endpoint 0a: List archive files
# =============================================================================


@router.get("/config/archive-files")
async def list_archive_files_endpoint(request: Request, archive_location: str):
    """
    List available backup files at a configured archive location.

    The archive_location must be present in the device's commit-archive config.
    """
    await require_read_permission(request, FeatureGroup.SYSTEM)
    try:
        service = get_live_vyos_service(request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=False)
        # The device's own value (not user input) breaks the taint chain.
        validated_location = _resolve_location(service, full_config, archive_location)
        files = await _list_archive_files(
            validated_location,
            open_conn=lambda: independent_org_conn(request),
            instance_id=require_instance(request)["id"],
        )
        return {"files": files, "archive_location": mask_archive_location(validated_location)}
    except HTTPException:
        raise
    except ArchiveError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except SshHostKeyRejected as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception:
        logger.exception("Unhandled error in list_archive_files_endpoint")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 0b: Diff current config vs a remote archive backup
# =============================================================================


@router.get("/config/archive-diff")
async def get_archive_diff(request: Request, archive_location: str, filename: str):
    """
    Compare current running config with a remote archive backup file.

    Returns the same ConfigDiffResponse shape as /vyos/config/diff so the
    frontend can reuse the same diff-rendering component.
    """
    # The archive locations and the archive server are SYSTEM data, like the
    # sibling list and restore routes; the diff itself carries the whole
    # config, which /vyos/config/diff gates behind CONFIGURATION read.
    await require_read_permission(request, FeatureGroup.SYSTEM)
    await require_read_permission(request, FeatureGroup.CONFIGURATION)
    try:
        if not validate_filename(filename):
            raise HTTPException(status_code=400, detail="Invalid filename format")

        service = get_live_vyos_service(request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=False)
        validated_location = _resolve_location(service, full_config, archive_location)

        try:
            content = await fetch_archive_file_content(
                validated_location,
                filename,
                max_bytes=MAX_ARCHIVE_DIFF_BYTES,
                open_conn=lambda: independent_org_conn(request),
                instance_id=require_instance(request)["id"],
            )
        except ArchiveFileTooLarge:
            raise HTTPException(status_code=413, detail="Backup file is too large to compare")
        except ArchiveError as exc:
            # Its text is fixed; any other error may quote the location and its password.
            raise HTTPException(status_code=400, detail=str(exc))

        try:
            return await run_in_threadpool(
                _diff_backup_against_running, content, full_config, service.get_version()
            )
        except ValueError as exc:
            # Strict parse: a stray brace or an unclosed quote is refused
            # instead of diffing a truncated tree. The message names only the
            # fault, never file content.
            raise HTTPException(status_code=400, detail=f"Backup file is not a valid VyOS config: {exc}")
    except HTTPException:
        raise
    except SshHostKeyRejected as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception:
        logger.exception("Unhandled error in get_archive_diff")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 0c: Restore config from archive
# =============================================================================


@router.post("/config/restore", response_model=VyOSResponse)
async def restore_config(http_request: Request, body: ConfigRestoreRequest):
    """
    Restore configuration from a backup file at an archive location.

    Validates:
      - archive_location (masked or real) names exactly one device location
      - filename matches allowed pattern (prevents path traversal)

    Uses VyOS config_file_load API with protocol-specific URL transformation.
    """
    # SYSTEM write for the archive; CONFIGURATION write because the load
    # commits a whole config, like the save and discard routes.
    await require_write_permission(http_request, FeatureGroup.SYSTEM)
    await require_write_permission(http_request, FeatureGroup.CONFIGURATION)
    try:
        if not validate_filename(body.filename):
            raise HTTPException(
                status_code=400,
                detail="Invalid filename format",
            )

        service = get_live_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh=False)
        # The device's own value (not user input) breaks the taint chain.
        validated_location = _resolve_location(service, full_config, body.archive_location)

        try:
            load_url = transform_archive_to_load_url(
                validated_location, body.filename
            )
        except ArchiveError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.load_config_file, load_url)
        return VyOSResponse(
            success=response.status == 200,
            data=response.result if isinstance(response.result, dict) else None,
            error=_load_error(response.error, validated_location) if response.error else None,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in restore_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 1: Capabilities
# =============================================================================


@router.get("/capabilities")
async def get_system_capabilities(request: Request) -> Dict[str, Any]:
    """
    Return version-aware feature flags for the system section.

    The frontend uses this to:
    - Know which syslog model is active (local vs global, remote vs host)
    - Know which version-only nodes this device has (``versioned_nodes``)
    - Fill every fixed-value dropdown from the lab lists (``values``)
    - Show the performance profiles and a single or multi picker
    - Show available conntrack modules
    """
    await require_read_permission(request, FeatureGroup.SYSTEM)
    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        return SystemBatchBuilder(version=version).get_capabilities()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_system_capabilities")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 2: Config
# =============================================================================


@router.get("/config", response_model=SystemConfig)
async def get_system_config(request: Request, refresh: bool = False) -> SystemConfig:
    """
    Return full system configuration across all subsections.

    Every leaf a batch op writes is returned under a stable key (secrets
    excepted; archive locations masked). Leaves that sit in a different place
    per version (the syslog targets, the flow-accounting interface list) are
    read from this device's place; ``sflow`` is ``system sflow`` and
    ``flow_accounting.sflow`` the 1.4-only ``flow-accounting sflow``.
    """
    await require_read_permission(request, FeatureGroup.SYSTEM)
    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        full_config = await run_in_threadpool(service.get_full_config, refresh=refresh)
        mapper = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", version))
        return SystemConfig(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_system_config")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 3: Batch operations
# =============================================================================


@router.post("/batch", response_model=VyOSResponse)
async def system_batch_configure(
    http_request: Request,
    body: SystemBatchRequest,
) -> VyOSResponse:
    """
    Execute a batch of system configuration operations atomically.

    Every op's first parameter is ``item_name`` (``SystemBatchBuilder``
    documents which ops take an entry name and which take the global
    placeholder); the op's ``value`` fills the rest, comma-separated, and
    the last part keeps its commas.

    Example — set the host name and add a name server in one commit::

        POST /vyos/system/batch
        {
            "item_name": "_",
            "operations": [
                {"op": "set_hostname", "value": "edge1"},
                {"op": "add_name_server", "value": "192.0.2.53"}
            ]
        }

    Example — add syslog remote host facility::

        POST /vyos/system/batch
        {
            "item_name": "192.168.1.100",
            "operations": [{"op": "set_syslog_remote_facility", "value": "all,info"}]
        }
    """
    await require_write_permission(http_request, FeatureGroup.SYSTEM)

    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        builder = SystemBatchBuilder(version=version)
        operations = [(operation.op, operation.value) for operation in body.operations]

        # A location delete names the location as the screen shows it (masked):
        # map it onto the device's real value. Only then is the config read.
        if any(op == "delete_commit_archive_location" and value for op, value in operations):
            full_config = await run_in_threadpool(service.get_full_config, refresh=True)
            operations = [
                (op, _resolve_location(service, full_config, value))
                if op == "delete_commit_archive_location" and value
                else (op, value)
                for op, value in operations
            ]

        try:
            for op, value in operations:
                call_item_batch_op(builder, op, body.item_name, value, separator=",")
        except ValueError as e:
            # The builder or the version mapper rejects the op (a node this
            # device lacks, a value outside the lab list, a value that is not an
            # address or interface name). An empty batch stays a 500 below.
            raise HTTPException(status_code=400, detail=str(e))

        response = await run_in_threadpool(service.execute_batch, builder)

        return VyOSResponse(
            success=response.status == 200,
            data={"message": "System configuration updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in system_batch_configure")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 4: Conntrack rule reorder
# =============================================================================


@router.post("/conntrack/reorder", response_model=VyOSResponse)
async def reorder_conntrack_rules(http_request: Request, body: ConntrackReorderRequest) -> VyOSResponse:
    """
    Renumber one conntrack rule table so its rules run in ``order``.

    ``order`` lists every configured rule number of the table and family in
    the new order (400 otherwise; 422 for a number listed twice or out of
    range). The configured numbers, sorted, are handed out in that order;
    each rule whose number changes is deleted and re-created from the
    device's raw subtree in one commit, so children the screen does not show
    survive. An unchanged order commits nothing.
    """
    await require_write_permission(http_request, FeatureGroup.SYSTEM)
    try:
        service = get_session_vyos_service(http_request)
        builder = SystemBatchBuilder(version=service.get_version())
        full_config = await run_in_threadpool(service.get_full_config, refresh=True)
        rules = builder.mapper.conntrack_rules(full_config, body.table, body.family)
        try:
            changed = builder.reorder_conntrack_rules(body.table, body.family, rules, body.order)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        if not changed:
            return VyOSResponse(success=True, data={"message": "Rule order unchanged"})

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "Conntrack rules reordered"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in reorder_conntrack_rules")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Legacy endpoints (kept for backwards compatibility)
# =============================================================================


@router.get("/info", response_model=SystemInfo)
async def get_system_info(request: Request) -> SystemInfo:
    """Get system information about the active VyOS instance."""
    await require_read_permission(request, FeatureGroup.SYSTEM)
    try:
        service = get_live_vyos_service(request)
        instance = require_instance(request)
        version = service.get_version()
        hostname = service.config.hostname

        try:
            await run_in_threadpool(service.get_full_config)
            connected = True
        except Exception:
            connected = False

        site = getattr(request.state, "site", None)

        return SystemInfo(
            instance_id=instance["id"],
            instance_name=instance["name"],
            site_name=site["name"] if site and site.get("name") else "Unknown",
            vyos_version=version,
            connection_host=hostname,
            connected=connected,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_system_info")
        raise HTTPException(status_code=500, detail="Internal server error")
