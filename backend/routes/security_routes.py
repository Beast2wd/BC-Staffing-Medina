"""Security settings + Security Activity page (admins) and Super Admin control of the email code check."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import get_current_user, require_super_admin
from database import db
from models import UserRole
from services.security import security_cfg
from tenant_utils import get_tenant_id

router = APIRouter(prefix="/security", tags=["Security"])

KIND_LABELS = {
    "failed_login": "Failed sign-in", "lockout": "Account locked", "idle_lock": "Idle screen lock",
    "code_sent": "Email code sent", "code_wrong": "Wrong email code", "code_failed": "Email code blocked",
    "code_no_email": "No email on file", "cs_delete_code": "Deletion code verified",
}


def _admin(user: dict):
    if user.get("role") != UserRole.ADMIN and not user.get("_is_super_admin"):
        raise HTTPException(status_code=403, detail="Only a department Admin can view security settings")


class SecuritySettings(BaseModel):
    page_enabled: Optional[bool] = None
    alerts_enabled: Optional[bool] = None
    code_signin: Optional[bool] = None
    code_deletion: Optional[bool] = None


@router.get("/settings")
async def get_settings(user: dict = Depends(get_current_user)):
    cfg = await security_cfg(get_tenant_id(user))
    if user.get("role") != UserRole.ADMIN and not user.get("_is_super_admin"):
        return {"page_enabled": cfg["page_enabled"], "code_deletion": cfg["code_deletion"]}
    return cfg


@router.put("/settings")
async def put_settings(body: SecuritySettings, user: dict = Depends(get_current_user)):
    _admin(user)
    tid = get_tenant_id(user)
    cfg = await security_cfg(tid)
    upd = {f"settings.security.{k}": v for k, v in body.model_dump().items() if v is not None}
    if not cfg["email_code_allowed"] and (body.code_signin or body.code_deletion):
        raise HTTPException(status_code=403, detail="The email code check has been turned off for your department by the platform Super Admin")
    if upd:
        await db.tenants.update_one({"id": tid}, {"$set": upd})
    return await security_cfg(tid)


@router.get("/events")
async def events(kind: str = "", days: int = 7, user: dict = Depends(get_current_user)):
    _admin(user)
    from datetime import datetime, timedelta, timezone
    tid = get_tenant_id(user)
    since = (datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 90)))).isoformat()
    q = {"tenant_id": tid, "at": {"$gte": since}}
    if kind:
        q["kind"] = kind
    rows = await db.security_events.find(q, {"_id": 0}).sort("at", -1).to_list(500)
    counts = {}
    async for r in db.security_events.aggregate([{"$match": {"tenant_id": tid, "at": {"$gte": since}}}, {"$group": {"_id": "$kind", "n": {"$sum": 1}}}]):
        counts[r["_id"]] = r["n"]
    return {"events": [{**r, "label": KIND_LABELS.get(r["kind"], r["kind"])} for r in rows], "counts": counts, "labels": KIND_LABELS}


class AllowBody(BaseModel):
    email_code_allowed: bool


@router.get("/tenants/{tenant_id}")
async def sa_get(tenant_id: str, user: dict = Depends(require_super_admin())):
    return await security_cfg(tenant_id)


@router.put("/tenants/{tenant_id}")
async def sa_put(tenant_id: str, body: AllowBody, user: dict = Depends(require_super_admin())):
    upd = {"settings.security.email_code_allowed": body.email_code_allowed}
    if not body.email_code_allowed:
        upd.update({"settings.security.code_signin": False, "settings.security.code_deletion": False})
    res = await db.tenants.update_one({"id": tenant_id}, {"$set": upd})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return await security_cfg(tenant_id)
