"""The instance a site ADMIN of its organization manages, named by id, and the SSH key columns of its row.

The routes that take an instance id in the path instead of acting on the
caller's active instance (router access, the monitoring SSH key routes, the
pinned API certificate) read the instance with ``managed_instance``: the
caller's role, the instance's organization and an API token's site and
instance scope are checked there, once for all of them. Every write of the
SSH key columns (``sshPublicKey``, ``sshEncryptedPrivKey``, ``sshKeyNonce``,
``sshKeyConfigured``, ``sshUsername``) goes through ``write_ssh_key``.
"""

from enum import Enum
from typing import Any, List, Optional, Protocol, Union

from fastapi import HTTPException, Request

from middleware.session import SERVICE_COLUMNS, token_allows_instance
from org_scope import assert_row_in_acting_org
from rbac_permissions import is_admin
from ssh_key_manager import Keypair

# The SSH columns of an instance, on the ``instances`` table as ``i``.
KEY_COLUMNS = 'i."sshPort", i."sshUsername", i."sshPublicKey", i."sshEncryptedPrivKey", i."sshKeyNonce", i."sshKeyConfigured"'

NOT_FOUND = "Instance not found"


async def managed_instance(request: Request, conn: Any, instance_id: str, lock: bool = False) -> Any:
    """The instance a site ADMIN of its organization asks about; 401, 403 or 404 otherwise.

    The record holds ``SERVICE_COLUMNS`` (``middleware.session.service_instance``
    builds a service of it), ``KEY_COLUMNS`` and ``org_id``. An API token
    restricted to sites or instances is held to them here, as the session
    middleware holds it for the active instance: one outside them is not
    found. With ``lock`` the row is held until ``conn``'s unit of work ends: an
    update of the instance that is not committed yet is waited for, and none
    is applied meanwhile.
    """
    user = getattr(request.state, "user", None)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    if not await is_admin(conn, user["id"]):
        raise HTTPException(status_code=403, detail="Insufficient permissions. Site ADMIN role required.")
    found = await conn.fetchrow(
        f'SELECT {SERVICE_COLUMNS}, {KEY_COLUMNS}, s."orgId" AS org_id'
        ' FROM instances i JOIN sites s ON i."siteId" = s.id WHERE i.id = $1'
        + (" FOR UPDATE OF i" if lock else ""),
        instance_id,
    )
    if found is None or found["org_id"] is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    await assert_row_in_acting_org(request, conn, found["org_id"])
    if not token_allows_instance(request, found["instance_id"], found["site_id"]):
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    return found


class AsRead(Protocol):
    """What a write is held to: the row still has this host, SSH port, public key and SSH username."""

    @property
    def host(self) -> str: ...

    @property
    def ssh_port(self) -> int: ...

    @property
    def public_key(self) -> Optional[str]: ...

    @property
    def ssh_username(self) -> Optional[str]: ...


class _Unchanged(Enum):
    UNCHANGED = "unchanged"


# A column ``write_ssh_key`` leaves as it is.
UNCHANGED = _Unchanged.UNCHANGED


async def write_ssh_key(
    conn: Any,
    instance_id: str,
    *,
    configured: bool,
    keypair: Union[Keypair, None, _Unchanged] = UNCHANGED,
    username: Union[str, None, _Unchanged] = UNCHANGED,
    as_read: Optional[AsRead] = None,
) -> bool:
    """Write the instance row's SSH key columns; whether the row was written.

    ``keypair`` None clears the stored key; ``username`` None clears the SSH
    username. With ``as_read`` the row is only written while it still is as
    that says: False for an instance deleted or edited meanwhile.
    """
    values: List[Any] = [instance_id]

    def param(value: Any) -> str:
        values.append(value)
        return f"${len(values)}"

    assignments: List[str] = []
    if keypair is not UNCHANGED:
        stored = keypair if isinstance(keypair, Keypair) else None
        assignments += [
            f'"sshPublicKey" = {param(stored.public_key if stored else None)}',
            f'"sshEncryptedPrivKey" = {param(stored.encrypted_private_key if stored else None)}',
            f'"sshKeyNonce" = {param(stored.nonce if stored else None)}',
        ]
    assignments.append(f'"sshKeyConfigured" = {param(configured)}')
    if username is not UNCHANGED:
        assignments.append(f'"sshUsername" = {param(username)}')
    where = "id = $1"
    if as_read is not None:
        where += (
            f' AND host = {param(as_read.host)} AND "sshPort" = {param(as_read.ssh_port)}'
            f' AND "sshPublicKey" IS NOT DISTINCT FROM {param(as_read.public_key)}'
            f""" AND COALESCE("sshUsername", '') = {param(as_read.ssh_username or "")}"""
        )
    written = await conn.fetchval(
        f'UPDATE instances SET {", ".join(assignments)}, "updatedAt" = NOW() WHERE {where} RETURNING id',
        *values,
    )
    return written is not None
