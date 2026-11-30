"""The staged changes of each router, in the ``staged_changes`` table.

One row is one save: the operations a page sent, each with the observation it
was staged against (``conflicts.observe``). The rows of a router, in ``seq``
order, are its candidate. They are keyed by the router (``device_keys``), so
every verified instance row on it shares them.

Operations and observations carry config values, which can be secrets, so
they are stored as one AES-256-GCM ciphertext per row. The key is
HKDF-SHA256(SSH_ENCRYPTION_KEY, info = router key), and the row's id, router
and train are authenticated with it, so a ciphertext moved to another row or
router does not open. A row that does not open (the master key changed) is
still listed, with ``operations`` None, so it can be shown and discarded.

Every function takes the connection to use; this module opens none.
"""

import base64
import json
import os
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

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
    path: Tuple[str, ...]
    observed: Dict[str, Any]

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
    feature: Optional[str]
    train: str
    created_at: datetime
    # None when the row could not be decrypted on this host.
    operations: Optional[Tuple[StagedOperation, ...]]


def _key(device_key: str) -> bytes:
    hkdf = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=_KEY_INFO + device_key.encode("utf-8"))
    return hkdf.derive(ssh_key_manager.master_key())


def _bound(change_id: str, device_key: str, train: str) -> bytes:
    return json.dumps([change_id, device_key, train]).encode("utf-8")


def _seal(change_id: str, device_key: str, train: str, operations: Sequence[StagedOperation]) -> Tuple[str, str]:
    plain = json.dumps(
        [{"op": item.op, "path": list(item.path), "observed": item.observed} for item in operations],
        separators=(",", ":"),
    ).encode("utf-8")
    nonce = os.urandom(12)
    sealed = AESGCM(_key(device_key)).encrypt(nonce, plain, _bound(change_id, device_key, train))
    return base64.b64encode(sealed).decode("ascii"), base64.b64encode(nonce).decode("ascii")


def _open(
    change_id: str, device_key: str, train: str, payload: str, nonce: str
) -> Optional[Tuple[StagedOperation, ...]]:
    try:
        plain = AESGCM(_key(device_key)).decrypt(
            base64.b64decode(nonce), base64.b64decode(payload), _bound(change_id, device_key, train)
        )
        return tuple(
            StagedOperation(op=item["op"], path=tuple(item["path"]), observed=item["observed"])
            for item in json.loads(plain)
        )
    except (InvalidTag, ValueError, KeyError, TypeError):
        # Another master key, no master key, or a damaged row.
        return None


def _naive_utc(moment: datetime) -> datetime:
    # Prisma DateTime columns are TIMESTAMP(3) without time zone, in UTC.
    moment = moment.astimezone(timezone.utc).replace(tzinfo=None)
    return moment.replace(microsecond=moment.microsecond // 1000 * 1000)


def _from_row(row: Any) -> StagedChange:
    return StagedChange(
        id=row["id"],
        seq=row["seq"],
        device_key=row["deviceKey"],
        instance_id=row["instanceId"],
        author=Author(row["authorId"], row["authorName"], row["authorOrgId"]),
        feature=row["feature"],
        train=row["train"],
        created_at=row["createdAt"].replace(tzinfo=timezone.utc),
        operations=_open(row["id"], row["deviceKey"], row["train"], row["payload"], row["nonce"]),
    )


async def add(
    conn: Any,
    *,
    device_key: str,
    train: str,
    operations: Sequence[StagedOperation],
    author: Author,
    instance_id: Optional[str] = None,
    feature: Optional[str] = None,
) -> StagedChange:
    """Append one save to the router's candidate and return it as stored.

    Raises ValueError when there is nothing to stage or SSH_ENCRYPTION_KEY is
    not usable: a change is never stored unencrypted.
    """
    if not operations:
        raise ValueError("a staged change needs at least one operation")
    change_id = uuid.uuid4().hex
    payload, nonce = _seal(change_id, device_key, train, operations)
    row = await conn.fetchrow(
        f"""
        INSERT INTO staged_changes
            ("id", "deviceKey", "instanceId", "authorId", "authorName", "authorOrgId",
             "feature", "train", "payload", "nonce", "createdAt")
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING {_COLUMNS}
        """,
        change_id, device_key, instance_id, author.user_id, author.name, author.org_id,
        feature, train, payload, nonce, _naive_utc(datetime.now(timezone.utc)),
    )
    return _from_row(row)


async def list_for(conn: Any, device_key: str) -> List[StagedChange]:
    """The router's candidate: its staged changes, oldest first."""
    rows = await conn.fetch(
        f'SELECT {_COLUMNS} FROM staged_changes WHERE "deviceKey" = $1 ORDER BY "seq"', device_key
    )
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


async def clear(conn: Any, device_key: str) -> int:
    """Delete the router's whole candidate; returns how many changes it held."""
    rows = await conn.fetch('DELETE FROM staged_changes WHERE "deviceKey" = $1 RETURNING "id"', device_key)
    return len(rows)
