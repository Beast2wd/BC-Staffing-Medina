"""
Tenant Management Routes (Super Admin Only)
"""
from fastapi import APIRouter, HTTPException, Depends
from typing import List, Optional, Dict
from datetime import datetime, timezone, timedelta
from pydantic import BaseModel
import uuid
import re
import shift_schedule

from database import db
from tenant_models import (
    Tenant, TenantCreate, TenantUpdate, TenantResponse, TenantStatus, TenantSettings,
    TenantBrandingUpdate
)
from auth import get_current_user, require_super_admin, hash_password
from models import UserRole
from features import FEATURE_CATALOG, FEATURE_KEYS, PRESETS, ADMIN_TOGGLEABLE, effective_features, available_features, preset_features, custom_leave_types, slug_key, BUILTIN_BANKS
from tenant_templates import (
    TEMPLATES, DEFAULT_SHIFTS, DEFAULT_RANKS, DEFAULT_APPARATUS_TYPES,
    get_template, get_all_templates
)

router = APIRouter(prefix="/tenants", tags=["Tenant Management"])

# Default password for new tenant admins
DEFAULT_ADMIN_PASSWORD = "changeme123"


# ===================== TEMPLATE MODELS =====================

class StationConfig(BaseModel):
    number: str
    name: str
    battalion: str
    min_staffing: int = 4

class BattalionConfig(BaseModel):
    number: str
    name: str

class ApparatusConfig(BaseModel):
    station: str
    name: str
    type: str

class TenantOnboardingRequest(BaseModel):
    # Basic Info
    name: str
    subdomain: str
    admin_email: str
    admin_name: str = "Admin User"
    admin_payroll: str = "100001"
    
    # Template Selection
    template: str = "blank"  # blank, small, medium, large, or copy
    copy_from_tenant_id: Optional[str] = None
    
    # Custom Configuration (overrides template if provided)
    shifts: Optional[List[str]] = None
    shift_preset: Optional[str] = None          # 48_96 / 24_48 / 24_72 / kelly / 24_24_24_120 / custom
    shift_cycle: Optional[List[str]] = None     # custom cycle letters, one per day
    shift_anchor_date: Optional[str] = None     # Day 1 of shift_anchor_shift's tour
    shift_anchor_shift: Optional[str] = None
    battalions: Optional[List[BattalionConfig]] = None
    stations: Optional[List[StationConfig]] = None
    apparatus_types: Optional[List[str]] = None
    ranks: Optional[List[str]] = None
    # Feature switches: preset (career / combination / volunteer) and/or explicit overrides
    preset: Optional[str] = "career"
    features: Optional[Dict[str, bool]] = None


class FeaturesBody(BaseModel):
    features: Dict[str, bool]


class LeaveTypeIn(BaseModel):
    key: Optional[str] = None
    label: str
    annual_hours: float = 0
    allow_negative: bool = False


class LeaveTypesBody(BaseModel):
    types: List[LeaveTypeIn]


@router.put("/{tenant_id}/leave-types")
async def set_leave_types(tenant_id: str, body: LeaveTypesBody, current_user: dict = Depends(require_super_admin())):
    """Super admin defines custom benefit banks (e.g. Kelly Day, Comp Time). New banks seed every member's balance with annual_hours; removed banks keep their records."""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.custom_leave_types": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    existing = {c["key"]: c for c in ((tenant.get("settings") or {}).get("custom_leave_types") or [])}
    out, seen = [], set()
    for t in body.types:
        label = t.label.strip()[:40]
        if not label:
            raise HTTPException(status_code=400, detail="Every leave type needs a name")
        key = t.key if t.key in existing else slug_key(label)
        if not key or key in seen or key.replace("custom_", "") in BUILTIN_BANKS + ("fmla", "bereavement", "military", "maternity", "training"):
            raise HTTPException(status_code=400, detail=f"'{label}' is not a usable leave type name")
        seen.add(key)
        out.append({"key": key, "label": label, "annual_hours": float(t.annual_hours or 0), "allow_negative": bool(t.allow_negative)})
        if key not in existing:
            await db.personnel.update_many({"tenant_id": tenant_id, f"{key}_current_balance": {"$exists": False}}, {"$set": {f"{key}_current_balance": float(t.annual_hours or 0)}})
    removed = [k for k in existing if k not in seen]
    if removed:
        await db.personnel.update_many({"tenant_id": tenant_id}, {"$unset": {f"{k}_current_balance": "" for k in removed}})
    await db.tenants.update_one({"id": tenant_id}, {"$set": {"settings.custom_leave_types": out, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"custom_leave_types": out}


@router.get("/features/catalog")
async def features_catalog(current_user: dict = Depends(require_super_admin())):
    """Feature switches + department presets (super admin)."""
    return {"catalog": [{"key": k, "label": l, "group": g, "description": d} for k, l, g, d in FEATURE_CATALOG],
            "presets": {k: {**v, "features": preset_features(k)} for k, v in PRESETS.items()}}


@router.get("/features")
async def my_features(current_user: dict = Depends(get_current_user)):
    """Effective feature switches for the caller's department (all ON for a super admin outside a tenant)."""
    tid = current_user.get("_tenant_id") or current_user.get("tenant_id")
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.features": 1, "settings.admin_toggles": 1}) if tid else None
    avail = available_features(tenant)
    toggles = ((tenant or {}).get("settings") or {}).get("admin_toggles") or {}
    return {"features": effective_features(tenant), "catalog": [{"key": k, "label": l, "group": g} for k, l, g, _ in FEATURE_CATALOG], "custom_leave_types": await custom_leave_types(tid),
            "admin_toggles": [{"key": k, "label": next(f[1] for f in FEATURE_CATALOG if f[0] == k), "description": next(f[3] for f in FEATURE_CATALOG if f[0] == k), "available": avail[k], "enabled": bool(toggles.get(k, True))} for k in ADMIN_TOGGLEABLE]}


class AdminTogglesBody(BaseModel):
    toggles: Dict[str, bool]


@router.put("/settings/admin-toggles")
async def set_admin_toggles(body: AdminTogglesBody, current_user: dict = Depends(get_current_user)):
    """Department Admin turns an admin-toggleable feature (e.g. Station Display Boards) on/off — only if the super admin has made it available."""
    if current_user.get("role") != UserRole.ADMIN and not current_user.get("_is_super_admin"):
        raise HTTPException(status_code=403, detail="Only a department Admin can change these settings")
    tid = current_user.get("_tenant_id") or current_user.get("tenant_id")
    tenant = await db.tenants.find_one({"id": tid}, {"_id": 0, "settings.features": 1, "settings.admin_toggles": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Department not found")
    avail = available_features(tenant)
    for k, v in body.toggles.items():
        if k not in ADMIN_TOGGLEABLE:
            raise HTTPException(status_code=400, detail=f"'{k}' cannot be changed here")
        if v and not avail[k]:
            raise HTTPException(status_code=403, detail=f"{next(f[1] for f in FEATURE_CATALOG if f[0] == k)} has not been made available to your department")
    merged = {**((tenant.get("settings") or {}).get("admin_toggles") or {}), **{k: bool(v) for k, v in body.toggles.items()}}
    await db.tenants.update_one({"id": tid}, {"$set": {"settings.admin_toggles": merged}})
    return {"admin_toggles": merged}


@router.get("/{tenant_id}/features")
async def get_tenant_features(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.features": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return {"features": effective_features(tenant), "custom_leave_types": await custom_leave_types(tenant_id)}


@router.put("/{tenant_id}/features")
async def set_tenant_features(tenant_id: str, body: FeaturesBody, current_user: dict = Depends(require_super_admin())):
    """Super admin flips a department's switches. Unknown keys are rejected; data is never deleted, only hidden/blocked."""
    bad = [k for k in body.features if k not in FEATURE_KEYS]
    if bad:
        raise HTTPException(status_code=400, detail=f"Unknown feature(s): {', '.join(bad)}")
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.features": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    merged = {**effective_features(tenant), **{k: bool(v) for k, v in body.features.items()}}
    await db.tenants.update_one({"id": tenant_id}, {"$set": {"settings.features": merged, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"features": merged}


class ShiftPatternIn(BaseModel):
    preset: str = "48_96"
    cycle: Optional[List[str]] = None       # required for preset "custom"
    anchor_date: Optional[str] = None       # Day 1 of anchor_shift's tour (defaults to effective_from / today)
    anchor_shift: Optional[str] = None
    apply_mode: str = "now"                 # now | from_date
    effective_from: Optional[str] = None


class PaydaysIn(BaseModel):
    enabled: bool = False
    frequency: str = "biweekly"
    reference_date: Optional[str] = None


class ShiftScheduleBody(BaseModel):
    pattern: Optional[ShiftPatternIn] = None
    carry_over_24hr: Optional[bool] = None
    colors: Optional[Dict[str, str]] = None
    paydays: Optional[PaydaysIn] = None


def _valid_date(s: Optional[str], label: str) -> Optional[str]:
    if s is None:
        return None
    try:
        datetime.strptime(s, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail=f"{label} must be YYYY-MM-DD")
    return s


def _schedule_payload(settings: dict) -> dict:
    from zoneinfo import ZoneInfo
    try:
        now = datetime.now(ZoneInfo(settings.get("timezone") or "America/Chicago"))
    except Exception:
        now = datetime.now(timezone.utc)
    today = now.strftime("%Y-%m-%d")
    sch = shift_schedule.schedule_of(settings)
    return {"schedule": sch, "today": {"date": today, **shift_schedule.tour_info(settings, today)},
            "preview": [{"date": d, **shift_schedule.tour_info(settings, d), "payday": shift_schedule.is_payday(settings, d)}
                        for d in ((now + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(14))]}


@router.get("/shift-schedule/presets")
async def shift_schedule_presets(current_user: dict = Depends(require_super_admin())):
    return {"presets": shift_schedule.PRESETS, "default_colors": shift_schedule.DEFAULT_COLORS, "payday_frequencies": list(shift_schedule.PAYDAY_FREQUENCIES)}


@router.get("/{tenant_id}/shift-schedule")
async def get_tenant_shift_schedule(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return _schedule_payload(tenant.get("settings") or {})


@router.put("/{tenant_id}/shift-schedule")
async def set_tenant_shift_schedule(tenant_id: str, body: ShiftScheduleBody, current_user: dict = Depends(require_super_admin())):
    """Super admin sets a department's rotation (preset or custom cycle), applied now or from a date, plus shift colors, paydays and 24-hr carry-over."""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings": 1})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    settings = tenant.get("settings") or {}
    sch = shift_schedule.schedule_of(settings)
    update: Dict = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if body.pattern:
        p = body.pattern
        if p.preset not in shift_schedule.PRESETS:
            raise HTTPException(status_code=400, detail=f"Unknown preset '{p.preset}'")
        try:
            cycle = shift_schedule.validate_cycle(p.cycle if p.preset == "custom" else shift_schedule.PRESETS[p.preset]["cycle"])
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        if p.apply_mode not in ("now", "from_date"):
            raise HTTPException(status_code=400, detail="apply_mode must be 'now' or 'from_date'")
        effective = _valid_date(p.effective_from, "effective_from") if p.apply_mode == "from_date" else None
        if p.apply_mode == "from_date" and not effective:
            raise HTTPException(status_code=400, detail="Pick the date the new pattern starts")
        anchor_shift = (p.anchor_shift or cycle[0]).upper()
        if anchor_shift not in cycle:
            raise HTTPException(status_code=400, detail=f"Shift {anchor_shift} is not in the cycle")
        anchor = _valid_date(p.anchor_date, "anchor_date") or effective or datetime.now(timezone.utc).strftime("%Y-%m-%d")
        rec = {"effective_from": effective, "preset": p.preset, "cycle": shift_schedule.rotate(cycle, anchor_shift), "anchor_date": anchor,
               "anchor_shift": anchor_shift, "set_at": datetime.now(timezone.utc).isoformat(), "set_by": current_user.get("name") or current_user.get("payroll_number")}
        patterns = [rec] if not effective else [q for q in sch["patterns"] if (q.get("effective_from") or "") < effective] + [rec]
        update["settings.shift_schedule.patterns"] = patterns
        if not effective:  # legacy reference fields describe the pattern in force today
            update["settings.shifts"] = sorted(set(cycle))
            update["settings.shift_reference_date"] = anchor
            update["settings.shift_reference_shift"] = rec["cycle"][0]
        else:
            update["settings.shifts"] = sorted(set(cycle) | set(sch["shifts"]))
    if body.carry_over_24hr is not None:
        update["settings.shift_schedule.carry_over_24hr"] = bool(body.carry_over_24hr)
    if body.colors is not None:
        bad = {k: v for k, v in body.colors.items() if k not in shift_schedule.SHIFT_LETTERS or not re.fullmatch(r"#[0-9a-fA-F]{6}", v or "")}
        if bad:
            raise HTTPException(status_code=400, detail=f"Colors must be hex like #daa520 for shifts A–F (bad: {bad})")
        update["settings.shift_schedule.colors"] = {**(((settings.get("shift_schedule") or {}).get("colors")) or {}), **{k: v.lower() for k, v in body.colors.items()}}
    if body.paydays is not None:
        if body.paydays.frequency not in shift_schedule.PAYDAY_FREQUENCIES:
            raise HTTPException(status_code=400, detail=f"frequency must be one of {list(shift_schedule.PAYDAY_FREQUENCIES)}")
        if body.paydays.enabled and not body.paydays.reference_date:
            raise HTTPException(status_code=400, detail="Pick a recent payday as the reference date")
        update["settings.shift_schedule.paydays"] = {"enabled": body.paydays.enabled, "frequency": body.paydays.frequency,
                                                     "reference_date": _valid_date(body.paydays.reference_date, "reference_date")}
    await db.tenants.update_one({"id": tenant_id}, {"$set": update})
    await shift_schedule.refresh_cache(tenant_id)
    return _schedule_payload(shift_schedule.cached_settings(tenant_id))


@router.get("", response_model=List[TenantResponse])
async def list_tenants(current_user: dict = Depends(require_super_admin())):
    """List all tenants (Super Admin only)"""
    tenants = await db.tenants.find({}, {"_id": 0}).to_list(1000)
    
    # Add counts for each tenant
    result = []
    for tenant in tenants:
        user_count = await db.users.count_documents({"tenant_id": tenant["id"]})
        station_count = await db.stations.count_documents({"tenant_id": tenant["id"]})
        result.append(TenantResponse(
            **tenant,
            user_count=user_count,
            station_count=station_count
        ))
    
    return result


# ===================== TEMPLATE ENDPOINTS =====================

@router.get("/templates")
async def get_templates(current_user: dict = Depends(require_super_admin())):
    """Get all available onboarding templates"""
    return {
        "templates": get_all_templates(),
        "defaults": {
            "shifts": DEFAULT_SHIFTS,
            "ranks": DEFAULT_RANKS,
            "apparatus_types": DEFAULT_APPARATUS_TYPES
        }
    }


@router.get("/templates/{template_id}")
async def get_template_details(template_id: str, current_user: dict = Depends(require_super_admin())):
    """Get detailed configuration for a specific template"""
    template = get_template(template_id)
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")
    return {
        "id": template_id,
        **template,
        "defaults": {
            "shifts": DEFAULT_SHIFTS,
            "ranks": DEFAULT_RANKS,
            "apparatus_types": DEFAULT_APPARATUS_TYPES
        }
    }


# ===================== PUBLIC ROUTES =====================
# These routes don't require authentication

@router.get("/public/list")
async def get_public_tenant_list():
    """Get list of active tenants for client portal login (public endpoint)"""
    tenants = await db.tenants.find(
        {"status": "active", "is_active": True},
        {
            "_id": 0,
            "id": 1,
            "name": 1,
            "subdomain": 1,
            "settings.logo_url": 1,
            "settings.login_background_url": 1,
            "settings.primary_color": 1
        }
    ).to_list(100)
    
    # Sort alphabetically by name
    tenants.sort(key=lambda x: x.get("name", "").lower())
    
    return tenants


# ===================== BRANDING ROUTES =====================
# IMPORTANT: These routes MUST be defined BEFORE /{tenant_id} routes
# Otherwise FastAPI will interpret "branding" as a tenant_id

@router.get("/branding")
async def get_current_tenant_branding(current_user: dict = Depends(get_current_user)):
    """Get branding settings for the current user's tenant"""
    tenant_id = current_user.get("tenant_id")
    
    if not tenant_id:
        # Return default branding for users without a tenant
        return {
            "custom_branding": False,
            "logo_url": None,
            "login_background_url": None,
            "primary_color": "#dc2626",
            "secondary_color": "#1e3a5f",
            "accent_color": "#f59e0b",
            "tenant_name": "BC Staffing"
        }
    
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    settings = tenant.get("settings", {})
    return {
        "custom_branding": settings.get("custom_branding", False),
        "logo_url": settings.get("logo_url"),
        "login_background_url": settings.get("login_background_url"),
        "primary_color": settings.get("primary_color") or "#dc2626",
        "secondary_color": settings.get("secondary_color") or "#1e3a5f",
        "accent_color": settings.get("accent_color") or "#f59e0b",
        "tenant_name": tenant.get("name", "BC Staffing")
    }


@router.put("/branding")
async def update_tenant_branding(
    branding: TenantBrandingUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update branding settings for the current user's tenant (Admin only)"""
    # Check if user is admin
    if current_user.get("role") not in ["admin"]:
        raise HTTPException(status_code=403, detail="Only admins can update branding")
    
    tenant_id = current_user.get("tenant_id")
    if not tenant_id:
        raise HTTPException(status_code=400, detail="No tenant associated with user")
    
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    # Build the update document
    update_fields = {
        "settings.custom_branding": branding.custom_branding,
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    
    if branding.logo_url is not None:
        update_fields["settings.logo_url"] = branding.logo_url
    if branding.login_background_url is not None:
        update_fields["settings.login_background_url"] = branding.login_background_url
    if branding.primary_color is not None:
        update_fields["settings.primary_color"] = branding.primary_color
    if branding.secondary_color is not None:
        update_fields["settings.secondary_color"] = branding.secondary_color
    if branding.accent_color is not None:
        update_fields["settings.accent_color"] = branding.accent_color
    
    await db.tenants.update_one(
        {"id": tenant_id},
        {"$set": update_fields}
    )
    
    return {"message": "Branding updated successfully"}


@router.post("/branding/logo")
async def upload_tenant_logo(current_user: dict = Depends(get_current_user)):
    """
    Get a pre-signed URL or instructions for logo upload.
    For simplicity, we accept base64 encoded images directly in the branding update.
    """
    if current_user.get("role") not in ["admin"]:
        raise HTTPException(status_code=403, detail="Only admins can upload logos")
    
    return {
        "message": "To upload a logo, use the PUT /api/tenants/branding endpoint with logo_url field",
        "instructions": [
            "Convert your logo image to base64 format",
            "Or host the image on an external service and provide the URL",
            "Recommended size: 200x200 pixels",
            "Supported formats: PNG, JPG, SVG"
        ]
    }


@router.delete("/branding/logo")
async def delete_tenant_logo(current_user: dict = Depends(get_current_user)):
    """Remove the custom logo and revert to default"""
    if current_user.get("role") not in ["admin"]:
        raise HTTPException(status_code=403, detail="Only admins can delete logos")
    
    tenant_id = current_user.get("tenant_id")
    if not tenant_id:
        raise HTTPException(status_code=400, detail="No tenant associated with user")
    
    await db.tenants.update_one(
        {"id": tenant_id},
        {
            "$set": {
                "settings.logo_url": None,
                "updated_at": datetime.now(timezone.utc).isoformat()
            }
        }
    )
    
    return {"message": "Logo removed successfully"}


@router.post("/branding/reset")
async def reset_tenant_branding(current_user: dict = Depends(get_current_user)):
    """Reset all branding to defaults"""
    if current_user.get("role") not in ["admin"]:
        raise HTTPException(status_code=403, detail="Only admins can reset branding")
    
    tenant_id = current_user.get("tenant_id")
    if not tenant_id:
        raise HTTPException(status_code=400, detail="No tenant associated with user")
    
    await db.tenants.update_one(
        {"id": tenant_id},
        {
            "$set": {
                "settings.custom_branding": False,
                "settings.logo_url": None,
                "settings.primary_color": "#dc2626",
                "settings.secondary_color": "#1e3a5f",
                "settings.accent_color": "#f59e0b",
                "updated_at": datetime.now(timezone.utc).isoformat()
            }
        }
    )
    
    return {"message": "Branding reset to defaults"}


# Tenant Settings Update Model
class TenantSettingsUpdate(BaseModel):
    """Partial update for tenant settings"""
    leave_year_start_month: Optional[int] = None
    leave_year_start_day: Optional[int] = None
    timezone: Optional[str] = None
    use_browser_timezone: Optional[bool] = None
    shift_reference_date: Optional[str] = None
    shift_reference_shift: Optional[str] = None
    max_off_per_shift: Optional[int] = None       # leave requests: max personnel off per shift day (0 = no limit)
    trade_payback_tracking: Optional[bool] = None  # shift trades: track shifts owed / repaid per member
    trade_reminder_morning: Optional[bool] = None  # day-before trade reminder at 8:00 AM dept time
    trade_reminder_evening: Optional[bool] = None  # day-before trade reminder at 6:00 PM dept time
    leave_projection_hour: Optional[int] = None    # hour (0-23, dept time) the tour leave projection goes out
    leave_projection_captains: Optional[bool] = None     # also send to Captains on the working shift
    leave_projection_lieutenants: Optional[bool] = None  # also send to Lieutenants on the working shift


@router.get("/me")
async def get_current_tenant(current_user: dict = Depends(get_current_user)):
    """Get the current user's tenant info and settings"""
    tenant_id = current_user.get("tenant_id")
    
    if not tenant_id:
        raise HTTPException(status_code=404, detail="No tenant associated with user")
    
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    return tenant


@router.put("/settings")
async def update_tenant_settings(
    settings_update: TenantSettingsUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update tenant settings (Admin only)"""
    # Check if user is admin
    if current_user.get("role") not in ["admin"]:
        raise HTTPException(status_code=403, detail="Only admins can update settings")
    
    tenant_id = current_user.get("tenant_id")
    if not tenant_id:
        raise HTTPException(status_code=404, detail="No tenant associated with user")
    
    tenant = await db.tenants.find_one({"id": tenant_id})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    # Build update fields
    update_fields = {"updated_at": datetime.now(timezone.utc).isoformat()}
    
    if settings_update.leave_year_start_month is not None:
        # Validate month
        if not 1 <= settings_update.leave_year_start_month <= 12:
            raise HTTPException(status_code=400, detail="Month must be between 1 and 12")
        update_fields["settings.leave_year_start_month"] = settings_update.leave_year_start_month
    
    if settings_update.leave_year_start_day is not None:
        # Validate day (basic check, month-specific validation happens elsewhere)
        if not 1 <= settings_update.leave_year_start_day <= 31:
            raise HTTPException(status_code=400, detail="Day must be between 1 and 31")
        update_fields["settings.leave_year_start_day"] = settings_update.leave_year_start_day
    
    if settings_update.timezone is not None:
        update_fields["settings.timezone"] = settings_update.timezone
    
    if settings_update.use_browser_timezone is not None:
        update_fields["settings.use_browser_timezone"] = settings_update.use_browser_timezone
    
    if settings_update.shift_reference_date is not None:
        update_fields["settings.shift_reference_date"] = settings_update.shift_reference_date
    
    if settings_update.shift_reference_shift is not None:
        update_fields["settings.shift_reference_shift"] = settings_update.shift_reference_shift

    if settings_update.max_off_per_shift is not None:
        if settings_update.max_off_per_shift < 0:
            raise HTTPException(status_code=400, detail="Max off per shift cannot be negative")
        update_fields["settings.max_off_per_shift"] = settings_update.max_off_per_shift

    if settings_update.trade_payback_tracking is not None:
        update_fields["settings.trade_payback_tracking"] = settings_update.trade_payback_tracking
    if settings_update.trade_reminder_morning is not None:
        update_fields["settings.trade_reminder_morning"] = settings_update.trade_reminder_morning
    if settings_update.trade_reminder_evening is not None:
        update_fields["settings.trade_reminder_evening"] = settings_update.trade_reminder_evening
    if settings_update.leave_projection_hour is not None:
        if not 0 <= settings_update.leave_projection_hour <= 23:
            raise HTTPException(status_code=400, detail="leave_projection_hour must be 0-23")
        update_fields["settings.leave_projection_hour"] = settings_update.leave_projection_hour
    if settings_update.leave_projection_captains is not None:
        update_fields["settings.leave_projection_captains"] = settings_update.leave_projection_captains
    if settings_update.leave_projection_lieutenants is not None:
        update_fields["settings.leave_projection_lieutenants"] = settings_update.leave_projection_lieutenants
    
    await db.tenants.update_one(
        {"id": tenant_id},
        {"$set": update_fields}
    )
    
    # Get updated tenant
    updated_tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    return updated_tenant


@router.get("/copy-source/{tenant_id}")
async def get_tenant_for_copy(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Get a tenant's full configuration for copying to a new tenant"""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    # Get all battalions
    battalions = await db.battalions.find({"tenant_id": tenant_id}, {"_id": 0}).to_list(100)
    
    # Get all stations
    stations = await db.stations.find({"tenant_id": tenant_id}, {"_id": 0}).to_list(100)
    
    # Get apparatus from stations
    apparatus = []
    for station in stations:
        for app in station.get("apparatus", []):
            apparatus.append({
                "station": station.get("station_number"),
                "name": app.get("name"),
                "type": app.get("type", "Engine")
            })
    
    return {
        "tenant": tenant,
        "battalions": [{"number": b.get("battalion_number"), "name": b.get("name")} for b in battalions],
        "stations": [
            {
                "number": s.get("station_number"),
                "name": s.get("name"),
                "battalion": s.get("battalion_id", "").replace(f"bat-{tenant_id}-", ""),
                "min_staffing": s.get("minimum_staffing", 4)
            }
            for s in stations
        ],
        "apparatus": apparatus
    }


@router.get("/{tenant_id}", response_model=TenantResponse)
async def get_tenant(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Get a specific tenant"""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    user_count = await db.users.count_documents({"tenant_id": tenant_id})
    station_count = await db.stations.count_documents({"tenant_id": tenant_id})
    
    return TenantResponse(**tenant, user_count=user_count, station_count=station_count)


@router.post("", response_model=TenantResponse)
async def create_tenant(data: TenantCreate, current_user: dict = Depends(require_super_admin())):
    """Create a new tenant with initial admin user (simple creation)"""
    # Check subdomain uniqueness
    existing = await db.tenants.find_one({"subdomain": data.subdomain.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Subdomain already in use")
    
    tenant_id = f"tenant-{data.subdomain.lower()}"
    
    # Append "BC Staffing" to name if not already present
    tenant_name = data.name
    if not tenant_name.lower().endswith("bc staffing"):
        tenant_name = f"{tenant_name} BC Staffing"
    
    # Create tenant
    tenant_doc = {
        "id": tenant_id,
        "name": tenant_name,
        "subdomain": data.subdomain.lower(),
        "status": TenantStatus.ACTIVE,
        "settings": (data.settings or TenantSettings()).model_dump(),
        "admin_email": data.admin_email,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "is_active": True
    }
    
    await db.tenants.insert_one(tenant_doc)
    await shift_schedule.refresh_cache(tenant_id)
    
    # Create initial admin user for the tenant
    admin_id = str(uuid.uuid4())
    admin_doc = {
        "id": admin_id,
        "tenant_id": tenant_id,
        "payroll_number": data.admin_payroll,
        "password_hash": hash_password(DEFAULT_ADMIN_PASSWORD),
        "name": data.admin_name,
        "rank": "Administrator",
        "role": "admin",
        "is_active": True,
        "must_change_password": True,
        "email": data.admin_email,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.users.insert_one(admin_doc)
    
    return TenantResponse(
        **tenant_doc,
        user_count=1,
        station_count=0
    )


@router.post("/onboard")
async def onboard_tenant(data: TenantOnboardingRequest, current_user: dict = Depends(require_super_admin())):
    """
    Create a new tenant with full onboarding configuration.
    Supports templates, copying from existing tenants, and custom configuration.
    """
    # Check subdomain uniqueness
    existing = await db.tenants.find_one({"subdomain": data.subdomain.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Subdomain already in use")
    
    tenant_id = f"tenant-{data.subdomain.lower()}"
    
    # Append "BC Staffing" to name if not already present
    tenant_name = data.name
    if not tenant_name.lower().endswith("bc staffing"):
        tenant_name = f"{tenant_name} BC Staffing"
    
    # Get configuration from template or copy source
    battalions_config = []
    stations_config = []
    apparatus_config = []
    shifts = data.shifts or DEFAULT_SHIFTS
    ranks = data.ranks or DEFAULT_RANKS
    schedule_fields = {}
    if data.shift_preset:
        if data.shift_preset not in shift_schedule.PRESETS:
            raise HTTPException(status_code=400, detail=f"Unknown shift preset '{data.shift_preset}'")
        try:
            cyc = shift_schedule.validate_cycle(data.shift_cycle or [] if data.shift_preset == "custom" else shift_schedule.PRESETS[data.shift_preset]["cycle"])
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        a_shift = (data.shift_anchor_shift or cyc[0]).upper()
        if a_shift not in cyc:
            raise HTTPException(status_code=400, detail=f"Shift {a_shift} is not in the cycle")
        a_date = _valid_date(data.shift_anchor_date, "shift_anchor_date") or datetime.now(timezone.utc).strftime("%Y-%m-%d")
        shifts = sorted(set(cyc))
        schedule_fields = {"shift_reference_date": a_date, "shift_reference_shift": shift_schedule.rotate(cyc, a_shift)[0],
                           "shift_schedule": {"patterns": [{"effective_from": None, "preset": data.shift_preset, "cycle": shift_schedule.rotate(cyc, a_shift), "anchor_date": a_date, "anchor_shift": a_shift}],
                                              "carry_over_24hr": False, "colors": {}, "paydays": {"enabled": False, "frequency": "biweekly", "reference_date": None}}}
    
    if data.template == "copy" and data.copy_from_tenant_id:
        # Copy from existing tenant
        source_battalions = await db.battalions.find({"tenant_id": data.copy_from_tenant_id}, {"_id": 0}).to_list(100)
        source_stations = await db.stations.find({"tenant_id": data.copy_from_tenant_id}, {"_id": 0}).to_list(100)
        
        battalions_config = [
            {"number": b.get("battalion_number"), "name": b.get("name")}
            for b in source_battalions
        ]
        stations_config = [
            {
                "number": s.get("station_number"),
                "name": s.get("name"),
                "battalion": s.get("battalion_id", "").split("-")[-1],  # Extract battalion number
                "min_staffing": s.get("minimum_staffing", 4)
            }
            for s in source_stations
        ]
        # Copy apparatus from stations
        for s in source_stations:
            for app in s.get("apparatus", []):
                apparatus_config.append({
                    "station": s.get("station_number"),
                    "name": app.get("name"),
                    "type": app.get("type", "Engine")
                })
    elif data.template != "blank":
        # Use template
        template = get_template(data.template)
        battalions_config = template.get("battalions", [])
        stations_config = template.get("stations", [])
        apparatus_config = template.get("apparatus", [])
    
    # Override with custom configuration if provided
    if data.battalions:
        battalions_config = [b.model_dump() for b in data.battalions]
    if data.stations:
        stations_config = [s.model_dump() for s in data.stations]
    
    # Create tenant record
    tenant_doc = {
        "id": tenant_id,
        "name": tenant_name,
        "subdomain": data.subdomain.lower(),
        "status": TenantStatus.ACTIVE,
        "settings": TenantSettings(
            shifts=shifts,
            ranks=ranks,
            apparatus_types=data.apparatus_types or [a["name"] for a in DEFAULT_APPARATUS_TYPES],
            features={**preset_features(data.preset), **{k: bool(v) for k, v in (data.features or {}).items() if k in FEATURE_KEYS}}
        ).model_dump() | schedule_fields,
        "admin_email": data.admin_email,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "is_active": True
    }
    
    await db.tenants.insert_one(tenant_doc)
    
    # Create initial admin user
    admin_id = str(uuid.uuid4())
    admin_doc = {
        "id": admin_id,
        "tenant_id": tenant_id,
        "payroll_number": data.admin_payroll,
        "password_hash": hash_password(DEFAULT_ADMIN_PASSWORD),
        "name": data.admin_name,
        "rank": "Administrator",
        "role": "admin",
        "is_active": True,
        "is_super_admin": False,
        "must_change_password": True,
        "email": data.admin_email,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.users.insert_one(admin_doc)
    
    # Create battalions
    battalion_docs = []
    for bat in battalions_config:
        battalion_docs.append({
            "id": f"bat-{tenant_id}-{bat['number']}",
            "tenant_id": tenant_id,
            "battalion_number": bat["number"],
            "name": bat["name"],
            "chief_payroll": None,
            "created_at": datetime.now(timezone.utc).isoformat()
        })
    if battalion_docs:
        await db.battalions.insert_many(battalion_docs)
    
    # Create stations with apparatus
    station_docs = []
    for sta in stations_config:
        # Find apparatus for this station
        station_apparatus = [
            {"name": app["name"], "type": app["type"]}
            for app in apparatus_config
            if app["station"] == sta["number"]
        ]
        
        station_docs.append({
            "id": f"sta-{tenant_id}-{sta['number']}",
            "tenant_id": tenant_id,
            "station_number": sta["number"],
            "name": sta["name"],
            "battalion_id": f"bat-{tenant_id}-{sta['battalion']}",
            "minimum_staffing": sta.get("min_staffing", 4),
            "apparatus": station_apparatus,
            "created_at": datetime.now(timezone.utc).isoformat()
        })
    if station_docs:
        await db.stations.insert_many(station_docs)
    
    return {
        "tenant": TenantResponse(
            **tenant_doc,
            user_count=1,
            station_count=len(station_docs)
        ),
        "created": {
            "battalions": len(battalion_docs),
            "stations": len(station_docs),
            "admin_user": data.admin_name
        },
        "admin_credentials": {
            "payroll_number": data.admin_payroll,
            "temporary_password": DEFAULT_ADMIN_PASSWORD,
            "must_change": True
        }
    }


@router.put("/{tenant_id}", response_model=TenantResponse)
async def update_tenant(
    tenant_id: str, 
    data: TenantUpdate, 
    current_user: dict = Depends(require_super_admin())
):
    """Update a tenant"""
    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    
    if not update_data:
        raise HTTPException(status_code=400, detail="No update data provided")
    
    # Convert settings to dict if present
    if "settings" in update_data and update_data["settings"]:
        update_data["settings"] = update_data["settings"].model_dump()
        if not update_data["settings"].get("features"):  # keep switches unless explicitly sent
            update_data["settings"].pop("features", None)
            cur = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.features": 1})
            update_data["settings"]["features"] = ((cur or {}).get("settings") or {}).get("features") or {}
    
    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    
    result = await db.tenants.find_one_and_update(
        {"id": tenant_id},
        {"$set": update_data},
        return_document=True
    )
    
    if not result:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    del result["_id"]
    
    user_count = await db.users.count_documents({"tenant_id": tenant_id})
    station_count = await db.stations.count_documents({"tenant_id": tenant_id})
    
    return TenantResponse(**result, user_count=user_count, station_count=station_count)


@router.delete("/{tenant_id}")
async def deactivate_tenant(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Deactivate a tenant (soft delete)"""
    result = await db.tenants.update_one(
        {"id": tenant_id},
        {"$set": {"is_active": False, "status": TenantStatus.SUSPENDED}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    # Also deactivate all users in this tenant
    await db.users.update_many(
        {"tenant_id": tenant_id},
        {"$set": {"is_active": False}}
    )
    
    return {"message": "Tenant deactivated"}


@router.post("/{tenant_id}/activate")
async def activate_tenant(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Reactivate a deactivated tenant"""
    result = await db.tenants.update_one(
        {"id": tenant_id},
        {"$set": {"is_active": True, "status": TenantStatus.ACTIVE}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    return {"message": "Tenant activated"}


@router.get("/{tenant_id}/stats")
async def get_tenant_stats(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Get detailed statistics for a tenant"""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    stats = {
        "tenant": tenant,
        "counts": {
            "users": await db.users.count_documents({"tenant_id": tenant_id}),
            "active_users": await db.users.count_documents({"tenant_id": tenant_id, "is_active": True}),
            "personnel": await db.personnel.count_documents({"tenant_id": tenant_id}),
            "stations": await db.stations.count_documents({"tenant_id": tenant_id}),
            "battalions": await db.battalions.count_documents({"tenant_id": tenant_id}),
            "staffing_records": await db.staffing_records.count_documents({"tenant_id": tenant_id}),
            "overtime_records": await db.overtime_records.count_documents({"tenant_id": tenant_id}),
            "deployments": await db.deployments.count_documents({"tenant_id": tenant_id}),
        }
    }
    
    return stats


@router.post("/{tenant_id}/impersonate")
async def impersonate_tenant(
    tenant_id: str, 
    mode: str = "view",  # "view" or "full"
    current_user: dict = Depends(require_super_admin())
):
    """
    Generate an impersonation token for a tenant.
    - mode="view": Read-only access to view tenant data
    - mode="full": Full admin access for testing/support
    """
    from auth import create_token
    
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    if not tenant.get("is_active"):
        raise HTTPException(status_code=400, detail="Cannot impersonate inactive tenant")
    
    # Find the tenant's admin user (or first active user)
    tenant_admin = await db.users.find_one(
        {"tenant_id": tenant_id, "role": "admin", "is_active": True},
        {"_id": 0}
    )
    
    if not tenant_admin:
        tenant_admin = await db.users.find_one(
            {"tenant_id": tenant_id, "is_active": True},
            {"_id": 0}
        )
    
    if not tenant_admin:
        raise HTTPException(status_code=400, detail="No active users in this tenant")
    
    # For impersonation, we use the super admin's ID but with the tenant context
    impersonation_role = "admin" if mode == "full" else "viewer"
    
    # Create token with super admin privileges but scoped to tenant
    token = create_token(
        user_id=current_user["id"],  # Super admin's ID for audit
        role=impersonation_role,
        tenant_id=tenant_id,
        is_super_admin=True  # Keep super admin flag
    )
    
    return {
        "access_token": token,
        "token_type": "bearer",
        "impersonation": {
            "tenant_id": tenant_id,
            "tenant_name": tenant.get("name"),
            "mode": mode,
            "impersonating_as": tenant_admin.get("name"),
            "original_user": current_user.get("name")
        }
    }


@router.get("/{tenant_id}/data-preview")
async def get_tenant_data_preview(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Get a preview of tenant data for support/testing purposes (view-only)"""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    # Get sample data from key collections
    preview = {
        "tenant": tenant,
        "users": await db.users.find(
            {"tenant_id": tenant_id}, 
            {"_id": 0, "password_hash": 0, "calendar_token": 0}
        ).limit(10).to_list(10),
        "personnel": await db.personnel.find(
            {"tenant_id": tenant_id}, 
            {"_id": 0}
        ).limit(10).to_list(10),
        "stations": await db.stations.find(
            {"tenant_id": tenant_id}, 
            {"_id": 0}
        ).to_list(20),
        "battalions": await db.battalions.find(
            {"tenant_id": tenant_id}, 
            {"_id": 0}
        ).to_list(10),
        "recent_staffing": await db.staffing_records.find(
            {"tenant_id": tenant_id}, 
            {"_id": 0}
        ).sort("date", -1).limit(5).to_list(5),
        "recent_overtime": await db.overtime_records.find(
            {"tenant_id": tenant_id}, 
            {"_id": 0}
        ).sort("date", -1).limit(5).to_list(5),
    }
    
    return preview



# ===================== TIMEZONE SETTINGS =====================

# Common US timezones for fire departments
US_TIMEZONES = [
    {"value": "America/New_York", "label": "Eastern Time (ET)", "offset": "UTC-5/-4"},
    {"value": "America/Chicago", "label": "Central Time (CT)", "offset": "UTC-6/-5"},
    {"value": "America/Denver", "label": "Mountain Time (MT)", "offset": "UTC-7/-6"},
    {"value": "America/Phoenix", "label": "Arizona Time (AZ)", "offset": "UTC-7"},
    {"value": "America/Los_Angeles", "label": "Pacific Time (PT)", "offset": "UTC-8/-7"},
    {"value": "America/Anchorage", "label": "Alaska Time (AKT)", "offset": "UTC-9/-8"},
    {"value": "Pacific/Honolulu", "label": "Hawaii Time (HT)", "offset": "UTC-10"},
]


class TimezoneSettingsUpdate(BaseModel):
    timezone: Optional[str] = None
    use_browser_timezone: bool = False
    shift_reference_date: Optional[str] = None
    shift_reference_shift: Optional[str] = None


@router.get("/timezones/list")
async def get_available_timezones(current_user: dict = Depends(get_current_user)):
    """Get list of available timezones"""
    return {
        "timezones": US_TIMEZONES,
        "default": "America/Chicago"
    }


RIDING_MODES = ("letters", "officer_engineer", "officer_ff", "custom")


def _riding_cfg(settings: dict) -> dict:
    cfg = settings.get("riding_positions") or {}
    return {"mode": cfg.get("mode") if cfg.get("mode") in RIDING_MODES else "letters", "custom": cfg.get("custom") or {}}


RIDING_NAMES = {"officer_engineer": {"A": "Officer", "B": "Engineer", "C": "Firefighter 1", "D": "Firefighter 2"},
                "officer_ff": {"A": "Officer", "B": "Firefighter 1", "C": "Firefighter 2", "D": "Engineer"}}


async def riding_label_fn(tenant_id):
    """Seat code -> department display name (letters when names are off)."""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.riding_positions": 1}) if tenant_id else None
    cfg = _riding_cfg((tenant or {}).get("settings") or {})
    names = cfg["custom"] if cfg["mode"] == "custom" else RIDING_NAMES.get(cfg["mode"], {})
    return lambda code: names.get(code) or code


class RidingPositionsBody(BaseModel):
    mode: str
    custom: Dict[str, str] = {}


class EmailBrandingBody(BaseModel):
    display_name: str = ""
    show_logo: bool = True


@router.get("/{tenant_id}/email-branding")
async def get_email_branding(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "name": 1, "settings.email_branding": 1})
    if not t:
        raise HTTPException(status_code=404, detail="Tenant not found")
    b = (t.get("settings") or {}).get("email_branding") or {}
    return {"display_name": b.get("display_name") or "", "show_logo": b.get("show_logo", True), "tenant_name": t.get("name")}


@router.put("/{tenant_id}/email-branding")
async def set_email_branding(tenant_id: str, body: EmailBrandingBody, current_user: dict = Depends(require_super_admin())):
    """Super Admin: name in the email header + From name, and whether the department logo shows (address stays the platform sender)."""
    name = " ".join(body.display_name.split())[:60]
    res = await db.tenants.update_one({"id": tenant_id}, {"$set": {"settings.email_branding": {"display_name": name, "show_logo": body.show_logo}}})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return await get_email_branding(tenant_id, current_user)


class ShiftStartBody(BaseModel):
    shift_start_time: str
    time_format: Optional[str] = None  # "12h" regular or "24h" military


class EmailTogglesBody(BaseModel):
    riding_assignment: bool = True
    leave_outlook: bool = True
    overtime_changed: bool = True


@router.get("/settings/email-notifications")
async def get_email_toggles(current_user: dict = Depends(get_current_user)):
    from routes.user_notifications_routes import email_toggles
    return await email_toggles(current_user.get("tenant_id"))


@router.put("/settings/email-notifications")
async def set_email_toggles(body: EmailTogglesBody, current_user: dict = Depends(get_current_user)):
    if current_user.get("role") != UserRole.ADMIN and not current_user.get("_is_super_admin"):
        raise HTTPException(status_code=403, detail="Only a department Admin can change email notifications")
    await db.tenants.update_one({"id": current_user.get("tenant_id")}, {"$set": {"settings.email_toggles": body.model_dump()}})
    return await get_email_toggles(current_user)


@router.get("/settings/shift-start")
async def get_shift_start(current_user: dict = Depends(get_current_user)):
    tenant = await db.tenants.find_one({"id": current_user.get("tenant_id")}, {"_id": 0, "settings.shift_start_time": 1, "settings.time_format": 1})
    st = (tenant or {}).get("settings") or {}
    return {"shift_start_time": st.get("shift_start_time") or "07:00", "time_format": st.get("time_format") or "12h"}


@router.put("/settings/shift-start")
async def set_shift_start(body: ShiftStartBody, current_user: dict = Depends(get_current_user)):
    """Admin: department shift change time; calendar invites for overtime and trades start here."""
    if current_user.get("role") != UserRole.ADMIN and not current_user.get("_is_super_admin"):
        raise HTTPException(status_code=403, detail="Only a department Admin can change the shift start time")
    import re as _re
    if not _re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", body.shift_start_time or ""):
        raise HTTPException(status_code=400, detail="Use a time like 07:00 or 08:30")
    upd = {"settings.shift_start_time": body.shift_start_time}
    if body.time_format in ("12h", "24h"):
        upd["settings.time_format"] = body.time_format
    await db.tenants.update_one({"id": current_user.get("tenant_id")}, {"$set": upd})
    return await get_shift_start(current_user)


@router.get("/settings/riding-positions")
async def get_riding_positions(current_user: dict = Depends(get_current_user)):
    tenant = await db.tenants.find_one({"id": current_user.get("tenant_id")}, {"_id": 0, "settings.riding_positions": 1})
    return _riding_cfg((tenant or {}).get("settings") or {})


@router.put("/settings/riding-positions")
async def set_riding_positions(body: RidingPositionsBody, current_user: dict = Depends(get_current_user)):
    """Admin: show seats A-D as letters, an Officer/Engineer preset, or custom names (stored codes never change)."""
    if current_user.get("role") != UserRole.ADMIN and not current_user.get("_is_super_admin"):
        raise HTTPException(status_code=403, detail="Only a department Admin can change riding position names")
    if body.mode not in RIDING_MODES:
        raise HTTPException(status_code=400, detail="Unknown riding position style")
    custom = {k: v.strip()[:24] for k, v in body.custom.items() if k in ("A", "B", "C", "D")}
    if body.mode == "custom" and not all(custom.get(k) for k in ("A", "B", "C", "D")):
        raise HTTPException(status_code=400, detail="Give every seat (A, B, C, D) a name")
    cfg = {"mode": body.mode, "custom": custom}
    await db.tenants.update_one({"id": current_user.get("tenant_id")}, {"$set": {"settings.riding_positions": cfg}})
    return cfg


@router.get("/settings/timezone")
async def get_tenant_timezone_settings(
    current_user: dict = Depends(get_current_user)
):
    """Get current tenant's timezone settings"""
    tenant_id = current_user.get("tenant_id")
    if not tenant_id:
        raise HTTPException(status_code=400, detail="No tenant context")
    
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    settings = tenant.get("settings", {})
    
    return {
        "timezone": settings.get("timezone", "America/Chicago"),
        "use_browser_timezone": settings.get("use_browser_timezone", False),
        "shift_reference_date": settings.get("shift_reference_date", "2026-03-24"),
        "shift_reference_shift": settings.get("shift_reference_shift", "C"),
        "shift_schedule": shift_schedule.schedule_of(settings),
        "riding_positions": _riding_cfg(settings),
        "available_timezones": US_TIMEZONES
    }


@router.put("/settings/timezone")
async def update_tenant_timezone_settings(
    settings: TimezoneSettingsUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update tenant's timezone settings (Admin only)"""
    # Check if user is admin
    if current_user.get("role") not in ["admin", "battalion_chief"]:
        if not current_user.get("is_super_admin"):
            raise HTTPException(status_code=403, detail="Only admins can update timezone settings")
    
    tenant_id = current_user.get("tenant_id")
    if not tenant_id:
        raise HTTPException(status_code=400, detail="No tenant context")
    
    # Validate timezone if provided
    valid_timezones = [tz["value"] for tz in US_TIMEZONES]
    if settings.timezone and settings.timezone not in valid_timezones:
        raise HTTPException(status_code=400, detail=f"Invalid timezone. Must be one of: {valid_timezones}")
    
    # Validate shift reference shift if provided
    if settings.shift_reference_shift and settings.shift_reference_shift not in ["A", "B", "C"]:
        raise HTTPException(status_code=400, detail="Shift must be A, B, or C")
    
    # Build update dict
    update_fields = {"updated_at": datetime.now(timezone.utc).isoformat()}
    
    if settings.timezone is not None:
        update_fields["settings.timezone"] = settings.timezone
    
    update_fields["settings.use_browser_timezone"] = settings.use_browser_timezone
    
    if settings.shift_reference_date is not None:
        update_fields["settings.shift_reference_date"] = settings.shift_reference_date
    
    if settings.shift_reference_shift is not None:
        update_fields["settings.shift_reference_shift"] = settings.shift_reference_shift
    
    if settings.shift_reference_date is not None or settings.shift_reference_shift is not None:
        update_fields["settings.shift_schedule.patterns"] = []  # legacy reference change resets to a 48/96 pattern from that reference
    await db.tenants.update_one(
        {"id": tenant_id},
        {"$set": update_fields}
    )
    await shift_schedule.refresh_cache(tenant_id)
    
    return {
        "message": "Timezone settings updated successfully",
        "settings": {
            "timezone": settings.timezone,
            "use_browser_timezone": settings.use_browser_timezone,
            "shift_reference_date": settings.shift_reference_date,
            "shift_reference_shift": settings.shift_reference_shift
        }
    }



# ===================== WEBHOOK NOTIFICATION SETTINGS (SUPER ADMIN ONLY) =====================

class WebhookSettingsUpdate(BaseModel):
    """Schema for updating tenant webhook settings"""
    webhook_url: Optional[str] = None
    webhook_enabled: bool = False
    webhook_api_key: Optional[str] = None


class WebhookSettingsResponse(BaseModel):
    """Response model for webhook settings"""
    tenant_id: str
    tenant_name: str
    webhook_url: Optional[str] = None
    webhook_enabled: bool = False
    has_api_key: bool = False  # Don't expose the actual key


@router.get("/{tenant_id}/webhook-settings", response_model=WebhookSettingsResponse)
async def get_tenant_webhook_settings(
    tenant_id: str,
    current_user: dict = Depends(require_super_admin())
):
    """Get webhook notification settings for a tenant (Super Admin only)"""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    settings = tenant.get("settings", {})
    
    return WebhookSettingsResponse(
        tenant_id=tenant_id,
        tenant_name=tenant.get("name", ""),
        webhook_url=settings.get("webhook_url"),
        webhook_enabled=settings.get("webhook_enabled", False),
        has_api_key=bool(settings.get("webhook_api_key"))
    )


@router.put("/{tenant_id}/webhook-settings")
async def update_tenant_webhook_settings(
    tenant_id: str,
    settings: WebhookSettingsUpdate,
    current_user: dict = Depends(require_super_admin())
):
    """Update webhook notification settings for a tenant (Super Admin only)"""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    # Build update fields
    update_fields = {"updated_at": datetime.now(timezone.utc).isoformat()}
    
    # Always update enabled status
    update_fields["settings.webhook_enabled"] = settings.webhook_enabled
    
    # Update URL if provided
    if settings.webhook_url is not None:
        # Basic URL validation
        if settings.webhook_url and not settings.webhook_url.startswith("https://"):
            raise HTTPException(status_code=400, detail="Webhook URL must use HTTPS")
        update_fields["settings.webhook_url"] = settings.webhook_url
    
    # Update API key if provided (empty string clears it)
    if settings.webhook_api_key is not None:
        update_fields["settings.webhook_api_key"] = settings.webhook_api_key if settings.webhook_api_key else None
    
    await db.tenants.update_one(
        {"id": tenant_id},
        {"$set": update_fields}
    )
    
    return {
        "message": "Webhook settings updated successfully",
        "tenant_id": tenant_id
    }


@router.post("/{tenant_id}/webhook-settings/test")
async def test_tenant_webhook(
    tenant_id: str,
    current_user: dict = Depends(require_super_admin())
):
    """Send a test webhook to verify configuration (Super Admin only)"""
    from services.webhook_service import webhook_service
    
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    settings = tenant.get("settings", {})
    
    if not settings.get("webhook_url"):
        raise HTTPException(status_code=400, detail="Webhook URL not configured")
    
    result = await webhook_service.test_webhook(tenant_id)
    
    if result.get("success"):
        return {
            "message": "Test webhook sent successfully",
            "http_status": result.get("http_status")
        }
    else:
        raise HTTPException(
            status_code=400,
            detail=f"Webhook test failed: {result.get('error')}"
        )


@router.get("/{tenant_id}/webhook-deliveries")
async def get_tenant_webhook_deliveries(
    tenant_id: str,
    limit: int = 20,
    current_user: dict = Depends(require_super_admin())
):
    """Get recent webhook delivery history for a tenant (Super Admin only)"""
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    
    deliveries = await db.webhook_deliveries.find(
        {"tenant_id": tenant_id},
        {"_id": 0, "payload": 0}  # Exclude payload for brevity
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    return {
        "tenant_id": tenant_id,
        "deliveries": deliveries
    }
