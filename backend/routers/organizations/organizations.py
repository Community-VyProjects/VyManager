"""
Organization Management Router

System-administrator management of organizations and their memberships. Orgs
are the tenant-isolation boundary (Org -> Sites -> Instances); this is the
surface that creates them and assigns users, which previously only existed at
the database level. ADMIN (System Administrator) only.
"""
import logging
import re
import secrets
import string
from datetime import datetime
from typing import Any, Dict, Optional

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

import revocation_bus
from org_scope import multi_org_warning, org_conn_admin, org_enforcement_enabled
from fastapi_permissions import reject_limited_token, require_browser_login, require_super_admin
from record_name import RecordName

router = APIRouter(prefix="/organizations", tags=["organizations"])
logger = logging.getLogger(__name__)

_ORG_ROLES = {"OWNER", "ADMIN", "MEMBER"}
_SUFFIX_ALPHABET = string.ascii_lowercase + string.digits


class OrgCreateInput(BaseModel):
    name: RecordName
    description: Optional[str] = None


class OrgUpdateInput(BaseModel):
    name: Optional[RecordName] = None
    description: Optional[str] = None


class MemberAddInput(BaseModel):
    userId: str = Field(..., min_length=1)
    orgRole: str = "MEMBER"


class MemberRoleInput(BaseModel):
    orgRole: str


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "org"


async def _unique_organization_id(conn: asyncpg.Connection, name: str) -> str:
    """A readable, unique, non-empty org id derived from the name."""
    base = _slugify(name)
    if not await conn.fetchval("SELECT 1 FROM organizations WHERE id = $1", base):
        return base
    for _ in range(6):
        suffix = "".join(secrets.choice(_SUFFIX_ALPHABET) for _ in range(4))
        candidate = f"{base}-{suffix}"
        if not await conn.fetchval(
            "SELECT 1 FROM organizations WHERE id = $1", candidate
        ):
            return candidate
    return "org-" + "".join(secrets.choice(_SUFFIX_ALPHABET) for _ in range(10))


def _iso(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


def _serialize_org(row: asyncpg.Record) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "description": row["description"],
        "memberCount": row["member_count"],
        "createdAt": _iso(row["createdAt"]),
        "updatedAt": _iso(row["updatedAt"]),
    }


async def _require_org(conn: asyncpg.Connection, organization_id: str) -> asyncpg.Record:
    row = await conn.fetchrow("SELECT * FROM organizations WHERE id = $1", organization_id)
    if not row:
        raise HTTPException(status_code=404, detail="Organization not found")
    return row


@router.get("", dependencies=[Depends(reject_limited_token)])
async def list_organizations(
    request: Request, conn: asyncpg.Connection = Depends(org_conn_admin)
):
    """Every organization with its member count."""
    await require_super_admin(request)
    rows = await conn.fetch(
        """
        SELECT o.*, COUNT(m.id) AS member_count
        FROM organizations o
        LEFT JOIN org_memberships m ON m."orgId" = o.id
        GROUP BY o.id
        ORDER BY o.name
        """
    )
    return {"organizations": [_serialize_org(r) for r in rows]}


@router.post("", dependencies=[Depends(require_browser_login)])
async def create_organization(
    body: OrgCreateInput,
    request: Request,
    conn: asyncpg.Connection = Depends(org_conn_admin),
):
    """Create an organization."""
    await require_super_admin(request)
    organization_id = await _unique_organization_id(conn, body.name)
    try:
        row = await conn.fetchrow(
            """
            INSERT INTO organizations (id, name, description, "createdAt", "updatedAt")
            VALUES ($1, $2, $3, NOW(), NOW())
            RETURNING *, 0::bigint AS member_count
            """,
            organization_id,
            body.name,
            body.description,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(
            status_code=409, detail="An organization with this name already exists"
        )
    # The path does not name the new organization; the audit log reads it here.
    request.state.created_org_id = organization_id
    result: Dict[str, Any] = {"organization": _serialize_org(row)}
    if not org_enforcement_enabled():
        count = await conn.fetchval("SELECT COUNT(*) FROM organizations")
        warning = multi_org_warning(count)
        if warning:
            logger.warning(warning)
            # A code the screen translates; the English sentence is for the log.
            result["warning"] = {"code": "org_enforcement_off", "organizationCount": count}
    return result


@router.patch("/{organization_id}", dependencies=[Depends(require_browser_login)])
async def update_organization(
    organization_id: str,
    body: OrgUpdateInput,
    request: Request,
    conn: asyncpg.Connection = Depends(org_conn_admin),
):
    """Rename an organization or change its description."""
    await require_super_admin(request)
    existing = await _require_org(conn, organization_id)
    name = body.name if body.name is not None else existing["name"]
    # A description that is not sent is kept; a null one clears it.
    description = (
        body.description if "description" in body.model_fields_set else existing["description"]
    )
    try:
        row = await conn.fetchrow(
            """
            UPDATE organizations SET name = $2, description = $3, "updatedAt" = NOW()
            WHERE id = $1
            RETURNING *,
                (SELECT COUNT(*) FROM org_memberships WHERE "orgId" = $1) AS member_count
            """,
            organization_id,
            name,
            description,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(
            status_code=409, detail="An organization with this name already exists"
        )
    return {"organization": _serialize_org(row)}


@router.delete("/{organization_id}", dependencies=[Depends(require_browser_login)])
async def delete_organization(
    organization_id: str,
    request: Request,
    conn: asyncpg.Connection = Depends(org_conn_admin),
):
    """Delete an organization. The default org cannot be deleted, and an org
    that still owns sites must have them moved or removed first (memberships
    are removed with the org)."""
    await require_super_admin(request)
    await _require_org(conn, organization_id)
    if organization_id == "default":
        raise HTTPException(
            status_code=403, detail="The default organization cannot be deleted"
        )
    site_count = await conn.fetchval(
        'SELECT COUNT(*) FROM sites WHERE "orgId" = $1', organization_id
    )
    if site_count:
        raise HTTPException(
            status_code=409,
            detail=f"Organization still has {site_count} site(s); move or delete them first",
        )
    await conn.execute("DELETE FROM organizations WHERE id = $1", organization_id)
    return {"success": True}


@router.get("/{organization_id}/members", dependencies=[Depends(reject_limited_token)])
async def list_members(
    organization_id: str,
    request: Request,
    conn: asyncpg.Connection = Depends(org_conn_admin),
):
    """Members of an organization."""
    await require_super_admin(request)
    await _require_org(conn, organization_id)
    rows = await conn.fetch(
        """
        SELECT m."userId", m."orgRole", m."createdAt", u.email, u.name
        FROM org_memberships m
        JOIN users u ON u.id = m."userId"
        WHERE m."orgId" = $1
        ORDER BY u.email
        """,
        organization_id,
    )
    return {
        "members": [
            {
                "userId": r["userId"],
                "email": r["email"],
                "name": r["name"],
                "orgRole": r["orgRole"],
                "createdAt": _iso(r["createdAt"]),
            }
            for r in rows
        ]
    }


@router.post("/{organization_id}/members", dependencies=[Depends(require_browser_login)])
async def add_member(
    organization_id: str,
    body: MemberAddInput,
    request: Request,
    conn: asyncpg.Connection = Depends(org_conn_admin),
):
    """Add a user to the organization with a role."""
    await require_super_admin(request)
    await _require_org(conn, organization_id)
    if body.orgRole not in _ORG_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid orgRole: {body.orgRole}")
    if not await conn.fetchval("SELECT 1 FROM users WHERE id = $1", body.userId):
        raise HTTPException(status_code=404, detail="User not found")
    membership_id = "om_" + "".join(
        secrets.choice(_SUFFIX_ALPHABET) for _ in range(24)
    )
    try:
        await conn.execute(
            """
            INSERT INTO org_memberships (id, "userId", "orgId", "orgRole",
                                         "createdAt", "updatedAt")
            VALUES ($1, $2, $3, $4::"OrgRole", NOW(), NOW())
            """,
            membership_id,
            body.userId,
            organization_id,
            body.orgRole,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(
            status_code=409, detail="User is already a member of this organization"
        )
    return {"success": True}


async def _would_orphan_owner(
    conn: asyncpg.Connection,
    organization_id: str,
    user_id: str,
    removing: bool = False,
) -> bool:
    """True if the operation would take the last OWNER from an organization
    that keeps members.

    Demoting the sole OWNER always does (they remain as an owner-less
    member — the old member_count > 1 boundary let a solo owner demote
    themselves into exactly that state). Removing the sole OWNER only
    does while other members remain; removing the last member empties the
    org, which is valid.

    Holds the organization's row until the caller's transaction ends, so two
    requests that each take one of two owners cannot both pass."""
    await conn.execute(
        "SELECT 1 FROM organizations WHERE id = $1 FOR UPDATE", organization_id)
    is_owner = await conn.fetchval(
        'SELECT 1 FROM org_memberships WHERE "orgId" = $1 AND "userId" = $2'
        ' AND "orgRole" = \'OWNER\'',
        organization_id,
        user_id,
    )
    if not is_owner:
        return False
    owner_count = await conn.fetchval(
        "SELECT COUNT(*) FROM org_memberships"
        " WHERE \"orgId\" = $1 AND \"orgRole\" = 'OWNER'",
        organization_id,
    )
    if owner_count > 1:
        return False
    if removing:
        member_count = await conn.fetchval(
            'SELECT COUNT(*) FROM org_memberships WHERE "orgId" = $1',
            organization_id,
        )
        return member_count > 1
    return True


@router.patch("/{organization_id}/members/{user_id}", dependencies=[Depends(require_browser_login)])
async def set_member_role(
    organization_id: str,
    user_id: str,
    body: MemberRoleInput,
    request: Request,
    conn: asyncpg.Connection = Depends(org_conn_admin),
):
    """Change a member's role."""
    await require_super_admin(request)
    if body.orgRole not in _ORG_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid orgRole: {body.orgRole}")
    existing = await conn.fetchrow(
        'SELECT "orgRole" FROM org_memberships WHERE "orgId" = $1 AND "userId" = $2',
        organization_id,
        user_id,
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Membership not found")
    if body.orgRole != "OWNER" and await _would_orphan_owner(conn, organization_id, user_id):
        raise HTTPException(
            status_code=409,
            detail="Organization must keep at least one owner",
        )
    await conn.execute(
        'UPDATE org_memberships SET "orgRole" = $3::"OrgRole", "updatedAt" = NOW()'
        ' WHERE "orgId" = $1 AND "userId" = $2',
        organization_id,
        user_id,
        body.orgRole,
    )
    return {"success": True}


@router.delete("/{organization_id}/members/{user_id}", dependencies=[Depends(require_browser_login)])
async def remove_member(
    organization_id: str,
    user_id: str,
    request: Request,
    conn: asyncpg.Connection = Depends(org_conn_admin),
):
    """Remove a user from the organization."""
    await require_super_admin(request)
    if not await conn.fetchval(
        'SELECT 1 FROM org_memberships WHERE "orgId" = $1 AND "userId" = $2',
        organization_id,
        user_id,
    ):
        raise HTTPException(status_code=404, detail="Membership not found")
    if await _would_orphan_owner(conn, organization_id, user_id, removing=True):
        raise HTTPException(
            status_code=409,
            detail="Organization must keep at least one owner",
        )
    await conn.execute(
        'DELETE FROM org_memberships WHERE "orgId" = $1 AND "userId" = $2',
        organization_id,
        user_id,
    )
    await revocation_bus.emit(conn, "user", user_id)
    return {"success": True}
