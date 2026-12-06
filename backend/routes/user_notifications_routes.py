"""
User Notifications routes - Personal notifications for users (Multi-tenant enabled)
"""
from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from typing import List, Optional
from datetime import datetime, timezone
from pydantic import BaseModel
import uuid
import os
import logging

from database import db
from auth import get_current_user
from tenant_utils import get_tenant_id, add_tenant_to_query, add_tenant_to_doc

router = APIRouter(tags=["User Notifications"])


class NotificationCreate(BaseModel):
    user_id: str
    title: str
    message: str
    type: str  # 'info', 'overtime', 'assignment', 'personnel_update'
    link: Optional[str] = None
    link_label: Optional[str] = None
    metadata: Optional[dict] = None


class NotificationResponse(BaseModel):
    id: str
    user_id: str
    title: str
    message: str
    type: str
    link: Optional[str] = None
    link_label: Optional[str] = None
    metadata: Optional[dict] = None
    is_read: bool
    created_at: str


# ===================== NOTIFICATION ROUTES =====================

@router.get("/user-notifications", response_model=List[NotificationResponse])
async def get_user_notifications(
    limit: int = 50,
    unread_only: bool = False,
    current_user: dict = Depends(get_current_user)
):
    """Get notifications for the current user"""
    tenant_id = get_tenant_id(current_user)
    query = {"user_id": current_user["id"]}
    if tenant_id:
        query["tenant_id"] = tenant_id
    if unread_only:
        query["is_read"] = False
    
    notifications = await db.user_notifications.find(
        query, 
        {"_id": 0}
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    return notifications


@router.get("/user-notifications/unread-count")
async def get_unread_count(current_user: dict = Depends(get_current_user)):
    """Get count of unread notifications"""
    tenant_id = get_tenant_id(current_user)
    query = {"user_id": current_user["id"], "is_read": False}
    if tenant_id:
        query["tenant_id"] = tenant_id
    count = await db.user_notifications.count_documents(query)
    return {"count": count}


@router.put("/user-notifications/{notification_id}/read")
async def mark_notification_read(
    notification_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Mark a single notification as read"""
    tenant_id = get_tenant_id(current_user)
    query = {"id": notification_id, "user_id": current_user["id"]}
    if tenant_id:
        query["tenant_id"] = tenant_id
    result = await db.user_notifications.update_one(
        query,
        {"$set": {"is_read": True, "read_at": datetime.now(timezone.utc).isoformat()}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"message": "Notification marked as read"}


@router.put("/user-notifications/read-all")
async def mark_all_notifications_read(current_user: dict = Depends(get_current_user)):
    """Mark all notifications as read for current user"""
    tenant_id = get_tenant_id(current_user)
    query = {"user_id": current_user["id"], "is_read": False}
    if tenant_id:
        query["tenant_id"] = tenant_id
    result = await db.user_notifications.update_many(
        query,
        {"$set": {"is_read": True, "read_at": datetime.now(timezone.utc).isoformat()}}
    )
    return {"message": f"Marked {result.modified_count} notifications as read"}


@router.delete("/user-notifications/clear-all")
async def clear_all_notifications(current_user: dict = Depends(get_current_user)):
    """Clear all notifications for current user"""
    tenant_id = get_tenant_id(current_user)
    query = {"user_id": current_user["id"]}
    if tenant_id:
        query["tenant_id"] = tenant_id
    result = await db.user_notifications.delete_many(query)
    return {"message": f"Deleted {result.deleted_count} notifications"}


@router.delete("/user-notifications/{notification_id}")
async def delete_notification(
    notification_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Delete a notification"""
    tenant_id = get_tenant_id(current_user)
    query = {"id": notification_id, "user_id": current_user["id"]}
    if tenant_id:
        query["tenant_id"] = tenant_id
    result = await db.user_notifications.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"message": "Notification deleted"}


# ===================== HELPER FUNCTION TO CREATE NOTIFICATIONS =====================

from websocket_manager import manager

logger = logging.getLogger("notifications")

async def create_notification(
    user_id: str,
    title: str,
    message: str,
    notification_type: str,
    link: str = None,
    link_label: str = None,
    metadata: dict = None,
    tenant_id: str = None,
    email: bool = True,
    email_actions: list = None,
    attachments: list = None
):
    """Helper function to create a notification for a user (email=False when the caller emails on its own).
    email_actions: [{"label", "url", "color"}] one-tap buttons rendered in the email copy only."""
    notification_id = str(uuid.uuid4())
    notification_doc = {
        "id": notification_id,
        "user_id": user_id,
        "title": title,
        "message": message,
        "type": notification_type,
        "link": link,
        "link_label": link_label,
        "metadata": metadata or {},
        "is_read": False,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    # Add tenant_id if provided
    if tenant_id:
        notification_doc["tenant_id"] = tenant_id
    
    await db.user_notifications.insert_one(notification_doc)
    notification_doc.pop("_id", None)
    
    # Broadcast via WebSocket for instant bell update
    try:
        await manager.send_user_notification(user_id, notification_doc)
    except Exception:
        pass  # Non-critical if WS fails

    # Mirror to email when the user has an address on file (and hasn't turned email off)
    try:
        if email:
            await _email_copy(user_id, title, message, notification_type, link, link_label, email_actions, attachments)
    except Exception as e:
        logger.warning("notification email skipped for %s: %s", user_id, e)
    
    return notification_id


async def _email_copy(user_id, title, message, notification_type, link, link_label, actions=None, attachments=None):
    from html import escape
    from services import mailer
    if not mailer.configured():
        return
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "email": 1, "name": 1, "is_active": 1, "email_notifications": 1})
    if not user or not user.get("email") or user.get("is_active") is False or user.get("email_notifications") is False:
        return
    body = f"<p style='font-size:15px'><b>{escape(title)}</b></p><p>{escape(message).replace(chr(10), '<br>')}</p>"
    btn = "display:inline-block;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold;margin-right:10px"
    if actions:
        body += "<p>" + "".join(f"<a href='{escape(a['url'])}' style='{btn};background:{a.get('color', '#b91c1c')}'>{escape(a['label'])}</a>" for a in actions if a.get("url", "").startswith("https://")) + "</p>"
        body += "<p style='color:#666;font-size:12px'>One tap records your decision — no sign-in needed. Links expire in 14 days or once the request is decided.</p>"
    if any(a["filename"].endswith(".ics") for a in attachments or []):
        body += "<p style='font-size:13px'><b>Add to your calendar:</b> open the attached calendar file (.ics) on your phone or laptop and tap <i>Add</i>. It works with iPhone, Android, Outlook and Google Calendar.</p>"
    base = (os.environ.get("APP_PUBLIC_URL") or "").rstrip("/")
    if link and base.startswith("https://"):
        body += f"<p><a href='{escape(base + link)}' style='{btn};background:#374151'>{escape(link_label or 'Open in BC Staffing 360')}</a></p>"
    elif link_label:
        body += f"<p style='color:#666;font-size:12px'>Open BC Staffing 360 → {escape(link_label)}</p>"
    r = await mailer.send_email(to=user["email"], recipient_name=user.get("name") or "", subject=f"{title} · BC Staffing 360", html=mailer.wrap_html(user.get("name") or "", body), attachments=attachments)
    if not r["success"]:
        logger.warning("notification email to user %s failed: %s", user_id, r.get("error"))


async def create_notification_for_personnel(
    personnel_id: str,
    title: str,
    message: str,
    notification_type: str,
    link: str = None,
    link_label: str = None,
    metadata: dict = None,
    tenant_id: str = None,
    attachments: list = None,
    email: bool = True
):
    """Create notification for a personnel member by finding their user account"""
    # Find user by personnel_id or by payroll_number
    query = {"id": personnel_id}
    if tenant_id:
        query["tenant_id"] = tenant_id
    personnel = await db.personnel.find_one(query, {"_id": 0})
    if not personnel:
        return None
    
    user_query = {"payroll_number": personnel.get("payroll_number")}
    if tenant_id:
        user_query["tenant_id"] = tenant_id
    user = await db.users.find_one(user_query, {"_id": 0})
    if not user:
        return None
    
    return await create_notification(
        user_id=user["id"],
        title=title,
        message=message,
        notification_type=notification_type,
        link=link,
        link_label=link_label,
        metadata=metadata,
        tenant_id=tenant_id,
        attachments=attachments,
        email=email
    )


EMAIL_TOGGLES = ("riding_assignment", "leave_outlook", "overtime_changed")


async def email_toggles(tenant_id: Optional[str]) -> dict:
    """Department on/off switches for optional automatic emails (all on by default)."""
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.email_toggles": 1}) if tenant_id else None
    saved = ((t or {}).get("settings") or {}).get("email_toggles") or {}
    return {k: saved.get(k, True) for k in EMAIL_TOGGLES}
