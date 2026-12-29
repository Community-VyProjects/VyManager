from dotenv import load_dotenv
import os

if os.path.exists(".env"):
    load_dotenv()

import asyncpg
import asyncio
from datetime import datetime, timedelta
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from typing import Optional

import config_revisions
from utils import api_cert
from middleware.auth import AuthenticationMiddleware
from middleware.session import SessionMiddleware
from middleware.audit import AuditMiddleware
from fastapi_permissions import get_user_feature_permissions
from org_scope import startup_multi_org_warning
from trusted_origins import DEFAULT_FRONTEND_URL

# Import routers
from routers.session import session as session_router
from routers.router_setup import router_setup as router_setup_router
from routers.session import router_access as router_access_router
from routers.interfaces import ethernet, dummy, bonding, bridge, geneve, input, l2tpv3, loopback, macsec, openvpn, pppoe, pseudo_ethernet, sstpc, tunnel, virtual_ethernet, vpp, vti, vxlan, wireless, wwan
from routers.firewall import groups
from routers.firewall import ipv4 as firewall_ipv4
from routers.firewall import ipv6 as firewall_ipv6
from routers.firewall import bridge as firewall_bridge
from routers.firewall import flowtables as firewall_flowtables
from routers.firewall import zones as firewall_zones
from routers.firewall import separators as firewall_separators
from routers.nat import nat
from routers.nat64 import nat64
from routers.nat66 import nat66
from routers.dhcp_server import dhcp_server as dhcp_server_router
from routers.static_routes import static_routes
from routers.route_map import route_map
from routers.access_list import access_list
from routers.prefix_list import prefix_list
from routers.local_route import local_route
from routers.route import route
from routers.as_path_list import as_path_list
from routers.community_list import community_list
from routers.extcommunity_list import extcommunity_list
from routers.large_community_list import large_community_list
from routers.firewall_global_options import firewall_global_options
from routers.wireguard import wireguard
from routers.babel import babel
from routers.bfd import bfd
from routers.bgp import bgp
from routers.failover import failover
from routers.igmp_proxy import igmp_proxy
from routers.ospf import ospf
from routers.ospfv3 import ospfv3
from routers.vrf import vrf
from routers.system import system
from routers.power import power as power_router
from routers.config import config as config_router
from routers.config import pending as pending_router
from routers import show as show_router
from routers.site_updates import site_updates as site_updates_router
from routers import dashboard as dashboard_router
from routers import table_layouts as table_layouts_router
from routers import user_management as user_management_router
from routers.tokens import tokens as tokens_router
from routers.internal import sso_reconcile as sso_reconcile_router
from routers.oauth_config import oauth_config as oauth_config_router
from routers.organizations import organizations as organizations_router
from routers.operations import operations as operations_router
from routers.monitoring import monitoring as monitoring_router
from routers.high_availability import high_availability as high_availability_router
from routers.load_balancing import load_balancing as load_balancing_router
from routers.isis import isis as isis_router
from routers.openfabric import openfabric as openfabric_router
from routers.mpls import mpls as mpls_router
from routers.ipsec import ipsec as ipsec_router
from routers.l2tp import l2tp as l2tp_router
from routers.pki import pki as pki_router
from routers.nhrp import nhrp as nhrp_router
from routers.pim import pim as pim_router
from routers.pim6 import pim6 as pim6_router
from routers.rip import rip as rip_router
from routers.ripng import ripng as ripng_router
from routers.rpki import rpki as rpki_router
from routers.segment_routing import segment_routing as segment_routing_router
from routers.traffic_engineering import traffic_engineering as te_router
from routers.broadcast_relay import broadcast_relay as broadcast_relay_router
from routers.lldp import lldp as lldp_router
from routers.mdns import mdns as mdns_router
from routers.bug_report import bug_report as bug_report_router
from routers.ndp_proxy import ndp_proxy as ndp_proxy_router
from routers.ntp import ntp as ntp_router
from routers.snmp import snmp as snmp_router
from routers.ssh import ssh as ssh_router
from routers.suricata import suricata as suricata_router
from routers.tftp_server import tftp_server as tftp_server_router
from routers.qos import qos as qos_router
from routers.router_advert import router_advert as router_advert_router
from routers.salt_minion import salt_minion as salt_minion_router
from routers.sla import sla as sla_router
from routers.service_monitoring import service_monitoring as service_monitoring_router
from routers.dhcp_relay import dhcp_relay as dhcp_relay_router
from routers.dhcpv6_relay import dhcpv6_relay as dhcpv6_relay_router
from routers.dhcpv6_server import dhcpv6_server as dhcpv6_server_router
from routers.dns_forwarding import dns_forwarding as dns_forwarding_router
from routers.dns_dynamic import dns_dynamic as dns_dynamic_router
from routers.webproxy import webproxy as webproxy_router
from routers.event_handler import event_handler as event_handler_router
from routers.https import https as https_router
from routers.ipoe_server import ipoe_server as ipoe_server_router
from routers.pppoe_server import pppoe_server as pppoe_server_router
from routers.config_sync import config_sync as config_sync_router
from routers.conntrack_sync import conntrack_sync as conntrack_sync_router
from routers.console_server import console_server as console_server_router
from routers.container import container as container_router
from routers.console import console as console_router
from routers import version as version_router
from routers import events as events_router
from routers.events import start_poller, stop_poller
import revocation_bus
import commit_confirm_state
import candidate_state
import config_commits
from schema_gate import wait_for_schema
import appliance_access
import appliance_mode
import validation_errors

# Global variables
db_pool: Optional[asyncpg.Pool] = None
cleanup_task: Optional[asyncio.Task] = None
poller_task: Optional[asyncio.Task] = None
appliance_login_task: Optional[asyncio.Task] = None

# Configuration
SESSION_INACTIVITY_TIMEOUT = int(os.getenv("SESSION_INACTIVITY_TIMEOUT", "30"))  # Minutes
CLEANUP_INTERVAL = int(os.getenv("SESSION_CLEANUP_INTERVAL", "5"))  # Minutes


async def cleanup_inactive_sessions():
    """
    Background task to clean up inactive sessions.

    Cleans up two types of sessions:
    1. VyOS instance sessions (active_sessions table)
    2. Authentication sessions (sessions table)

    Runs periodically and removes sessions that have been inactive
    for longer than SESSION_INACTIVITY_TIMEOUT minutes.
    """
    global db_pool

    print(f"\n🧹 Session cleanup task started (timeout: {SESSION_INACTIVITY_TIMEOUT}min, interval: {CLEANUP_INTERVAL}min)")

    while True:
        try:
            await asyncio.sleep(CLEANUP_INTERVAL * 60)  # Convert minutes to seconds

            if not db_pool:
                continue

            cutoff_time = datetime.utcnow() - timedelta(minutes=SESSION_INACTIVITY_TIMEOUT)

            async with db_pool.acquire() as conn:
                # 1. Clean up inactive VyOS instance sessions
                vyos_sessions = await conn.fetch(
                    """
                    DELETE FROM active_sessions
                    WHERE "lastActivityAt" < $1
                    RETURNING "userId", "instanceId", "lastActivityAt"
                    """,
                    cutoff_time
                )

                if vyos_sessions:
                    print(f"[SessionCleanup] Removed {len(vyos_sessions)} inactive VyOS instance session(s):")
                    for row in vyos_sessions:
                        inactive_duration = datetime.utcnow() - row["lastActivityAt"]
                        print(f"  - VyOS: User {row['userId']} (inactive for {inactive_duration})")

                # 2. Clean up inactive authentication sessions (logs user out completely)
                auth_sessions = await conn.fetch(
                    """
                    DELETE FROM sessions
                    WHERE "lastActivityAt" < $1
                    RETURNING "userId", token, "lastActivityAt"
                    """,
                    cutoff_time
                )

                if auth_sessions:
                    print(f"[SessionCleanup] Removed {len(auth_sessions)} inactive authentication session(s):")
                    for row in auth_sessions:
                        inactive_duration = datetime.utcnow() - row["lastActivityAt"]
                        print(f"  - Auth: User {row['userId']} (inactive for {inactive_duration}) - LOGGED OUT")

        except asyncio.CancelledError:
            print("[SessionCleanup] Cleanup task cancelled")
            break
        except Exception as e:
            print(f"[SessionCleanup] Error during cleanup: {e}")
            # Continue running despite errors


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    FastAPI lifespan event handler.
    Manages database connections and application startup/shutdown.
    """
    global db_pool, cleanup_task, poller_task, appliance_login_task

    # Startup
    print("\n" + "=" * 60)
    print("🚀 Starting VyManager API (Multi-Instance Architecture)")
    print("=" * 60)

    # Initialize database connection pool
    print("\n📦 Initializing database connection...")
    try:
        database_url = os.getenv("DATABASE_URL")
        if not database_url:
            raise ValueError("DATABASE_URL environment variable is required")

        # Migrations run in the frontend container; don't serve requests
        # against a half-migrated schema (bounded wait, see schema_gate).
        await wait_for_schema(database_url)

        db_pool = await asyncpg.create_pool(
            database_url,
            min_size=5,
            max_size=20,
            command_timeout=60
        )
        # Store in app state for middleware access
        app.state.db_pool = db_pool
        print("  ✓ Database connection pool created")
        print("  ✓ Authentication middleware enabled")
        print("  ✓ Session middleware enabled")
        if appliance_mode.is_appliance():
            try:
                async with db_pool.acquire() as conn:
                    await appliance_mode.seed_appliance(conn)
                print("  ✓ Appliance instance seeded")
            except Exception as seed_err:
                print(f"  ✗ Appliance seed failed: {seed_err}")
            try:
                if await appliance_access.take_handed_key(db_pool):
                    print("  ✓ SSH key from the installer stored")
            except Exception as key_err:
                # Not the error's text: it is not known what it quotes.
                print(f"  ✗ SSH key from the installer not stored: {type(key_err).__name__}")
        try:
            warning = await startup_multi_org_warning(db_pool)
            if warning:
                print(f"  ⚠ {warning}")
        except Exception as org_err:
            print(f"  ⚠ Organization count check failed: {org_err}")
    except Exception as e:
        print(f"  ✗ Failed to create database connection pool: {e}")
        print("  ⚠ API will start but authentication will fail")
        app.state.db_pool = None

    # Start background cleanup task
    if db_pool:
        cleanup_task = asyncio.create_task(cleanup_inactive_sessions())
        print(f"  ✓ Session cleanup task started")
    else:
        print("  ⚠ Session cleanup task not started (no database)")

    # Pending commit-confirms survive a restart: the router keeps its timer.
    if db_pool:
        loaded = await commit_confirm_state.load_and_attach(db_pool)
        print(f"  ✓ Commit-confirm state loaded ({loaded} pending)")
        # So do the changes staged for each router and not committed yet.
        staged = await candidate_state.load_and_attach(db_pool)
        if candidate_state.load_error():
            print(f"  ⚠ {candidate_state.load_error()}")
        else:
            print(f"  ✓ Staged changes loaded ({staged})")
        # The history of staged commits is written as they happen.
        config_commits.attach(db_pool, asyncio.get_running_loop())
        # The certificate each router's API was first seen with; no router is reached before these are read.
        pins = await api_cert.start(db_pool)
        if pins is None:
            print("  ⚠ Pinned API certificates not loaded yet; routers are not reached until they are")
        else:
            print(f"  ✓ Pinned API certificates loaded ({pins})")

    # This router's SSH login is tried while its instance holds a key that is not known to work,
    # as the one the installer left: that pins the host key and marks the key as working.
    if db_pool and appliance_mode.is_appliance():
        appliance_login_task = asyncio.create_task(appliance_access.try_login(db_pool))

    # Start SSE banner poller
    poller_task = start_poller(app.state)
    print("  ✓ SSE banner poller started")

    # Start the revocation bus listener
    if db_pool:
        try:
            await revocation_bus.start(db_pool)
            print("  ✓ Revocation bus listening")
        except Exception as e:
            print(f"  ⚠ Revocation bus not started: {e}")

    print("\n" + "=" * 60)
    print("✓ API Ready")
    print("=" * 60)
    print("\nVyOS instances are managed through the database.")
    if appliance_mode.is_appliance():
        print("Appliance mode: login auto-connects the seeded instance.\n")
    else:
        print("Users connect to instances via the web UI (/sites page).\n")

    # Yield control to the application
    yield

    # Shutdown
    print("\n🛑 Shutting down VyManager API...")

    # Finish the commit-confirm and staged-change writes already made before the pool closes.
    await commit_confirm_state.flush_and_detach_store()
    await candidate_state.flush_and_detach_store()
    await config_commits.flush_and_detach()
    await api_cert.stop()

    # Stop the revocation bus listener
    try:
        await revocation_bus.stop()
    except Exception as e:
        print(f"  ⚠ Revocation bus stop failed: {e}")

    # Stop SSE banner poller
    stop_poller()
    if poller_task and not poller_task.done():
        try:
            await poller_task
        except asyncio.CancelledError:
            pass  # stop_poller() cancelled it; that is the normal exit.
        print("  ✓ SSE banner poller stopped")

    # Stop the appliance's SSH login, if it is still being tried
    if appliance_login_task and not appliance_login_task.done():
        appliance_login_task.cancel()
        try:
            await appliance_login_task
        except asyncio.CancelledError:
            pass  # We just cancelled it; that is the normal exit.

    # Stop cleanup task
    if cleanup_task and not cleanup_task.done():
        cleanup_task.cancel()
        try:
            await cleanup_task
        except asyncio.CancelledError:
            pass  # We just cancelled it; that is the normal exit.
        print("  ✓ Session cleanup task stopped")

    # Close database connection pool
    if hasattr(app.state, "db_pool") and app.state.db_pool:
        await app.state.db_pool.close()
        app.state.db_pool = None
        print("  ✓ Database connection pool closed")

    print("✓ Shutdown complete\n")


app = FastAPI(
    title="VyOS Management API",
    version=os.environ.get("VYMANAGER_VERSION", "dev"),
    description="FastAPI backend for managing VyOS devices with version-aware commands",
    lifespan=lifespan,
    # No telemetry: FastAPI's built-in OpenTelemetry spans, metrics and logs are
    # all off, and no exporter is set up from the environment.
    telemetry={
        "tracing": False,
        "metrics": False,
        "logs": False,
        "operation_spans": False,
        "auto_configure": False,
    },
)

# A refused request is answered without what it sent (validation_errors).
validation_errors.install(app)

# ============================================================================
# Middleware Configuration
# ============================================================================

# CORS Middleware - Must be added BEFORE authentication middleware
frontend_url = os.getenv("FRONTEND_URL", DEFAULT_FRONTEND_URL)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_url],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["*"],
)

# Audit Middleware - Records config-mutating /vyos/* calls into audit_logs.
# Added before Session/Auth so it nests inside them and sees the resolved user,
# active instance, and API-token provenance when it records.
app.add_middleware(AuditMiddleware)

# Names the config a handler read in its response (config_revisions). It only
# reads what the handler left on the request's state, so its place is free.
app.add_middleware(config_revisions.ConfigRevisionMiddleware)

# Session Middleware - Resolves active VyOS instance for authenticated users
# Added FIRST but runs SECOND (middleware executes in reverse order)
app.add_middleware(SessionMiddleware)

# Authentication Middleware - Validates session tokens
# Added SECOND but runs FIRST (middleware executes in reverse order)
# The middleware will get db_pool from app.state when processing requests
app.add_middleware(AuthenticationMiddleware)


# ============================================================================
# Permissions Endpoint
# ============================================================================

@app.get("/vyos/permissions", tags=["permissions"])
async def get_permissions(request: Request) -> dict:
    """
    Get all feature permissions for the authenticated user on their active instance.
    Used by the frontend to conditionally show/hide UI elements based on permissions.
    """
    return await get_user_feature_permissions(request)


# ============================================================================
# Application Setup
# ============================================================================

# Include routers
app.include_router(session_router.router)
app.include_router(router_access_router.router)
app.include_router(router_setup_router.router)
app.include_router(ethernet.router)
app.include_router(dummy.router)
app.include_router(bonding.router)
app.include_router(bridge.router)
app.include_router(geneve.router)
app.include_router(input.router)
app.include_router(l2tpv3.router)
app.include_router(loopback.router)
app.include_router(macsec.router)
app.include_router(openvpn.router)
app.include_router(pppoe.router)
app.include_router(pseudo_ethernet.router)
app.include_router(sstpc.router)
app.include_router(tunnel.router)
app.include_router(virtual_ethernet.router)
app.include_router(vpp.router)
app.include_router(vti.router)
app.include_router(vxlan.router)
app.include_router(wireless.router)
app.include_router(wwan.router)
app.include_router(groups.router)
app.include_router(firewall_ipv4.router)
app.include_router(firewall_ipv6.router)
app.include_router(firewall_bridge.router)
app.include_router(firewall_flowtables.router)
app.include_router(firewall_zones.router)
app.include_router(firewall_separators.router)
app.include_router(nat.router)
app.include_router(nat64.router)
app.include_router(nat66.router)
app.include_router(dhcp_server_router.router)
app.include_router(static_routes.router)
app.include_router(route_map.router)
app.include_router(access_list.router)
app.include_router(prefix_list.router)
app.include_router(local_route.router)
app.include_router(route.router)
app.include_router(as_path_list.router)
app.include_router(community_list.router)
app.include_router(extcommunity_list.router)
app.include_router(large_community_list.router)
app.include_router(firewall_global_options.router)
app.include_router(wireguard.router)
app.include_router(babel.router)
app.include_router(bfd.router)
app.include_router(bgp.router)
app.include_router(failover.router)
app.include_router(igmp_proxy.router)
app.include_router(ospf.router)
app.include_router(ospfv3.router)
app.include_router(vrf.router)
app.include_router(system.router)
app.include_router(power_router.router)
app.include_router(config_router.router)
app.include_router(pending_router.router)
app.include_router(show_router.router)
app.include_router(site_updates_router.router)
app.include_router(dashboard_router.router)
app.include_router(table_layouts_router.router)
app.include_router(user_management_router.router)
app.include_router(tokens_router.router)
app.include_router(sso_reconcile_router.router)
app.include_router(oauth_config_router.router)
app.include_router(organizations_router.router)
app.include_router(operations_router.router)
app.include_router(monitoring_router.router)
app.include_router(high_availability_router.router)
app.include_router(load_balancing_router.router)
app.include_router(isis_router.router)
app.include_router(openfabric_router.router)
app.include_router(mpls_router.router)
app.include_router(ipsec_router.router)
app.include_router(l2tp_router.router)
app.include_router(pki_router.router)
app.include_router(nhrp_router.router)
app.include_router(pim_router.router)
app.include_router(pim6_router.router)
app.include_router(rip_router.router)
app.include_router(ripng_router.router)
app.include_router(rpki_router.router)
app.include_router(segment_routing_router.router)
app.include_router(te_router.router)
app.include_router(broadcast_relay_router.router)
app.include_router(lldp_router.router)
app.include_router(mdns_router.router)
app.include_router(bug_report_router.router)
app.include_router(ndp_proxy_router.router)
app.include_router(ntp_router.router)
app.include_router(snmp_router.router)
app.include_router(ssh_router.router)
app.include_router(suricata_router.router)
app.include_router(tftp_server_router.router)
app.include_router(qos_router.router)
app.include_router(router_advert_router.router)
app.include_router(salt_minion_router.router)
app.include_router(sla_router.router)
app.include_router(service_monitoring_router.router)
app.include_router(dhcp_relay_router.router)
app.include_router(dhcpv6_relay_router.router)
app.include_router(dhcpv6_server_router.router)
app.include_router(dns_forwarding_router.router)
app.include_router(dns_dynamic_router.router)
app.include_router(webproxy_router.router)
app.include_router(event_handler_router.router)
app.include_router(https_router.router)
app.include_router(ipoe_server_router.router)
app.include_router(pppoe_server_router.router)
app.include_router(config_sync_router.router)
app.include_router(conntrack_sync_router.router)
app.include_router(console_server_router.router)
app.include_router(container_router.router)
app.include_router(console_router.router)
app.include_router(version_router.router)
app.include_router(events_router.router)


# ============================================================================
# Root Endpoint
# ============================================================================


@app.get("/", tags=["root"])
async def read_root() -> dict:
    """API root endpoint with basic information."""
    return {
        "message": "VyManager API - Multi-Instance VyOS Management",
        "docs": "/docs",
        "supported_versions": ["1.4", "1.5"],
        "architecture": "Multi-Instance (Database-Managed)",
        "features": [
            "ethernet-interface",
            "dummy-interface",
            "bonding-interface",
            "bridge-interface",
            "geneve-interface",
            "input-interface",
            "l2tpv3-interface",
            "loopback-interface",
            "macsec-interface",
            "openvpn-interface",
            "pppoe-interface",
            "pseudo-ethernet-interface",
            "sstpc-interface",
            "tunnel-interface",
            "virtual-ethernet-interface",
            "vpp-interface",
            "vti-interface",
            "vxlan-interface",
            "wireless-interface",
            "wwan-interface",
            "firewall-groups",
            "firewall-ipv4",
            "firewall-ipv6",
            "firewall-global-options",
            "nat",
            "nat64",
            "nat66",
            "dhcp-server",
            "static-routes",
            "route-map",
            "access-list",
            "prefix-list",
            "bgp-policies"
        ],
    }


# ============================================================================
# Note: All VyOS feature endpoints are in routers/
# Instances are managed through /session endpoints and the database
# ============================================================================
