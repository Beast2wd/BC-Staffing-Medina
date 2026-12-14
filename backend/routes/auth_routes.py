"""
Authentication routes
"""
from fastapi import APIRouter, HTTPException, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel
from datetime import datetime, timezone, timedelta
import uuid
from typing import Optional

from database import db
from models import (
    UserRole, UserCreate, UserLogin, UserResponse, TokenResponse,
    PasswordChange, SetTemporaryPassword
)
from auth import (
    get_current_user, require_role, require_super_admin, hash_password, verify_password, create_token, decode_token, security
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15
IDLE_CHOICES = (15, 20, 30)


def _lock_key(tenant_id, login_id: str) -> str:
    return f"{tenant_id or '-'}:{(login_id or '').strip().lower()}"


async def _check_lockout(key: str):
    rec = await db.login_failures.find_one({"key": key}, {"_id": 0})
    until = rec and rec.get("locked_until")
    if until and datetime.fromisoformat(until) > datetime.now(timezone.utc):
        mins = max(1, int((datetime.fromisoformat(until) - datetime.now(timezone.utc)).total_seconds() // 60) + 1)
        raise HTTPException(status_code=429, detail=f"Too many failed sign-in attempts. This account is locked for {mins} more minute{'s' if mins != 1 else ''}.")


def client_ip(request: Optional[Request]) -> str:
    if not request:
        return ""
    fwd = request.headers.get("x-forwarded-for", "")
    return (fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else ""))[:64]


async def _record_failure(key: str, tenant_id=None, user=None, login_id="", ip=""):
    from services.security import log_event
    now = datetime.now(timezone.utc)
    rec = await db.login_failures.find_one({"key": key}, {"_id": 0}) or {}
    window_start = rec.get("first_at")
    fresh = not window_start or datetime.fromisoformat(window_start) < now - timedelta(minutes=LOCKOUT_MINUTES) or rec.get("locked_until")
    count = 1 if fresh else rec.get("count", 0) + 1
    upd = {"key": key, "count": count, "first_at": now.isoformat() if fresh else window_start, "last_at": now.isoformat(), "locked_until": None}
    if count >= MAX_FAILED_LOGINS:
        upd["locked_until"] = (now + timedelta(minutes=LOCKOUT_MINUTES)).isoformat()
    await db.login_failures.update_one({"key": key}, {"$set": upd}, upsert=True)
    await log_event(tenant_id, "failed_login", user=user, login_id=login_id, ip=ip, detail=f"attempt {count} of {MAX_FAILED_LOGINS}")
    if upd["locked_until"]:
        await log_event(tenant_id, "lockout", user=user, login_id=login_id, ip=ip, detail=f"locked {LOCKOUT_MINUTES} minutes after {count} failed sign-ins")
        raise HTTPException(status_code=429, detail=f"Too many failed sign-in attempts. This account is locked for {LOCKOUT_MINUTES} minutes.")
    left = MAX_FAILED_LOGINS - count
    raise HTTPException(status_code=401, detail=f"Invalid credentials. {left} attempt{'s' if left != 1 else ''} left before a {LOCKOUT_MINUTES}-minute lock.")


def _idle_policy(settings: dict) -> dict:
    cfg = (settings or {}).get("idle_signout") or {}
    mins = cfg.get("minutes") if cfg.get("minutes") in IDLE_CHOICES else 15
    return {"enabled": bool(cfg.get("enabled")), "minutes": mins}


@router.get("/tenant-by-subdomain/{subdomain}")
async def get_tenant_by_subdomain(subdomain: str):
    """
    Lookup tenant by subdomain for pre-login tenant detection.
    Returns tenant info without requiring authentication.
    """
    # Normalize subdomain
    subdomain = subdomain.lower().strip()
    
    tenant = await db.tenants.find_one(
        {"subdomain": subdomain, "is_active": True},
        {"_id": 0, "id": 1, "name": 1, "subdomain": 1, "settings": 1}
    )
    
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    return {
        "id": tenant["id"],
        "name": tenant["name"],
        "subdomain": tenant["subdomain"],
        "settings": tenant.get("settings", {})
    }


@router.post("/login")
async def login(credentials: UserLogin, request: Request):
    """
    Login with optional subdomain-based tenant routing.
    
    If subdomain is provided:
    - Lookup tenant by subdomain first
    - Only search for users within that tenant
    - Provides strict tenant isolation
    
    If subdomain is not provided (legacy/super admin):
    - Search for user across all tenants
    - First match wins (existing behavior)
    """
    tenant_filter = {}
    
    # If subdomain provided, enforce tenant scoping
    if credentials.subdomain:
        subdomain = credentials.subdomain.lower().strip()
        tenant = await db.tenants.find_one(
            {"subdomain": subdomain, "is_active": True},
            {"_id": 0, "id": 1}
        )
        
        if not tenant:
            raise HTTPException(status_code=401, detail="Invalid tenant")
        
        tenant_filter = {"tenant_id": tenant["id"]}
    
    # Build user query with optional tenant filter
    user_query = {"payroll_number": credentials.payroll_number, **tenant_filter}
    user = await db.users.find_one(user_query, {"_id": 0})
    
    # If not found by payroll, try email (for volunteers)
    if not user:
        user_query = {"email": credentials.payroll_number, "role": UserRole.VOLUNTEER, **tenant_filter}
        user = await db.users.find_one(user_query, {"_id": 0})
    
    login_tid = (user or {}).get("tenant_id") or tenant_filter.get("tenant_id")
    key = _lock_key(login_tid, credentials.payroll_number)
    ip = client_ip(request)
    await _check_lockout(key)
    if not user or not user.get("password_hash") or not verify_password(credentials.password, user.get("password_hash", "")):
        await _record_failure(key, login_tid, user, credentials.payroll_number, ip)
    await db.login_failures.delete_one({"key": key})
    # Departments that require single sign-on: no password sign-in (Super Admin excepted)
    if user.get("tenant_id") and not user.get("is_super_admin"):
        t_sso = (await db.tenants.find_one({"id": user["tenant_id"]}, {"_id": 0, "sso": 1}) or {}).get("sso") or {}
        if t_sso.get("enabled") and t_sso.get("required"):
            raise HTTPException(status_code=403, detail="Your department signs in with single sign-on. Use 'Sign in with SSO'.")
    
    if not user.get("is_active", True):
        raise HTTPException(status_code=401, detail="Account disabled")
    
    # Verify tenant is active (if user has a tenant)
    user_tenant_id = user.get("tenant_id")
    if user_tenant_id:
        tenant = await db.tenants.find_one(
            {"id": user_tenant_id},
            {"_id": 0, "is_active": 1, "status": 1}
        )
        if tenant and (not tenant.get("is_active", True) or tenant.get("status") == "suspended"):
            raise HTTPException(status_code=401, detail="Tenant account suspended")
    
    # Email code step for admins / controlled-log deleters when the department turns it on
    if await needs_signin_code(user):
        from services.security import send_code
        sent = await send_code(user, "signin", ip=ip)
        return {"code_required": True, "code_id": sent["code_id"], "email_hint": sent["email_hint"]}
    await mark_signed_in(user)
    return _token_response(user)


async def needs_signin_code(user: dict) -> bool:
    from services.security import security_cfg
    tid = user.get("tenant_id")
    if not tid or user.get("is_super_admin") or not (await security_cfg(tid))["code_signin"]:
        return False
    if user.get("role") == UserRole.ADMIN:
        return True
    from routes.truck_check_routes import config_of
    return user["id"] in ((await config_of(tid)).get("cs_log_deleters") or [])


class VerifyCodeBody(BaseModel):
    code_id: str
    code: str


@router.post("/verify-code", response_model=TokenResponse)
async def verify_signin_code(body: VerifyCodeBody, request: Request):
    from services.security import verify_code
    rec = await db.email_codes.find_one({"id": body.code_id, "purpose": "signin"}, {"_id": 0, "user_id": 1})
    if not rec:
        raise HTTPException(status_code=400, detail="That code is no longer valid. Sign in again.")
    await verify_code(rec["user_id"], body.code_id, body.code, "signin", ip=client_ip(request))
    user = await db.users.find_one({"id": rec["user_id"]}, {"_id": 0})
    if not user or not user.get("is_active", True):
        raise HTTPException(status_code=401, detail="Account disabled")
    await mark_signed_in(user)
    return _token_response(user)


class ResendBody(BaseModel):
    code_id: str


@router.post("/resend-code")
async def resend_signin_code(body: ResendBody, request: Request):
    from services.security import send_code
    rec = await db.email_codes.find_one({"id": body.code_id, "purpose": "signin"}, {"_id": 0, "user_id": 1})
    user = rec and await db.users.find_one({"id": rec["user_id"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=400, detail="Sign in again to get a new code.")
    await db.email_codes.update_many({"user_id": user["id"], "purpose": "signin", "used": False}, {"$set": {"used": True}})
    return await send_code(user, "signin", ip=client_ip(request))


async def mark_signed_in(user: dict):
    from datetime import datetime as _dt, timezone as _tz
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_login": _dt.now(_tz.utc).isoformat()}})


def _token_response(user: dict) -> TokenResponse:
    tenant_id = user.get("tenant_id")
    is_super_admin = user.get("is_super_admin", False)
    token = create_token(user["id"], user["role"], tenant_id, is_super_admin)
    must_change = user.get("must_change_password", False)
    
    return TokenResponse(
        access_token=token,
        user=UserResponse(
            id=user["id"],
            payroll_number=user["payroll_number"],
            name=user["name"],
            rank=user["rank"],
            role=user["role"],
            station_id=user.get("station_id"),
            shift=user.get("shift"),
            is_active=user.get("is_active", True),
            must_change_password=must_change,
            is_super_admin=is_super_admin,
            tenant_id=tenant_id,
            email=user.get("email") or None
        ),
        must_change_password=must_change
    )


@router.post("/register", response_model=UserResponse)
async def register(user_data: UserCreate, current_user: dict = Depends(require_role([UserRole.ADMIN]))):
    existing = await db.users.find_one({"payroll_number": user_data.payroll_number})
    if existing:
        raise HTTPException(status_code=400, detail="Payroll number already registered")
    
    user_id = str(uuid.uuid4())
    user_doc = {
        "id": user_id,
        "payroll_number": user_data.payroll_number,
        "password_hash": hash_password(user_data.password),
        "name": user_data.name,
        "rank": user_data.rank,
        "role": user_data.role,
        "station_id": user_data.station_id,
        "shift": user_data.shift,
        "is_active": True,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "email": user_data.email,
        "phone_number": user_data.phone_number,
        "must_change_password": user_data.must_change_password
    }
    if current_user.get("tenant_id"):
        user_doc["tenant_id"] = current_user["tenant_id"]
    
    await db.users.insert_one(user_doc)
    
    return UserResponse(
        id=user_id,
        payroll_number=user_data.payroll_number,
        name=user_data.name,
        rank=user_data.rank,
        role=user_data.role,
        station_id=user_data.station_id,
        shift=user_data.shift,
        is_active=True,
        email=user_data.email,
        phone_number=user_data.phone_number,
        must_change_password=user_data.must_change_password
    )


class UnlockBody(BaseModel):
    password: str


@router.post("/lock")
async def lock_session(request: Request, credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Idle sign-out: this session's token stops working until the same user re-enters their password."""
    payload = decode_token(credentials.credentials)
    if payload.get("jti"):
        await db.revoked_tokens.update_one({"jti": payload["jti"]}, {"$set": {
            "jti": payload["jti"], "user_id": payload.get("user_id"), "reason": "idle",
            "expires_at": datetime.fromtimestamp(payload["exp"], timezone.utc)}}, upsert=True)
        from services.security import log_event
        u = await db.users.find_one({"id": payload.get("user_id")}, {"_id": 0, "id": 1, "name": 1, "rank": 1, "payroll_number": 1})
        await log_event(payload.get("tenant_id"), "idle_lock", user=u, ip=client_ip(request), detail="screen locked after idle time")
    return {"locked": True}


@router.post("/unlock", response_model=TokenResponse)
async def unlock_session(body: UnlockBody, request: Request, credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Same user signs back in from the lock screen; their page and unsaved work stay put."""
    payload = decode_token(credentials.credentials)
    user = await db.users.find_one({"id": payload.get("user_id")}, {"_id": 0})
    if not user or not user.get("is_active", True):
        raise HTTPException(status_code=401, detail="Account disabled")
    key = _lock_key(user.get("tenant_id"), user.get("payroll_number"))
    await _check_lockout(key)
    if not verify_password(body.password, user.get("password_hash", "")):
        await _record_failure(key, user.get("tenant_id"), user, user.get("payroll_number"), client_ip(request))
    await db.login_failures.delete_one({"key": key})
    is_super = payload.get("is_super_admin", False)
    token = create_token(user["id"], user["role"], payload.get("tenant_id"), is_super)
    must_change = user.get("must_change_password", False)
    return TokenResponse(access_token=token, must_change_password=must_change, user=UserResponse(
        id=user["id"], payroll_number=user["payroll_number"], name=user["name"], rank=user["rank"], role=user["role"],
        station_id=user.get("station_id"), shift=user.get("shift"), is_active=True, must_change_password=must_change,
        is_super_admin=is_super, tenant_id=payload.get("tenant_id")))


@router.get("/session-policy")
async def session_policy(current_user: dict = Depends(get_current_user)):
    tid = current_user.get("_tenant_id") or current_user.get("tenant_id")
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.idle_signout": 1}) if tid else None
    return _idle_policy((tenant or {}).get("settings"))


class IdlePolicyBody(BaseModel):
    enabled: bool
    minutes: int = 15


@router.get("/tenants/{tenant_id}/session-policy")
async def get_tenant_session_policy(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.idle_signout": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return _idle_policy(tenant.get("settings"))


@router.put("/tenants/{tenant_id}/session-policy")
async def set_tenant_session_policy(tenant_id: str, body: IdlePolicyBody, current_user: dict = Depends(require_super_admin())):
    if body.minutes not in IDLE_CHOICES:
        raise HTTPException(status_code=400, detail="Idle time must be 15, 20 or 30 minutes")
    res = await db.tenants.update_one({"id": tenant_id}, {"$set": {"settings.idle_signout": {"enabled": body.enabled, "minutes": body.minutes}}})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return {"enabled": body.enabled, "minutes": body.minutes}


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    return UserResponse(
        id=current_user["id"],
        payroll_number=current_user["payroll_number"],
        name=current_user["name"],
        rank=current_user["rank"],
        role=current_user["role"],
        station_id=current_user.get("station_id"),
        shift=current_user.get("shift"),
        is_active=current_user.get("is_active", True),
        must_change_password=current_user.get("must_change_password", False),
        is_super_admin=current_user.get("is_super_admin", False),
        tenant_id=current_user.get("tenant_id"),
        email=current_user.get("email") or None
    )


@router.post("/change-password")
async def change_password(data: PasswordChange, current_user: dict = Depends(get_current_user)):
    """Change password for current user"""
    # Verify current password
    user = await db.users.find_one({"id": current_user["id"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if not verify_password(data.current_password, user.get("password_hash", "")):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    
    # Update password and clear must_change_password flag
    await db.users.update_one(
        {"id": current_user["id"]},
        {"$set": {
            "password_hash": hash_password(data.new_password),
            "must_change_password": False
        }}
    )
    
    return {"message": "Password changed successfully"}


@router.post("/set-temporary-password")
async def set_temporary_password(
    data: SetTemporaryPassword,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Set a temporary password for a personnel member and create/update their user account"""
    # Get the personnel record
    person = await db.personnel.find_one({"id": data.personnel_id}, {"_id": 0})
    if not person:
        raise HTTPException(status_code=404, detail="Personnel not found")
    
    # Check if user already exists
    existing_user = await db.users.find_one({"payroll_number": person["payroll_number"]})
    
    if existing_user:
        # Update existing user's password
        await db.users.update_one(
            {"payroll_number": person["payroll_number"]},
            {"$set": {
                "password_hash": hash_password(data.temporary_password),
                "must_change_password": True
            }}
        )
        return {"message": "Temporary password set. User will be prompted to change on next login.", "user_exists": True}
    else:
        # Create new user account
        user_id = str(uuid.uuid4())
        
        # Determine role based on rank
        rank_to_role = {
            "Fire Chief": UserRole.ADMIN,
            "Asst. Chief": UserRole.ADMIN,
            "Deputy Chief": UserRole.BATTALION_CHIEF,
            "Battalion Chief": UserRole.BATTALION_CHIEF,
            "Captain": UserRole.CAPTAIN,
            "Lieutenant": UserRole.LIEUTENANT,
        }
        role = rank_to_role.get(person.get("rank"), UserRole.FIREFIGHTER)
        
        user_doc = {
            "id": user_id,
            "payroll_number": person["payroll_number"],
            "password_hash": hash_password(data.temporary_password),
            "name": person["name"],
            "rank": person.get("rank", "Firefighter"),
            "role": role,
            "station_id": person.get("station_id"),
            "shift": person.get("shift"),
            "is_active": True,
            "must_change_password": True,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        
        await db.users.insert_one(user_doc)
        return {"message": "User account created with temporary password. User will be prompted to change on first login.", "user_exists": False}
