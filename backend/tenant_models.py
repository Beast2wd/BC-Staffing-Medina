"""
Multi-tenant SaaS Configuration and Utilities
"""
from pydantic import BaseModel, Field, ConfigDict
from typing import Optional, List, Dict
from datetime import datetime, timezone
from enum import Enum
import uuid


class TenantStatus(str, Enum):
    ACTIVE = "active"
    SUSPENDED = "suspended"
    TRIAL = "trial"


class TenantSettings(BaseModel):
    """Tenant-specific settings"""
    max_users: int = 100
    max_stations: int = 20
    features_enabled: List[str] = ["staffing", "overtime", "volunteers", "deployments"]
    # Branding settings
    custom_branding: bool = False
    logo_url: Optional[str] = None
    login_background_url: Optional[str] = None  # Custom login page background
    primary_color: Optional[str] = "#dc2626"  # Default red
    secondary_color: Optional[str] = "#1e3a5f"  # Default navy
    accent_color: Optional[str] = "#f59e0b"  # Default amber
    # Weather location settings
    weather_latitude: Optional[float] = None
    weather_longitude: Optional[float] = None
    weather_location_name: Optional[str] = None
    # Timezone settings
    timezone: Optional[str] = "America/Chicago"  # Default to Central Time
    use_browser_timezone: bool = False  # If true, use browser/device timezone instead
    # Shift rotation settings
    shift_reference_date: Optional[str] = "2026-03-24"  # Reference date for shift calculation
    shift_reference_shift: Optional[str] = "C"  # Which shift was on duty on reference date
    # Leave year settings (fiscal year for leave tracking)
    leave_year_start_month: int = 1  # 1-12, default January (calendar year)
    leave_year_start_day: int = 1  # 1-31, default 1st
    # Holiday Accrual Settings
    holiday_pay_period: str = "biweekly"  # weekly, biweekly, semimonthly, monthly
    holiday_accrual_mode: str = "per_period"  # per_period or yearly
    holiday_accrual_rate_per_period: float = 4.0  # Hours accrued per pay period (default)
    holiday_accrual_rate_yearly: float = 104.0  # Hours accrued per year (alternative)
    holiday_reset_mode: str = "none"  # none, calendar_year, fiscal_year
    holiday_allow_negative: bool = True  # Allow negative balance
    holiday_pay_period_start_date: Optional[str] = None  # YYYY-MM-DD anchor date for pay periods
    # Webhook Notification Settings (Make.com integration)
    # Single URL for all notification types - Make.com scenario routes by event_type
    webhook_url: Optional[str] = None  # Make.com webhook URL
    webhook_enabled: bool = False  # Master enable/disable for webhooks
    webhook_api_key: Optional[str] = None  # Optional Make.com API key for authentication
    # Operational settings
    shifts: List[str] = ["A", "B", "C"]
    ranks: List[str] = [
        "Fire Chief", "Deputy Chief", "Battalion Chief", "Captain",
        "Lieutenant", "Engineer", "Firefighter", "Firefighter/Paramedic", "Firefighter/EMT"
    ]
    apparatus_types: List[str] = ["Engine", "Medic", "Ladder", "Rescue", "Battalion Chief", "Brush", "Tanker"]
    # Feature switches (see features.FEATURE_CATALOG); missing keys default to ON
    features: Dict[str, bool] = {}


class TenantBrandingUpdate(BaseModel):
    """Schema for updating tenant branding"""
    logo_url: Optional[str] = None
    login_background_url: Optional[str] = None
    primary_color: Optional[str] = None
    secondary_color: Optional[str] = None
    accent_color: Optional[str] = None
    custom_branding: bool = True


class Tenant(BaseModel):
    """Tenant model for multi-tenant SaaS"""
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str  # Display name (e.g., "Medina County Fire Department")
    subdomain: str  # URL subdomain (e.g., "medina" for medina.app.com)
    status: TenantStatus = TenantStatus.ACTIVE
    settings: TenantSettings = Field(default_factory=TenantSettings)
    admin_email: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: Optional[str] = None
    is_active: bool = True


class TenantCreate(BaseModel):
    """Schema for creating a new tenant"""
    name: str
    subdomain: str
    admin_email: Optional[str] = None
    admin_name: str = "Admin User"
    admin_payroll: str = "100001"
    settings: Optional[TenantSettings] = None


class TenantUpdate(BaseModel):
    """Schema for updating a tenant"""
    name: Optional[str] = None
    status: Optional[TenantStatus] = None
    settings: Optional[TenantSettings] = None
    admin_email: Optional[str] = None
    is_active: Optional[bool] = None


class TenantResponse(BaseModel):
    """Response model for tenant"""
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    subdomain: str
    status: TenantStatus
    settings: TenantSettings
    admin_email: Optional[str]
    created_at: str
    is_active: bool
    user_count: Optional[int] = 0
    station_count: Optional[int] = 0


# Super Admin role for managing tenants
class SuperAdminRole(str, Enum):
    SUPER_ADMIN = "super_admin"
