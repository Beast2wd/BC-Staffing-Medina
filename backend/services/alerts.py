"""Central alert dispatch: in-app now; email / SMS are queued in `alert_outbox` and sent when a provider is wired up.
Every workflow that needs email/SMS later should call dispatch_alert() so the provider only has to be connected once."""
import logging
import uuid
from datetime import datetime, timezone
from typing import Iterable, List, Optional

from database import db
from routes.user_notifications_routes import create_notification

log = logging.getLogger("alerts")

DEFAULT_ROSTER = {"roles": ["battalion_chief", "admin"], "station_officers": True, "user_ids": [], "channels": {"inapp": True, "email": True, "sms": False}}
STATION_OFFICER_ROLES = ("captain", "lieutenant")


async def equipment_roster(tenant_id: Optional[str]) -> dict:
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.truck_checks.alert_roster": 1}) if tenant_id else None
    saved = (((t or {}).get("settings") or {}).get("truck_checks") or {}).get("alert_roster") or {}
    return {**DEFAULT_ROSTER, **saved, "channels": {**DEFAULT_ROSTER["channels"], **(saved.get("channels") or {})}}


async def roster_recipients(tenant_id: Optional[str], station_id: Optional[str], exclude_user_id: Optional[str] = None) -> List[dict]:
    """Users who get equipment alerts: roster roles + Captain/Lt assigned to that station + named people."""
    r = await equipment_roster(tenant_id)
    scope = {"tenant_id": tenant_id} if tenant_id else {}
    ors = []
    if r["roles"]:
        ors.append({"role": {"$in": r["roles"]}})
    if r["station_officers"] and station_id:
        ors.append({"role": {"$in": list(STATION_OFFICER_ROLES)}, "station_id": station_id})
    if r["user_ids"]:
        ors.append({"id": {"$in": r["user_ids"]}})
    if not ors:
        return []
    users = await db.users.find({**scope, "is_active": True, "$or": ors}, {"_id": 0, "id": 1, "name": 1, "email": 1, "phone_number": 1, "role": 1, "station_id": 1}).to_list(500)
    seen, out = set(), []
    for u in users:
        if u["id"] in seen or u["id"] == exclude_user_id:
            continue
        seen.add(u["id"])
        out.append(u)
    return out


async def dispatch_alert(tenant_id: Optional[str], *, kind: str, title: str, message: str, recipients: Iterable[dict], channels: Optional[dict] = None,
                         link: Optional[str] = None, link_label: Optional[str] = None, metadata: Optional[dict] = None) -> dict:
    """In-app immediately; email / SMS queued (and emailed now when SendGrid is configured). Returns delivery summary."""
    channels = channels or {"inapp": True, "email": False, "sms": False}
    now = datetime.now(timezone.utc).isoformat()
    summary = {"inapp": 0, "email": 0, "sms": 0, "recipients": []}
    for u in recipients:
        summary["recipients"].append(u.get("name"))
        if channels.get("inapp"):
            await create_notification(u["id"], title, message, kind, link, link_label, metadata, tenant_id, email=not (channels.get("email") and u.get("email")))
            summary["inapp"] += 1
        for ch, addr in (("email", u.get("email")), ("sms", u.get("phone_number"))):
            if channels.get(ch) and addr:
                doc = {"id": str(uuid.uuid4()), "tenant_id": tenant_id, "kind": kind, "channel": ch, "to": addr, "user_id": u["id"], "name": u.get("name"),
                       "subject": title, "body": message + (f"\n\n{link}" if link else ""), "status": "queued", "error": None, "created_at": now, "sent_at": None, "metadata": metadata or {}}
                if ch == "email":
                    await _try_email(doc)
                await db.alert_outbox.insert_one(dict(doc))
                summary[ch] += 1
    return summary


async def _try_email(doc: dict) -> None:
    try:
        from routes.notifications_routes import send_email_notification
        r = await send_email_notification(doc["to"], doc["subject"], doc["body"], doc.get("name") or "")
        if r.get("success"):
            doc["status"], doc["sent_at"] = "sent", datetime.now(timezone.utc).isoformat()
        else:
            doc["status"], doc["error"] = "queued", r.get("error")   # stays queued for when the provider is fixed/replaced
    except Exception as e:  # provider missing or misconfigured — keep it queued
        log.warning("email not sent (%s): %s", doc["to"], e)
        doc["status"], doc["error"] = "queued", str(e)[:300]
