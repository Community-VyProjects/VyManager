"""The staged changes of each router, in the ``staged_changes`` table.

One row is one save: the operations of a page's save that change something
(``net.without_no_ops``), each with the observation it was staged against
(``conflicts.observe``). A later save by the same author can cut a row down
again (``reseal_change``, ``replace_operations``). The rows of a router, in ``seq``
order, are its candidate. They are keyed by the router (``device_keys``), so
every verified instance row on it shares them.

Operations and observations carry config values, which can be secrets, so
they are stored as one AES-256-GCM ciphertext per row, together with the
permission groups the save was let through on (``groups``: what its author
must still be allowed to write when they commit it themselves). The key is
HKDF-SHA256(SSH_ENCRYPTION_KEY, info = a fixed label + the router key). The
row's id, seq, router, train, author, feature and time are authenticated with
it, so a ciphertext moved to another row or router, a row relabelled to another
author or feature, or a row given another seq does not open. A row that does not open (the master key
changed, or the row was altered) is still listed, with ``operations`` None, so
it can be shown and discarded. Without a usable SSH_ENCRYPTION_KEY nothing is
read or written: every function that needs it raises ValueError.

``seq`` is given by the caller (``candidate_state``, which holds each router's
candidate in memory and adds to it one change at a time), always above every
seq the router has; the table refuses a second row with the same one.

What this does not do: someone who can write to the database can still delete
rows, or put back a row (or the earlier ciphertext of a row whose operations
were cut down since, see ``reseal_change``) they copied before. The binding stops
them from changing what a stored change says, whose it is, or where it stands
among the rows that are there.

Every function that reads or writes takes the connection to use; this module
opens none. Sealing a change needs no database, so it can be done where the
change is made and the insert left to a later write.
"""

import base64
import binascii
import json
import os
import uuid
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

import asyncpg
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

import ssh_key_manager

_KEY_INFO = b"vymanager staged-change v1:"

_COLUMNS = (
    '"id", "seq", "deviceKey", "instanceId", "authorId", "authorName", "authorOrgId", '
    '"feature", "train", "payload", "nonce", "createdAt"'
)


@dataclass(frozen=True)
class Author:
    """Who staged a change."""

    user_id: Optional[str]
    name: Optional[str]
    org_id: Optional[str]


@dataclass(frozen=True)
class StagedOperation:
    op: str
    # Config values: kept out of repr, so a log line or an error cannot show them.
    path: Tuple[str, ...] = field(repr=False)
    observed: Dict[str, Any] = field(repr=False)

    def as_operation(self) -> Dict[str, Any]:
        """The ``{"op", "path"}`` the router and ``config_candidate.tree`` take."""
        return {"op": self.op, "path": list(self.path)}


@dataclass(frozen=True)
class StagedChange:
    id: str
    seq: int
    device_key: str
    instance_id: Optional[str]
    author: Author
    feature: str
    train: str
    created_at: datetime
    # None when the row does not open under this host's key.
    operations: Optional[Tuple[StagedOperation, ...]] = field(repr=False)
    # The permission groups whose write check the save passed; empty when none was noted
    # (or the row does not open).
    groups: Tuple[str, ...] = ()


@dataclass(frozen=True)
class SealedChange:
    """A change with the ciphertext of its operations, ready to insert."""

    change: StagedChange
    payload: str = field(repr=False)
    nonce: str = field(repr=False)


def _key(device_key: str) -> bytes:
    hkdf = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=_KEY_INFO + device_key.encode("utf-8"))
    return hkdf.derive(ssh_key_manager.master_key())


def _bound(
    change_id: str, seq: int, device_key: str, train: str, author: Author, feature: str, created_at: datetime
) -> bytes:
    """The columns a ciphertext is tied to (instanceId is not: deleting the row clears it)."""
    return json.dumps(
        [change_id, seq, device_key, train, author.user_id, author.name, author.org_id, feature, created_at.isoformat()]
    ).encode("utf-8")


def _seal(
    device_key: str, bound: bytes, operations: Sequence[StagedOperation], groups: Sequence[str] = ()
) -> Tuple[str, str]:
    plain = json.dumps(
        {
            "operations": [{"op": item.op, "path": list(item.path), "observed": item.observed} for item in operations],
            "groups": list(groups),
        },
        separators=(",", ":"),
    ).encode("utf-8")
    nonce = os.urandom(12)
    sealed = AESGCM(_key(device_key)).encrypt(nonce, plain, bound)
    return base64.b64encode(sealed).decode("ascii"), base64.b64encode(nonce).decode("ascii")


def _open(
    device_key: str, bound: bytes, payload: str, nonce: str
) -> Optional[Tuple[Tuple[StagedOperation, ...], Tuple[str, ...]]]:
    """The operations and the groups, or None for a row sealed under another key or altered since."""
    cipher = AESGCM(_key(device_key))  # raises without a usable master key
    try:
        plain = cipher.decrypt(base64.b64decode(nonce, validate=True), base64.b64decode(payload, validate=True), bound)
    except (InvalidTag, binascii.Error, ValueError):
        # binascii.Error: not base64. ValueError: a nonce of an impossible length.
        return None
    sealed = json.loads(plain)
    if isinstance(sealed, list):
        sealed = {"operations": sealed, "groups": []}  # a row from before groups were kept
    return tuple(
        StagedOperation(op=item["op"], path=tuple(item["path"]), observed=item["observed"])
        for item in sealed["operations"]
    ), tuple(str(group) for group in sealed["groups"])


def _now() -> datetime:
    # Cut to milliseconds: the column is TIMESTAMP(3), and the stored value
    # has to equal the one the ciphertext is tied to.
    moment = datetime.now(timezone.utc)
    return moment.replace(microsecond=moment.microsecond // 1000 * 1000)


def _from_row(row: Any) -> StagedChange:
    author = Author(row["authorId"], row["authorName"], row["authorOrgId"])
    # Prisma DateTime columns are TIMESTAMP(3) without time zone, in UTC.
    created_at = row["createdAt"].replace(tzinfo=timezone.utc)
    opened = _open(
        row["deviceKey"],
        _bound(row["id"], row["seq"], row["deviceKey"], row["train"], author, row["feature"], created_at),
        row["payload"],
        row["nonce"],
    )
    return StagedChange(
        id=row["id"],
        seq=row["seq"],
        device_key=row["deviceKey"],
        instance_id=row["instanceId"],
        author=author,
        feature=row["feature"],
        train=row["train"],
        created_at=created_at,
        operations=None if opened is None else opened[0],
        groups=() if opened is None else opened[1],
    )


def seal_change(
    *,
    device_key: str,
    seq: int,
    train: str,
    operations: Sequence[StagedOperation],
    author: Author,
    feature: str,
    instance_id: Optional[str] = None,
    groups: Sequence[str] = (),
) -> SealedChange:
    """Build one save for the router's candidate, encrypted and ready to insert.

    seq is its place in the router's order; the caller gives one above every
    seq the router has. No database is touched here.

    Raises ValueError when there is nothing to stage or SSH_ENCRYPTION_KEY is
    not usable: a change is never stored unencrypted.
    """
    if not operations:
        raise ValueError("a staged change needs at least one operation")
    change = StagedChange(
        id=uuid.uuid4().hex,
        seq=seq,
        device_key=device_key,
        instance_id=instance_id,
        author=author,
        feature=feature,
        train=train,
        created_at=_now(),
        operations=tuple(operations),
        groups=tuple(sorted(set(groups))),
    )
    payload, nonce = _seal(
        device_key,
        _bound(change.id, seq, device_key, train, author, feature, change.created_at),
        change.operations or (),
        change.groups,
    )
    return SealedChange(change=change, payload=payload, nonce=nonce)


def reseal_change(change: StagedChange, operations: Sequence[StagedOperation]) -> SealedChange:
    """The same change (id, seq, author, page, time, groups) holding fewer operations, sealed again.

    For a change that a later save of its author made partly moot. Its row is
    then rewritten with ``replace_operations``; the columns the ciphertext is tied to do
    not change, so the new ciphertext opens where the old one did.

    Raises ValueError when no operation is left (remove the change instead) or
    SSH_ENCRYPTION_KEY is not usable.
    """
    if not operations:
        raise ValueError("a staged change needs at least one operation")
    kept = replace(change, operations=tuple(operations))
    payload, nonce = _seal(
        change.device_key,
        _bound(change.id, change.seq, change.device_key, change.train, change.author, change.feature, change.created_at),
        kept.operations or (),
        kept.groups,
    )
    return SealedChange(change=kept, payload=payload, nonce=nonce)


async def insert(conn: Any, sealed: SealedChange) -> None:
    """Store a sealed change. A second row with the router's seq is refused.

    The insert can run some time after the change was sealed. If the instance
    row it was staged from has been deleted since (the only foreign key), the
    change is stored without it, as deleting the row later would have left it.
    conn must not be inside a transaction: the refused insert would abort it.
    """
    change = sealed.change

    async def run(instance_id: Optional[str]) -> None:
        await conn.execute(
            """
            INSERT INTO staged_changes
                ("id", "seq", "deviceKey", "instanceId", "authorId", "authorName", "authorOrgId",
                 "feature", "train", "payload", "nonce", "createdAt")
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            """,
            change.id, change.seq, change.device_key, instance_id,
            change.author.user_id, change.author.name, change.author.org_id,
            change.feature, change.train, sealed.payload, sealed.nonce, change.created_at.replace(tzinfo=None),
        )

    try:
        await run(change.instance_id)
    except asyncpg.ForeignKeyViolationError:
        await run(None)


async def replace_operations(conn: Any, sealed: SealedChange) -> None:
    """Store the new ciphertext of a resealed change (``reseal_change``) in its row, if the row is there."""
    change = sealed.change
    await conn.execute(
        'UPDATE staged_changes SET "payload" = $3, "nonce" = $4 WHERE "id" = $1 AND "deviceKey" = $2',
        change.id, change.device_key, sealed.payload, sealed.nonce,
    )


async def list_all(conn: Any) -> List[StagedChange]:
    """Every staged change of every router, grouped by router and in seq order."""
    rows = await conn.fetch(f'SELECT {_COLUMNS} FROM staged_changes ORDER BY "deviceKey", "seq"')
    return [_from_row(row) for row in rows]


async def remove(conn: Any, device_key: str, change_ids: Sequence[str]) -> List[str]:
    """Delete these changes of this router; returns the ids that were deleted."""
    if not change_ids:
        return []
    rows = await conn.fetch(
        'DELETE FROM staged_changes WHERE "deviceKey" = $1 AND "id" = ANY($2::text[]) RETURNING "id"',
        device_key, list(change_ids),
    )
    return [row["id"] for row in rows]
