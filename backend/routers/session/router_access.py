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
    # The set commands as text, none for a change that is not needed. The key is the stored public
    # key's, or a placeholder before one is made.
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
    """What the user asked for. A field that is left out was not asked for."""

    # Make this change if the router lacks it: sent true only for a change the user saw as needed and accepted.
    graphql: bool = False
    ssh: bool = False
    # Try the SSH login when the instance's key is on the router, also when ``ssh`` is false.
    test_ssh: bool = False


class RouterAccessStep(BaseModel):
    id: str
    status: str
    reason: Optional[str] = None
    detail: Optional[str] = None


class RouterAccessResult(BaseModel):
    steps: List[RouterAccessStep]
    key_configured: bool
    # The row's SSH username as the run left it: the managed user once the run stored a keypair
    # or a login worked, also when a later step failed.
    ssh_username: Optional[str] = None


class RouterAccessRemoval(BaseModel):
    success: bool
    # A delete was committed on the router; false when it held nothing of this instance, and on failure.
    removed: bool = False
    reason: Optional[str] = None
    detail: Optional[str] = None


@dataclass(frozen=True)
class _Target:
    row: router_access.Row
    service: VyOSService
    actor: Actor


async def _target(request: Request, instance_id: str, inactive_too: bool = False) -> _Target:
    """The instance a site ADMIN of its organization asks about, with its service; 401, 403 or 404 otherwise.

    An API token restricted to instances or sites is held to them here: these
    routes are outside the session middleware, which does that for the active
    instance. An instance that is not active is refused (400), as connecting
    to it is, unless ``inactive_too``: the removal, since an instance set
    inactive and then deleted would leave its key on the router with no row
    holding it. The database is let go before anything is asked of the router.

    Also raises the 409 of ``settings_changed`` (``instance_service``) for a
    row that was changed while it was read.
    """
    row_read = device_keys.read_time()
    async with org_unit_of_work(request) as conn:
        await require_super_admin(request)
        found = await conn.fetchrow(
            """
            SELECT i.id, i."siteId", i.name, i."isActive", i.host, i.port, i."apiKey", i.protocol, i."verifySsl",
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
    if not found["isActive"] and not inactive_too:
        raise HTTPException(status_code=400, detail=f"Instance '{found['name']}' is not active")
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
            public_key=found["sshPublicKey"],
            encrypted_private_key=found["sshEncryptedPrivKey"],
            key_nonce=found["sshKeyNonce"],
            key_configured=bool(found["sshKeyConfigured"]),
        ),
        service=service,
        actor=Actor(user_id=user.get("id"), name=user.get("name") or user.get("email"), org_id=found["org_id"]),
    )


# The row a write is for: still the instance, at the address and with the key and SSH user, the run read.
_AS_READ = (
    'id = $1 AND host = $2 AND "sshPort" = $3 '
    'AND "sshPublicKey" IS NOT DISTINCT FROM $4 AND COALESCE("sshUsername", \'\') = $5'
)


class _RowStore:
    """``router_access.Store`` on the instance row: each write is a short unit of work of its own."""

    def __init__(self, request: Request) -> None:
        self._request = request

    async def _write(self, row: router_access.Row, assignments: str, *values: Optional[str]) -> bool:
        """Set these columns (parameters from ``$6``) on the row if it is still as ``row`` says."""
        async with org_unit_of_work(self._request) as conn:
            written = await conn.fetchval(
                f'UPDATE instances SET {assignments}, "updatedAt" = NOW() WHERE {_AS_READ} RETURNING id',
                row.instance_id, row.host, row.ssh_port, row.public_key, row.ssh_username or "", *values,
            )
        return written is not None

    async def save_keypair(self, row: router_access.Row, keypair: router_access.Keypair) -> bool:
        return await self._write(
            row,
            '"sshPublicKey" = $6, "sshEncryptedPrivKey" = $7, "sshKeyNonce" = $8, '
            '"sshKeyConfigured" = false, "sshUsername" = $9',
            keypair.public_key, keypair.encrypted_private_key, keypair.nonce, router_access.MANAGED_USER,
        )

    async def key_works(self, row: router_access.Row) -> bool:
        return await self._write(
            row, '"sshKeyConfigured" = true, "sshUsername" = $6', router_access.MANAGED_USER,
        )

    async def clear_key(self, row: router_access.Row) -> bool:
        return await self._write(
            row,
            '"sshPublicKey" = NULL, "sshEncryptedPrivKey" = NULL, "sshKeyNonce" = NULL, '
            '"sshKeyConfigured" = false, "sshUsername" = NULL',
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
            # Of a row VyManager sets up: a key that opens. One that does not is replaced by the setup.
            has_key=(row.keypair if row.custom_user else router_access.usable_keypair(row)) is not None,
            key_configured=row.key_configured,
            api=api,
            changes=changes,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")


def _result(steps: List[router_access.Step], row: router_access.Row) -> RouterAccessResult:
    """The steps of a run, with the row as the run left it."""
    return RouterAccessResult(
        steps=[
            RouterAccessStep(id=step.id, status=step.status, reason=step.reason, detail=step.detail)
            for step in steps
        ],
        key_configured=row.key_configured,
        ssh_username=row.ssh_username,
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
        # Who may not is turned away before the instance's turn is taken, so such a call holds up nobody's run.
        await _target(request, instance_id)
        # The row the run works from is read again once it has its turn: a run that starts as another ends
        # reads the row that one left.
        with router_access.exclusive(instance_id) as free:
            target = await _target(request, instance_id)
            if not free:
                return _result(router_access.busy_steps(), target.row)
            accepted = [
                change for change, wanted in ((router_access.GRAPHQL, body.graphql), (router_access.SSH, body.ssh))
                if wanted
            ]
            steps, row = await router_access.provision(
                target.service, target.row, target.actor, accepted, body.test_ssh,
                _RowStore(request), lambda: independent_org_conn(request),
            )
        return _result(steps, row)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in apply_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/instances/{instance_id}/router-access", response_model=RouterAccessRemoval)
async def remove_router_access(request: Request, instance_id: str):
    """
    Take the instance's key off its router, and the managed user when no other key is left under it.

    Only site ADMIN users can, also for an instance that is not active. The
    row's stored key is cleared once the router no longer holds it. Not for
    an instance with an SSH user of the administrator's own (400): VyManager
    did not set that one up.
    """
    reject_read_only_token(request)
    try:
        # Turned away first, then read again in its turn, as in apply_router_access.
        await _target(request, instance_id, inactive_too=True)
        with router_access.exclusive(instance_id) as free:
            target = await _target(request, instance_id, inactive_too=True)
            if target.row.custom_user:
                raise HTTPException(
                    status_code=400,
                    detail="This instance uses its own SSH user, which VyManager did not set up on the router.",
                )
            if not free:
                return RouterAccessRemoval(success=False, reason=router_access.BUSY)
            removed = await router_access.remove(target.service, target.row, target.actor, _RowStore(request))
        if isinstance(removed, router_access.Failure):
            return RouterAccessRemoval(success=False, reason=removed.reason, detail=removed.detail)
        return RouterAccessRemoval(success=True, removed=removed)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in remove_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")
