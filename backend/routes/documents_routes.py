"""Document Center: SOGs, policies and department documents with optional 'read and understood' sign-off."""
import uuid
from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from auth import get_current_user
from database import db
from models import UserRole
from tenant_utils import add_tenant_to_query, get_tenant_id

router = APIRouter(prefix="/documents", tags=["Document Center"])

CATEGORIES = ["SOG", "Policy", "General Order", "Memo", "Form", "Training Material", "Other"]
FILE_TYPES = {
    "application/pdf": "pdf", "application/msword": "doc", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "text/plain": "txt",
}
MAX_BYTES = 20 * 1024 * 1024
MANAGER_ROLES = (UserRole.ADMIN, UserRole.BATTALION_CHIEF)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def get_settings(tid: Optional[str]) -> dict:
    t = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.documents": 1}) if tid else None
    s = ((t or {}).get("settings") or {}).get("documents") or {}
    return {"ack_enabled": s.get("ack_enabled", True), "manager_ids": s.get("manager_ids", []), "categories": s.get("categories") or CATEGORIES,
            "overdue_mode": s.get("overdue_mode", "due_date"), "weekly_reminders": s.get("weekly_reminders", True)}


async def me_person(user: dict) -> Optional[dict]:
    return await db.personnel.find_one(add_tenant_to_query({"payroll_number": user.get("payroll_number")}, user), {"_id": 0, "id": 1, "name": 1})


async def access(user: dict) -> dict:
    from routes.modules_routes import require_module
    await require_module(user, "documents")
    s = await get_settings(get_tenant_id(user))
    me = await me_person(user)
    admin = bool(user.get("_is_super_admin") or user.get("role") == UserRole.ADMIN)
    manage = admin or user.get("role") in MANAGER_ROLES or bool(me and me["id"] in s["manager_ids"])
    return {"settings": s, "me": me, "admin": admin, "manage": manage}


def public(d: dict) -> dict:
    return {k: v for k, v in d.items() if k not in ("storage_path", "tenant_id", "versions")}


async def _store(file: UploadFile, tid: str, doc_id: str, version: int) -> dict:
    from routes.platform_routes import put_object
    ctype = (file.content_type or "").lower()
    if ctype not in FILE_TYPES:
        raise HTTPException(status_code=400, detail="Upload a PDF, Word, Excel, PowerPoint, text file or a photo")
    if file.size and file.size > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File too large — 20 MB max")
    data = await file.read(MAX_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="The file is empty")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File too large — 20 MB max")
    path = f"bc-staffing/documents/{tid or 'default'}/{doc_id}/v{version}.{FILE_TYPES[ctype]}"
    try:
        put_object(path, data, ctype)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not store the file: {e}")
    return {"storage_path": path, "content_type": ctype, "size": len(data), "file_name": (file.filename or f"document.{FILE_TYPES[ctype]}")[:150]}


async def _notify_all(tid: str, doc: dict, ack: bool, updated: bool):
    from routes.user_notifications_routes import create_notification_for_personnel
    verb = "updated" if updated else "posted"
    title = f"{doc['category']} {verb}: {doc['title']}"
    msg = f"{doc['title']} was {verb} in the Document Center." + (" Please read it and confirm 'Read and understood'." if ack else "")
    async for p in db.personnel.find({"tenant_id": tid, "is_active": {"$ne": False}}, {"_id": 0, "id": 1}):
        await create_notification_for_personnel(p["id"], title, msg, "document", f"/documents?doc={doc['id']}", "Open document", {"document_id": doc["id"]}, tid)


# ---------- settings ----------

class SettingsIn(BaseModel):
    ack_enabled: bool = True
    manager_ids: List[str] = []
    overdue_mode: Literal["due_date", "unsigned"] = "due_date"
    weekly_reminders: bool = True


@router.get("/config")
async def config(user: dict = Depends(get_current_user)):
    a = await access(user)
    return {"categories": a["settings"]["categories"], "can_manage": a["manage"], "is_admin": a["admin"], "ack_enabled": a["settings"]["ack_enabled"],
            "manager_ids": a["settings"]["manager_ids"] if a["admin"] else [], "overdue_mode": a["settings"]["overdue_mode"],
            "weekly_reminders": a["settings"]["weekly_reminders"], "has_personnel": bool(a["me"]), "max_mb": MAX_BYTES // (1024 * 1024)}


@router.put("/settings")
async def save_settings(body: SettingsIn, user: dict = Depends(get_current_user)):
    if not (user.get("_is_super_admin") or user.get("role") == UserRole.ADMIN):
        raise HTTPException(status_code=403, detail="Only admins can change Document Center settings")
    tid = get_tenant_id(user)
    ids = [p["id"] async for p in db.personnel.find({"tenant_id": tid, "id": {"$in": body.manager_ids}}, {"_id": 0, "id": 1})]
    await db.tenants.update_one({"id": tid}, {"$set": {"settings.documents.ack_enabled": body.ack_enabled, "settings.documents.manager_ids": ids,
                                                     "settings.documents.overdue_mode": body.overdue_mode, "settings.documents.weekly_reminders": body.weekly_reminders}})
    return await get_settings(tid)


class TabIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    original: Optional[str] = None


class TabsIn(BaseModel):
    categories: List[TabIn] = Field(min_length=1, max_length=20)


@router.put("/categories")
async def save_categories(body: TabsIn, user: dict = Depends(get_current_user)):
    """Rename, add or remove Document Center tabs; renamed tabs carry their documents along."""
    if not (user.get("_is_super_admin") or user.get("role") == UserRole.ADMIN):
        raise HTTPException(status_code=403, detail="Only admins can change Document Center tabs")
    tid = get_tenant_id(user)
    current = (await get_settings(tid))["categories"]
    names = [c.name.strip() for c in body.categories]
    if any(not n for n in names) or len({n.lower() for n in names}) != len(names):
        raise HTTPException(status_code=400, detail="Each tab needs a different name")
    if "all" in {n.lower() for n in names}:
        raise HTTPException(status_code=400, detail='"All" is already used for the first tab')
    kept = {c.original for c in body.categories if c.original in current}
    for gone in [c for c in current if c not in kept]:
        n = await db.documents.count_documents({"tenant_id": tid, "category": gone, "archived": {"$ne": True}})
        if n:
            raise HTTPException(status_code=400, detail=f'Move or remove the {n} document{"s" if n != 1 else ""} in "{gone}" before deleting that tab')
    for c in body.categories:
        if c.original in current and c.original != c.name.strip():
            await db.documents.update_many({"tenant_id": tid, "category": c.original}, {"$set": {"category": c.name.strip()}})
    await db.tenants.update_one({"id": tid}, {"$set": {"settings.documents.categories": names}})
    return {"categories": names}


# ---------- documents ----------

@router.get("")
async def list_documents(user: dict = Depends(get_current_user)):
    a = await access(user)
    docs = await db.documents.find(add_tenant_to_query({"archived": {"$ne": True}}, user), {"_id": 0}).sort([("category", 1), ("title", 1)]).to_list(2000)
    mine = {}
    if a["me"]:
        async for k in db.document_acks.find({"tenant_id": get_tenant_id(user), "personnel_id": a["me"]["id"]}, {"_id": 0, "document_id": 1, "version": 1, "at": 1}):
            mine[(k["document_id"], k["version"])] = k["at"]
    ack_on = a["settings"]["ack_enabled"]
    return [{**public(d), "requires_ack": ack_on and d.get("requires_ack", True), "can_ack": bool(a["me"]), "my_ack_at": mine.get((d["id"], d["version"]))} for d in docs]


@router.post("")
async def upload_document(background: BackgroundTasks, file: UploadFile = File(...), title: str = Form(...), category: str = Form("SOG"),
                          number: str = Form(""), description: str = Form(""), effective_date: str = Form(""),
                          requires_ack: bool = Form(True), notify: bool = Form(True), due_date: str = Form(""), user: dict = Depends(get_current_user)):
    a = await access(user)
    if not a["manage"]:
        raise HTTPException(status_code=403, detail="Only document managers can upload")
    if category not in a["settings"]["categories"]:
        raise HTTPException(status_code=400, detail="Pick a category")
    if not title.strip():
        raise HTTPException(status_code=400, detail="Enter a title")
    tid = get_tenant_id(user)
    doc_id = str(uuid.uuid4())
    f = await _store(file, tid, doc_id, 1)
    doc = {"id": doc_id, "tenant_id": tid, "title": title.strip()[:150], "category": category, "number": number.strip()[:40],
           "description": description.strip()[:1000], "effective_date": effective_date[:10], "due_date": due_date[:10], "requires_ack": requires_ack, "version": 1,
           **f, "versions": [{"version": 1, **f, "uploaded_by": user.get("name"), "uploaded_at": now_iso()}],
           "uploaded_by": user.get("name"), "created_at": now_iso(), "updated_at": now_iso()}
    await db.documents.insert_one(dict(doc))
    if notify:
        background.add_task(_notify_all, tid, doc, requires_ack and a["settings"]["ack_enabled"], False)
    return public(doc)


class DocUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=150)
    category: str
    number: str = Field(default="", max_length=40)
    description: str = Field(default="", max_length=1000)
    effective_date: str = Field(default="", max_length=10)
    due_date: str = Field(default="", max_length=10)
    requires_ack: bool = True


async def _load(doc_id: str, user: dict) -> dict:
    d = await db.documents.find_one(add_tenant_to_query({"id": doc_id, "archived": {"$ne": True}}, user), {"_id": 0})
    if not d:
        raise HTTPException(status_code=404, detail="Document not found")
    return d


def _is_overdue(d: dict, mode: str) -> bool:
    if mode == "unsigned":
        return True
    return bool(d.get("due_date")) and d["due_date"] < datetime.now(timezone.utc).strftime("%Y-%m-%d")


async def _unsigned(d: dict) -> list:
    signed = {k["personnel_id"] async for k in db.document_acks.find({"tenant_id": d["tenant_id"], "document_id": d["id"], "version": d["version"]}, {"_id": 0, "personnel_id": 1})}
    people = await db.personnel.find({"tenant_id": d["tenant_id"], "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1}).to_list(3000)
    return [p for p in people if p["id"] not in signed], len(people)


@router.get("/tracker")
async def tracker(user: dict = Depends(get_current_user)):
    """Every document needing sign-off with percent signed and who is overdue."""
    a = await access(user)
    if not a["manage"]:
        raise HTTPException(status_code=403, detail="Only document managers can see the sign-off tracker")
    s = a["settings"]
    if not s["ack_enabled"]:
        return {"ack_enabled": False, "documents": []}
    out = []
    async for d in db.documents.find(add_tenant_to_query({"archived": {"$ne": True}, "requires_ack": {"$ne": False}}, user), {"_id": 0}).sort("updated_at", -1):
        unsigned, total = await _unsigned(d)
        overdue = _is_overdue(d, s["overdue_mode"])
        out.append({"id": d["id"], "title": d["title"], "number": d.get("number", ""), "category": d["category"], "version": d["version"], "due_date": d.get("due_date", ""),
                    "total": total, "signed": total - len(unsigned), "percent": round(100 * (total - len(unsigned)) / total) if total else 100,
                    "overdue": len(unsigned) if overdue else 0, "last_reminded_at": d.get("last_reminded_at")})
    return {"ack_enabled": True, "overdue_mode": s["overdue_mode"], "weekly_reminders": s["weekly_reminders"], "documents": out}


async def _remind(d: dict, people: list, by: str):
    from routes.user_notifications_routes import create_notification_for_personnel
    due = f" It was due {d['due_date']}." if d.get("due_date") else ""
    for p in people:
        await create_notification_for_personnel(p["id"], f"Sign-off needed: {d['title']}", f"Please read {d['title']} in the Document Center and confirm 'Read and understood'.{due}",
                                                "document", f"/documents?doc={d['id']}", "Open document", {"document_id": d["id"]}, d["tenant_id"])
    await db.documents.update_one({"id": d["id"]}, {"$set": {"last_reminded_at": now_iso(), "last_reminded_by": by}})


@router.post("/{doc_id}/remind")
async def remind(doc_id: str, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    a = await access(user)
    if not a["manage"]:
        raise HTTPException(status_code=403, detail="Only document managers can send reminders")
    d = await _load(doc_id, user)
    if not (a["settings"]["ack_enabled"] and d.get("requires_ack", True)):
        raise HTTPException(status_code=400, detail="This document doesn't need a sign-off")
    if not _is_overdue(d, a["settings"]["overdue_mode"]):
        raise HTTPException(status_code=400, detail="Nobody is overdue yet — the due date hasn't passed")
    unsigned, _ = await _unsigned(d)
    background.add_task(_remind, d, unsigned, user.get("name") or "admin")
    return {"sent": len(unsigned)}


async def send_weekly_reminders() -> dict:
    """Cron: one email per overdue member listing every document they still need to sign."""
    from routes.user_notifications_routes import create_notification_for_personnel
    sent = 0
    async for t in db.tenants.find({"is_active": {"$ne": False}, "settings.disabled_modules": {"$ne": "documents"}}, {"_id": 0, "id": 1}):
        s = await get_settings(t["id"])
        if not (s["ack_enabled"] and s["weekly_reminders"]):
            continue
        owed = {}
        async for d in db.documents.find({"tenant_id": t["id"], "archived": {"$ne": True}, "requires_ack": {"$ne": False}}, {"_id": 0}):
            if not _is_overdue(d, s["overdue_mode"]):
                continue
            for p in (await _unsigned(d))[0]:
                owed.setdefault(p["id"], []).append(d["title"])
        for pid, titles in owed.items():
            await create_notification_for_personnel(pid, f"{len(titles)} document{'s' if len(titles) != 1 else ''} waiting for your sign-off",
                                                    "Please read and confirm 'Read and understood' in the Document Center: " + "; ".join(titles[:10]) + ("…" if len(titles) > 10 else ""),
                                                    "document", "/documents", "Open Document Center", {}, t["id"])
            sent += 1
    return {"sent": sent}


@router.put("/{doc_id}")
async def update_document(doc_id: str, body: DocUpdate, user: dict = Depends(get_current_user)):
    a = await access(user)
    if not a["manage"]:
        raise HTTPException(status_code=403, detail="Only document managers can edit")
    if body.category not in a["settings"]["categories"]:
        raise HTTPException(status_code=400, detail="Pick a category")
    await _load(doc_id, user)
    await db.documents.update_one({"id": doc_id}, {"$set": {**body.model_dump(), "title": body.title.strip(), "updated_at": now_iso()}})
    return public(await _load(doc_id, user))


@router.post("/{doc_id}/file")
async def replace_file(doc_id: str, background: BackgroundTasks, file: UploadFile = File(...), notify: bool = Form(True), user: dict = Depends(get_current_user)):
    """New version: earlier sign-offs no longer count, members confirm again."""
    a = await access(user)
    if not a["manage"]:
        raise HTTPException(status_code=403, detail="Only document managers can upload")
    d = await _load(doc_id, user)
    v = d["version"] + 1
    f = await _store(file, d["tenant_id"], doc_id, v)
    await db.documents.update_one({"id": doc_id}, {"$set": {**f, "version": v, "updated_at": now_iso()},
                                                   "$push": {"versions": {"version": v, **f, "uploaded_by": user.get("name"), "uploaded_at": now_iso()}}})
    d = await _load(doc_id, user)
    if notify:
        background.add_task(_notify_all, d["tenant_id"], d, d.get("requires_ack", True) and a["settings"]["ack_enabled"], True)
    return public(d)


@router.delete("/{doc_id}")
async def archive_document(doc_id: str, user: dict = Depends(get_current_user)):
    a = await access(user)
    if not a["manage"]:
        raise HTTPException(status_code=403, detail="Only document managers can remove documents")
    await _load(doc_id, user)
    await db.documents.update_one({"id": doc_id}, {"$set": {"archived": True, "archived_by": user.get("name"), "archived_at": now_iso()}})
    return {"ok": True}


@router.get("/{doc_id}/file")
async def download(doc_id: str, user: dict = Depends(get_current_user)):
    from routes.platform_routes import get_object
    from routes.modules_routes import require_module
    await require_module(user, "documents")
    d = await _load(doc_id, user)
    try:
        data, _ = get_object(d["storage_path"])
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not load the file: {e}")
    safe = "".join(ch for ch in d["file_name"] if ch.isalnum() or ch in " ._-")[:120] or "document"
    return Response(content=data, media_type=d["content_type"], headers={"Content-Disposition": f'inline; filename="{safe}"', "Cache-Control": "private, no-store"})


@router.post("/{doc_id}/ack")
async def acknowledge(doc_id: str, user: dict = Depends(get_current_user)):
    a = await access(user)
    d = await _load(doc_id, user)
    if not a["me"]:
        raise HTTPException(status_code=400, detail="Your login isn't linked to a personnel record")
    if not (a["settings"]["ack_enabled"] and d.get("requires_ack", True)):
        raise HTTPException(status_code=400, detail="This document doesn't need a sign-off")
    key = {"tenant_id": d["tenant_id"], "document_id": doc_id, "version": d["version"], "personnel_id": a["me"]["id"]}
    at = now_iso()
    await db.document_acks.update_one(key, {"$setOnInsert": {**key, "name": a["me"]["name"], "at": at}}, upsert=True)
    k = await db.document_acks.find_one(key, {"_id": 0, "at": 1})
    return {"ok": True, "at": k["at"]}


@router.get("/{doc_id}/acks")
async def ack_status(doc_id: str, user: dict = Depends(get_current_user)):
    a = await access(user)
    if not a["manage"]:
        raise HTTPException(status_code=403, detail="Only document managers can see sign-offs")
    d = await _load(doc_id, user)
    signed = {k["personnel_id"]: k["at"] async for k in db.document_acks.find({"tenant_id": d["tenant_id"], "document_id": doc_id, "version": d["version"]}, {"_id": 0})}
    people = await db.personnel.find({"tenant_id": d["tenant_id"], "is_active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "shift": 1, "station_id": 1}).sort("name", 1).to_list(3000)
    rows = [{**p, "signed_at": signed.get(p["id"])} for p in people]
    return {"version": d["version"], "signed": sum(1 for r in rows if r["signed_at"]), "total": len(rows), "members": rows}
