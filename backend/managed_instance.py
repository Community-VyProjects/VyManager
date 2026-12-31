"""The instance a site ADMIN of its organization manages, named by id, and the SSH key columns of its row.

The routes that take an instance id in the path instead of acting on the
caller's active instance (router access, the monitoring SSH key routes, the
pinned API certificate) read the instance with ``managed_instance``: the
caller's role, the instance's organization and an API token's site and
instance scope are checked there, once for all of them. Storing, clearing
and confirming an instance's SSH key (``sshPublicKey``,
``sshEncryptedPrivKey``, ``sshKeyNonce``, ``sshKeyConfigured``, and the SSH
username a key is stored for) goes through ``write_ssh_key``; the edit of an
instance puts its ``ssh_key_assignments`` in its own update. An instance is
created with the SSH username it was given, a backup restore writes whole rows
back, and ``scripts/migrate_ssh_keys.py``
re-encrypts stored keys in place.
"""

from enum import Enum
from typing import Any, List, Optional, Protocol, Union

from fastapi import HTTPException, Request

from fastapi_permissions import require_super_admin
from middleware.session import SERVICE_SELECT, token_allows_instance
from org_scope import assert_row_in_acting_org
from ssh_key_manager import Keypair

# The SSH columns of an instance, on the ``instances`` table as ``i``.
KEY_COLUMNS = 'i."sshPort", i."sshUsername", i."sshPublicKey", i."sshEncryptedPrivKey", i."sshKeyNonce", i."sshKeyConfigured"'

NOT_FOUND = "Instance not found"


async def lock_instance(conn: Any, instance_id: str) -> None:
    """Hold the instance's row until ``conn``'s unit of work ends; an update not committed yet is waited for.

    A statement of its own, before the row is read with its site: a read that joins the site
    and locks in one finds no row when what it waited for moved the instance to another site.
    """
    await conn.fetchval("SELECT 1 FROM instances WHERE id = $1 FOR UPDATE", instance_id)


async def managed_instance(request: Request, conn: Any, instance_id: str, lock: bool = False) -> Any:
    """The instance a site ADMIN of its organization asks about; 401, 403 or 404 otherwise.

    The record holds ``SERVICE_SELECT`` (``middleware.session.service_instance``
    builds a service of it), ``KEY_COLUMNS`` and ``org_id``. An API token
    restricted to sites or instances is held to them here, as the session
    middleware holds it for the active instance: one outside them is not
    found. With ``lock`` the row is held (``lock_instance``) and read as it is then.
    """
    await require_super_admin(request, conn)
    if lock:
        await lock_instance(conn, instance_id)
    found = await conn.fetchrow(
        f'SELECT {SERVICE_SELECT}, {KEY_COLUMNS}, s."orgId" AS org_id'
        ' FROM instances i JOIN sites s ON i."siteId" = s.id WHERE i.id = $1',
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


def ssh_key_assignments(
    values: List[Any],
    *,
    configured: Union[bool, _Unchanged],
    keypair: Union[Keypair, None, _Unchanged] = UNCHANGED,
    username: Union[str, None, _Unchanged] = UNCHANGED,
) -> List[str]:
    """The SET clauses of ``write_ssh_key`` for these columns; their parameters are added to ``values``.

    For an update that writes other columns of the row in the same statement.
    """

    def param(value: Any) -> str:
        values.append(value)
        return f"${len(values)}"

    assignments: List[str] = []
    if keypair is not UNCHANGED:
        if keypair is not None and not isinstance(keypair, Keypair):
            raise TypeError("keypair must be a Keypair, None or UNCHANGED")
        stored = keypair
        assignments += [
            f'"sshPublicKey" = {param(stored.public_key if stored else None)}',
            f'"sshEncryptedPrivKey" = {param(stored.encrypted_private_key if stored else None)}',
            f'"sshKeyNonce" = {param(stored.nonce if stored else None)}',
        ]
    if configured is not UNCHANGED:
        assignments.append(f'"sshKeyConfigured" = {param(configured)}')
    if username is not UNCHANGED:
        assignments.append(f'"sshUsername" = {param(username)}')
    return assignments


async def write_ssh_key(
    conn: Any,
    instance_id: str,
    *,
    configured: Union[bool, _Unchanged],
    keypair: Union[Keypair, None, _Unchanged] = UNCHANGED,
    username: Union[str, None, _Unchanged] = UNCHANGED,
    as_read: Optional[AsRead] = None,
) -> bool:
    """Write the instance row's SSH key columns; whether the row was written.

    ``keypair`` None clears the stored key; ``username`` None clears the SSH
    username. UNCHANGED leaves a column as it is. With ``as_read`` the row is
    only written while it still is as that says: False for an instance deleted
    or edited meanwhile.
    """
    values: List[Any] = [instance_id]

    def param(value: Any) -> str:
        values.append(value)
        return f"${len(values)}"

    assignments = ssh_key_assignments(values, configured=configured, keypair=keypair, username=username)
    assignments.append('"updatedAt" = NOW()')
    where = "id = $1"
    if as_read is not None:
        where += (
            f' AND host = {param(as_read.host)} AND "sshPort" = {param(as_read.ssh_port)}'
            f' AND "sshPublicKey" IS NOT DISTINCT FROM {param(as_read.public_key)}'
            f""" AND COALESCE("sshUsername", '') = {param(as_read.ssh_username or "")}"""
        )
    written = await conn.fetchval(
        f'UPDATE instances SET {", ".join(assignments)} WHERE {where} RETURNING id',
        *values,
    )
    return written is not None
