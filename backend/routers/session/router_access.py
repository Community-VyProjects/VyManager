"""
Router Access Router

What VyManager sets up on an instance's router so that it can manage it
(``router_access``): the plan, applying it, and taking it off again. The
instance is named in the path, not the caller's active one, so every route is
for a site ADMIN of the instance's organization.
"""

import logging
from dataclasses import dataclass
from typing import Annotated, List, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import AfterValidator, BaseModel, Field
from starlette.concurrency import run_in_threadpool

import device_keys
import router_access
import wan_access
from appliance_mode import is_appliance
from commit_confirm_state import Actor
from interface_show import InterfaceName
from managed_instance import managed_instance
from middleware.session import service_instance
from org_scope import independent_org_conn, org_unit_of_work
from session_vyos_service import instance_service
from utils import api_cert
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
    # The set commands as text, none for a change that is not needed. The SSH key is the stored
    # public key's, or a placeholder before one is made; a certificate is made when it is sent, so
    # it is a placeholder always. A certificate that is on the router but not saved yet is needed
    # with no commands. None for the WAN limit either: its commands depend on what the user picks
    # (``RouterAccessWanPreview``).
    commands: List[str]


class RouterAccessWan(BaseModel):
    """What the user picks the WAN limit from."""

    interfaces: List[InterfaceName]
    # Who keeps access, to start from: those the router already lets in, and VyManager's own when the router shows it.
    addresses: List[str]


class RouterAccessPlan(BaseModel):
    managed_user: str
    ssh_username: Optional[str] = None
    # The row names an SSH user of the administrator's own: no SSH change is offered for it.
    custom_user: bool
    has_key: bool
    key_configured: bool
    api: RouterAccessApi
    changes: List[RouterAccessChange]
    # With a change ``wan`` that is needed.
    wan: Optional[RouterAccessWan] = None
    # The interfaces the WAN limit is in place on.
    wan_limited_on: List[str] = []


# An address as the router writes it.
Address = Annotated[str, AfterValidator(wan_access.normalized)]


class RouterAccessWanLimit(BaseModel):
    interface: str = Field(min_length=1)
    # VyManager's own address and any extra: they keep access to the API and SSH ports on the interface.
    addresses: List[Address] = Field(min_length=1, max_length=64)

    @property
    def limit(self) -> wan_access.Limit:
        return wan_access.Limit(self.interface, tuple(dict.fromkeys(self.addresses)))


class RouterAccessWanPreview(BaseModel):
    """What the WAN limit would send for one choice, or why it cannot be set."""

    # None when the router already holds all of it.
    commands: List[str]
    reason: Optional[str] = None
    detail: Optional[str] = None


class RouterAccessRequest(BaseModel):
    """What the user asked for. A field that is left out was not asked for."""

    # Make this change if the router lacks it: sent true only for a change the user saw as needed and accepted.
    graphql: bool = False
    ssh: bool = False
    # Give the router's API its own certificate, move the pin to it and save the router's configuration.
    own_certificate: bool = False
    # Limit the API and SSH ports on the WAN; never made unless it is asked for.
    wan: Optional[RouterAccessWanLimit] = None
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


class RouterAccessUnsaved(BaseModel):
    """Why the router's configuration was not saved."""

    reason: str
    detail: Optional[str] = None


class RouterAccessSave(BaseModel):
    success: bool
    reason: Optional[str] = None
    detail: Optional[str] = None


class RouterAccessRemoval(BaseModel):
    success: bool
    # A delete was committed on the router; false when it held nothing of this instance, and on failure.
    removed: bool = False
    reason: Optional[str] = None
    detail: Optional[str] = None
    # With success: the key is off the router, but its saved configuration still holds it.
    unsaved: Optional[RouterAccessUnsaved] = None


@dataclass(frozen=True)
class _Target:
    row: router_access.Row
    service: VyOSService
    actor: Actor


async def _target(request: Request, instance_id: str, inactive_too: bool = False) -> _Target:
    """The instance a site ADMIN of its organization asks about, with its service (``managed_instance``).

    An instance that is not active is refused (400), as connecting to it is,
    unless ``inactive_too``: the removal and the save that finishes it, since
    an instance set inactive and then deleted would leave its key on the
    router with no row holding it.
    The database is let go before anything is asked of the router.

    Also raises the 409 of ``settings_changed`` (``instance_service``) for a
    row that was changed while it was read.
    """
    row_read = device_keys.read_time()
    async with org_unit_of_work(request) as conn:
        found = await managed_instance(request, conn, instance_id)
    if not found["is_active"] and not inactive_too:
        raise HTTPException(status_code=400, detail=f"Instance '{found['instance_name']}' is not active")
    service = instance_service(service_instance(found, row_read), found["org_id"])
    user = request.state.user
    return _Target(
        row=router_access.Row.of(found),
        service=service,
        actor=Actor(user_id=user.get("id"), name=user.get("name") or user.get("email"), org_id=found["org_id"]),
    )


def _refuse_on_appliance() -> None:
    """400 for the WAN limit on an appliance, which is not offered it: its traffic stays on the box."""
    if is_appliance():
        raise HTTPException(status_code=400, detail="An appliance does not limit its own access on the WAN.")


def _wan(service: VyOSService, config: router_access.Config) -> RouterAccessWan:
    """What the WAN limit can be picked from. Waits for the router."""
    source = wan_access.source_of(service, config)
    return RouterAccessWan(
        interfaces=wan_access.interfaces(config),
        addresses=wan_access.addresses(config, service.get_version(), source),
    )


def _row_store(request: Request) -> router_access.RowStore:
    """The instance row as the caller's organization may write it."""
    return router_access.RowStore(lambda: org_unit_of_work(request))


@router.get("/instances/{instance_id}/router-access", response_model=RouterAccessPlan)
async def get_router_access(request: Request, instance_id: str):
    """
    What setting up the instance's router would change, read from the router; nothing is written.

    Only site ADMIN users can read it.
    """
    try:
        target = await _target(request, instance_id)
        row = target.row
        wan, limited_on = None, []
        config = await run_in_threadpool(router_access.read_config, target.service)
        if isinstance(config, router_access.Failure):
            api, changes = RouterAccessApi(ok=False, reason=config.reason, detail=config.detail), []
        else:
            api = RouterAccessApi(ok=True)
            changes = [
                RouterAccessChange(id=change.id, needed=change.needed, commands=change.commands)
                for change in router_access.plan(
                    config, target.service.get_version(), row, api_cert.endpoint_of(target.service.config.verify),
                )
            ]
            if any(change.id == router_access.WAN and change.needed for change in changes):
                wan = await run_in_threadpool(_wan, target.service, config)
            elif any(change.id == router_access.WAN for change in changes):
                limited_on = wan_access.limited_on(config, target.service.get_version())
        return RouterAccessPlan(
            managed_user=router_access.MANAGED_USER,
            ssh_username=row.ssh_username,
            custom_user=row.custom_user,
            # Of a row VyManager sets up: a key that opens. One that does not is replaced by the setup.
            has_key=(row.keypair if row.custom_user else router_access.usable_keypair(row)) is not None,
            key_configured=row.key_configured,
            api=api,
            changes=changes,
            wan=wan,
            wan_limited_on=limited_on,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in get_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/instances/{instance_id}/router-access/wan", response_model=RouterAccessWanPreview)
async def preview_wan_limit(
    request: Request, instance_id: str, choice: Annotated[RouterAccessWanLimit, Query()],
):
    """
    The commands that would limit the API and SSH ports on a WAN interface to these addresses; nothing is written.

    Only site ADMIN users can read it.
    """
    try:
        target = await _target(request, instance_id)
        _refuse_on_appliance()

        def decide():
            config = router_access.read_config(target.service)
            if isinstance(config, router_access.Failure):
                return config
            return router_access.wan_change(target.service, config, choice.limit)

        decided = await run_in_threadpool(decide)
        if isinstance(decided, router_access.Failure):
            return RouterAccessWanPreview(commands=[], reason=decided.reason, detail=decided.detail)
        return RouterAccessWanPreview(commands=router_access.command_lines(decided))
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in preview_wan_limit")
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
    Set the instance's router up: commit the accepted changes it still lacks, save them, then try the SSH login.

    Only site ADMIN users can. Every step is reported with its result; a
    failed SSH login undoes nothing, and the same call tries it again. While
    another run for the router is in progress nothing is started and the
    first step fails with ``busy``.
    """
    try:
        # Who may not is turned away before the instance's turn is taken, so such a call holds up nobody's run.
        await _target(request, instance_id)
        if body.wan is not None:
            _refuse_on_appliance()
        accepted = [
            change for change, wanted in (
                (router_access.GRAPHQL, body.graphql),
                (router_access.SSH, body.ssh),
                (router_access.OWN_CERTIFICATE, body.own_certificate),
            )
            if wanted
        ]
        # The row the run works from is read again once it has its turn: a run that starts as another ends
        # reads the row that one left.
        with router_access.exclusive(instance_id) as free:
            target = await _target(request, instance_id)
            if not free:
                return _result(router_access.busy_steps(accepted), target.row)
            steps, row = await router_access.provision(
                target.service, target.row, target.actor, accepted, body.test_ssh,
                _row_store(request), lambda: independent_org_conn(request),
                wan=body.wan.limit if body.wan is not None else None,
            )
        return _result(steps, row)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in apply_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/instances/{instance_id}/router-access/save", response_model=RouterAccessSave)
async def save_router_config(request: Request, instance_id: str):
    """
    Save everything the instance's router is running, other users' unsaved changes with it.

    Only site ADMIN users can, also for an instance that is not active. For a
    setup or a removal that did not save, because it would have saved more
    than its own changes.
    """
    try:
        # Turned away first, then read again in its turn, as in apply_router_access.
        await _target(request, instance_id, inactive_too=True)
        with router_access.exclusive(instance_id) as free:
            target = await _target(request, instance_id, inactive_too=True)
            if not free:
                return RouterAccessSave(success=False, reason=router_access.BUSY)
            unsaved = await run_in_threadpool(router_access.save_config, target.service)
        if unsaved is not None:
            return RouterAccessSave(success=False, reason=unsaved.reason, detail=unsaved.detail)
        return RouterAccessSave(success=True)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in save_router_config")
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
            removed = await router_access.remove(target.service, target.row, target.actor, _row_store(request))
        if isinstance(removed, router_access.Failure):
            return RouterAccessRemoval(success=False, reason=removed.reason, detail=removed.detail)
        unsaved = removed.unsaved
        return RouterAccessRemoval(
            success=True, removed=removed.committed,
            unsaved=None if unsaved is None else RouterAccessUnsaved(reason=unsaved.reason, detail=unsaved.detail),
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unhandled error in remove_router_access")
        raise HTTPException(status_code=500, detail="Internal server error")
