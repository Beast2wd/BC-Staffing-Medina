"""Security: activity log, burst alerts to admins, and one-time email codes (sign-in + controlled-log deletions)."""
import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException

from database import db
from services import mailer

CODE_MINUTES = 10
CODE_MAX_TRIES = 5
BURST_FAILS = 10
BURST_WINDOW_MIN = 10
ALERT_COOLDOWN_MIN = 30
ALERT_TYPES = {"lockout", "failed_burst", "code_failed"}


def _now():
    return datetime.now(timezone.utc)


async def security_cfg(tenant_id: Optional[str]) -> dict:
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.security": 1}) if tenant_id else None
    s = ((t or {}).get("settings") or {}).get("security") or {}
    allowed = s.get("email_code_allowed", True)
    return {
        "page_enabled": bool(s.get("page_enabled")),
        "alerts_enabled": bool(s.get("alerts_enabled")),
        "email_code_allowed": allowed,
        "code_signin": bool(allowed and s.get("code_signin")),
        "code_deletion": bool(allowed and s.get("code_deletion")),
    }


async def user_email(user: dict) -> str:
    email = (user.get("email") or "").strip()
    if not email and user.get("payroll_number"):
        p = await db.personnel.find_one({"tenant_id": user.get("tenant_id"), "payroll_number": user["payroll_number"]}, {"_id": 0, "email": 1})
        email = ((p or {}).get("email") or "").strip()
    return email.lower()


def mask(email: str) -> str:
    name, _, dom = email.partition("@")
    return f"{name[:2]}{'•' * max(1, len(name) - 2)}@{dom}"


# ---------- activity log + alerts ----------
async def log_event(tenant_id: Optional[str], kind: str, *, user: Optional[dict] = None, login_id: str = "", ip: str = "", detail: str = ""):
    if not tenant_id:
        return
    doc = {"id": str(uuid.uuid4()), "tenant_id": tenant_id, "kind": kind, "at": _now().isoformat(),
           "user_id": (user or {}).get("id"), "name": (user or {}).get("name") or "", "rank": (user or {}).get("rank") or "",
           "login_id": login_id or (user or {}).get("payroll_number") or "", "ip": ip, "detail": detail[:300]}
    await db.security_events.insert_one(dict(doc))
    try:
        await _maybe_alert(tenant_id, kind, doc)
    except Exception:  # alerts never block sign-in
        pass


async def _maybe_alert(tenant_id: str, kind: str, doc: dict):
    if kind == "failed_login":
        since = (_now() - timedelta(minutes=BURST_WINDOW_MIN)).isoformat()
        n = await db.security_events.count_documents({"tenant_id": tenant_id, "kind": "failed_login", "at": {"$gte": since}})
        if n < BURST_FAILS:
            return
        kind, doc = "failed_burst", {**doc, "detail": f"{n} failed sign-ins in the last {BURST_WINDOW_MIN} minutes (latest: {doc.get('login_id')}, {doc.get('ip') or 'unknown address'})"}
    if kind not in ALERT_TYPES or not (await security_cfg(tenant_id))["alerts_enabled"]:
        return
    key = f"{tenant_id}:{kind}"
    last = await db.security_alert_state.find_one({"key": key}, {"_id": 0})
    if last and last.get("at") > (_now() - timedelta(minutes=ALERT_COOLDOWN_MIN)).isoformat():
        return
    await db.security_alert_state.update_one({"key": key}, {"$set": {"key": key, "at": _now().isoformat()}}, upsert=True)
    title = {"lockout": "Account locked after failed sign-ins", "failed_burst": "Burst of failed sign-ins", "code_failed": "Repeated wrong email codes"}[kind]
    who = doc.get("name") or doc.get("login_id") or "unknown"
    body = f"<p><b>{title}</b></p><p>Account: {who}<br>Address: {doc.get('ip') or 'unknown'}<br>Time: {doc['at'][:16].replace('T', ' ')} UTC</p><p>{doc.get('detail') or ''}</p><p>Review it under Tools › Security Activity. You can turn these emails off in Settings › Security.</p>"
    admins = await db.users.find({"tenant_id": tenant_id, "role": "admin", "is_active": {"$ne": False}}, {"_id": 0, "name": 1, "email": 1, "payroll_number": 1, "tenant_id": 1}).to_list(20)
    for a in admins:
        email = await user_email(a)
        if email:
            await mailer.send_email(to=email, recipient_name=a.get("name", ""), subject=f"BC Staffing 360 security alert: {title}", html=mailer.wrap_html(a.get("name", ""), body, "Security Alert"))


# ---------- one-time email codes ----------
def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


async def send_code(user: dict, purpose: str, ref: str = "", ip: str = "") -> dict:
    email = await user_email(user)
    if not email:
        await log_event(user.get("tenant_id"), "code_no_email", user=user, ip=ip, detail=purpose)
        raise HTTPException(status_code=403, detail="Your account has no email address on file, so a security code can't be sent. Ask an admin to add your email in User Management.")
    recent = await db.email_codes.find_one({"user_id": user["id"], "purpose": purpose, "ref": ref, "used": False, "tries": {"$lt": CODE_MAX_TRIES},
                                            "sent_at": {"$gte": (_now() - timedelta(seconds=30)).isoformat()}}, {"_id": 0, "id": 1})
    if recent:
        return {"code_id": recent["id"], "email_hint": mask(email), "reused": True}
    code = f"{secrets.randbelow(1000000):06d}"
    cid = str(uuid.uuid4())
    await db.email_codes.insert_one({"id": cid, "user_id": user["id"], "tenant_id": user.get("tenant_id"), "purpose": purpose, "ref": ref, "code_hash": _hash(code),
                                     "tries": 0, "used": False, "sent_at": _now().isoformat(), "expires_at": _now() + timedelta(minutes=CODE_MINUTES)})
    what = "sign in to BC Staffing 360" if purpose == "signin" else "delete a controlled substance log entry"
    html = mailer.wrap_html(user.get("name", ""), f"<p>Your security code to {what} is:</p><p style=\"font-size:28px;font-weight:700;letter-spacing:6px\">{code}</p><p>It expires in {CODE_MINUTES} minutes. If you didn't request this, tell your admin.</p>", "Security Code")
    res = await mailer.send_email(to=email, recipient_name=user.get("name", ""), subject=f"BC Staffing 360 security code: {code}", html=html)
    if not res.get("success"):
        raise HTTPException(status_code=502, detail=f"Could not send the security code email ({res.get('error') or 'email failed'})")
    await log_event(user.get("tenant_id"), "code_sent", user=user, ip=ip, detail=purpose)
    return {"code_id": cid, "email_hint": mask(email), "reused": False}


async def verify_code(user_id: str, code_id: str, code: str, purpose: str, ref: str = "", ip: str = "") -> dict:
    rec = await db.email_codes.find_one({"id": code_id, "user_id": user_id, "purpose": purpose, "ref": ref}, {"_id": 0})
    if not rec or rec.get("used"):
        raise HTTPException(status_code=400, detail="That code is no longer valid. Send a new one.")
    exp = rec["expires_at"] if rec["expires_at"].tzinfo else rec["expires_at"].replace(tzinfo=timezone.utc)
    if exp < _now() or rec.get("tries", 0) >= CODE_MAX_TRIES:
        raise HTTPException(status_code=400, detail="That code expired or had too many tries. Send a new one.")
    if not secrets.compare_digest(rec["code_hash"], _hash((code or "").strip())):
        await db.email_codes.update_one({"id": code_id}, {"$inc": {"tries": 1}})
        left = CODE_MAX_TRIES - rec.get("tries", 0) - 1
        u = await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "payroll_number": 1})
        await log_event(rec.get("tenant_id"), "code_failed" if left <= 0 else "code_wrong", user=u, ip=ip, detail=purpose)
        raise HTTPException(status_code=400, detail=f"Wrong code. {left} tr{'ies' if left != 1 else 'y'} left." if left > 0 else "Too many wrong codes. Send a new one.")
    await db.email_codes.update_one({"id": code_id}, {"$set": {"used": True}})
    return rec
