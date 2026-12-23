"""
Router Access Router

What VyManager sets up on an instance's router so that it can manage it
(``router_access``): the plan, applying it, and taking it off again. The
instance is named in the path, not the caller's active one, so every route is
for a site ADMIN of the instance's organization.
"""

import logging
from dataclasses import dataclass
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import device_keys
import router_access
from commit_confirm_state import Actor
from fastapi_permissions import reject_read_only_token, require_super_admin
from middleware.session import _SecureStr, token_allows_instance
from org_scope import assert_row_in_acting_org, independent_org_conn, org_unit_of_work
from session_vyos_service import instance_service
from vyos_service import VyOSService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/session", tags=["session"])


class RouterAccessApi(BaseModel):
    ok: bool
    # With ok false: a reason code of ``router_access``, and the router's own text when it sent one.
    reason: Optional[str] = None
    detail: Optional[str] = None


class RouterAccessChange(BaseModel):
    id: str
    # False: the router already holds it.
    needed: bool
    # The set commands as text. The key is the stored public key's, or a placeholder before one is made.
    commands: List[str]


class RouterAccessPlan(BaseModel):
    managed_user: str
    ssh_username: Optional[str] = None
    # The row names an SSH user of the administrator's own: no SSH change is offered for it.
    custom_user: bool
    has_key: bool
    key_configured: bool
    api: RouterAccessApi
    changes: List[RouterAccessChange]


class RouterAccessRequest(BaseModel):
    """The changes the user accepted. One that is left out was not accepted."""

    graphql: bool = False
    ssh: bool = False


class RouterAccessStep(BaseModel):
    id: str
    status: str
    reason: Optional[str] = None
    detail: Optional[str] = None


class RouterAccessResult(BaseModel):
    steps: List[RouterAccessStep]
    key_configured: bool


class RouterAccessRemoval(BaseModel):
    success: bool
    reason: Optional[str] = None
    detail: Optional[str] = None


@dataclass(frozen=True)
class _Target:
    row: router_access.Row
    service: VyOSService
    actor: Actor


async def _target(request: Request, instance_id: str) -> _Target:
    """The instance a site ADMIN of its organization asks about, with its service; 401, 403 or 404 otherwise.

    An API token restricted to instances or sites is held to them here: these
    routes are outside the session middleware, which does that for the active
    instance. The database is let go before anything is asked of the router.
    """
    row_read = device_keys.read_time()
    async with org_unit_of_work(request) as conn:
        await require_super_admin(request)
        found = await conn.fetchrow(
            """
            SELECT i.id, i."siteId", i.host, i.port, i."apiKey", i.protocol, i."verifySsl",
                   i."vyosVersion", i.timeout, i."commitConfirmEnabled", i."commitConfirmMinutes",
                   i."sshPort", i."sshUsername", i."sshPublicKey", i."sshEncryptedPrivKey",
                   i."sshKeyNonce", i."sshKeyConfigured", s."orgId" AS org_id
            FROM instances i JOIN sites s ON i."siteId" = s.id
            WHERE i.id = $1
            """,
            instance_id,
        )
        if found is None or found["org_id"] is None:
            raise HTTPException(status_code=404, detail="Instance not found")
        await assert_row_in_acting_org(request, conn, found["org_id"])
    if not token_allows_instance(request, found["id"], found["siteId"]):
        raise HTTPException(status_code=404, detail="Instance not found")
    keypair = None
    if found["sshPublicKey"] and found["sshEncryptedPrivKey"] and found["sshKeyNonce"]:
        keypair = router_access.Keypair(
            public_key=found["sshPublicKey"],
            encrypted_private_key=found["sshEncryptedPrivKey"],
            nonce=found["sshKeyNonce"],
        )
    service = instance_service(
        {
            "id": found["id"],
            "host": found["host"],
            "port": found["port"],
            "api_key": _SecureStr(found["apiKey"] or ""),
            "vyos_version": found["vyosVersion"],
            "protocol": found["protocol"],
            "verify_ssl": found["verifySsl"],
            "commit_confirm_enabled": found["commitConfirmEnabled"],
            "commit_confirm_minutes": found["commitConfirmMinutes"],
            "timeout": found["timeout"],
            device_keys.ROW_READ: row_read,
        },
        found["org_id"],
    )
    user = request.state.user
    return _Target(
        row=router_access.Row(
            instance_id=found["id"],
            host=found["host"],
            ssh_port=found["sshPort"],
            ssh_username=found["sshUsername"] or None,
            keypair=keypair,
            key_configured=bool(found["sshKeyConfigured"]),
        ),
        service=service,
        actor=Actor(user_id=user.get("id"), name=user.get("name") or user.get("email"), org_id=found["org_id"]),
    )


class _RowStore:
    """``router_access.Store`` on the instance row: each write is a short unit of work of its own."""

    def __init__(self, request: Request, instance_id: str) -> None:
        self._request = request
        self._instance_id = instance_id

    async def save_keypair(self, keypair: router_access.Keypair) -> None:
        async with org_unit_of_work(self._request) as conn:
            await conn.execute(
                """
                UPDATE instances
                SET "sshPublicKey" = $1, "sshEncryptedPrivKey" = $2, "sshKeyNonce" = $3,
                    "sshKeyConfigured" = false, "sshUsername" = $4, "updatedAt" = NOW()
                WHERE id = $5
                """,
                keypair.public_key, keypair.encrypted_private_key, keypair.nonce,
                router_access.MANAGED_USER, self._instance_id,
            )

    async def key_works(self) -> None:
        async with org_unit_of_work(self._request) as conn:
            await conn.execute(
                """
                UPDATE instances
                SET "sshKeyConfigured" = true, "sshUsername" = $1, "updatedAt" = NOW()
                WHERE id = $2
                """,
                router_access.MANAGED_USER, self._instance_id,
            )

    async def clear_key(self) -> None:
        async with org_unit_of_work(self._request) as conn:
            await conn.execute(
                """
                UPDATE instances
                SET "sshPublicKey" = NULL, "sshEncryptedPrivKey" = NULL, "sshKeyNonce" = NULL,
                    "sshKeyConfigured" = false,
                    "sshUsername" = CASE WHEN "sshUsername" = $1 THEN NULL ELSE "sshUsername" END,
                    "updatedAt" = NOW()
                WHERE id = $2
                """,
                router_access.MANAGED_USER, self._instance_id,
            )


@router.get("/instances/{instance_id}/router-access", response_model=RouterAccessPlan)
async def get_router_access(request: Request, instance_id: str):
    """
    What setting up the instance's router would change, read from the router; nothing is written.

    Only site ADMIN users can read it.
    """
    try:
        target = await _target(request, instance_id)
        row = target.row
        config = await run_in_threadpool(router_access.read_config, target.service)
        if isinstance(config, router_access.Failure):
            api, changes = RouterAccessApi(ok=False, reason=config.reason, detail=config.detail), []
        else:
            api = RouterAccessApi(ok=True)
            changes = [
                RouterAccessChange(id=change.id, needed=change.needed, commands=change.commands)
                for change in router_access.plan(config, target.service.get_version(), row)
            ]
        return RouterAccessPlan(
            managed_user=router_access.MANAGED_USER,
            ssh_username=row.ssh_username,
            custom_user=row.custom_user,
            has_key=row.keypair is not None,
            key_configured=row.key_configured,
            api=api,
            changes=changes,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")


def _result(steps: List[router_access.Step], key_configured: bool) -> RouterAccessResult:
    return RouterAccessResult(
        steps=[
            RouterAccessStep(id=step.id, status=step.status, reason=step.reason, detail=step.detail)
            for step in steps
        ],
        key_configured=key_configured,
    )


@router.post("/instances/{instance_id}/router-access", response_model=RouterAccessResult)
async def apply_router_access(request: Request, instance_id: str, body: RouterAccessRequest):
    """
    Set the instance's router up: commit the accepted changes it still lacks, then try the SSH login.

    Only site ADMIN users can. Every step is reported with its result; a
    failed SSH login undoes nothing, and the same call tries it again. While
    another run for the instance is in progress nothing is started and the
    first step fails with ``busy``.
    """
    reject_read_only_token(request)
    try:
        target = await _target(request, instance_id)
        with router_access.exclusive(instance_id) as free:
            if not free:
                return _result(router_access.busy_steps(), target.row.key_configured)
            accepted = [
                change for change, wanted in ((router_access.GRAPHQL, body.graphql), (router_access.SSH, body.ssh))
                if wanted
            ]
            steps, key_configured = await router_access.provision(
                target.service, target.row, target.actor, accepted,
                _RowStore(request, instance_id), lambda: independent_org_conn(request),
            )
        return _result(steps, key_configured)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in apply_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/instances/{instance_id}/router-access", response_model=RouterAccessRemoval)
async def remove_router_access(request: Request, instance_id: str):
    """
    Take the instance's key off its router, and the managed user when no other key is left under it.

    Only site ADMIN users can. The row's stored key is cleared once the
    router no longer holds it. Not for an instance with an SSH user of the
    administrator's own (400): VyManager did not set that one up.
    """
    reject_read_only_token(request)
    try:
        target = await _target(request, instance_id)
        if target.row.custom_user:
            raise HTTPException(
                status_code=400,
                detail="This instance uses its own SSH user, which VyManager did not set up on the router.",
            )
        with router_access.exclusive(instance_id) as free:
            if not free:
                return RouterAccessRemoval(success=False, reason=router_access.BUSY)
            failure = await router_access.remove(
                target.service, target.row, target.actor, _RowStore(request, instance_id),
            )
        if failure is not None:
            return RouterAccessRemoval(success=False, reason=failure.reason, detail=failure.detail)
        return RouterAccessRemoval(success=True)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in remove_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")
