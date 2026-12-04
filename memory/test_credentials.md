# Medina County BC Staffing - Test Credentials

> **2026-06 pre-publish purge:** every test/demo login below the admin was DELETED from the preview DB (backup: /app/memory/backups/preview_purge_*.json.gz). Only these two logins remain:

- **100001 / admin123** — Admin User (admin)
- **123456 / (user's own password)** — Aj Castillo, Battalion Chief

All other accounts listed in the historical section below NO LONGER EXIST; recreate via Admin → Personnel if a test needs them.

---
## Historical (deleted) accounts

## Super Admin Account
- **Payroll Number**: 100001
- **Password**: admin123
- **Role**: Admin + Super Admin
- **Access**: Full platform access including tenant management at `/super-admin`

## Admin Account
- **Payroll Number**: 100001
- **Password**: admin123
- **Role**: Admin (full access to all features within tenant)

## Battalion Chief Account
- **Payroll Number**: 100002
- **Password**: bc123  (re-created 2026-10-05 as "Test Battalion Chief", role battalion_chief, no station/personnel record — login verified)
- **Role**: Battalion Chief

## Firefighter Account (for testing notifications)
- **Payroll Number**: 200003 or 200001
- **Password**: firefighter123 or changeme123 (default)
- **Role**: Firefighter
- **Note**: View-only access to Daily Worksheet (no edit, no remarks). Must change password on first login.

## Firefighter Account (QA testing, verified 2026-01-14)
- **Payroll Number**: 1234
- **Password**: firefighter123
- **Role**: Firefighter (name: "Test John Doe")
- **Note**: Password set via admin reset-password endpoint; must_change_password=False. Use this account for non-officer / can_delete=false shared-ics-form tests.

## View-Only Roles
The following roles have view-only access to Daily Worksheet (can see staffing grid but cannot edit and cannot see remarks/notes):
- Firefighter
- Part-Time Firefighter
- Volunteer Firefighter
- Engineer / Driver Operator

## Default Password for New Personnel/Users
- **Default Password**: changeme123
- **Note**: All newly created personnel/users will have this password and must change it on first login

## Default Password for New Tenant Admins
- **Default Password**: changeme123
- **Note**: Created when Super Admin creates a new tenant

## Default Part-Time Employee Password
- **Initial Password**: parttime123
- **Note**: Must change password on first login

## Default Volunteer Password
- **Initial Password**: volunteer123
- **Note**: Must change password on first login

## Request-flow UI test members (iter77, may be deleted by cleanup)
- UIREQ1 / testpass1 — Dana Ortiz, Firefighter (member, requester)
- UIREQ2 / testpass1 — Mike Chen, Engineer (trade partner)
- UIREQ3 / testpass1 — Lt Pat Reyes, Lieutenant (can approve trades; benefit-time approval only after BC flags them in Leave Management › Shift Trade › approvers)
- UIBC1 / changeme123 — Sam Hill, Battalion Chief, A shift Sta 10 (linked personnel; can accept & approve / self-approve trades). Has an approved demo trade with Dana Ortiz: BC works 12/15, Dana works 12/21.

## EMS Supply Board access QA accounts (created 2026-06, tenant-medina-county, Station 10, A shift)
- QACAPT / qapass123 — QA Captain (rank Captain, role captain)
- QAFF / qapass123 — QA Firefighter (rank Firefighter)
- QAEMSSUP / qapass123 — QA EMS Supervisor (rank "EMS Supervisor", role captain)
Use to test the main EMS Supply Board lock (BC & above) and the admin rank switches (ems_board_ranks).
- QAFFC / qapass123 — QA Firefighter C (rank Firefighter, C shift, sta-10, bat-8110) — trade partner for shift-trade tests
- QAFF now has a personnel record (Firefighter, sta-10, A shift, bat-8110); QACAPT personnel is sta-10 A, bat-8110.

## Temp admin for email-code (2FA) testing (NOT super admin)
- Payroll: TMPADM / Password: Temp123!  (role admin, tenant-medina-county, email info@bcstaffing360.com)
- Super admins (100001) skip the sign-in email code by design.
- To pass an emailed code in tests: after POST /api/auth/login returns {code_required, code_id}, set
  db.email_codes.update_one({"id": code_id}, {"$set": {"code_hash": sha256("123456").hexdigest()}}) then enter 123456.
- Endpoints: POST /api/auth/verify-code {code_id, code}, POST /api/auth/resend-code {code_id},
  POST /api/controlled/register/{entry_id}/delete-code, DELETE /api/controlled/register/{entry_id} {reason, code_id, code},
  GET/PUT /api/security/settings, GET /api/security/events, GET/PUT /api/security/tenants/{tenant_id} (super admin)
