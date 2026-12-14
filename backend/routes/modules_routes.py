"""Module hub: the products a member chooses from after signing in (Super Admin manages the list)."""
import uuid
from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from auth import get_current_user, require_super_admin
from database import db

router = APIRouter(tags=["Module Hub"])

DEFAULTS = [
    {"key": "staffing", "name": "BC Staffing 360 Platform", "description": "Daily worksheet, staffing, leave, overtime and personnel", "icon": "layout-grid", "link": "/dashboard", "status": "live"},
    {"key": "command", "name": "Command", "description": "Tactical worksheet, ICS forms and incident sketch", "icon": "flame", "link": "/command/tactical", "status": "live"},
    {"key": "apparatus_checks", "name": "Apparatus Checks", "description": "Daily rig checks, air fills, supplies and narcotics", "icon": "truck", "link": "/personnel/truck-checks", "status": "live"},
    {"key": "training", "name": "Training", "description": "Training records, hours and certifications", "icon": "graduation-cap", "link": "/training", "status": "live"},
    {"key": "preplans", "name": "Pre-Plans", "description": "Building pre-incident plans and hazards", "icon": "map", "link": "", "status": "coming_soon"},
    {"key": "documents", "name": "Document Center", "description": "SOGs, policies and department documents", "icon": "folder-open", "link": "/documents", "status": "live"},
]


class ModuleIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    description: str = Field(default="", max_length=160)
    icon: str = Field(default="layout-grid", max_length=40)
    link: str = Field(default="", max_length=500)
    status: Literal["live", "coming_soon"] = "coming_soon"
    available_to: Literal["all", "selected"] = "all"
    tenant_ids: List[str] = []
    order: int = 0

    @field_validator("link")
    @classmethod
    def safe_link(cls, v: str) -> str:
        v = v.strip()
        if v and not ((v.startswith("/") and not v.startswith("//")) or v.startswith("https://")):
            raise ValueError("Link must be a page in the app (starting with /) or an https:// address")
        return v


async def _all() -> list:
    if await db.platform_modules.count_documents({}) == 0:
        now = datetime.now(timezone.utc).isoformat()
        for i, d in enumerate(DEFAULTS):
            await db.platform_modules.update_one({"key": d["key"]}, {"$setOnInsert": {
                **d, "id": str(uuid.uuid4()), "builtin": True, "available_to": "all", "tenant_ids": [], "order": i, "created_at": now}}, upsert=True)
    for key, link in (("training", "/training"), ("documents", "/documents")):
        await db.platform_modules.update_one({"key": key, "link": ""}, {"$set": {"link": link, "status": "live"}})
    return await db.platform_modules.find({"archived": {"$ne": True}}, {"_id": 0}).sort("order", 1).to_list(100)


def _allowed(m: dict, tid: Optional[str], disabled: list) -> bool:
    if m.get("key") in disabled:
        return False
    return m.get("available_to") == "all" or tid in (m.get("tenant_ids") or [])


async def _disabled(tid: Optional[str]) -> list:
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.disabled_modules": 1}) if tid else None
    return ((t or {}).get("settings") or {}).get("disabled_modules") or []


async def require_module(user: dict, key: str):
    """403 when Super Admin has turned this module off for the member's department."""
    if user.get("_is_super_admin"):
        return
    tid = user.get("_tenant_id") or user.get("tenant_id")
    m = await db.platform_modules.find_one({"key": key, "archived": {"$ne": True}}, {"_id": 0})
    if m and not _allowed(m, tid, await _disabled(tid)):
        raise HTTPException(status_code=403, detail="This module isn't turned on for your department")


@router.get("/modules")
async def my_modules(user: dict = Depends(get_current_user)):
    """Every tile for the hub; can_open says whether this member's department has it."""
    tid, sa = user.get("_tenant_id") or user.get("tenant_id"), user.get("_is_super_admin")
    disabled = await _disabled(tid)
    out = []
    for m in await _all():
        allowed = sa or _allowed(m, tid, disabled)
        live = m.get("status") == "live" and bool(m.get("link"))
        out.append({k: m.get(k) for k in ("id", "key", "name", "description", "icon", "link", "status")} | {
            "can_open": bool(live and allowed),
            "locked_reason": "" if live and allowed else ("Coming soon" if not live else "Not enabled for your department")})
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "name": 1, "settings.logo_url": 1, "settings.email_branding.display_name": 1}) if tid else None
    st = (t or {}).get("settings") or {}
    src = st.get("logo_url") or ""
    logo = src if src.startswith("https://") else (f"/api/public/tenant-logo/{tid}.png" if src.startswith("data:image") else "")
    name = ((st.get("email_branding") or {}).get("display_name") or "").strip() or (t or {}).get("name", "")
    return {"department": {"name": name, "logo": logo}, "modules": out}


@router.get("/platform/modules")
async def list_modules(_: dict = Depends(require_super_admin())):
    return await _all()


@router.post("/platform/modules")
async def add_module(body: ModuleIn, _: dict = Depends(require_super_admin())):
    existing = await _all()
    doc = body.model_dump() | {"id": str(uuid.uuid4()), "key": f"custom_{uuid.uuid4().hex[:8]}", "builtin": False,
                               "created_at": datetime.now(timezone.utc).isoformat()}
    if not body.order:
        doc["order"] = len(existing)
    await db.platform_modules.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.put("/platform/modules/{module_id}")
async def update_module(module_id: str, body: ModuleIn, _: dict = Depends(require_super_admin())):
    r = await db.platform_modules.update_one({"id": module_id, "archived": {"$ne": True}}, {"$set": body.model_dump()})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Module not found")
    m = await db.platform_modules.find_one({"id": module_id}, {"_id": 0})
    if body.available_to == "selected" and body.tenant_ids:
        await db.tenants.update_many({"id": {"$in": body.tenant_ids}}, {"$pull": {"settings.disabled_modules": m["key"]}})
    return m


@router.delete("/platform/modules/{module_id}")
async def delete_module(module_id: str, _: dict = Depends(require_super_admin())):
    m = await db.platform_modules.find_one({"id": module_id, "archived": {"$ne": True}}, {"_id": 0, "builtin": 1})
    if not m:
        raise HTTPException(status_code=404, detail="Module not found")
    if m.get("builtin"):
        raise HTTPException(status_code=400, detail="Built-in modules can't be deleted; mark them Coming soon or limit them to selected departments instead")
    await db.platform_modules.update_one({"id": module_id}, {"$set": {"archived": True, "archived_at": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True}


# ---------- Super Admin: one department's modules and module settings ----------

class TrainingIn(BaseModel):
    entry_mode: Optional[Literal["members", "officers"]] = None
    cert_reminders: Optional[bool] = None
    pace_enabled: Optional[bool] = None
    officers_department_view: Optional[bool] = None
    tcfp_enabled: Optional[bool] = None


class DocumentsIn(BaseModel):
    ack_enabled: Optional[bool] = None


class TenantModulesIn(BaseModel):
    enabled: dict[str, bool] = {}
    training: Optional[TrainingIn] = None
    documents: Optional[DocumentsIn] = None


TRAINING_KEYS = {"entry_mode": str, "cert_reminders": bool, "pace_enabled": bool, "officers_department_view": bool, "tcfp_enabled": bool}


@router.get("/platform/tenants/{tenant_id}/modules")
async def tenant_modules(tenant_id: str, _: dict = Depends(require_super_admin())):
    from routes.training_routes import get_settings as training_settings
    from routes.documents_routes import get_settings as doc_settings
    if not await db.tenants.find_one({"id": tenant_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Tenant not found")
    disabled = await _disabled(tenant_id)
    mods = [{"id": m["id"], "key": m["key"], "name": m["name"], "icon": m.get("icon"), "status": m.get("status"),
             "enabled": _allowed(m, tenant_id, disabled)} for m in await _all()]
    t, d = await training_settings(tenant_id), await doc_settings(tenant_id)
    return {"modules": mods, "training": {k: t[k] for k in TRAINING_KEYS}, "documents": {"ack_enabled": d["ack_enabled"]}}


@router.put("/platform/tenants/{tenant_id}/modules")
async def save_tenant_modules(tenant_id: str, body: TenantModulesIn, _: dict = Depends(require_super_admin())):
    if not await db.tenants.find_one({"id": tenant_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Tenant not found")
    disabled = set(await _disabled(tenant_id))
    for m in await _all():
        if m["key"] not in body.enabled:
            continue
        on = bool(body.enabled[m["key"]])
        if on:
            disabled.discard(m["key"])
            if m.get("available_to") == "selected":
                await db.platform_modules.update_one({"id": m["id"]}, {"$addToSet": {"tenant_ids": tenant_id}})
        else:
            disabled.add(m["key"])
    upd = {"settings.disabled_modules": sorted(disabled), "settings.modules_reviewed": True}
    for k, v in (body.training.model_dump(exclude_none=True) if body.training else {}).items():
        upd[f"settings.training.{k}"] = v
    if body.documents and body.documents.ack_enabled is not None:
        upd["settings.documents.ack_enabled"] = body.documents.ack_enabled
    await db.tenants.update_one({"id": tenant_id}, {"$set": upd})
    return await tenant_modules(tenant_id)
