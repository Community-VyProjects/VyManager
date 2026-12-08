"""
System Configuration Endpoints

API endpoints for managing VyOS system configuration:
  - GET  /vyos/system/capabilities  — version-aware feature flags
  - GET  /vyos/system/config        — full system config (all subsections)
  - POST /vyos/system/batch         — atomic batch operations
  - GET  /vyos/system/info          — instance/connection info (legacy)
"""

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, field_validator
from typing import Optional, Dict, List, Any, cast
import logging

from routers.config.config import deep_diff
from session_vyos_service import get_live_vyos_service, get_session_vyos_service
from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.system.performance import SystemPerformanceMapper
from vyos_mappers.system.system import SystemMapper
from vyos_builders.system import SystemBatchBuilder
from vyos_builders.system.system_batch_builder import GLOBAL_ITEM
from utils.archive_url import (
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

# A config.boot of a large router is a few MB; anything far above that is not a
# backup the diff should parse.
MAX_ARCHIVE_DIFF_CHARS = 16 * 1024 * 1024


def _diff_backup_against_running(content: str, full_config: Dict[str, Any]) -> tuple:
    """Strict-parse a backup file and diff it against the running config.

    CPU-bound; the handler runs it in the threadpool. Raises ValueError for text
    that is not well formed.
    """
    backup_config = parse_vyos_config(content, strict=True)
    return deep_diff(backup_config, full_config)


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


class LoginUser(BaseModel):
    username: str
    full_name: Optional[str] = None
    has_password: bool = False
    ssh_keys: List[LoginSshKey] = Field(default_factory=list)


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


class SyslogRemoteHost(BaseModel):
    host: str
    facilities: List[SyslogFacility] = Field(default_factory=list)
    port: Optional[int] = None
    protocol: Optional[str] = None
    format_include_timezone: bool = False
    format_octet_counted: bool = False


class SyslogFileEntry(BaseModel):
    filename: str
    facilities: List[SyslogFacility] = Field(default_factory=list)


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
    rule_id: int
    ip_version: str = "ipv4"
    description: Optional[str] = None
    protocol: Optional[str] = None
    source_address: Optional[str] = None
    source_port: Optional[str] = None
    destination_address: Optional[str] = None
    destination_port: Optional[str] = None
    inbound_interface: Optional[str] = None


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
    rule_id: int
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


class FlowAccountingConfig(BaseModel):
    interfaces: List[str] = Field(default_factory=list)
    enable_egress: bool = False
    vrf: Optional[str] = None
    netflow: Optional[NetflowConfig] = None
    # 1.4 only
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
    performance: Optional[str] = None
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


class GeneralSettingsRequest(BaseModel):
    """Atomic update for all general system settings in one VyOS commit."""
    hostname: Optional[str] = None
    clear_hostname: bool = False
    domain_name: Optional[str] = None
    clear_domain_name: bool = False
    time_zone: Optional[str] = None
    clear_time_zone: bool = False
    performance: Optional[str] = None
    clear_performance: bool = False
    name_servers_add: List[str] = Field(default_factory=list)
    name_servers_remove: List[str] = Field(default_factory=list)


class LoginSettingsRequest(BaseModel):
    """Atomic update for login timeout and banners in one VyOS commit."""
    timeout: Optional[int] = None
    clear_timeout: bool = False
    pre_login_banner: Optional[str] = None
    clear_pre_login_banner: bool = False
    post_login_banner: Optional[str] = None
    clear_post_login_banner: bool = False


class WatchdogSettingsRequest(BaseModel):
    """Atomic update for watchdog timeout and reboot-timeout in one VyOS commit."""
    timeout: Optional[int] = None
    clear_timeout: bool = False
    reboot_timeout: Optional[int] = None
    clear_reboot_timeout: bool = False


class ConfigRestoreRequest(BaseModel):
    """Request to restore config from an archive location."""
    archive_location: str = Field(..., description="Archive URL (must be in device config)")
    filename: str = Field(..., description="Backup filename to restore")



# =============================================================================
# Endpoint 0: General settings (single atomic commit)
# =============================================================================


@router.post("/general", response_model=VyOSResponse)
async def update_general_settings(
    http_request: Request,
    body: GeneralSettingsRequest,
) -> VyOSResponse:
    """
    Update all general system settings in a single VyOS commit.

    Combines hostname, domain, timezone, performance, and name-server changes
    into one atomic operation.
    """
    await require_write_permission(http_request, FeatureGroup.SYSTEM)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        builder = SystemBatchBuilder(version=version)

        if body.hostname:
            builder.set_hostname(GLOBAL_ITEM, body.hostname)
        elif body.clear_hostname:
            builder.delete_hostname(GLOBAL_ITEM)

        if body.domain_name:
            builder.set_domain_name(GLOBAL_ITEM, body.domain_name)
        elif body.clear_domain_name:
            builder.delete_domain_name(GLOBAL_ITEM)

        if body.time_zone:
            builder.set_time_zone(GLOBAL_ITEM, body.time_zone)
        elif body.clear_time_zone:
            builder.delete_time_zone(GLOBAL_ITEM)

        # Performance uses its own mapper but ops go into the same builder/commit
        perf_mapper = cast(SystemPerformanceMapper, CommandMapperRegistry.get_mapper("system_performance", version))
        if body.performance:
            builder.add_set(perf_mapper.get_performance_set_path(body.performance))
        elif body.clear_performance:
            builder.add_delete(perf_mapper.get_performance_delete_path())

        for ns in body.name_servers_remove:
            builder.delete_name_server(GLOBAL_ITEM, ns)
        for ns in body.name_servers_add:
            builder.add_name_server(GLOBAL_ITEM, ns)

        if builder.is_empty():
            return VyOSResponse(success=True, data={"message": "No changes to apply"})

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "General settings updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in update_general_settings")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 0b: Login settings (single atomic commit)
# =============================================================================


@router.post("/login-settings", response_model=VyOSResponse)
async def update_login_settings(
    http_request: Request,
    body: LoginSettingsRequest,
) -> VyOSResponse:
    """
    Update login timeout and banners in a single VyOS commit.

    Combines timeout, pre-login banner, and post-login banner changes into
    one atomic operation.
    """
    await require_write_permission(http_request, FeatureGroup.SYSTEM)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        builder = SystemBatchBuilder(version=version)

        if body.timeout is not None:
            builder.set_login_timeout(GLOBAL_ITEM, str(body.timeout))
        elif body.clear_timeout:
            builder.delete_login_timeout(GLOBAL_ITEM)

        if body.pre_login_banner is not None:
            builder.set_pre_login_banner(GLOBAL_ITEM, body.pre_login_banner)
        elif body.clear_pre_login_banner:
            builder.delete_pre_login_banner(GLOBAL_ITEM)

        if body.post_login_banner is not None:
            builder.set_post_login_banner(GLOBAL_ITEM, body.post_login_banner)
        elif body.clear_post_login_banner:
            builder.delete_post_login_banner(GLOBAL_ITEM)

        if builder.is_empty():
            return VyOSResponse(success=True, data={"message": "No changes to apply"})

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "Login settings updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in update_login_settings")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 0c: Watchdog settings (single atomic commit)
# =============================================================================


@router.post("/watchdog-settings", response_model=VyOSResponse)
async def update_watchdog_settings(
    http_request: Request,
    body: WatchdogSettingsRequest,
) -> VyOSResponse:
    """
    Update watchdog timeout and reboot-timeout in a single VyOS commit.

    Combines both timeout fields into one atomic operation.
    """
    await require_write_permission(http_request, FeatureGroup.SYSTEM)
    try:
        service = get_session_vyos_service(http_request)
        version = service.get_version()
        builder = SystemBatchBuilder(version=version)

        if body.timeout is not None:
            builder.set_watchdog_timeout(GLOBAL_ITEM, str(body.timeout))
        elif body.clear_timeout:
            builder.delete_watchdog_timeout(GLOBAL_ITEM)

        if body.reboot_timeout is not None:
            builder.set_watchdog_reboot_timeout(GLOBAL_ITEM, str(body.reboot_timeout))
        elif body.clear_reboot_timeout:
            builder.delete_watchdog_reboot_timeout(GLOBAL_ITEM)

        if builder.is_empty():
            return VyOSResponse(success=True, data={"message": "No changes to apply"})

        response = await run_in_threadpool(service.execute_batch, builder)
        return VyOSResponse(
            success=response.status == 200,
            data={"message": "Watchdog settings updated"} if response.status == 200 else None,
            error=response.error if response.error else None,
        )
    except HTTPException:
        # Includes the 409 execute_batch raises while a commit-confirm is pending.
        raise
    except Exception:
        logger.exception("Unhandled error in update_watchdog_settings")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 0d: List archive files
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
        mapper = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", service.get_version()))
        locations = mapper.parse_config_management(
            full_config.get("system", {}) or {}
        )["archive_locations"]

        if archive_location not in locations:
            raise HTTPException(
                status_code=400,
                detail="Archive location not found in device configuration",
            )

        # Use the value from device config (not user input) to break taint chain
        validated_location = locations[locations.index(archive_location)]
        instance = getattr(request.state, "instance", None)
        if not instance or not instance.get("id"):
            raise HTTPException(status_code=400, detail="No active instance")
        files = await _list_archive_files(
            validated_location,
            open_conn=lambda: independent_org_conn(request),
            instance_id=instance["id"],
        )
        return {"files": files, "archive_location": validated_location}
    except HTTPException:
        raise
    except SshHostKeyRejected as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception:
        logger.exception("Unhandled error in list_archive_files_endpoint")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 0e: Diff current config vs a remote archive backup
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
        mapper = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", service.get_version()))
        locations = mapper.parse_config_management(
            full_config.get("system", {}) or {}
        )["archive_locations"]

        if archive_location not in locations:
            raise HTTPException(
                status_code=400,
                detail="Archive location not found in device configuration",
            )

        validated_location = locations[locations.index(archive_location)]

        try:
            instance = getattr(request.state, "instance", None)
            if not instance or not instance.get("id"):
                raise HTTPException(status_code=400, detail="No active instance")
            content = await fetch_archive_file_content(
                validated_location,
                filename,
                open_conn=lambda: independent_org_conn(request),
                instance_id=instance["id"],
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        if len(content) > MAX_ARCHIVE_DIFF_CHARS:
            raise HTTPException(status_code=413, detail="Backup file is too large to compare")

        try:
            added, removed, modified = await run_in_threadpool(
                _diff_backup_against_running, content, full_config
            )
        except ValueError as exc:
            # Strict parse: a stray brace or an unclosed quote is refused
            # instead of diffing a truncated tree. The message names only the
            # fault, never file content.
            raise HTTPException(status_code=400, detail=f"Backup file is not a valid VyOS config: {exc}")

        return {
            "has_changes": bool(added or removed or modified),
            "added": added,
            "removed": removed,
            "modified": modified,
            "summary": {
                "added": len(added),
                "removed": len(removed),
                "modified": len(modified),
            },
        }
    except HTTPException:
        raise
    except SshHostKeyRejected as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception:
        logger.exception("Unhandled error in get_archive_diff")
        raise HTTPException(status_code=500, detail="Internal server error")


# =============================================================================
# Endpoint 0f: Restore config from archive
# =============================================================================


@router.post("/config/restore", response_model=VyOSResponse)
async def restore_config(http_request: Request, body: ConfigRestoreRequest):
    """
    Restore configuration from a backup file at an archive location.

    Validates:
      - archive_location is in device config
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
        mapper = cast(SystemMapper, CommandMapperRegistry.get_mapper("system", service.get_version()))
        locations = mapper.parse_config_management(
            full_config.get("system", {}) or {}
        )["archive_locations"]

        if body.archive_location not in locations:
            raise HTTPException(
                status_code=400,
                detail="Archive location not found in device configuration",
            )

        # Use the value from device config (not user input) to break taint chain
        validated_location = locations[locations.index(body.archive_location)]

        try:
            load_url = transform_archive_to_load_url(
                validated_location, body.filename
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        response = await run_in_threadpool(service.load_config_file, load_url)
        return VyOSResponse(
            success=response.status == 200,
            data=response.result if isinstance(response.result, dict) else None,
            error=response.error if response.error else None,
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
    - Show the correct performance profile options
    - Show available conntrack modules
    """
    await require_read_permission(request, FeatureGroup.SYSTEM)
    try:
        service = get_session_vyos_service(request)
        version = service.get_version()
        builder = SystemBatchBuilder(version=version)
        caps = builder.get_capabilities()

        # Merge performance capabilities
        perf_mapper = cast(SystemPerformanceMapper, CommandMapperRegistry.get_mapper("system_performance", version))
        perf_options = perf_mapper.get_valid_performance_options()
        caps["performance_options"] = [
            {"value": v, "label": label, "description": desc}
            for v, label, desc in perf_options
        ]

        return caps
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

    Every leaf a batch op writes is returned under a stable key. Leaves that
    sit in a different place per version (the syslog targets, the
    flow-accounting interface list) are read from this device's place; the
    1.4 sFlow export leaves come back in ``flow_accounting.sflow``
    (``features.standalone_sflow`` says which sFlow tree the ops write).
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

        try:
            for operation in body.operations:
                call_item_batch_op(builder, operation.op, body.item_name, operation.value, separator=",")
        except ValueError as e:
            # The builder or the version mapper rejects the op (a node this
            # device lacks, a value outside the lab list). An empty batch
            # stays a 500 below.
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
# Legacy endpoints (kept for backwards compatibility)
# =============================================================================


@router.get("/info", response_model=SystemInfo)
async def get_system_info(request: Request) -> SystemInfo:
    """Get system information about the active VyOS instance."""
    await require_read_permission(request, FeatureGroup.SYSTEM)
    try:
        service = get_live_vyos_service(request)
        instance = request.state.instance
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
