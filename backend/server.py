"""
Medina County BC Staffing - Main FastAPI Application

This is the main entry point that registers all modular routers.
The application has been refactored from a 4000+ line monolithic file
into separate route modules for better maintainability.
"""
from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware
import os
import logging

from database import shutdown_db_client

# Import all route modules
from routes.auth_routes import router as auth_router
from routes.personnel_routes import router as personnel_router
from routes.stations_routes import router as stations_router
from routes.staffing_routes import router as staffing_router
from routes.fillin_routes import router as fillin_router
from routes.volunteer_routes import router as volunteer_router
from routes.parttime_routes import router as parttime_router
from routes.overtime_routes import router as overtime_router
from routes.deployments_routes import router as deployments_router
from routes.users_routes import router as users_router
from routes.notifications_routes import router as notifications_router
from routes.reports_routes import router as reports_router
from routes.misc_routes import router as misc_router
from routes.websocket_routes import router as websocket_router
from routes.user_notifications_routes import router as user_notifications_router
from routes.tenant_routes import router as tenant_router
from routes.platform_routes import router as platform_router
from routes.weather_routes import router as weather_router
from routes.holiday_accrual_routes import router as holiday_accrual_router
from routes.pto_settings_routes import router as pto_settings_router
from routes.voice_feedback_routes import router as voice_feedback_router
from routes.voice_command_routes import router as voice_command_router
from routes.tactical_routes import router as tactical_router
from routes.geo_routes import router as geo_router
from routes.display_routes import router as display_router, tv_router as display_tv_router
from routes.ics_forms_routes import router as ics_forms_router
from routes.profile_routes import router as profile_router
from routes.requests_routes import router as requests_router
from routes.cron_routes import router as cron_router
from routes.station_log_routes import router as station_log_router
from routes.truck_check_routes import router as truck_check_router
from routes.narcotic_routes import router as narcotic_router
from routes.cs_compliance_routes import router as cs_compliance_router
from routes.ems_supply_routes import router as ems_supply_router
from routes.security_routes import router as security_router
from routes.calendar_feed_routes import router as calendar_feed_router
from routes.public_assets_routes import router as public_assets_router, remember_base
from routes.duty_time_routes import router as duty_time_router
from routes.payroll_integration_routes import router as payroll_router
from routes.sso_routes import router as sso_router
from routes.modules_routes import router as modules_router
from routes.training_routes import router as training_router
from routes.documents_routes import router as documents_router
from routes.setup_routes import router as setup_router

# Initialize FastAPI app
app = FastAPI(
    title="Medina County BC Staffing API",
    description="Fire Department Staffing Management System",
    version="2.0.0"
)

# Register all routers under /api prefix
app.include_router(auth_router, prefix="/api")
app.include_router(personnel_router, prefix="/api")
app.include_router(stations_router, prefix="/api")
app.include_router(staffing_router, prefix="/api")
app.include_router(fillin_router, prefix="/api")
app.include_router(volunteer_router, prefix="/api")
app.include_router(parttime_router, prefix="/api")
app.include_router(overtime_router, prefix="/api")
app.include_router(deployments_router, prefix="/api")
app.include_router(users_router, prefix="/api")
app.include_router(notifications_router, prefix="/api")
app.include_router(reports_router, prefix="/api")
app.include_router(misc_router, prefix="/api")
app.include_router(websocket_router, prefix="/api")
app.include_router(user_notifications_router, prefix="/api")
app.include_router(tenant_router, prefix="/api")
app.include_router(platform_router, prefix="/api")
app.include_router(weather_router, prefix="/api")
app.include_router(holiday_accrual_router, prefix="/api")
app.include_router(pto_settings_router, prefix="/api")
app.include_router(voice_feedback_router, prefix="/api")
app.include_router(voice_command_router, prefix="/api")
app.include_router(tactical_router, prefix="/api")
app.include_router(geo_router, prefix="/api")
app.include_router(display_router, prefix="/api")
app.include_router(display_tv_router, prefix="/api")
app.include_router(ics_forms_router, prefix="/api")
app.include_router(profile_router, prefix="/api")
app.include_router(requests_router, prefix="/api")
app.include_router(cron_router, prefix="/api")
app.include_router(station_log_router, prefix="/api")
app.include_router(truck_check_router, prefix="/api")
app.include_router(narcotic_router, prefix="/api")
app.include_router(cs_compliance_router, prefix="/api")
app.include_router(ems_supply_router, prefix="/api")
app.include_router(security_router, prefix="/api")
app.include_router(calendar_feed_router, prefix="/api")
app.include_router(public_assets_router, prefix="/api")
app.include_router(duty_time_router, prefix="/api")
app.include_router(payroll_router, prefix="/api")
app.include_router(sso_router, prefix="/api")
app.include_router(modules_router, prefix="/api")
app.include_router(training_router, prefix="/api")
app.include_router(documents_router, prefix="/api")
app.include_router(setup_router, prefix="/api")


@app.middleware("http")
async def _capture_public_base(request, call_next):
    if request.url.path.startswith("/api/auth"):
        try:
            await remember_base(request)
        except Exception:
            pass
    return await call_next(request)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Logging configuration
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


@app.on_event("startup")
async def load_shift_schedules():
    from shift_schedule import load_cache
    await load_cache()
    from database import db
    await db.revoked_tokens.create_index("jti", unique=True)
    await db.revoked_tokens.create_index("expires_at", expireAfterSeconds=0)
    await db.login_failures.create_index("key", unique=True)
    await db.email_codes.create_index("expires_at", expireAfterSeconds=3600)
    await db.security_events.create_index([("tenant_id", 1), ("at", -1)])
    await db.users.create_index("calendar_token", sparse=True)


@app.on_event("shutdown")
async def shutdown_event():
    await shutdown_db_client()


# Root endpoint for basic health check
@app.get("/")
async def root():
    return {
        "message": "Medina County BC Staffing API",
        "version": "2.0.0",
        "docs": "/docs"
    }
