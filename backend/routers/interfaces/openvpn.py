"""
OpenVPN Interface Configuration Endpoints

All OpenVPN interface endpoints for VyOS configuration.
OpenVPN provides secure tunneling with site-to-site, client, and server modes.
"""

import base64
import logging
import re
from typing import Dict, List, Optional, Any, cast

from cryptography import x509
from cryptography.x509.oid import NameOID
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, ConfigDict
from starlette.concurrency import run_in_threadpool

from fastapi_permissions import require_read_permission, require_write_permission
from rbac_permissions import FeatureGroup
from session_vyos_service import get_session_vyos_service
from vyos_builders.interfaces.openvpn import OpenvpnInterfaceBuilderMixin
from vyos_mappers import CommandMapperRegistry
from vyos_mappers.interfaces.openvpn import OPENVPN_NAME_PATTERN, OpenvpnInterfaceMapper
from routers.interfaces.interface_batch import (
    BatchRequest,
    VyOSResponse,
    run_interface_batch,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/vyos/openvpn", tags=["openvpn-interface"])

# What a client profile's `remote` line takes as the host: a hostname, an IPv4
# or an IPv6 address as one token (no whitespace, no control characters, not
# starting like an option).
REMOTE_HOST_PATTERN = r"[0-9A-Za-z:][0-9A-Za-z._:-]{0,252}"


# ============================================================================
# Request / Response Models
# ============================================================================


class OpenvpnAuthentication(BaseModel):
    username: Optional[str] = None
    # Masked as `***` when a password is stored; never the stored value.
    password: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnLocalAddress(BaseModel):
    address: str
    subnet_mask: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnReplaceDefaultRoute(BaseModel):
    local: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnKeepAlive(BaseModel):
    failure_count: Optional[str] = None
    interval: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnEncryption(BaseModel):
    cipher: Optional[str] = None
    ncp_ciphers: List[str] = Field(default_factory=list)
    data_ciphers: List[str] = Field(default_factory=list)
    data_ciphers_fallback: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnTls(BaseModel):
    auth_key: Optional[str] = None
    ca_certificates: List[str] = Field(default_factory=list)
    certificate: Optional[str] = None
    crypt_key: Optional[str] = None
    dh_params: Optional[str] = None
    peer_fingerprints: List[str] = Field(default_factory=list)
    role: Optional[str] = None
    tls_version_min: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnServerBridge(BaseModel):
    gateway: Optional[str] = None
    start: Optional[str] = None
    stop: Optional[str] = None
    subnet_mask: Optional[str] = None
    disable: bool = False

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnClientIpPool(BaseModel):
    start: Optional[str] = None
    stop: Optional[str] = None
    subnet_mask: Optional[str] = None
    disable: bool = False

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnClientIpv6Pool(BaseModel):
    base: Optional[str] = None
    disable: bool = False

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnServerClient(BaseModel):
    name: str
    disable: bool = False
    ip: List[str] = Field(default_factory=list)
    push_route: List[str] = Field(default_factory=list)
    subnet: List[str] = Field(default_factory=list)

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnServerPushRoute(BaseModel):
    route: str
    metric: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnServerMfaTotp(BaseModel):
    challenge: Optional[str] = None
    digits: Optional[str] = None
    drift: Optional[str] = None
    slop: Optional[str] = None
    step: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnServer(BaseModel):
    subnet: List[str] = Field(default_factory=list)
    topology: Optional[str] = None
    domain_name: Optional[str] = None
    max_connections: Optional[str] = None
    name_server: List[str] = Field(default_factory=list)
    reject_unconfigured_clients: bool = False
    push_route: List[OpenvpnServerPushRoute] = Field(default_factory=list)
    bridge: Optional[OpenvpnServerBridge] = None
    client_ip_pool: Optional[OpenvpnClientIpPool] = None
    client_ipv6_pool: Optional[OpenvpnClientIpv6Pool] = None
    clients: List[OpenvpnServerClient] = Field(default_factory=list)
    mfa_totp: Optional[OpenvpnServerMfaTotp] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnIpConfig(BaseModel):
    adjust_mss: Optional[str] = None
    arp_cache_timeout: Optional[str] = None
    disable_arp_filter: bool = False
    disable_forwarding: bool = False
    enable_arp_accept: bool = False
    enable_arp_announce: bool = False
    enable_arp_ignore: bool = False
    enable_directed_broadcast: bool = False
    enable_proxy_arp: bool = False
    proxy_arp_pvlan: bool = False
    source_validation: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnIpv6Config(BaseModel):
    accept_dad: Optional[str] = None
    address_autoconf: bool = False
    address_eui64: List[str] = Field(default_factory=list)
    address_no_default_link_local: bool = False
    address_interface_identifier: Optional[str] = None
    adjust_mss: Optional[str] = None
    base_reachable_time: Optional[str] = None
    disable_forwarding: bool = False
    dup_addr_detect_transmits: Optional[str] = None
    source_validation: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnInterfaceConfig(BaseModel):
    name: str
    type: str
    description: Optional[str] = None
    disabled: bool = False
    device_type: Optional[str] = None
    mode: Optional[str] = None
    protocol: Optional[str] = None
    vrf: Optional[str] = None
    ip_version: Optional[str] = None
    persistent_tunnel: bool = False
    use_lzo_compression: bool = False
    redirect: Optional[str] = None
    replace_default_route: Optional[OpenvpnReplaceDefaultRoute] = None
    offload_dco: bool = False
    openvpn_options: List[str] = Field(default_factory=list)
    authentication: Optional[OpenvpnAuthentication] = None
    local_addresses: List[OpenvpnLocalAddress] = Field(default_factory=list)
    local_host: Optional[str] = None
    local_port: Optional[str] = None
    remote_address: List[str] = Field(default_factory=list)
    remote_host: List[str] = Field(default_factory=list)
    remote_port: Optional[str] = None
    keep_alive: Optional[OpenvpnKeepAlive] = None
    shared_secret_key: Optional[str] = None
    encryption: Optional[OpenvpnEncryption] = None
    hash: Optional[str] = None
    tls: Optional[OpenvpnTls] = None
    server: Optional[OpenvpnServer] = None
    ip: Optional[OpenvpnIpConfig] = None
    ipv6: Optional[OpenvpnIpv6Config] = None
    mirror_configured: bool = False
    mirror_ingress: Optional[str] = None
    mirror_egress: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True)


class OpenvpnInterfacesConfigResponse(BaseModel):
    interfaces: List[OpenvpnInterfaceConfig] = Field(default_factory=list)
    total: int = 0


class OpenvpnClientExportRequest(BaseModel):
    interface: str = Field(..., description="Server-mode OpenVPN interface (e.g. vtun0)")
    ca: Optional[str] = Field(None, description="PKI CA name; defaults to the server's tls ca-certificate")
    certificate: str = Field(..., description="PKI certificate name issued to the client")
    key: Optional[str] = Field(None, description="PKI certificate key name; defaults to the certificate name")
    remote_host: Optional[str] = Field(None, description="Public address/hostname clients connect to (fills the remote line)")


class OpenvpnClientExportResponse(BaseModel):
    success: bool
    filename: Optional[str] = None
    config: Optional[str] = None
    error: Optional[str] = None


class OpenvpnExportCertificate(BaseModel):
    name: str
    cn: Optional[str] = None


class OpenvpnExportOptions(BaseModel):
    """PKI material available for building a client export, with decoded CNs.

    The certificate CN is what matches a server's per-client (`server client
    <name>`) settings, so the UI can map an assigned client to a certificate.
    """

    cas: List[str] = Field(default_factory=list)
    certificates: List[OpenvpnExportCertificate] = Field(default_factory=list)


# ============================================================================
# Endpoints
# ============================================================================


def _mapper(version: str) -> OpenvpnInterfaceMapper:
    return cast(OpenvpnInterfaceMapper, CommandMapperRegistry.get_mapper("interface_openvpn", version))


@router.get("/capabilities")
async def get_capabilities(request: Request) -> Dict[str, Any]:
    """Return version-aware feature capabilities for OpenVPN interfaces."""
    await require_read_permission(request, FeatureGroup.OPENVPN)
    service = get_session_vyos_service(request)
    builder = OpenvpnInterfaceBuilderMixin(version=service.get_version())
    return builder.get_capabilities()


@router.get("/config", response_model=OpenvpnInterfacesConfigResponse)
async def get_config(http_request: Request, refresh: bool = False) -> OpenvpnInterfacesConfigResponse:
    """Get all OpenVPN interface configurations from VyOS."""
    await require_read_permission(http_request, FeatureGroup.OPENVPN)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config, refresh)
        mapper = _mapper(service.get_version())
        return OpenvpnInterfacesConfigResponse(**mapper.parse_config(full_config))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_config")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/batch", response_model=VyOSResponse)
async def batch_configure(http_request: Request, request: BatchRequest) -> VyOSResponse:
    """
    Configure an OpenVPN interface using batch operations.

    **Multi-parameter operations:** for builder methods that require more than
    the interface name + one value, encode the parameters in `value`
    colon-separated in the builder's order. Only the last one keeps its colons,
    so the IPv6-capable value is last (e.g. `mask:address`, `metric:route`,
    `client:ip`, `client:route`, `client:subnet`).
    """
    await require_write_permission(http_request, FeatureGroup.OPENVPN)

    service = get_session_vyos_service(http_request)
    batch = OpenvpnInterfaceBuilderMixin(version=service.get_version())
    return await run_in_threadpool(
        run_interface_batch, service, batch, request, name_pattern=OPENVPN_NAME_PATTERN
    )


# ============================================================================
# Client config export (operational `generate openvpn client-config`)
# ============================================================================


def _certificate_cn(cert_b64: Optional[str]) -> Optional[str]:
    """Decode the Common Name from a base64 DER certificate (as stored in PKI).

    Returns None for missing/unissued (e.g. ACME) or unparseable certificates.
    """
    if not cert_b64:
        return None
    try:
        der = base64.b64decode(cert_b64 + "=" * (-len(cert_b64) % 4))
        cert = x509.load_der_x509_certificate(der)
        attrs = cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)
        value = attrs[0].value if attrs else None
        return value if isinstance(value, str) else None
    except Exception:
        logger.warning("Could not decode certificate CN", exc_info=True)
        return None


@router.get("/export-options", response_model=OpenvpnExportOptions)
async def get_export_options(http_request: Request) -> OpenvpnExportOptions:
    """List PKI CAs and certificates (with decoded CNs) for the export dialog."""
    await require_read_permission(http_request, FeatureGroup.OPENVPN)
    try:
        service = get_session_vyos_service(http_request)
        full_config = await run_in_threadpool(service.get_full_config)
        options = _mapper(service.get_version()).parse_export_options(full_config)
        return OpenvpnExportOptions(
            cas=options["cas"],
            certificates=[
                OpenvpnExportCertificate(name=item["name"], cn=_certificate_cn(item["certificate"]))
                for item in options["certificates"]
            ],
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_export_options")
        raise HTTPException(status_code=500, detail="Internal server error")


def _apply_remote_host(ovpn: str, remote_host: str) -> str:
    """Rewrite the `remote <host> <port>` line with the user-supplied host.

    VyOS only fills a real address when the server has `local-host` set;
    otherwise it emits a `x.x.x.x` placeholder. The port (and any trailing
    tokens) are preserved.
    """
    lines = ovpn.splitlines()
    for idx, line in enumerate(lines):
        if line.strip().startswith("remote "):
            parts = line.split()
            rest = parts[2:]  # everything after the placeholder host (port, etc.)
            lines[idx] = " ".join(["remote", remote_host, *rest])
            break
    return "\n".join(lines) + ("\n" if ovpn.endswith("\n") else "")


def _build_tls_key_block(secret_hex: str, *, is_crypt: bool) -> str:
    """Build a <tls-auth>/<tls-crypt> inline block from a PKI shared-secret.

    VyOS stores the static key as a single hex line wrapped in the standard
    OpenVPN Static key V1 markers (matching the on-router .key file). tls-auth
    additionally needs `key-direction 1` on the client side (server uses 0).
    """
    tag = "tls-crypt" if is_crypt else "tls-auth"
    block = (
        f"<{tag}>\n"
        "-----BEGIN OpenVPN Static key V1-----\n"
        f"{secret_hex}\n"
        "-----END OpenVPN Static key V1-----\n"
        f"</{tag}>\n"
    )
    if not is_crypt:
        block += "key-direction 1\n"
    return block


@router.post("/client-export", response_model=OpenvpnClientExportResponse)
async def client_export(http_request: Request, request: OpenvpnClientExportRequest) -> OpenvpnClientExportResponse:
    """Generate a ready-to-use client .ovpn for a server-mode OpenVPN interface.

    Wraps VyOS's `generate openvpn client-config` op-mode command, then fills in
    the public remote host and embeds the server's TLS auth/crypt key so the
    resulting profile connects without hand-editing. Reveals private key
    material, so it requires write permission (same as PKI reveal).

    The interface, CA, certificate and key names become op-mode path words and
    the remote host is written into the profile: the interface must match the
    lab name regex, the three names must exist under `pki` and the remote host
    must be one host token, or the request is a 400 before the device is asked
    to generate anything.
    """
    await require_write_permission(http_request, FeatureGroup.OPENVPN)

    try:
        service = get_session_vyos_service(http_request)
        iface = request.interface
        if not re.fullmatch(OPENVPN_NAME_PATTERN, iface):
            raise HTTPException(status_code=400, detail="Invalid interface name")
        if request.remote_host and not re.fullmatch(REMOTE_HOST_PATTERN, request.remote_host):
            raise HTTPException(status_code=400, detail="Invalid remote host")

        full_config = await run_in_threadpool(service.get_full_config)
        mapper = _mapper(service.get_version())
        source = mapper.parse_client_export_source(full_config, iface)
        if source is None:
            raise HTTPException(status_code=404, detail=f"OpenVPN interface '{iface}' not found")
        if source["mode"] != "server":
            raise HTTPException(
                status_code=400,
                detail="Client export is only available for server-mode interfaces",
            )

        ca = request.ca or next(iter(source["ca_certificates"]), None)
        if not ca:
            raise HTTPException(
                status_code=400,
                detail="No CA certificate specified and none configured on the interface",
            )
        if ca not in source["pki_cas"]:
            raise HTTPException(status_code=400, detail="Unknown CA certificate")
        cert = request.certificate
        if cert not in source["pki_certificates"]:
            raise HTTPException(status_code=400, detail="Unknown certificate")
        # The device reads the private key from `pki certificate <key>`.
        if request.key and request.key not in source["pki_certificates"]:
            raise HTTPException(status_code=400, detail="Unknown certificate key")

        path = mapper.client_config_generate_path(iface, ca, cert, request.key or None)
        response = await run_in_threadpool(service.generate, path)
        if response.status != 200 or not isinstance(response.result, str):
            error_msg = response.error if response.error else "Failed to generate client config"
            return OpenvpnClientExportResponse(success=False, error=str(error_msg))

        ovpn = response.result
        # VyOS prints this (and exits 0) when the interface has no openvpn config.
        if ovpn.strip() in {"", "OpenVPN not configured"} or "does not exist" in ovpn:
            return OpenvpnClientExportResponse(success=False, error=ovpn.strip() or "Empty client config")

        if request.remote_host:
            ovpn = _apply_remote_host(ovpn, request.remote_host)

        # Embed the server's TLS auth/crypt key (VyOS's generator omits it).
        tls_key = source["tls_key"]
        if tls_key and tls_key["secret"]:
            ovpn = ovpn.rstrip("\n") + "\n\n" + _build_tls_key_block(
                tls_key["secret"], is_crypt=tls_key["kind"] == "crypt"
            )

        return OpenvpnClientExportResponse(
            success=True,
            filename=f"{iface}-{cert}.ovpn",
            config=ovpn,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in client_export")
        raise HTTPException(status_code=500, detail="Internal server error")
