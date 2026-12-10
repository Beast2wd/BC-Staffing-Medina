"""
Pydantic models for the Medina County BC Staffing application
"""
from pydantic import BaseModel, Field, ConfigDict, model_validator
from typing import List, Optional, Dict
import uuid
from datetime import datetime, timezone


class UserRole:
    ADMIN = "admin"
    BATTALION_CHIEF = "battalion_chief"
    CAPTAIN = "captain"
    LIEUTENANT = "lieutenant"
    FIREFIGHTER = "firefighter"
    VOLUNTEER = "volunteer"


class UserBase(BaseModel):
    model_config = ConfigDict(extra="ignore")
    payroll_number: str
    name: str
    rank: str
    role: str
    station_id: Optional[str] = None
    shift: Optional[str] = None  # A, B, or C
    is_active: bool = True


class UserCreate(BaseModel):
    payroll_number: str
    password: str
    name: str
    rank: str
    role: str = UserRole.FIREFIGHTER
    station_id: Optional[str] = None
    shift: Optional[str] = None
    must_change_password: bool = False
    email: Optional[str] = None
    phone_number: Optional[str] = None


class UserLogin(BaseModel):
    payroll_number: str
    password: str
    subdomain: Optional[str] = None  # For subdomain-based tenant routing


class UserResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    payroll_number: str
    name: str
    rank: str
    role: str
    station_id: Optional[str] = None
    shift: Optional[str] = None
    is_active: bool
    must_change_password: bool = False
    email: Optional[str] = None
    phone_number: Optional[str] = None
    is_super_admin: bool = False
    tenant_id: Optional[str] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
    must_change_password: bool = False


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


class SetTemporaryPassword(BaseModel):
    personnel_id: str
    temporary_password: str


class UserUpdate(BaseModel):
    name: Optional[str] = None
    rank: Optional[str] = None
    role: Optional[str] = None
    station_id: Optional[str] = None
    shift: Optional[str] = None
    is_active: Optional[bool] = None
    payroll_number: Optional[str] = None
    email: Optional[str] = None
    phone_number: Optional[str] = None


class PersonnelBase(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    payroll_number: str
    name: str
    rank: str
    station_id: str
    shift: str  # A, B, or C
    battalion_id: str
    is_active: bool = True
    certifications: List[str] = []
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    telestaff_id: Optional[str] = None  # payroll system ID when it differs from payroll_number
    overtime_hours_worked: float = 0.0  # Running total of overtime hours worked
    # Leave balance allocation (annual) - days and hours
    annual_vacation_days: int = 15  # Default 15 days per year
    annual_vacation_hours: int = 360  # Default 360 hours (15 days x 24 hours)
    annual_sick_days: int = 12  # Default 12 days per year
    annual_sick_hours: int = 288  # Default 288 hours (12 days x 24 hours)
    annual_holiday_days: int = 11  # Default 11 holidays per year
    annual_holiday_hours: int = 264  # Default 264 hours (11 days x 24 hours)
    leave_year_start: Optional[str] = None  # YYYY-MM-DD, defaults to Jan 1
    # PTO Settings - Universal for all leave types per Policy P-021
    personnel_type: str = "operations"  # operations or administrative (determines accrual rates)
    is_military: bool = False  # military member: 15 paid military leave days per fiscal year (Oct 1 – Sep 30)
    can_ride_officer: bool = False  # approved to ride as acting officer: unlocks the OFFICER tab / station log
    can_ride_engineer: bool = False  # approved to ride the engineer (driver) seat
    can_ride_bc: bool = False  # approved to ride as acting Battalion Chief
    hire_date: Optional[str] = None  # YYYY-MM-DD, for years of service calculation
    vacation_current_balance: float = 0.0  # Current vacation balance (can be negative)
    sick_current_balance: float = 0.0  # Current sick balance (CANNOT be negative per policy)
    holiday_current_balance: float = 0.0  # Current holiday balance (can be negative)
    # Legacy fields for backward compatibility
    holiday_accrual_override: bool = False
    holiday_accrual_rate_override: Optional[float] = None
    holiday_accrual_mode_override: Optional[str] = None
    holiday_last_accrual_date: Optional[str] = None
    holiday_hire_date: Optional[str] = None  # Deprecated: use hire_date instead
    holiday_personnel_type: str = "shift"  # Deprecated: use personnel_type instead
    custom_balances: Dict[str, float] = {}  # department-defined banks: {custom_<key>: hours}, stored as <key>_current_balance

    @model_validator(mode="before")
    @classmethod
    def _collect_custom_balances(cls, data):
        if isinstance(data, dict):
            found = {k[:-len("_current_balance")]: v for k, v in data.items() if k.startswith("custom_") and k.endswith("_current_balance") and v is not None}
            if found:
                data = {**data, "custom_balances": {**found, **(data.get("custom_balances") or {})}}
        return data


class PersonnelCreate(BaseModel):
    payroll_number: str
    name: str
    rank: str
    station_id: str
    shift: str
    battalion_id: str
    certifications: List[str] = []
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    telestaff_id: Optional[str] = None
    annual_vacation_days: int = 15
    annual_vacation_hours: int = 360
    annual_sick_days: int = 12
    annual_sick_hours: int = 288
    annual_holiday_days: int = 11
    annual_holiday_hours: int = 264
    leave_year_start: Optional[str] = None
    # PTO fields - Universal for all leave types per P-021
    personnel_type: str = "operations"
    is_military: bool = False
    can_ride_officer: bool = False
    can_ride_engineer: bool = False
    can_ride_bc: bool = False
    hire_date: Optional[str] = None
    vacation_current_balance: float = 0.0
    sick_current_balance: float = 0.0
    holiday_current_balance: float = 0.0


class PersonnelUpdate(BaseModel):
    payroll_number: Optional[str] = None
    name: Optional[str] = None
    rank: Optional[str] = None
    station_id: Optional[str] = None
    shift: Optional[str] = None
    battalion_id: Optional[str] = None
    is_active: Optional[bool] = None
    certifications: Optional[List[str]] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    telestaff_id: Optional[str] = None
    annual_vacation_days: Optional[int] = None
    annual_vacation_hours: Optional[int] = None
    annual_sick_days: Optional[int] = None
    annual_sick_hours: Optional[int] = None
    annual_holiday_days: Optional[int] = None
    annual_holiday_hours: Optional[int] = None
    leave_year_start: Optional[str] = None
    # PTO fields - Universal for all leave types per P-021
    personnel_type: Optional[str] = None
    is_military: Optional[bool] = None
    can_ride_officer: Optional[bool] = None
    can_ride_engineer: Optional[bool] = None
    can_ride_bc: Optional[bool] = None
    hire_date: Optional[str] = None
    vacation_current_balance: Optional[float] = None
    sick_current_balance: Optional[float] = None
    holiday_current_balance: Optional[float] = None
    # Legacy fields for backward compatibility
    holiday_accrual_override: Optional[bool] = None
    holiday_accrual_rate_override: Optional[float] = None
    holiday_accrual_mode_override: Optional[str] = None
    holiday_hire_date: Optional[str] = None
    holiday_personnel_type: Optional[str] = None
    holiday_last_accrual_date: Optional[str] = None


class Station(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    station_number: str
    name: str
    battalion_id: str
    address: Optional[str] = None
    minimum_staffing: int = 3
    apparatus: List[str] = []


class StationCreate(BaseModel):
    station_number: str
    name: str
    battalion_id: str
    address: Optional[str] = None
    minimum_staffing: int = 3
    apparatus: List[str] = []


class Battalion(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    battalion_number: str
    name: str
    chief_payroll: Optional[str] = None


class StaffingCategory:
    MINIMUM_STAFFING = "minimum_staffing"
    PERSONNEL_ASSIGNED = "personnel_assigned"
    DEBIT_DAY = "debit_day"
    OVERTIME_CR = "overtime_cr"
    HOLD_OVER = "hold_over"
    OUT_OF_DISTRICT_FILL_IN_PLUS = "out_of_district_fill_in_plus"
    OUT_OF_DISTRICT_FILL_IN_MINUS = "out_of_district_fill_in_minus"
    PRESCHEDULED_HOLIDAYS = "prescheduled_holidays"
    GUARANTEED_HOLIDAY = "guaranteed_holiday"
    DAY_OF_HOLIDAYS = "day_of_holidays"
    FMLA = "fmla"
    VAC_EMERGENCY = "vac_emergency"
    VAC_SCHEDULED = "vac_scheduled"
    VAC_SCHEDULED_DEBIT = "vac_scheduled_debit"
    SICK_MEMBER = "sick_member"
    SICK_FAMILY = "sick_family"
    INJURED_ON_DUTY = "injured_on_duty"
    SCHEDULED_OTHER = "scheduled_other"
    UNSCHEDULED_OTHER = "unscheduled_other"
    EMS_ADJUSTED = "ems_adjusted"
    SAP_ADJUSTED = "sap_adjusted"
    IN_DISTRICT_FILL_IN_MINUS = "in_district_fill_in_minus"
    IN_DISTRICT_FILL_IN_PLUS = "in_district_fill_in_plus"


class StaffingRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    date: str  # ISO date string YYYY-MM-DD
    station_id: str
    battalion_id: str
    shift: str  # A, B, or C
    personnel_assigned: List[str] = []  # List of personnel IDs
    categories: dict = {}  # Category name -> count
    remarks: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    last_modified_by: Optional[str] = None  # Payroll number of who made last change
    change_history: List[dict] = []  # Audit log of changes


class StaffingRecordCreate(BaseModel):
    date: str
    station_id: str
    battalion_id: str
    shift: str
    personnel_assigned: List[str] = []
    categories: dict = {}
    remarks: str = ""


class StaffingRecordUpdate(BaseModel):
    personnel_assigned: Optional[List[str]] = None
    categories: Optional[dict] = None
    remarks: Optional[str] = None


class ApparatusAssignment(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    date: str
    station_id: str
    apparatus_name: str
    battalion_id: str
    shift: str
    personnel_ids: List[str] = []
    position_assignments: dict = {}  # personnel_id -> riding_position (A, B, C, D)
    personnel_names: dict = {}  # personnel_id -> display name (enriched by API)
    carried_from: Optional[str] = None  # Day-1 assignment id this Day-2 record mirrors (None once edited independently)
    open_seats: List[dict] = []  # members who dropped off (leave / trade) — seat flagged to fill until seated or cleared


class ApparatusAssignmentCreate(BaseModel):
    date: str
    station_id: str
    apparatus_name: str
    battalion_id: str
    shift: str
    personnel_ids: List[str] = []
    position_assignments: dict = {}  # personnel_id -> riding_position


class ApparatusAssignmentUpdate(BaseModel):
    personnel_ids: Optional[List[str]] = None
    position_assignments: Optional[dict] = None


class LeaveRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    personnel_id: str
    leave_type: str  # sick, vacation, holiday, fmla, etc.
    start_date: str
    end_date: str
    hours: float = 24.0  # Hours of leave (default 24 for full shift)
    status: str = "approved"  # pending, approved, denied
    notes: str = ""
    pay_source: Optional[str] = None  # maternity: sick / vacation / holiday bank the hours come from, or "unpaid"
    fmla: bool = False  # designated FMLA → worksheet counts it under FMLA (-), excluded from max-off
    deducted_hours: Optional[float] = None  # hours actually taken from the bank (less than `hours` when a no-negative bank floored at 0)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class LeaveRecordCreate(BaseModel):
    personnel_id: str
    leave_type: str
    start_date: str
    end_date: str
    hours: float = 24.0  # Hours of leave (default 24 for full shift)
    status: str = "approved"
    notes: str = ""
    pay_source: Optional[str] = None
    fmla: bool = False


# Deployment Tracker Models
class CertificationInfo(BaseModel):
    """Certification with expiration tracking"""
    certified: bool = False
    expiration_date: Optional[str] = None  # YYYY-MM-DD format
    certification_date: Optional[str] = None  # When they got certified
    document_url: Optional[str] = None  # URL to cert document
    notes: Optional[str] = None


class DeploymentRoster(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    rank: str
    ems_level: str
    seniority_date: str = ""
    eligible_tifmas: bool = False
    eligible_emtf: bool = False
    last_deployment: str = ""
    deployments_last_12mo: int = 0
    tifmas_score: float = 0
    emtf_score: float = 0
    last_tifmas_deploy: str = ""
    last_emtf_deploy: str = ""
    # Basic certification flags (legacy)
    ff1: bool = False
    crew_boss: bool = False
    engine_boss: bool = False
    mist: bool = False
    wpu: bool = False
    astl: bool = False
    medl: bool = False
    tech_spec: bool = False
    pack_test_level: str = ""  # Arduous, Moderate, Light
    # Enhanced certification tracking with expirations
    certifications: dict = Field(default_factory=lambda: {
        "ff1": {"certified": False, "expiration_date": None, "certification_date": None},
        "ff2": {"certified": False, "expiration_date": None, "certification_date": None},
        "crew_boss": {"certified": False, "expiration_date": None, "certification_date": None},
        "engine_boss": {"certified": False, "expiration_date": None, "certification_date": None},
        "mist": {"certified": False, "expiration_date": None, "certification_date": None},
        "wpu": {"certified": False, "expiration_date": None, "certification_date": None},
        "astl": {"certified": False, "expiration_date": None, "certification_date": None},
        "medl": {"certified": False, "expiration_date": None, "certification_date": None},
        "tech_spec": {"certified": False, "expiration_date": None, "certification_date": None},
        "pack_test": {"certified": False, "expiration_date": None, "level": "Arduous"},
        "ems": {"certified": False, "expiration_date": None, "level": ""},
        "hazmat_awareness": {"certified": False, "expiration_date": None},
        "hazmat_ops": {"certified": False, "expiration_date": None},
        "rope_rescue": {"certified": False, "expiration_date": None},
        "swift_water": {"certified": False, "expiration_date": None},
        "driver_operator": {"certified": False, "expiration_date": None},
    })
    # Rotation tracking
    rotation_score: float = 0  # Lower score = higher priority for next deployment
    total_deployments: int = 0
    total_deployment_days: int = 0
    last_offered_date: str = ""  # When they were last offered a deployment
    declined_count: int = 0  # Number of times they declined
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class DeploymentLog(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    date: str
    incident_type: str  # TIFMAS, EMTF
    incident_name: str
    personnel_name: str
    personnel_id: str = ""
    position: str  # AST, FFT1, CRWB, ENGB, etc.
    notes: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class OvertimeRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    personnel_id: str
    date: str
    hours: float
    station_id: str
    battalion_id: str
    status: str = "available"  # available, assigned, declined
    notes: str = ""
    phone_number: str = ""
    email: str = ""
    shift_type: str = "24"  # "12" or "24" hour shift
    backfill_deployment_id: Optional[str] = None
    backfill_deployment_type: Optional[str] = None
    backfill_for_personnel_name: Optional[str] = None


class OvertimeRecordCreate(BaseModel):
    personnel_id: str
    date: str
    hours: float
    station_id: str
    battalion_id: str
    status: str = "available"
    notes: str = ""
    phone_number: str = ""
    email: str = ""
    shift_type: str = "24"  # "12" or "24" hour shift
    backfill_deployment_id: Optional[str] = None
    backfill_deployment_type: Optional[str] = None
    backfill_for_personnel_name: Optional[str] = None


class FillIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    personnel_id: str
    personnel_name: str = ""
    from_station_id: str
    to_station_id: str
    from_battalion_id: str = ""
    to_battalion_id: str = ""
    scope: str = "in_battalion"  # in_battalion | out_of_battalion
    start_date: str
    end_date: str
    reason: str = "Minimum staffing"
    notes: str = ""
    backfill_deployment_id: Optional[str] = None
    chain_id: str = ""  # shared across re-routed hops of the same detail
    previous_fill_in_id: Optional[str] = None
    previous_station_id: Optional[str] = None  # station the person was re-routed from
    created_by: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class FillInCreate(BaseModel):
    personnel_id: str
    to_station_id: str
    start_date: str
    end_date: Optional[str] = None
    reason: str = "Minimum staffing"
    notes: str = ""
    backfill_deployment_id: Optional[str] = None
    apparatus_name: Optional[str] = None  # seat the person on this apparatus at the receiving station
    position: Optional[str] = None  # riding position A/B/C/D


class FillInReroute(BaseModel):
    to_station_id: str
    date: str
    reason: str = "Minimum staffing"
    notes: str = ""


class FillInReturn(BaseModel):
    date: str
    notes: str = ""
    apparatus_name: Optional[str] = None
    position: Optional[str] = None


class FillInMovement(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    fill_in_id: str
    chain_id: str = ""
    personnel_id: str
    personnel_name: str = ""
    action: str  # fill_in | reroute | return | cancelled
    date: str
    from_station_id: str
    to_station_id: str
    home_station_id: str = ""
    reason: str = ""
    notes: str = ""
    performed_by: str = ""
    at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class DeploymentApparatus(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    deployment_type: str  # TIFMAS or EMTF
    apparatus_name: str
    location: str = ""
    departure_date: str
    departure_time: str = ""
    return_date: str = ""
    return_time: str = ""
    personnel_names: List[str] = []
    notes: str = ""
    created_by: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class DeploymentApparatusCreate(BaseModel):
    deployment_type: str
    apparatus_name: str
    location: str = ""
    departure_date: str
    departure_time: str = ""
    return_date: str = ""
    return_time: str = ""
    personnel_names: List[str] = []
    notes: str = ""


class DeploymentRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    personnel_id: str
    personnel_name: str = ""
    deployment_type: str
    start_date: str
    end_date: str
    location: str
    notes: str = ""
    station: str = ""
    shift: str = ""


class DeploymentHistory(BaseModel):
    """Comprehensive deployment history for tracking and reporting"""
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    deployment_type: str  # TIFMAS, EMTF
    incident_name: str
    location: str
    start_date: str
    end_date: str
    status: str = "active"  # active, completed, cancelled
    personnel: List[dict] = []  # List of {id, name, rank, position, accepted_date}
    total_personnel: int = 0
    notes: str = ""
    created_by: str = ""  # User who created the deployment
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    completed_at: Optional[str] = None


class CertificationAlert(BaseModel):
    """Alert for expiring certifications"""
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    personnel_id: str
    personnel_name: str
    certification_type: str
    expiration_date: str
    days_until_expiry: int
    alert_level: str  # expired, critical (< 30 days), warning (< 90 days), upcoming (< 180 days)
    acknowledged: bool = False
    acknowledged_by: Optional[str] = None
    acknowledged_at: Optional[str] = None


# Volunteer Models
class VolunteerRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    personnel_id: str
    date: str
    hours: float
    station_id: str
    battalion_id: str
    status: str = "assigned"  # available, assigned, declined - now defaults to assigned
    notes: str = ""
    phone_number: str = ""
    shift_type: str = "24"  # "12" or "24" hour shift
    assigned_shift: str = ""  # A, B, or C - the shift volunteer is assigning themselves to
    assigned_station_id: str = ""  # The station volunteer is assigning themselves to
    hours_worked: float = 0  # Actual hours worked (for tracking)
    check_in_time: str = ""  # When volunteer checked in
    check_out_time: str = ""  # When volunteer checked out
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class VolunteerRecordCreate(BaseModel):
    personnel_id: str
    date: str
    hours: float
    station_id: str
    battalion_id: str
    status: str = "assigned"  # Auto-assigned when submitted
    notes: str = ""
    phone_number: str = ""
    shift_type: str = "24"
    assigned_shift: str = ""
    assigned_station_id: str = ""
    hours_worked: float = 0
    check_in_time: str = ""
    check_out_time: str = ""


# Volunteer Firefighter Models
class Volunteer(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    contact_phone: str = ""
    contact_email: str = ""
    station_id: str = ""  # Preferred station
    certifications: List[str] = []
    notes: str = ""
    is_active: bool = True
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class VolunteerCreate(BaseModel):
    name: str
    contact_phone: str = ""
    contact_email: str = ""
    station_id: str = ""
    certifications: List[str] = []
    notes: str = ""


class VolunteerUpdate(BaseModel):
    name: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    station_id: Optional[str] = None
    certifications: Optional[List[str]] = None
    notes: Optional[str] = None
    is_active: Optional[bool] = None


# Part-Time Employee Models
class PartTimeEmployee(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    employee_number: str
    name: str
    rank: str = ""
    certifications: List[str] = []
    contact_phone: str = ""
    contact_email: str = ""
    notes: str = ""
    is_active: bool = True
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class PartTimeEmployeeCreate(BaseModel):
    employee_number: str
    name: str
    rank: str = ""
    certifications: List[str] = []
    contact_phone: str = ""
    contact_email: str = ""
    notes: str = ""


class PartTimeEmployeeUpdate(BaseModel):
    employee_number: Optional[str] = None
    name: Optional[str] = None
    rank: Optional[str] = None
    certifications: Optional[List[str]] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    notes: Optional[str] = None
    is_active: Optional[bool] = None


# Part-Time Availability Models
class PartTimeAvailability(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    employee_id: str  # Reference to part-time employee
    employee_name: str = ""
    employee_number: str = ""
    date: str
    shift: str  # A, B, or C
    hours: int = 24
    status: str = "available"  # available, assigned, declined
    assigned_station_id: str = ""  # Station assigned when approved
    notes: str = ""
    battalion_id: str = ""
    approved_by: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class PartTimeAvailabilityCreate(BaseModel):
    employee_id: str
    date: str
    shift: str
    hours: int = 24
    notes: str = ""
    battalion_id: str = ""


class PartTimeAvailabilityUpdate(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None
    hours: Optional[int] = None
    assigned_station_id: Optional[str] = None


class RemarkEntry(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    date: str
    battalion_id: str
    content: str
    created_by: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# Deployment Request Models
class TIFMASDeployRequest(BaseModel):
    personnel_ids: List[str]
    start_date: str
    end_date: str
    location: str
    notes: str = ""


class EMTFDeployRequest(BaseModel):
    personnel_ids: List[str]
    start_date: str
    end_date: str
    location: str
    notes: str = ""


# Notification Models
class NotificationRecipient(BaseModel):
    id: str
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None


class BroadcastNotificationRequest(BaseModel):
    recipients: List[NotificationRecipient]
    subject: str
    message: str
    send_sms: bool = True
    send_email: bool = True
    date: Optional[str] = None


# Password Reset Model
class ResetPasswordRequest(BaseModel):
    new_password: str
    force_change: bool = False  # If true, user must change password on first login
