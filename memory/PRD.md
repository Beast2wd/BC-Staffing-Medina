# Medina County BC Staffing - Product Requirements Document

## Original Problem Statement
Create a fire department staffing website called "Medina County BC Staffing" that tracks department personnel at each station, showing personnel assigned for each shift (A, B, C) at Fire Stations 10, 11, 12, 14, 15, 20, 40, and 60. Professional design with dark/light mode toggle.

## User Personas
1. **Admin** - Full access to all features
2. **Battalion Chief** - Staffing management, overtime assignment
3. **Captain/Lieutenant** - Edit access to staffing records
4. **Firefighter** - View-only access EXCEPT Overtime tab (can submit availability)

## Shift Rotation
- 48 hours on, 96 hours off (2 days on, 4 days off per shift)
- Reference: C shift on March 24-25, 2026
- Pattern: C,C,A,A,B,B,C,C,A,A,B,B...

## Personnel Ranks
Fire Chief, Asst. Chief, Deputy Chief, Battalion Chief, Captain, Lieutenant, Driver Operator, Paramedic, Firefighter, Volunteer Firefighter

## Staffing Categories
- Minimum Staffing
- Personnel Assigned (+)
- Overtime (+)
- Hold Over* (+)
- Out of Battalion Fill In (+/-)
- HOLIDAY (-)
- FMLA (-)
- VACATION (-)
- SICK (-)
- Injured On Duty (-)
- Scheduled Other (-)
- UnScheduled Other (-)
- In Battalion Fill In (+/-)

## Remarks & Notes Tabs
Overtime, HOLIDAY, VACATION, SICK, Remarks, District Fill-In

## Deployment Types
TIFMAS, TX-TF1, Mutual Aid, Strike Team, Task Force, Training, Special Assignment, Administrative, Other

## Implemented Features (March 25, 2026)

### Core Features
- ✅ Role-based authentication (Admin, BC, Captain, Lieutenant, Firefighter)
- ✅ Daily Worksheet with editable staffing grid
- ✅ Shift calendar (48 on/96 off rotation)
- ✅ Dark/Light mode toggle

### Personnel Management
- ✅ Add/Edit/Deactivate personnel
- ✅ Fields: Payroll, Name, Rank, Station, Shift, Phone, Certifications
- ✅ Updated ranks list
- ✅ Certification management with predefined options
- ✅ **Edit Payroll Number** - Payroll field now editable in Edit Personnel dialog (March 26, 2026)
- ✅ **Set Temporary Password** - Admin can assign temp password to personnel, creating user account (March 26, 2026)
- ✅ **Forced Password Change** - Users with temp password must change it on first login (ChangePasswordModal blocks access)
- ✅ **Password Strength Indicator** - Visual feedback (Weak/Fair/Good/Strong) with tips as users type new password (March 26, 2026)

### Overtime System
- ✅ **Overtime tab** - All users can submit availability
- ✅ **Battalion Chief Overtime** - Assign/manage overtime
- ✅ Phone number tracking for OT personnel
- ✅ Date navigation arrows
- ✅ Status tracking (Available, Assigned, Declined)
- ✅ Sync with daily worksheet Overtime (+) cell
- ✅ **Delete function** - BC can delete overtime records from list (March 26, 2026)
- ✅ **Hours worked tracking** - Running total of OT hours per personnel, updates on assign/decline (March 26, 2026)
- ✅ **12/24 hour shift types** - Option to select shift duration when submitting availability (March 26, 2026)
- ✅ **144 hour limit** - Availability can only be submitted up to 3 tours (144 hours) in advance (March 26, 2026)
- ✅ **Updated notice** - Decline responsibility includes "via department email and phone call" (March 26, 2026)
- ✅ **Removed station selection** - Uses personnel's home station automatically (March 26, 2026)
- ✅ **Self-remove from list** - Personnel can remove themselves via "Remove" option before being assigned (March 26, 2026)
- ✅ **OT Station dropdown** - Admin/BC/Captain/Lieutenant can select overtime station; syncs to daily worksheet (March 26, 2026)

### Station Management
- ✅ Add/Edit stations
- ✅ Configure apparatus per station
- ✅ Set minimum staffing

### User Management
- ✅ Add/Edit/Deactivate users
- ✅ Role assignment
- ✅ **Edit User** - Update name, rank, role, station, shift, status (March 27, 2026)
- ✅ **Reset Password** - Admin can reset any user's password (March 27, 2026)
- ✅ **Contact Info Fields** - Email and phone_number fields in Add/Edit dialogs, Contact column in table (May 15, 2026)
- ✅ **Force Password Change** - Reset Password dialog has checkbox to force password change on first login (May 15, 2026)
- ✅ **Password Visibility Toggle** - Eye icon to show/hide password in Add User dialog (May 19, 2026)

### Part-Time Management (April 20, 2026)
- ✅ Add/Edit/Delete part-time employees
- ✅ Employee number, name, rank, certifications fields
- ✅ Alphabetically sorted by name
- ✅ Search and filter by rank
- ✅ Located under Tools dropdown below User Management
- ✅ **Contact Info Fields** - Phone and Email fields in Add/Edit dialogs, Contact column in table
- ✅ **Auto User Account Creation** - User account is auto-created with `parttime123` password and forced password change on first login (May 15, 2026)
- ✅ **Login Info Notice** - Add dialog shows login instructions with initial password `parttime123` (May 15, 2026)
- ✅ **User Management Sync** - Part-time employees automatically appear in User Management for role assignment; deletion deactivates their user account (May 19, 2026)

### Part-Time Availability (April 20, 2026)
- ✅ Part-Time Availability page under Personnel dropdown (between Overtime and Volunteer)
- ✅ Submit availability for part-time employees (NOT auto-assigned like volunteers)
- ✅ No station selection required
- ✅ 24-hour fixed shift duration
- ✅ Color-coded calendar with shift badges (A=Red, B=Green, C=Blue)
- ✅ Notes section for additional information
- ✅ Status dropdown shows only "Available" and "Declined" (removed "Assigned")
- ✅ "Decline Shift" button for assigned shifts with confirmation
- ✅ Important warning notice about declining assigned shifts

### Part-Time BC Management (April 20, 2026)
- ✅ Battalion Chief > Part-Time Available page (between Overtime Available and Volunteer Scheduled)
- ✅ Approve/Decline pending part-time availability requests
- ✅ **Station selection dropdown** in pending approvals table (required before approval)
- ✅ Only BC+ and Admin can approve
- ✅ Shows hours scheduled, monthly hours, and YTD hours per employee
- ✅ Recent approved scheduled days displayed with station badge
- ✅ Work history tracking ordered by date with station column
- ✅ Once approved with station, status updates to "assigned" on employee's view
- ✅ **Station badges in Employee Details** - Recent Approved Scheduled Days and Days Worked sections now show assigned station (April 20, 2026)

### Daily Worksheet Part-Time Integration (April 20, 2026)
- ✅ **Part-Time (+)** row added above Volunteer (+) in Daily Worksheet
- ✅ Shows count of assigned part-time employees per station
- ✅ Automatically reflects in Total Personnel On Duty calculations
- ✅ Included in Stations Even/Over/Under variance

### On Duty Part-Time Display (April 20, 2026)
- ✅ Station cards show "+X PT" badge when part-time employees assigned
- ✅ **Part-Time (+X)** section with purple styling per station
- ✅ Shows employee name, number, and hours

### Day of Staffing Part-Time Display (April 20, 2026)
- ✅ Station headers show "+X PT" badge when part-time employees assigned
- ✅ **Part-Time (+X):** section per station
- ✅ Shows employee names with hours
- ✅ Included in assigned count

### Reports
- ✅ Daily Staffing Summary
- ✅ Overtime Summary
- ✅ Print functionality
- ✅ **Export to Excel** - Download staffing report as .xlsx with change history (March 31, 2026)
- ✅ **Export to PDF** - Download staffing report as .pdf (March 31, 2026)
- ✅ **Personnel On Duty Display** - Shows personnel names in Daily Staffing Summary station breakdown (April 1, 2026)
- ✅ **Generator Info** - Reports show "Generated by: Name (Payroll: XXXXXX) on Date/Time" (April 1, 2026)
- ✅ **Overtime Work History** - Overtime Summary now shows detailed work history for each employee with date, shift, station, hours, and status (April 19, 2026)

### Volunteer System (March 31, 2026)
- ✅ **Volunteer Available** - Battalion Chief management page for volunteer firefighters
- ✅ **Volunteer** - Renamed from "Vol. FF Availability" (April 1, 2026)
- ✅ **Important notice** - Decline responsibility includes "via department email and phone call"
- ✅ **Volunteer Firefighter rank** - Added to Personnel Management
- ✅ **User Management Sync** - Volunteers automatically appear in User Management for role assignment; deletion deactivates their user account (May 19, 2026)
- ✅ **Rescind Shift Cleanup** - When a volunteer rescinds their shift, they are automatically removed from apparatus assignments, the On Duty section, and the staffing record volunteer count is decremented (June 25, 2026)

### On Duty Page (March 31, 2026)
- ✅ Shows all personnel on duty at each station
- ✅ Calendar navigation with shift color coding
- ✅ View-only for all users including volunteer firefighters

### Audit & Tracking (March 31, 2026)
- ✅ **Last Modified By** - Tracks payroll number of who made staffing changes
- ✅ **Change History** - Maintains audit log of all staffing modifications
- ✅ **Export with History** - Excel export includes change history sheet

### Apparatus Assignments (March 31, 2026)
- ✅ **Edit Functionality** - Fixed edit button to assign personnel to apparatus
- ✅ **Delete Functionality** - Remove assignments
- ✅ **Riding Positions (A, B, C, D)** - Assign personnel to specific riding positions on apparatus (April 1, 2026)
- ✅ **Position Display** - Riding positions shown in assignments table, reports, and exports
- ✅ **Selective Personnel Removal** - When removing from assignment with multiple personnel, dialog asks which riding position to remove (April 19, 2026)
- ✅ **Part-Time Personnel Integration** - Assigned part-time employees now appear in Apparatus Assignments for their station/shift (April 20, 2026)
  - Part-time employees show with purple styling (PT prefix)
  - Can be assigned to riding positions (A, B, C, D)
  - Displayed alongside regular personnel and volunteers

### UI/UX Improvements (April 1, 2026)
- ✅ **Navbar Spacing** - Properly spaced header links with consistent padding
- ✅ **Tab Names Single Line** - "Daily Worksheet", "On Duty" etc. now on single lines with whitespace-nowrap
- ✅ **Renamed Volunteer Tab** - Changed from "Vol. FF Availability" to "Volunteer"

### UI/UX Improvements (April 19, 2026)
- ✅ **Custom Increment/Decrement Buttons** - Daily worksheet cells now have custom chevron up/down buttons instead of native number spinners for reliable value changes
- ✅ **Selective Personnel Removal** - When removing apparatus assignment with multiple personnel, dialog asks which riding position to remove

### Overtime Notification Broadcast (May 19, 2026)
- ✅ **Send Notification Button** - Added to Battalion Chief > Overtime Available page
- ✅ **Broadcast Modal** - Comprehensive UI for drafting SMS/Email notifications
- ✅ **Target Audience Filters** - All Personnel, By Rank, Paramedics Only, Specific Individuals
- ✅ **Rank Selection** - Checkboxes for Fire Chief, Asst. Chief, Deputy Chief, Battalion Chief, Captain, Lieutenant, Firefighter, Part-Time Firefighter, Volunteer
- ✅ **Individual Selection** - Scrollable list with search, shows PT/VOL badges
- ✅ **Notification Methods** - SMS Text and Email checkboxes
- ✅ **Message Composition** - Email subject and message body with auto-populated date context
- ✅ **Recipients Preview** - Shows count and list of recipients with phone/email icons
- ✅ **Backend API** - `/api/notifications/broadcast` endpoint stores notification records
- ✅ **Twilio SMS Integration** - Live SMS delivery to recipients (May 23, 2026)
- ✅ **SendGrid Email Integration** - Live email delivery with HTML formatting (May 23, 2026)

### Date Formatting (April 3, 2026)
- ✅ **Global MM/DD/YYYY format** - All dates across the site now display as MM/DD/YYYY (e.g., 04/03/2026)
- ✅ **dateUtils.js utility** - Created `/app/frontend/src/utils/dateUtils.js` with formatting functions
- ✅ **Updated components** - StaffingGrid, ShiftCalendar, DashboardPage, OnDutyPage, ReportsPage, LeaveManagementPage, OvertimePage, VolunteerPage, ApparatusPage, DeploymentPage, OvertimeAvailabilityPage, VolunteerAvailabilityPage

## Test Credentials
- Admin: 100001 / admin123
- Battalion Chief: 100002 / bc123

## Access Matrix
| Role | Daily Worksheet | BC Menu | DC Menu | Tools | Overtime Tab | Reports |
|------|-----------------|---------|---------|-------|--------------|---------|
| Admin | Edit | Full | Full | Full | Submit | Full |
| BC | Edit | Full | Full | - | Submit | Full |
| Captain | Edit | View | View | - | Submit | View |
| Lieutenant | Edit | View | View | - | Submit | View |
| Firefighter | View | - | - | - | Submit | - |

### Deployment Tracker (May 7, 2026)
- ✅ New submenu under Personnel > Deployment Tracker
- ✅ **Roster Page** - Full personnel deployment eligibility with certifications (FF1, Crew Boss, Engine Boss, MIST, WPU, ASTL, MedL, Tech-Spec)
- ✅ **Deployment Log** - Record of all TIFMAS and EMTF deployments with dates, incident names, personnel, positions
- ✅ **TIFMAS Rank** - Personnel list for TIFMAS deployments (orange theme)
- ✅ **EMTF Rank** - Personnel list for EMTF deployments (blue theme)
- ✅ Import Data functionality to load initial roster and log from Excel data
- ✅ Edit/Delete permissions for Lieutenant rank and above
- ✅ Pack Test levels (Arduous/Moderate/Light)
- ✅ EMS Level tracking (Paramedic, EMT-A, EMT-B)
- ✅ **Sync with BC Deployments page** - Deployment Log data shows in Battalion Chief > Deployments
- ✅ **Three view modes**: All, By Name, By Month
- ✅ **Days calculation** per personnel and total
- ✅ **Removed TIFMAS/EMTF Score columns** - Score columns hidden from Roster, TIFMAS Rank, and EMTF Rank pages (May 7, 2026)
- ✅ **Original Excel order preserved** - Personnel list order matches uploaded spreadsheet

### TIFMAS Deploy Personnel Feature (May 12, 2026)
- ✅ **Deploy checkbox column** - Added "Deploy" column with checkboxes next to Pack Test on TIFMAS Rank page
- ✅ **Deploy Personnel button** - Shows selected count, located below "Eligible Personnel" badge
- ✅ **Deploy confirmation dialog** includes:
  - Selected personnel list with name and rank
  - Start Date and End Date pickers
  - Location/Incident Name text field
  - Notes (optional) textarea
  - Notification Reminder about text/email setup
  - Yes/No confirmation buttons
- ✅ **Automatic updates on deployment**:
  - "Last Deploy" column updates to deployment start date
  - "Deploys (12mo)" count increments by 1
- ✅ **Syncs to BC Deployments page** - Deployed personnel appear in Battalion Chief > Deployments with:
  - Personnel name, Station, Shift
  - Type: TIFMAS (orange badge)
  - Location/Incident Name
  - Start/End dates
  - Active and All Deployments sections
- ⚠️ **Text/Email Notifications** - PENDING USER SETUP (reminder shown in UI)

### EMTF Deploy Personnel Feature (May 12, 2026)
- ✅ **Deploy checkbox column** - Added "Deploy" column with checkboxes next to Pack Test on EMTF Rank page
- ✅ **Deploy Personnel button** - Shows selected count with blue styling
- ✅ **Deploy confirmation dialog** (blue theme) includes:
  - Selected personnel list with name, rank, and EMS Level
  - Start Date and End Date pickers
  - Location/Incident Name text field
  - Notes (optional) textarea
  - Notification Reminder about text/email setup
  - Yes/No confirmation buttons
- ✅ **Automatic updates on deployment**:
  - "Last Deploy" column updates to deployment start date
  - "Deploys (12mo)" count increments by 1
- ✅ **Syncs to BC Deployments page** - Deployed personnel appear in Battalion Chief > Deployments with:
  - Type: EMTF (blue badge)
  - Location/Incident Name
  - Start/End dates
- ⚠️ **Text/Email Notifications** - PENDING USER SETUP (reminder shown in UI)

### TIFMAS/EMTF Edit Capability (May 13, 2026)
- ✅ **Edit button column** - Added pencil icon button for each personnel row
- ✅ **TIFMAS Edit Dialog** (orange theme) includes:
  - Name, Rank, EMS Level, Pack Test Level dropdowns
  - Last TIFMAS Deploy date picker
  - Deploys (12mo) counter
  - TIFMAS Certifications: FF1, Crew Boss, Engine Boss, ASTL, WPU, TIFMAS Eligible
  - Cancel/Save Changes buttons
- ✅ **EMTF Edit Dialog** (blue theme) includes:
  - Name, Rank, EMS Level, Pack Test Level dropdowns
  - Last EMTF Deploy date picker
  - Deploys (12mo) counter
  - EMTF Certifications: MIST, MedL, Tech-Spec, EMTF Eligible
  - Cancel/Save Changes buttons
- ✅ Changes sync to deployment_roster collection and update all views

### Time Off Summary Report (May 7, 2026)
- ✅ New report under Reports tab: "Time Off Summary"
- ✅ Shows YTD totals for Sick (red), Vacation (blue), and Holiday (green) days
- ✅ Monthly breakdown tables for each leave type
- ✅ Displays which personnel were off each month
- ✅ Year-based reporting (uses selected date's year)
- ✅ Print and Export functionality

## Backend Architecture Refactor (June 19, 2026)
- ✅ **Modular Route Structure** - `server.py` reduced from 4000+ lines to ~80 lines
- ✅ **12 Route Modules** - Created under `/app/backend/routes/`:
  - `auth_routes.py` - Authentication endpoints
  - `personnel_routes.py` - Personnel CRUD
  - `stations_routes.py` - Stations and battalions
  - `staffing_routes.py` - Staffing and apparatus assignments
  - `volunteer_routes.py` - Volunteer records and management
  - `parttime_routes.py` - Part-time employees and availability
  - `overtime_routes.py` - Overtime and leave records
  - `deployments_routes.py` - Deployment tracker (TIFMAS/EMTF)
  - `users_routes.py` - User management (admin)
  - `notifications_routes.py` - SMS/Email broadcast
  - `reports_routes.py` - All report endpoints
  - `misc_routes.py` - Health, seed, shift calendar
- ✅ **Shared Modules**:
  - `database.py` - MongoDB connection, JWT config, Twilio/SendGrid config
  - `models.py` - All Pydantic models
  - `auth.py` - Authentication helpers and utilities
- ✅ **All 25+ API endpoints validated** - No regressions from refactor

## Weather Widget (July 29, 2026)
- ✅ **Daily Worksheet Weather Display** - Real-time weather widget on Daily Worksheet page
- ✅ **WeatherAPI.com Integration** - Replaced Open-Meteo due to rate limiting; uses WEATHER_API_KEY env var
- ✅ **Current Conditions** - Temperature, humidity, wind speed, weather description with icon
- ✅ **4-Day Forecast** - Today + 3 days with high/low temps, humidity, precipitation chance
- ✅ **Tenant-Configurable Location** - Each department can set their own weather location
- ✅ **Browser Geolocation** - Auto-detect location option for admins
- ✅ **Manual Location Entry** - Search by city name, ZIP code, or address
- ✅ **Weather Icons** - Sun, cloud, rain, snow, lightning, fog icons
- ✅ **Heat Index Safety Chart** (December 2025):
  - Desktop: Hover over temperature area shows tooltip with all four danger levels
  - Mobile: Tap temperature area shows popover with all four danger levels
  - Caution (80-89°F), Extreme Caution (90-102°F), Danger (103-124°F), Extreme Danger (125°F+)
  - Shows chart regardless of current heat warning status
  - data-testids: `heat-index-tooltip` (desktop), `heat-index-popover` (mobile)
- ✅ **Live Radar Link** - Click "Today" forecast card to open Windy radar
- ✅ **Auto-Refresh** - Weather updates every 30 minutes automatically
- ✅ **Files Created**:
  - `/app/backend/routes/weather_routes.py` - Weather API endpoints
  - `/app/frontend/src/components/dashboard/WeatherWidget.js` - Weather display component
- ✅ **API Endpoints**:
  - `GET /api/weather/forecast` - Get current weather and 4-day forecast
  - `GET /api/weather/location` - Get tenant's configured location
  - `PUT /api/weather/location` - Update tenant's weather location (Admin only)

## Next Tasks (Backlog)
1. **Minimum Staffing Alerts** - Shift notification alerts when stations fall below minimum staffing (P2)
2. **Decline Notifications** - Email and text notifications to on-duty BC when user declines assigned part-time shift (P2)

## Deployment Tracker Enhancements (August 2026)
- ✅ **Certification Expiration Tracking** - Track expiration dates for all certifications
  - TIFMAS: FF1, FF2, Crew Boss, Engine Boss, WPU, ASTL, Pack Test
  - EMTF: MIST, MedL, Tech-Spec, EMS Certification
  - Additional: HazMat, Rope Rescue, Swift Water, Driver/Operator
- ✅ **Certification Alerts Dashboard** - View expiring/expired certs with alert levels
  - Expired (red), Critical <30 days (dark red), Warning <90 days (amber), Upcoming (gray)
- ✅ **Fair Rotation Scheduler** - Auto-suggest next personnel based on:
  - Days since last deployment (more days = higher priority)
  - Deployments in last 12 months (fewer = higher priority)
  - Declined offers count (penalty for declines)
- ✅ **Decline Tracking** - Record when personnel decline deployment offers
- ✅ **Deployment History Log** - Complete history with filtering
  - Filter by type (TIFMAS/EMTF), status, date range, personnel name
  - Stats dashboard with yearly totals
  - Top deployers leaderboard
  - CSV export functionality
- ✅ **Files Created**:
  - `/app/frontend/src/components/deployment/CertificationManager.js` - Certification alerts and editor
  - `/app/frontend/src/components/deployment/RotationScheduler.js` - Fair rotation UI
  - `/app/frontend/src/pages/deployment-tracker/DeploymentHistoryPage.js` - History log page
- ✅ **API Endpoints**:
  - `GET /api/certifications/expiring?days=90` - Get expiring certifications
  - `PUT /api/deployment-roster/{id}/certifications` - Update certification details
  - `GET /api/deployment-roster/next-rotation/{type}` - Get rotation suggestions
  - `POST /api/deployment-roster/{id}/decline` - Record deployment decline
  - `GET /api/deployment-history` - List deployment history with filters
  - `POST /api/deployment-history` - Create new deployment record
  - `GET /api/deployment-history/stats` - Get deployment statistics

## Separate TIFMAS & EMTF Deployment Logs (December 2025)
- ✅ **TIFMAS Deployment Log** - Dedicated page for tracking TIFMAS (Texas Intrastate Fire Mutual Aid System) deployments
  - Route: `/personnel/deployment-tracker/tifmas-log`
  - Orange theme with flame icon
  - Shows 24 eligible TIFMAS-certified personnel
  - Fair rotation ordering: personnel who haven't deployed recently appear at top
  - Columns: Order, Name, Rank, EMS Level, Last TIFMAS Deploy, 12mo Deployments
  - Select personnel via checkboxes and deploy with incident details
- ✅ **EMTF Deployment Log** - Dedicated page for tracking EMTF (Emergency Medical Task Force) deployments
  - Route: `/personnel/deployment-tracker/emtf-log`
  - Blue theme with ambulance icon
  - Shows 26 eligible EMTF-certified personnel
  - Fair rotation ordering: separate from TIFMAS rotation
  - Columns: Order, Name, Rank, EMS Level, Last EMTF Deploy, 12mo Deployments
  - Select personnel via checkboxes and deploy with incident details
- ✅ **Fair Rotation Algorithm** - Personnel sorted by:
  1. Days since last deployment (more days = higher priority)
  2. Deployment count in last 12 months (fewer = higher priority)
  3. Declined offers count (penalty for declines)
- ✅ **Type-Specific Tracking** - TIFMAS and EMTF deployments tracked separately
  - Deploying on TIFMAS only affects TIFMAS rotation position
  - Deploying on EMTF only affects EMTF rotation position
- ✅ **Deployment Creation Flow**:
  - Select personnel via checkboxes
  - Click "Deploy Selected" to open deployment dialog
  - Enter incident name, location, start/end dates, notes
  - Confirm to create deployment record
  - Personnel automatically move down in rotation after deployment
- ✅ **Files Created**:
  - `/app/frontend/src/pages/deployment-tracker/TIFMASDeploymentLog.js` - TIFMAS log page
  - `/app/frontend/src/pages/deployment-tracker/EMTFDeploymentLog.js` - EMTF log page
- ✅ **Navigation**: Deployment Tracker submenu under Personnel includes TIFMAS Log and EMTF Log links

## Real-time WebSocket Updates (June 19, 2026)
- ✅ **WebSocket Endpoint** - `/api/ws` accepts authenticated and anonymous connections
- ✅ **Channel-based Subscriptions** - Clients subscribe to specific channels (staffing, overtime, personnel, volunteer, parttime, deployments)
- ✅ **Live Connection Indicator** - Green "Live" badge on Dashboard showing WebSocket status
- ✅ **Auto-refresh on Updates** - Pages automatically refresh when relevant data changes
- ✅ **Backend Broadcasts**:
  - `staffing_update` - When staffing records or apparatus assignments change
  - `overtime_update` - When overtime records are created/updated/deleted
  - `apparatus_update` - When apparatus assignments change
- ✅ **Reconnection Logic** - Auto-reconnects with 3-second backoff if connection drops
- ✅ **Heartbeat** - Ping/pong every 30 seconds to keep connection alive
- ✅ **JWT Authentication** - Token passed via query parameter for authenticated sessions
- ✅ **Files Created**:
  - `/app/backend/websocket_manager.py` - Connection manager for broadcasts
  - `/app/backend/routes/websocket_routes.py` - WebSocket endpoint
  - `/app/frontend/src/contexts/WebSocketContext.js` - React provider and hooks

## Toast Notifications & Settings (June 23, 2026)
- ✅ **Settings Page** (`/settings`) - User preferences for notifications
  - Toggle to enable/disable real-time toast notifications
  - Duration selector (3/5/8/10 seconds)
  - **Sound Notifications toggle** (June 25, 2026) - Play audio alert when notifications arrive
  - Connection status indicator (reflects actual WebSocket state)
  - Reset to Defaults button
- ✅ **Settings Persistence** - Settings stored in localStorage (`userSettings` key)
- ✅ **Toast Notifications** - Shows who made changes (e.g., "Staffing updated by BC Smith")
- ✅ **Toasts for All Users on Page** (June 25, 2026) - Toast notifications now show for ALL users viewing the affected page, including the user who made the change
- ✅ **`modified_by` Field** - All backend broadcasts include the modifier's name for better audit trail
- ✅ **Volunteer Updates Hook** - Added `useVolunteerUpdates` hook for volunteer page real-time notifications
- ✅ **Deployment Updates Hook** - Added `useDeploymentUpdates` hook for deployment page real-time notifications
- ✅ **Files Created**:
  - `/app/frontend/src/contexts/SettingsContext.js` - Settings provider
  - `/app/frontend/src/pages/SettingsPage.js` - Settings page

## Notification Bell System (June 28, 2026)
- ✅ **Notification Bell Icon** - Located in navbar between theme toggle and user menu
- ✅ **Notification Dropdown** - Click bell to view notification history
- ✅ **Unread Badge** - Shows count of unread notifications (9+ for more than 9)
- ✅ **Time Ago Display** - Shows "Just now", "5m ago", "2h ago", "3d ago" etc.
- ✅ **Notification Types**:
  - Overtime Approved - When user's overtime is assigned
  - Profile Updated - When admin updates user's station, shift, rank, or role
  - Riding Assignment Updated - When added to apparatus assignment
- ✅ **Click to Navigate** - Clicking a notification takes user to relevant page
  - Firefighters are redirected to On Duty page
  - Other roles go to the specific page (e.g., /overtime)
- ✅ **Mark as Read** - Individual or mark all as read
- ✅ **Clear All** - Delete all notifications
- ✅ **Real-time Updates** - WebSocket integration for instant notification delivery
- ✅ **Sound Alert** - Plays notification sound when new notification arrives (if enabled in settings)
- ✅ **Show All Notifications Link** - Footer bar in dropdown links to full notifications page
- ✅ **Notifications Page** (`/notifications`) - Full page view of all notifications
  - Filter tabs: All, Unread, Read
  - Individual delete and mark as read buttons
  - Hover to see full date/time
- ✅ **Files Created**:
  - `/app/frontend/src/components/layout/NotificationBell.js` - Notification bell component
  - `/app/frontend/src/pages/NotificationsPage.js` - Full notifications page
  - `/app/backend/routes/user_notifications_routes.py` - Notification API endpoints

## Change Log (June 23, 2026)
- ✅ **Change Log Page** (`/change-log`) - Track all staffing changes
- ✅ **View Modes**: Live (real-time), Daily, Weekly, Monthly
- ✅ **Date Navigation** - Navigate between periods with arrows
- ✅ **Print Functionality** - Opens formatted print window
- ✅ **Export to CSV** - Downloads change log as CSV file (properly escaped)
- ✅ **Summary Stats** - Total changes, staffing changes, overtime changes, unique users
- ✅ **Table Columns**: Date/Time, Type, Modified By, Station, Details
- ✅ **Files Created**:
  - `/app/frontend/src/pages/ChangeLogPage.js` - Change Log page

### Calendar View (April 20, 2026)
- ✅ **New page under Deputy Chief** - Calendar View showing all scheduled overtime, part-time, and volunteer personnel
- ✅ **Color-coded personnel types**:
  - Overtime: Blue
  - Part-Time: Purple  
  - Volunteers: Green
- ✅ **Shift-colored calendar days** - A (red), B (green), C (blue) backgrounds
- ✅ **Station assignments displayed** - Each personnel shows their assigned station
- ✅ **Right-click context menu** - Remove personnel directly from calendar
- ✅ **Confirmation dialog** - Confirms removal before updating status to declined
- ✅ **Real-time sync** - Removed personnel are immediately removed from all related views
- ✅ **Summary statistics** - Shows count of OT, PT, and Volunteer shifts for the month
- ✅ **Month navigation** - Navigate between months with prev/next buttons

## API Endpoints Added (March 26, 2026)
- `POST /api/auth/set-temporary-password` - Admin sets temp password for personnel (creates user account)
- `POST /api/auth/change-password` - User changes password (clears must_change_password flag)
- `PUT /api/personnel/{id}` - Now accepts payroll_number updates
- `DELETE /api/overtime/{id}` - Delete overtime record (deducts hours if was assigned)
- `PUT /api/overtime/{id}` - Now tracks personnel overtime_hours_worked (add on assign, deduct on decline)

## API Endpoints Added (March 31, 2026)
- `GET /api/volunteer` - Get volunteer availability records
- `POST /api/volunteer` - Create volunteer availability
- `PUT /api/volunteer/{id}` - Update volunteer record
- `DELETE /api/volunteer/{id}` - Delete volunteer record
- `GET /api/reports/export/excel` - Export staffing report to Excel
- `GET /api/reports/export/pdf` - Export staffing report to PDF

## API Endpoints Added (April 12, 2026)
- `GET /api/volunteer/my-hours` - Get current volunteer's hours summary (YTD)
- `GET /api/reports/volunteer-hours` - Volunteer Hours Summary report by date range

## Volunteer System Updates (April 12, 2026)
- ✅ **Auto-Assignment** - Volunteers are automatically assigned when they submit availability (no approval needed)
- ✅ **Hours Tracking** - Track scheduled hours and hours worked for each volunteer
- ✅ **My Hours Summary** - Volunteers can see their own shifts and hours on the Volunteer Availability page
- ✅ **Renamed BC Tab** - "Volunteer Available" renamed to "Volunteer Availability"
- ✅ **Volunteer Hours Summary Report** - New report type under Reports showing all volunteer hours by date range
- ✅ **Auto-sync to Worksheet** - When volunteer submits availability, automatically increments the Volunteer (+) row on daily worksheet

## Multi-Tenant SaaS Architecture (July 4, 2026)

### Phase 1: Database Foundation ✅
- ✅ Created `tenants` collection with id, name, subdomain, status, settings
- ✅ Added `tenant_id` field to ALL existing collections via migration script
- ✅ Migrated existing Medina County data to `tenant-medina-county` tenant
- ✅ Created database indexes for tenant_id on all collections
- ✅ Compound indexes for unique constraints within tenant (payroll_number, etc.)

### Phase 2: Backend Middleware & Auth ✅
- ✅ Updated `create_token()` to include tenant_id in JWT payload
- ✅ Added `get_tenant_id()` dependency for tenant-scoped queries
- ✅ Added `get_current_user_with_tenant()` for tenant context enforcement
- ✅ Added `require_super_admin()` dependency for super admin routes
- ✅ Super admin (100001) can manage all tenants
- ✅ `is_super_admin` flag in users collection

### Phase 3: Route Updates ✅ (Completed July 4, 2026)
- ✅ Updated ALL routes to filter by tenant_id
- ✅ Routes updated: `user_notifications_routes.py`, `volunteer_routes.py`, `parttime_routes.py`, `deployments_routes.py`, `notifications_routes.py`, `reports_routes.py`
- ✅ All database queries (find, update, insert, delete) now include tenant_id filtering
- ✅ Backfilled missing tenant_id in: deployment_roster, deployment_log, volunteer_records, part_time_availability, remarks
- ⏳ WebSocket connections scoped to tenant (pending)

### Phase 4: Platform Branding & Super Admin Enhancements ✅ (Completed July 4, 2026)
- ✅ Platform name: "BC Staffing" (main business name)
- ✅ Tenant naming convention: "[Fire Dept Name] BC Staffing"
- ✅ Updated existing tenant to "Medina County BC Staffing"
- ✅ Super Admin Tenant Viewer with:
  - View-Only Mode (read-only access to tenant data)
  - Full Impersonation Mode (full admin access for testing)
  - Data Preview dialog with tabs for Users, Personnel, Stations, Staffing, Overtime
  - Impersonation Banner shows when viewing/impersonating a tenant
  - Exit button to return to Super Admin

### Phase 4: Super Admin Dashboard ✅
- ✅ Super Admin Dashboard page (`/super-admin`)
- ✅ List all tenants with stats (users, stations)
- ✅ Create new tenant (with initial admin user)
- ✅ Activate/Deactivate tenants
- ✅ View tenant statistics (detailed counts)
- ✅ Access via Tools dropdown (purple link, only visible to super admins)

### Phase 4.5: Tenant Onboarding Wizard ✅ (Completed July 4, 2026)
- ✅ **Starter Templates** - 4 pre-configured templates:
  - Blank (Start from Scratch) - 0 battalions, 0 stations
  - Small Department - 1 battalion, 3 stations (10, 11, 12)
  - Medium Department - 2 battalions, 7 stations
  - Large Department - 3 battalions, 15 stations
- ✅ **Copy from Existing Tenant** - Clone structure from another fire department
- ✅ **Multi-Step Wizard UI** - 4 steps: Basic Info → Template Selection → Structure Customization → Review
- ✅ **Customizable Structure** - Add/edit/remove battalions and stations before creation
- ✅ **Apparatus Configuration** - Each template pre-populates appropriate apparatus per station
- ✅ **Admin Credentials** - Initial admin with temp password `changeme123` (must change on first login)
- ✅ **Success Screen** - Shows summary stats, admin credentials, and subdomain after creation
- ✅ **Preview as Admin Button** - Super Admins can immediately impersonate the new tenant's admin to verify setup before handing off credentials (July 13, 2026)
- ✅ **E2E Tested** - All 4 templates verified to correctly seed database (battalions, stations, apparatus, admin user)
- ✅ **Files Created**:
  - `/app/backend/tenant_templates.py` - Template definitions and configuration
  - `/app/frontend/src/components/admin/TenantOnboardingWizard.js` - 4-step wizard component with success screen

### New API Endpoints (Phase 4.5)
- `GET /api/tenants/templates` - List all available onboarding templates
- `GET /api/tenants/templates/{template_id}` - Get detailed template configuration
- `POST /api/tenants/onboard` - Create tenant with full onboarding configuration
- `GET /api/tenants/copy-source/{tenant_id}` - Get tenant config for copying

### Phase 5: WebSocket Tenant Scoping ✅ (Completed July 13, 2026)
- ✅ **Tenant-aware Connection Tracking** - WebSocket connections now store tenant_id from JWT
- ✅ **Scoped Broadcasts** - All broadcast methods (staffing, overtime, apparatus, volunteer, parttime, deployment) now accept and filter by tenant_id
- ✅ **Data Isolation** - Users in one tenant cannot receive real-time updates from other tenants
- ✅ **Anonymous Connections** - Unauthenticated WebSocket connections don't receive tenant-scoped broadcasts
- ✅ **Connection Status** - `get_status` action returns tenant-specific connection count
- ✅ **Files Updated**:
  - `/app/backend/websocket_manager.py` - Added tenant_id tracking to ConnectionManager
  - `/app/backend/routes/websocket_routes.py` - Extract tenant_id from JWT on connection
  - `/app/backend/routes/staffing_routes.py` - Pass tenant_id to all broadcast calls
  - `/app/backend/routes/overtime_routes.py` - Pass tenant_id to all broadcast calls
  - `/app/backend/routes/volunteer_routes.py` - Pass tenant_id to all broadcast calls

### Phase 6: Subdomain-Based Routing ✅ (Completed July 13, 2026)
- ✅ **Subdomain Detection** - `tenantUtils.js` extracts subdomain from URL automatically
- ✅ **Tenant Lookup API** - `GET /api/auth/tenant-by-subdomain/{subdomain}` returns tenant info
- ✅ **Scoped Login** - Login accepts optional `subdomain` parameter for strict tenant isolation
- ✅ **Dynamic Login Page** - Shows tenant name when in subdomain context
- ✅ **Dev Testing Tool** - `TenantSwitcher` component for testing subdomain routing in dev/preview
- ✅ **Production Nginx Config** - `nginx.conf.example` with wildcard subdomain routing
- ✅ **Tenant Status Check** - Suspended/inactive tenants blocked at login
- ✅ **Files Created/Updated**:
  - `/app/frontend/src/utils/tenantUtils.js` - Subdomain detection utilities
  - `/app/frontend/src/components/dev/TenantSwitcher.js` - Dev testing component
  - `/app/frontend/src/context/AuthContext.js` - Added tenant state and subdomain login
  - `/app/frontend/src/pages/LoginPage.js` - Dynamic tenant display
  - `/app/backend/routes/auth_routes.py` - Subdomain lookup and scoped login
  - `/app/backend/models.py` - Added subdomain to UserLogin model
  - `/app/nginx.conf.example` - Production nginx config template

### Production Deployment Notes (Phase 6)
1. Configure wildcard DNS: `*.bcstaffing.com` → Server IP
2. Obtain wildcard SSL certificate (Let's Encrypt with DNS-01 challenge recommended)
3. Deploy `/app/nginx.conf.example` to production nginx
4. Each tenant accesses via: `{subdomain}.bcstaffing.com`

### Phase 7: Future Enhancements - PENDING
- ⏳ Custom branding per tenant (logos, colors)
- ⏳ Tenant billing/subscription management
- ⏳ Tenant data export/backup

### Files Created
- `/app/backend/tenant_models.py` - Tenant Pydantic models
- `/app/backend/migrate_to_multitenant.py` - Migration script
- `/app/backend/routes/tenant_routes.py` - Tenant management API
- `/app/frontend/src/pages/admin/SuperAdminDashboard.js` - Super Admin UI

### New API Endpoints
- `GET /api/tenants` - List all tenants (Super Admin)
- `GET /api/tenants/{id}` - Get tenant details (Super Admin)
- `POST /api/tenants` - Create new tenant (Super Admin)
- `PUT /api/tenants/{id}` - Update tenant (Super Admin)
- `DELETE /api/tenants/{id}` - Deactivate tenant (Super Admin)
- `POST /api/tenants/{id}/activate` - Reactivate tenant (Super Admin)
- `GET /api/tenants/{id}/stats` - Get tenant statistics (Super Admin)

### Remaining Work for Full Multi-Tenancy
1. ~~Update ALL route handlers to filter queries by tenant_id~~ ✅ DONE
2. ~~Add tenant_id to new record creation~~ ✅ DONE
3. ~~Tenant Onboarding Wizard with templates~~ ✅ DONE
4. ~~Scope WebSocket connections by tenant~~ ✅ DONE (Phase 5)
5. ~~Add subdomain routing in production nginx config~~ ✅ DONE (Phase 6)
6. Test data isolation between tenants ✅ DONE (verified via API tests)

### User & Personnel Management Enhancements (July 15, 2026)
- ✅ **Rank-Based Sorting** - Users and personnel are now sorted by rank hierarchy first (Fire Chief → Captain → Lieutenant → Firefighter), then alphabetically by last name within each rank
- ✅ **First/Last Name Fields** - User creation form now has separate "First Name" and "Last Name" fields instead of a single "Full Name" field
- ✅ **User Selection in Personnel Management** - When adding personnel, users can select from a dropdown of existing user accounts to auto-populate demographics
- ✅ **Unified Rank Order** - Both User Management and Personnel Management use the same rank hierarchy including all variants (Chief, Part-Time, Volunteer)

### P3: Custom Tenant Branding ✅ (Completed July 18, 2026)
- ✅ **Branding Settings Page** - New page at `/tools/branding` accessible from Tools menu
- ✅ **Department Logo Upload** - Upload PNG, JPG, SVG, or WebP logos (max 2MB, stored as base64)
- ✅ **Color Customization** - Primary, Secondary, and Accent color pickers with hex input
- ✅ **Quick Presets** - 6 pre-designed color schemes:
  - Fire Red (default): #dc2626 / #1e3a5f / #f59e0b
  - Navy Blue: #1e40af / #0f172a / #3b82f6
  - Forest Green: #166534 / #14532d / #22c55e
  - Royal Purple: #7c3aed / #4c1d95 / #a78bfa
  - Slate Gray: #475569 / #1e293b / #94a3b8
  - Sunset Orange: #ea580c / #7c2d12 / #fb923c
- ✅ **Live Preview** - Real-time preview of how branding will look
- ✅ **Reset to Defaults** - One-click reset all branding to defaults
- ✅ **Backend Endpoints**:
  - `GET /api/tenants/branding` - Get current tenant branding
  - `PUT /api/tenants/branding` - Update branding settings
  - `POST /api/tenants/branding/reset` - Reset to defaults
- ✅ **Files Created**:
  - `/app/frontend/src/pages/tools/BrandingSettingsPage.js` - Full branding UI
  - Updated `/app/backend/routes/tenant_routes.py` - Branding endpoints
  - Updated `/app/backend/tenant_models.py` - TenantBrandingUpdate schema

### P1: Global Branding Application ✅ (Completed July 24, 2026)
- ✅ **BrandingContext** - New React context provides branding globally across the app
- ✅ **Login Page Background** - Tenant-specific background image on login page
- ✅ **Login Page Logo** - Tenant-specific transparent logo on login page
- ✅ **Login Button Colors** - Uses tenant's primary color
- ✅ **Navbar Branding** - Shows tenant logo and name in navbar
- ✅ **Navigation Active State** - Active nav links use tenant's primary color
- ✅ **CSS Variables** - `--brand-primary`, `--brand-secondary`, `--brand-accent` for consistent theming
- ✅ **Login Background Upload** - New field in Branding Settings to upload custom login background
- ✅ **Files Created/Updated**:
  - `/app/frontend/src/context/BrandingContext.js` - Global branding provider
  - Updated `/app/frontend/src/pages/LoginPage.js` - Dynamic background and logo
  - Updated `/app/frontend/src/components/layout/Navbar.js` - Tenant branding
  - Updated `/app/frontend/src/pages/tools/BrandingSettingsPage.js` - Login background upload
  - Updated `/app/backend/tenant_models.py` - Added login_background_url field
  - Updated `/app/backend/routes/tenant_routes.py` - Login background in branding endpoints

### Client Portal Login ✅ (Completed July 24, 2026)
- ✅ **Unified Client Login Page** - New `/client-login` route for tenant users accessing from landing page
- ✅ **Department Selector** - Step 1 shows searchable list of active departments with logos
- ✅ **Dynamic Branding** - Step 2 transforms to show selected tenant's branding (logo, background, colors)
- ✅ **Seamless Flow** - Single-page experience from department selection to login
- ✅ **Landing Page Integration** - "Client Portal" buttons added to header and hero section
- ✅ **Public Tenant List API** - `GET /api/tenants/public/list` returns active tenants for dropdown
- ✅ **Files Created/Updated**:
  - `/app/frontend/src/pages/ClientLoginPage.js` - Unified client login component
  - Updated `/app/frontend/src/pages/LandingPage.js` - Added Client Portal buttons
  - Updated `/app/frontend/src/App.js` - Added /client-login route
  - Updated `/app/backend/routes/tenant_routes.py` - Public tenant list endpoint


### Public Landing Page ✅ (Completed July 20, 2026)
- ✅ **Landing Page Component** - New page at `/` for unauthenticated visitors
- ✅ **BC Staffing Branding** - Displays company logo with white background removed using CSS `mix-blend-mode`
- ✅ **Service Description** - Data-driven solutions for Fire Departments, EMS, and Government Agencies
- ✅ **Feature Showcase** - 6 feature cards: Staffing Management, Overtime Tracking, Deployment Accountability, Reporting & Analytics, Role-Based Access, Real-Time Notifications
- ✅ **Login Navigation** - Multiple "Login" buttons (header, hero, CTA section) navigate to `/login`
- ✅ **Responsive Design** - Mobile-friendly layout with dark slate theme
- ✅ **Route Protection** - Authenticated users automatically redirected to `/dashboard`
- ✅ **Hero Background Slideshow** - Cycling/fading background images (5 fire department photos) with 6-second intervals and smooth 1-second transitions (July 22, 2026)
- ✅ **Files Created**:
  - `/app/frontend/src/pages/LandingPage.js` - Full landing page component
  - Updated `/app/frontend/src/App.js` - Added root route for landing page

### Platform Settings (Super Admin Visual Config) ✅ (Completed December 2025)
- ✅ **Platform Settings Page** - New page at `/platform-settings` for Super Admins
- ✅ **Global Logo Upload** - Upload platform-wide logo for main BC Staffing pages
- ✅ **Login Background Upload** - Custom background for main `/login` page
- ✅ **Hero Backgrounds** - Manage slideshow images for landing page hero section
- ✅ **Color Customization** - Primary, secondary, accent colors for main platform
- ✅ **Hero Text Settings** - Customize hero title, subtitle, description
- ✅ **Public Settings API** - `GET /api/platform/settings/public` serves settings to unauthenticated pages
- ✅ **Bug Fix: Settings Not Reflecting** - LoginPage.js and LandingPage.js now fetch from public API when not in tenant context (December 2025)
- ✅ **Files Created/Updated**:
  - `/app/frontend/src/pages/PlatformSettingsPage.js` - Platform settings UI
  - `/app/backend/routes/platform_routes.py` - Platform settings API endpoints
  - Updated `/app/frontend/src/pages/LoginPage.js` - Fetch platform settings for main login
  - Updated `/app/frontend/src/pages/LandingPage.js` - Fetch platform settings for landing page

### Landing Page Intro Video ✅ (Completed August 2026)
- ✅ **Video Upload** - Super Admin can upload intro video (MP4, WebM, OGG, MOV, max 50MB) via Platform Settings Intro Video tab
- ✅ **Direct Video Hosting** - Videos stored locally and served via `/api/platform/video/{filename}` endpoint
- ✅ **VideoIntro Component** - Full-screen video intro with:
  - Auto-play muted (required for browser autoplay policy)
  - Skip Intro button (appears after 1 second)
  - Progress bar indicator
  - Auto-transition to landing page after video ends
  - Graceful error handling (skips to landing page if video fails)
- ✅ **Replay on Refresh** - Video plays every time user visits/refreshes the landing page
- ✅ **No YouTube Branding** - Replaced YouTube embed with direct HTML5 video for clean, brandless experience
- ✅ **Streaming Support** - Backend serves video with proper streaming headers (Accept-Ranges, chunked transfer)
- ✅ **Files Created/Updated**:
  - `/app/frontend/src/components/VideoIntro.js` - Video intro component
  - Updated `/app/frontend/src/pages/LandingPage.js` - Integrates VideoIntro
  - Updated `/app/frontend/src/pages/PlatformSettingsPage.js` - Intro Video tab
  - Updated `/app/backend/routes/platform_routes.py` - Video upload/serve/delete endpoints


## Vacation Staffing Integration Fix (December 2025)
- ✅ **Shift-Filtered Vacation Counts** - Vacation leave records now only count against staffing for personnel on the current shift
  - B Shift vacation only affects B Shift staffing grid
  - A Shift vacation only affects A Shift staffing grid
  - Cross-shift filtering prevents incorrect staffing calculations
- ✅ **Vacation Notes in Remarks Panel** - Notes entered in Vacation Management now display in the Daily Worksheet's Remarks & Notes panel under the VACATION tab
  - Shows personnel name, rank, station, shift
  - Shows vacation date range
  - Shows the vacation notes text
  - Supports multiple vacation records per date
- ✅ **Proper Staffing Deduction** - Vacation now correctly deducts from:
  - Station VACATION (-) cell
  - Total Personnel On Duty calculation
  - Stations Even/Over/Under variance summary
- ✅ **Files Updated**:
  - `/app/frontend/src/components/dashboard/StaffingGrid.js` - Added currentShift filter to leaveCounts calculation
  - `/app/frontend/src/components/dashboard/RemarksPanel.js` - Added vacation notes display from leave records

## Leave Calendar View (December 2025)
- ✅ **Visual Calendar Overview** - New Leave Calendar page at `/battalion-chief/leave-calendar`
  - Monthly calendar grid showing all leave types across all personnel
  - Color-coded leave entries: Blue (vacation), Red (sick), Green (holiday)
  - Shift indicators (A/B/C) displayed on each calendar day
  - **24-Hour Shift Support**: Leave records show on shift START date only (not end date)
    - Example: Vacation Aug 17-18 (one 24hr shift) shows only on Aug 17
- ✅ **Filters** - Filter leave by:
  - Leave type (vacation, sick, holiday, or all)
  - Shift (A, B, C, or all)
  - Station assignment
- ✅ **Stats Dashboard** - Cards showing:
  - Vacation days count
  - Sick days count
  - Holiday days count
  - Total leave days
- ✅ **Day Detail Dialog** - Click any day to see:
  - All leave records for that date
  - Personnel name, rank, station, shift
  - Leave type and date range
  - Leave notes
- ✅ **Navigation** - Previous/Next month buttons and Today shortcut
- ✅ **Files Added/Updated**:
  - `/app/frontend/src/pages/battalion-chief/LeaveCalendarPage.js` - New calendar component
  - `/app/frontend/src/App.js` - Added route
  - `/app/frontend/src/components/layout/Navbar.js` - Added navigation link under Battalion Chief menu




## Leave Management Shift-Based Entry (December 2025)
- ✅ **On-Duty Shift Indicator** - Shows the working shift next to the date at the top of Vacation/Sick/Holiday Management pages
  - Color-coded badge: Red (A Shift), Green (B Shift), Blue (C Shift)
  - Updates dynamically when navigating dates
- ✅ **Shift-Filtered Personnel Entry** - Prevents mis-entry by filtering personnel dropdown:
  - User must select start date FIRST
  - Shows on-duty shift indicator with message "(Only X Shift personnel shown below)"
  - Personnel dropdown only shows members assigned to the on-duty shift
  - Changing start date clears personnel selection and updates available personnel
- ✅ **Applies to all leave types**: Vacation, Sick Leave, and Holiday Management
- ✅ **Files Updated**:
  - `/app/frontend/src/pages/battalion-chief/LeaveManagementPage.js` - Added shift indicator and filtered personnel logic


## Leave Deletion Sync Fix & Leave Balance Tracking (December 2025)
- ✅ **Bug Fix: Leave Deletion Now Syncs to Daily Worksheet**
  - Previously, deleting a leave record didn't update the Daily Worksheet - the vacation/sick/holiday count still showed
  - Fixed by calling `refreshGlobalLeaveRecords()` from StaffingContext after create/edit/delete operations
  - Daily Worksheet now immediately reflects leave record changes
- ✅ **Leave Balance Tracking** - New feature showing remaining leave days per employee:
  - "Show Balances" / "Hide Balances" toggle button on Vacation, Sick, and Holiday Management pages
  - Displays collapsible panel with personnel leave balances for the current year
  - Shows for each employee: Annual allocation, Days used, Days remaining
  - Progress bar visualizes usage percentage
  - Cards turn red when employee has used more than their allocation (negative balance)
  - Filters by on-duty shift for the selected date
- ✅ **Default Annual Allocations** (configurable per employee):
  - Vacation: 15 days/year
  - Sick: 12 days/year
  - Holiday: 11 days/year
- ✅ **24-Hour Shift Calculation**: Leave days counted as shift START dates only (end_date - start_date in days)
- ✅ **Files Updated**:
  - `/app/frontend/src/pages/battalion-chief/LeaveManagementPage.js` - Added balance tracking UI and global state sync
  - `/app/backend/routes/overtime_routes.py` - Added /leave-balances endpoint
  - `/app/backend/models.py` - Added annual allocation fields to PersonnelBase/Create/Update



## Leave Allocation Editor (December 2025)
- ✅ **Personnel Table Leave Column** - New "Leave Alloc." column in Personnel Management table
  - Shows format V:Xd/Yh S:Xd/Yh H:Xd/Yh (Days/Hours for Vacation/Sick/Holiday)
  - Color-coded badges: Blue (Vacation), Red (Sick), Green (Holiday)
- ✅ **Add/Edit Personnel Dialog** - "Annual Leave Allocation" section at bottom of form
  - Six number inputs: Days/Year AND Hours/Year for Vacation, Sick, Holiday
  - Changing Days auto-calculates Hours (x24 for 24-hour fire shifts)
  - Hours can also be manually edited independently
  - Default values: Vacation 15d/360h, Sick 12d/288h, Holiday 11d/264h
  - Persists correctly on both Add and Edit operations
- ✅ **Integration with Leave Balances** - Custom allocations reflect in Leave Balances panel
  - When admin changes an employee's allocation, their balance updates accordingly
- ✅ **Files Updated**:
  - `/app/backend/models.py` - Added annual_vacation_hours, annual_sick_hours, annual_holiday_hours fields
  - `/app/frontend/src/pages/tools/PersonnelManagementPage.js` - Added hours state, form fields, table display with days/hours format



## Leave Year Configuration (December 2025)
- ✅ **Fiscal Year Settings** - New Leave Year Configuration section on Branding Settings page
  - Configure custom fiscal year start date for leave tracking
  - Month and Day selectors for precise configuration
- ✅ **Quick Presets** - One-click buttons for common fiscal year patterns:
  - Calendar Year (January 1) - default
  - Federal FY (October 1)
  - Texas FY (July 1)
  - UK FY (April 1)
- ✅ **Dynamic Leave Year Calculation** - Backend calculates correct fiscal year period:
  - Properly handles fiscal years spanning two calendar years
  - Returns year label (e.g., "2025-2026" for Oct FY), year_start, year_end
  - Leave balances count records within the correct fiscal year period
- ✅ **Updated Leave Balances Display** - Shows fiscal year info:
  - Header displays fiscal year label (e.g., "2025-2026 Leave Balances")
  - Badge shows date range (e.g., "2025-10-01 to 2026-09-30")
- ✅ **Files Added/Updated**:
  - `/app/frontend/src/components/settings/LeaveYearSettings.js` - New component
  - `/app/frontend/src/pages/tools/BrandingSettingsPage.js` - Added LeaveYearSettings section
  - `/app/frontend/src/pages/battalion-chief/LeaveManagementPage.js` - Updated to show fiscal year info
  - `/app/backend/routes/tenant_routes.py` - Added /tenants/me and PUT /tenants/settings endpoints
  - `/app/backend/routes/overtime_routes.py` - Updated /leave-balances to use tenant fiscal year
  - `/app/backend/tenant_models.py` - Added leave_year_start_month, leave_year_start_day fields



## Leave Records Shift Filtering & 24-Hour Shift Logic Fix (December 2025)
- ✅ **On-Duty Shift Filtering** - Leave records now only show for personnel on the ON-DUTY shift:
  - Aug 17 (A Shift day) → Only shows A Shift personnel's leave
  - Aug 19 (B Shift day) → Only shows B Shift personnel's leave
  - No carryover when navigating between dates
- ✅ **24-Hour Shift Date Logic** - Consistent with Leave Calendar:
  - Leave record Aug 17-18 (single 24hr shift ending at 0600 Aug 18) → Shows ONLY on Aug 17
  - Leave record Aug 17-19 (two 24hr shifts) → Shows on Aug 17 AND Aug 18
  - End date is excluded because it represents shift end time (0600), not a full leave day
- ✅ **Applied to All Leave Types** - Vacation, Sick Leave, and Holiday Management all use same logic
- ✅ **Improved Empty State Message** - Shows "No {leave_type} records for {shift} Shift on {date}"
- ✅ **Fixed Data Loading Race Condition** - Leave records now wait for personnel to load before filtering
- ✅ **Files Updated**:
  - `/app/frontend/src/pages/battalion-chief/LeaveManagementPage.js` - Updated filteredRecords useMemo with shift filtering and 24hr logic



## Leave Hours Selection & Single-Day Display (December 2025)
- ✅ **Hours Dropdown** - Add/Edit dialogs now include hours selection:
  - Preset options: 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24 hours (Full Shift)
  - Custom Hours option for any value (0.5-240 hours)
  - Default: 24 hours (full shift)
- ✅ **Single-Day Display** - 24 hours or less leave shows on ONE day only:
  - No rollover to the following calendar day
  - Even though shift is 0600-0600, displays as single calendar day
  - End Date field hidden for ≤24 hour leave (auto-set to start date)
- ✅ **Multi-Day Leave** - Hours > 24:
  - End Date field appears for selecting date range
  - Calculates display days based on hours (e.g., 48hrs = 2 days)
- ✅ **Table Updates**:
  - New "Hours" column with badge showing hours value
  - Date column shows single date for ≤24hr, date range for >24hr
- ✅ **Applied to All Leave Types** - Vacation, Sick, and Holiday Management
- ✅ **Files Updated**:
  - `/app/backend/models.py` - Added hours field to LeaveRecord (default 24.0)
  - `/app/frontend/src/pages/battalion-chief/LeaveManagementPage.js` - Added hours dropdown, custom hours input, single-day display logic



## Sick & Holiday Notes in Remarks Panel (December 2025)
- ✅ **SICK Tab Notes** - Sick leave notes now appear in SICK tab of Remarks & Notes panel
  - Header: "Sick Leave Notes from Leave Management"
  - Shows personnel name, station, shift badge, date, hours, and note text
- ✅ **HOLIDAY Tab Notes** - Holiday notes now appear in HOLIDAY tab of Remarks & Notes panel
  - Header: "Holiday Notes from Leave Management"
  - Shows personnel name, station, shift badge, date, hours, and note text
- ✅ **Consistent with VACATION** - All three tabs now work identically:
  - Vacation → "Vacation Notes from Leave Management"
  - Sick → "Sick Leave Notes from Leave Management"  
  - Holiday → "Holiday Notes from Leave Management"
- ✅ **Hours-Based Date Logic** - Notes only show on correct date using single-day display logic
- ✅ **Files Updated**:
  - `/app/frontend/src/components/dashboard/RemarksPanel.js` - Updated leaveNotes with hours-based logic, type-specific headers




## Paid Time Off Policy Settings (December 2025) - Based on P-021
Restructured leave accrual to match Medina County ESD1 Department Policy P-021 (Paid Benefit Time Policy).

### VACATION TIME
- ✅ **Monthly Accrual** - Accrued on 1st of each month
- ✅ **Years of Service Tiers**:
  - Operations: 60 hrs (0-2yrs), 96 hrs (3-5yrs), 144 hrs (6-10yrs), 168 hrs (10+yrs)
  - Administrative: 40 hrs (0-2yrs), 80 hrs (3-5yrs), 120 hrs (6-10yrs), 140 hrs (10+yrs)
- ✅ **Rollover Caps**: Operations 240 hrs, Admin 120 hrs
- ✅ **6-Month New Hire Waiting Period** - Can't use until 6 months employed
- ✅ **Allow Negative Balance** - Must reimburse if leave before earning

### HOLIDAY TIME
- ✅ **11 Federal Holidays Recognized**:
  New Year's, MLK Day, Presidents Day, Good Friday, Memorial Day, Independence Day, Labor Day, Veteran's Day, Thanksgiving + Friday after, Christmas Eve & Christmas
- ✅ **Hours Per Holiday**: Operations 12 hrs, Administrative 8 hrs
- ✅ **Annual Totals**: Operations 132 hrs/yr, Admin 88 hrs/yr
- ✅ **Allow Negative Balance** - Can use before earned
- ✅ **50% December Cash-Out** - Operations can cash in up to 50% in first week of December
- ✅ **Call-Off Penalty** - No accrual if call off day before/of/after holiday

### SICK TIME
- ✅ **Monthly Accrual** - Same method as vacation
- ✅ **Years of Service Tiers**:
  - Operations: 48 hrs (0-5yrs), 72 hrs (6-10yrs), 96 hrs (10+yrs)
  - Administrative: 40 hrs (0-5yrs), 64 hrs (6-10yrs), 80 hrs (10+yrs)
- ✅ **Maximum Balance Cap**: 1,080 hours
- ✅ **CANNOT Go Negative** - If more used than accumulated, not paid for hours missed

### API Endpoints
- `GET /api/pto-settings` - Get all PTO settings (vacation/holiday/sick)
- `PUT /api/pto-settings` - Update all PTO settings (Admin/BC only)
- `GET /api/pto-settings/rates-summary` - Get organized rates summary
- `GET /api/pto-settings/calculate-accrual/{personnel_id}` - Calculate accrual for specific personnel

### Files Created/Updated
- `/app/backend/routes/pto_settings_routes.py` - New comprehensive PTO settings API
- `/app/frontend/src/components/settings/PaidTimeOffSettings.js` - New 3-tab settings component
- `/app/frontend/src/pages/tools/BrandingSettingsPage.js` - Replaced HolidayAccrualSettings with PaidTimeOffSettings
- Removed `/app/frontend/src/components/settings/HolidayAccrualSettings.js` (superseded)



## Personnel Management - PTO Integration (December 2025)
Updated Personnel Management (Add/Edit dialogs) to support P-021 policy workflow:

### PTO Settings Section
- ✅ **Personnel Type** (required) - Determines which accrual rate table to use
  - Operations (Shift - 24hr): Higher rates, 240hr vacation rollover cap
  - Administrative (8hr): Standard rates, 120hr vacation rollover cap
- ✅ **Hire Date** (required) - Used to calculate years of service for accrual tier
- ✅ **Current Balances** - All three leave types tracked:
  - Vacation: Can go negative (must reimburse if leave before earning)
  - Sick: **CANNOT go negative** (enforced both client-side and server-side)
  - Holiday: Can go negative (will accrue back)

### Server-Side Validation
- ✅ Sick balance cannot be negative - returns 400 error with "Sick time balance cannot be negative per policy P-021"

### Files Updated
- `/app/backend/models.py` - Added personnel_type, hire_date, vacation_current_balance, sick_current_balance, holiday_current_balance fields
- `/app/backend/routes/personnel_routes.py` - Added server-side validation for sick balance >= 0
- `/app/frontend/src/pages/tools/PersonnelManagementPage.js` - New PTO Settings section in Add/Edit dialogs with client-side validation

### Backward Compatibility
- Legacy fields (holiday_personnel_type, holiday_hire_date) retained and mapped to new fields
- Existing personnel records continue to work; new fields default to operations/0 balance



## Accrual Rate Display & Processing (December 2025)

### Accrual Rate Display (Personnel Edit Dialog)
- ✅ **PersonnelAccrualRates Component** - Shows calculated rates when editing personnel
  - Personnel Type badge (Operations/Administrative)
  - Hire date and calculated years of service
  - **Vacation**: Tier label, hrs/month, current balance, rollover cap
  - **Sick**: Tier label, hrs/month, current balance, 1080hr cap
  - **Holiday**: Hours per holiday, count, annual total, current balance
  - Color-coded cards (blue vacation, red sick, green holiday)

### Accrual Processing Panel (Branding Settings)
- ✅ **Monthly Accrual Processing** - Button to process vacation + sick accrual for all personnel
  - Calculates based on years of service tier per P-021
  - Respects rollover caps (Ops: 240hr vacation, Admin: 120hr)
  - Applies 6-month new hire waiting period for vacation
  - Sick cap: 1,080 hours maximum
  - Shows results dialog with summary and per-person breakdown
- ✅ **Holiday Accrual Processing** - Button to credit holiday hours
  - Select from 11 federal holidays dropdown
  - Operations: 12 hrs/holiday, Administrative: 8 hrs/holiday
  - Shows results dialog with totals

### API Endpoints Added
- `GET /api/pto-settings/personnel/{id}/all-rates` - Get calculated accrual rates for personnel
- `POST /api/pto-settings/process-monthly-accrual` - Process monthly vacation/sick accrual
- `POST /api/pto-settings/process-holiday-accrual?holiday_name=X` - Process holiday accrual

### Files Created/Updated
- `/app/backend/routes/pto_settings_routes.py` - Added accrual rate calculation and processing endpoints
- `/app/frontend/src/components/personnel/PersonnelAccrualRates.js` - New component showing calculated rates
- `/app/frontend/src/components/settings/AccrualProcessingPanel.js` - New panel for processing accrual
- `/app/frontend/src/pages/tools/PersonnelManagementPage.js` - Added PersonnelAccrualRates to Edit dialog
- `/app/frontend/src/pages/tools/BrandingSettingsPage.js` - Added AccrualProcessingPanel section




## Leave Balance Dashboard & Real-Time Balance Sync (December 2025)

### Leave Balance Dashboard
- ✅ **New Dashboard Page** - `/battalion-chief/leave-balances` with dedicated leave balance overview
- ✅ **Three Tabs** - Vacation, Sick, and Holiday balance views
- ✅ **Summary Cards** - Personnel count, Total Hours, Negative count, Low Balance count, At Cap count
- ✅ **Personnel Table** - Name, Payroll #, Shift, Type (Ops/Admin), Balance, Cap, Status columns
- ✅ **Search Filter** - Filter by name or payroll number
- ✅ **Status Badges** - Negative (red), Low (amber), At Cap (blue), Near Cap (green), Normal (gray)
- ✅ **Refresh Button** - Manual refresh of balance data
- ✅ **Navigation** - Added under Battalion Chief menu with TrendingUp icon

### Real-Time Balance Sync
- ✅ **Create Leave Record** - Deducts hours from personnel's `{leave_type}_current_balance`
- ✅ **Update Leave Record** - Adjusts balance by the hours difference (new - old)
- ✅ **Delete Leave Record** - Restores the used hours back to personnel's balance
- ✅ **Sick Cannot Go Negative** - Per P-021 policy, sick balance clamped to 0 if deduction would go negative
- ✅ **Holiday/Vacation Can Go Negative** - Per P-021 policy, allows negative balances
- ✅ **Multi-Tenant Isolation** - All balance queries/updates scoped by tenant_id

### Show Balances Panel (Leave Management Pages)
- ✅ **Toggle Button** - "Show Balances" / "Hide Balances" on Vacation, Sick, Holiday Management pages
- ✅ **Real-Time Badge** - Shows "Real-time" indicator next to panel title
- ✅ **Shift-Filtered** - Only shows personnel on the currently on-duty shift
- ✅ **Balance Cards** - Shows name, rank, shift badge, current balance, progress bar, cap
- ✅ **Status Indicators** - Negative (red), Low (amber), At Cap (blue)
- ✅ **Auto-Refresh** - Balances refresh after create/update/delete operations

### API Endpoints Added
- `GET /api/leave-balances-by-type/{leave_type}` - Get real-time balances for all personnel by leave type
  - Returns: leave_type, balances array (personnel_id, name, rank, shift, personnel_type, current_balance, cap, allow_negative, status), summary stats

### Files Created/Updated
- `/app/frontend/src/pages/battalion-chief/LeaveBalanceDashboard.js` - New dashboard component
- `/app/backend/routes/overtime_routes.py` - Added balance sync logic to leave record CRUD, added leave-balances-by-type endpoint
- `/app/frontend/src/pages/battalion-chief/LeaveManagementPage.js` - Updated fetchLeaveBalances to use new endpoint, added balance refresh after CRUD
- `/app/frontend/src/App.js` - Added route for LeaveBalanceDashboard
- `/app/frontend/src/components/layout/Navbar.js` - Added navigation link under Battalion Chief menu
- `/app/backend/tests/test_leave_balance_dashboard.py` - Pytest tests for leave balance functionality

### Test Report
- Backend: 100% (7/7 tests pass)
- Frontend: 100%
- Report: `/app/test_reports/iteration_35.json`

### Safari Mobile Date Picker Fix (December 2025)
- ✅ **Bug**: Date picker calendar wouldn't open on Safari Mobile when tapping "Select date first"
- ✅ **Root Cause**: Radix UI Popover doesn't properly handle touch events in Safari Mobile within dialogs
- ✅ **Fix Applied**:
  - Added `modal={true}` to all Popover components
  - Added explicit `onTouchEnd` handlers to capture touch events
  - Added `type="button"` to prevent form submission issues
  - Added `onClick` with `preventDefault` and `stopPropagation`
- ✅ **Affected Components**: All date pickers in LeaveManagementPage (Add dialog, Edit dialog, View date navigation)


### Reports - Part-Time Hours Report (December 2025)
- ✅ **Part-Time Hours Report** - New report type showing monthly hours tracking for part-time employees
- ✅ **Date Selection Modes**: Toggle between Month/Year dropdown selection OR Custom Date Range picker
- ✅ **Summary Statistics**: Employee count, total shifts, total hours
- ✅ **Employee Breakdown Table**: Per-employee hours (this month, YTD), shifts count
- ✅ **Monthly Breakdown**: Detailed month-by-month hours breakdown for each employee
- ✅ **Recent Shifts Detail**: Shows date, shift, station, hours for recent assigned shifts
- ✅ **CSV Export**: Download report as CSV file

### Reports - Individual Personnel Report (December 2025)
- ✅ **Individual Personnel Report** - Comprehensive report for each platform member
- ✅ **Personnel Selection Dropdown**: Choose from active personnel list sorted by rank/name
- ✅ **Profile Information Section**: Payroll #, rank, station, shift, battalion, phone, email, hire date, type
- ✅ **Leave Balances Section**: Vacation, sick, holiday balances with annual allocation and period usage
- ✅ **Tabbed Content**:
  - Overview: Summary stats (riding assignments, OT hours, deployment days, certifications)
  - Riding: Apparatus/riding assignments with date, apparatus, station, shift, position
  - Leave: Leave records with type, dates, hours, notes
  - Overtime: OT records with date, station, hours, status
  - Deployments: Deployment history with type, dates, days, location
- ✅ **CSV Export**: Download full personnel report as CSV file
- ✅ **Print Friendly**: Print button for all report types

### API Endpoints Added (December 2025)
- `GET /api/reports/part-time-hours` - Part-time hours summary with employee breakdown
- `GET /api/reports/personnel/{personnel_id}` - Individual personnel comprehensive report
- `GET /api/reports/personnel-list` - List of personnel for report selection dropdown

### Reports - Leave Accrual Audit (December 2025)
- ✅ **Leave Accrual Audit Report** - Compliance tracking for leave balance changes, accruals, and adjustments
- ✅ **Personnel Scope Toggle**: All Personnel or Single Personnel mode
- ✅ **Leave Type Filter**: Filter by Vacation, Sick, Holiday or All types
- ✅ **Date Range Selection**: Custom start/end date range
- ✅ **Summary Cards**: Vacation/Sick/Holiday totals for usage, accruals, adjustments
- ✅ **Personnel Audit Section**: Per-person current balances and transaction history
- ✅ **Transaction Types**: Usage (debit), Accrual (credit), Manual Adjustment

### Reports - Shift Coverage Heatmap (December 2025)
- ✅ **Shift Coverage Heatmap** - Visual overtime coverage patterns by station
- ✅ **View Mode Toggle**: Monthly or Weekly view
- ✅ **Overall Summary**: Available, Assigned, Declined, Total Hours, Coverage Rate
- ✅ **Station Summary Cards**: Per-station coverage with progress bars
- ✅ **Activity Heatmap Grid**: Stations vs. dates with color intensity (None/Low/Medium/High/Very High)
- ✅ **Hover Tooltips**: Cell details showing Available, Assigned, Declined, Hours
- ✅ **Legend**: Visual guide for activity intensity levels

### API Endpoints Added (December 2025 - Audit & Heatmap)
- `GET /api/reports/leave-accrual-audit` - Leave accrual audit with personnel/leave_type filters
- `GET /api/reports/shift-coverage-heatmap` - Overtime heatmap with monthly/weekly view modes

### Deployment History Unified & Navigation Restructure (December 2025)
- ✅ **Unified Deployment History**: Backend now queries all 3 collections (deployment_history, deployments, deployment_log) to show complete deployment records
- ✅ **Status Filter Fix**: Status filter (active/completed) now applies to all data sources, not just deployment_history
- ✅ **Improved Deduplication**: Consistent dedup keys using deployment_type + start_date + incident_name across all sources
- ✅ **Navigation Restructure**: Deployments submenu moved from Personnel menu to Battalion Chief menu
- ✅ **Old Deployment Link Removed**: The simple /battalion-chief/deployment link has been replaced with the full Deployments submenu
- ✅ **Mobile Navigation Updated**: Mobile menu also reflects the navigation change
- ✅ **Deployments Submenu under BC**: TIFMAS & EMTF Roster, TIFMAS, EMTF, TIFMAS Log, EMTF Log, Deployment History

### Personnel Deployment Counts & Batch Assignment (December 2025)
- ✅ **Personnel Deployment Cards**: Personnel Management table now includes "Deploys" column showing total deployment count
- ✅ **Deployment Breakdown**: Shows TIFMAS (T:X) and EMTF (E:X) counts as color-coded badges
- ✅ **API Endpoint**: `/api/personnel/with-deployment-counts` returns deployment_count, deployment_tifmas, deployment_emtf
- ✅ **Batch Assignment UI**: "Add Deployment" dialog now supports selecting multiple personnel via checkboxes
- ✅ **Personnel Search**: Search/filter personnel in the multi-select list
- ✅ **Selection Badges**: Shows selected personnel as removable badges
- ✅ **Batch Create Endpoint**: `/api/deployments/batch` creates deployments for all selected personnel at once
- ✅ **Dynamic Save Button**: Button text changes to "Create X Deployments" when multiple personnel selected
- ✅ **Tests Passed**: Backend 100%, Frontend 100% (iteration_39.json)

### Voice Feedback CSV Export (December 2025)
- ✅ **Voice Feedback Export Report Type**: Added to Reports page dropdown
- ✅ **Status Filter**: Filter exported feedback by status (All, New, In Progress, Completed)
- ✅ **Priority Filter**: Filter by priority (All, Low, Medium, High, Urgent)  
- ✅ **Category Filter**: Filter by category (All, Bug, Feature, UI, Performance, Question, Other)
- ✅ **Report Preview**: Table showing Date, User, Page, Category, Priority, Status, Transcript
- ✅ **Summary Stats**: Cards showing Total, New, In Progress, Completed counts
- ✅ **CSV Download**: Export button to download filtered feedback as CSV file
- ✅ **Tests Passed**: Frontend 100% (iteration_41.json)

### TIFMAS Roster Edit/Delete (December 2025)
- ✅ **Delete Button in Edit Dialog**: Added Delete button to TIFMAS Rank edit dialog (TIFMASRankPage.js)
- ✅ **Confirmation Prompt**: Browser confirm dialog before deletion
- ✅ **API Integration**: Deletes via `DELETE /api/deployment-roster/{id}` endpoint
- ✅ **Auto Refresh**: Roster list refreshes after deletion
- ✅ **Proper Testability**: Added data-testid="delete-entry-in-dialog" for testing
- ✅ **Tests Passed**: Frontend 100% (iteration_41.json)

### Roster Bulk Import (December 2025)
- ✅ **CSV Import for TIFMAS**: Import CSV button added to TIFMAS Rank page header
- ✅ **CSV Import for EMTF**: Import CSV button added to EMTF Rank page header
- ✅ **Template Download**: Download template CSV with expected column headers and example row
- ✅ **Preview Before Import**: Shows parsed data in a table before confirming import
- ✅ **Skip Existing**: Entries with names matching existing roster entries are automatically skipped
- ✅ **API Endpoint**: `POST /api/deployment-roster/bulk-import` handles the import logic
- ✅ **Feedback Messages**: Shows count of added vs skipped entries after import
- ✅ **Tests Passed**: Backend 100% (7/7), Frontend 100% (iteration_42.json)

### EMTF Roster Edit/Delete (December 2025)
- ✅ **Delete Button in Edit Dialog**: Added Delete button to EMTF Rank edit dialog (EMTFRankPage.js)
- ✅ **Matches TIFMAS Behavior**: Same delete functionality as TIFMAS page
- ✅ **Tests Passed**: Frontend 100% (iteration_42.json)

### Voice Feedback Attachments (December 2025)
- ✅ **File Attachment Support**: Up to 5 files, max 10MB each per feedback submission
- ✅ **Supported Formats**: PNG, JPG, GIF, WEBP, PDF, TXT
- ✅ **Add File Button**: Appears in recording modal after audio is captured
- ✅ **File Preview**: Shows filename, size, and thumbnail for images
- ✅ **Remove Attachments**: Can remove individual attachments before submitting
- ✅ **Attachment Count Badge**: Paperclip badge shows attachment count in feedback list
- ✅ **Expanded View**: Shows full attachment details when feedback is expanded
- ✅ **Backend Validation**: Rejects oversized files or too many attachments with clear error messages
- ✅ **Tests Passed**: Backend 100% (7/7), Frontend 100% (iteration_42.json)

### Deployment Roster Export (December 2025)
- ✅ **New Report Type**: "Deployment Roster Export" added to Reports page dropdown
- ✅ **Roster Filter**: Select All (TIFMAS & EMTF), TIFMAS Only, or EMTF Only
- ✅ **Summary Cards**: Total entries, TIFMAS eligible, EMTF eligible, FF1 certified counts
- ✅ **Roster Table**: Displays Name, Rank, EMS Level, Roster Type, Pack Test, certifications, deployment history
- ✅ **CSV Download**: Export dropdown with CSV export option
- ✅ **Tests Passed**: Backend 100%, Frontend 100% (iteration_43.json)

### Import History (December 2025)
- ✅ **History Tab**: New "Import History" tab on both TIFMAS and EMTF Rank pages
- ✅ **History Tracking**: Each CSV import logs: timestamp, user, filename, total rows, added, skipped, errors
- ✅ **Backend Endpoint**: `POST /api/deployment-roster/bulk-import-with-history` logs to import_history collection
- ✅ **History Retrieval**: `GET /api/deployment-roster/import-history` returns recent imports for tenant
- ✅ **Empty State**: Shows helpful message when no imports have been made
- ✅ **Loading State**: Shows spinner while fetching history
- ✅ **Tests Passed**: Backend 100% (6/6), Frontend 100% (iteration_43.json)

### Import Validation (December 2025)
- ✅ **Missing Name Error**: Rows with missing name field show red error in preview dialog
- ✅ **Duplicate Warning**: Duplicate names within the CSV file show yellow warning
- ✅ **Already Exists Warning**: Names matching existing roster entries show skip warning
- ✅ **Invalid Value Warnings**: Invalid boolean or pack test values show warnings
- ✅ **Import Button Disabled**: Import button disabled with "Fix Errors First" when errors exist
- ✅ **Error/Warning Summary**: Collapsible sections showing error/warning counts and details
- ✅ **Tests Passed**: Frontend validation ~80% (iteration_44.json), bugs fixed post-test

### History Cleanup (December 2025)
- ✅ **Clear History Button**: Visible in Import History tab when history entries exist
- ✅ **Cleanup Period Options**: 30 days, 90 days, 6 months, 1 year, or All history
- ✅ **Confirmation Dialog**: Destructive action warning before clearing
- ✅ **Backend Endpoint**: `DELETE /api/deployment-roster/import-history?older_than_days=X`
- ✅ **Auto Refresh**: History list refreshes after cleanup
- ✅ **Tests Passed**: Backend 100% (4/4), Frontend 100% (iteration_44.json)

### Roster Export Templates (December 2025)
- ✅ **PDF Export**: Formatted PDF with tenant logo, summary stats, and roster table (using jsPDF + autoTable)
- ✅ **Excel Export**: Multi-sheet xlsx with Summary and Roster sheets (using xlsx library)
- ✅ **Export Dropdown**: CSV, Excel, and PDF options available for Deployment Roster Export
- ✅ **Orange Theme**: PDF uses orange (#F97316) header color matching TIFMAS branding
- ✅ **Tests Passed**: Excel 100%, PDF fixed post-test (iteration_44.json)

### Import Rollback (December 2025)
- ✅ **Undo Button**: Each import history entry has "Undo" button (if rollback-eligible)
- ✅ **Entry Tracking**: Import history stores `added_entry_ids` array for all new imports
- ✅ **Rollback Endpoint**: `POST /api/deployment-roster/import-history/{id}/rollback`
- ✅ **Confirmation Dialog**: Shows import details (date, filename, entry count) before deleting
- ✅ **Rolled Back Badge**: After rollback, shows "Rolled Back" badge instead of Undo button
- ✅ **N/A State**: Shows "N/A" for imports with no added entries (all skipped) or old imports
- ✅ **Cross-Platform**: Works on both TIFMAS and EMTF roster pages (shared history)
- ✅ **Safeguards**: Can only rollback once, records who rolled back and when
- ✅ **Tests Passed**: Backend 100% (4/4), Frontend 100% (iteration_45.json)


### Make.com Webhook Notifications (December 15, 2026)
- ✅ **Single Webhook URL Per Tenant**: Each tenant has one Make.com webhook URL for all notification types
- ✅ **Super Admin Only**: Only Super Admins can configure webhook settings (not tenant admins)
- ✅ **Notification Settings Dialog**: Accessed via Bell icon in tenant Actions column on Super Admin Dashboard
- ✅ **Webhook Settings Tab**: Configure Make.com webhook URL, optional API key, enable/disable toggle
- ✅ **Delivery History Tab**: View recent webhook deliveries with status (delivered/failed/sending)
- ✅ **Test Webhook Button**: Send test payload to verify Make.com scenario is configured correctly
- ✅ **Example Payload**: Shows JSON structure sent to Make.com with event_type, tenant_id, and data fields
- ✅ **Overtime Assignment Trigger**: Webhook fires when overtime status changes to "assigned"
- ✅ **Deployment Assignment Trigger**: Webhook fires when new deployment is created via batch endpoint
- ✅ **Event Types**: overtime.assigned, deployment.created, test
- ✅ **Retry Logic**: 3 attempts with exponential backoff on webhook delivery failure
- ✅ **Delivery Tracking**: All webhook deliveries logged in webhook_deliveries collection
- ✅ **HTTPS Required**: Webhook URLs must use HTTPS for security
- ✅ **API Key Authentication**: Optional x-make-apikey header for Make.com webhook authentication
- ✅ **Backend API**: GET/PUT webhook-settings, POST test, GET deliveries endpoints
- ✅ **Tests Passed**: Backend 100% (9/9), Frontend 100% (iteration_46.json)

#### How It Works (For Users)
1. Create a scenario in Make.com with a Custom Webhook trigger
2. Copy the webhook URL from Make.com
3. In BC Staffing Super Admin Dashboard, click the Bell icon for your tenant
4. Paste the webhook URL, optionally add API key
5. Enable notifications and save
6. Test the webhook to verify Make.com receives the payload
7. Add email/SMS modules in Make.com to send notifications based on event_type





### 2026-06 Webhook payload fix
- Bug: personnel records store `contact_email`/`contact_phone`; webhook triggers read `email`/`phone` → null recipients in Make.com. Fixed in overtime_routes.py (also falls back to OT record email/phone_number, resolves station name) and deployments_routes.py.
- Test Webhook now sends full sample `data` fields so Make.com can learn structure via "Redetermine data structure".
- Verified via local capture endpoint: real overtime.assigned payload contains personnel_email + station name.
- 2026-09-16 USER-CONFIRMED: Make.com overtime.assigned → Gmail email delivered end-to-end. Notes: Make scenario must be re-activated after any error stop; medinacountyesd1.org domain greylists external Gmail senders (needs IT allowlist or department sender account). Deployment route in Make still needs a Gmail module.
- 2026-09-16: One overtime submission per person per calendar day enforced in POST /api/overtime (409 with clear message, tenant-scoped). BC OvertimePage now surfaces backend error detail. Curl-verified.
- 2026-09-16: Added POST /api/overtime/remove-duplicates (Admin/BC, tenant-scoped; keeps assigned > available > declined per person/day) + "Remove Duplicates" button on BC Overtime page (data-testid remove-duplicates-btn). Verified with seeded dupes (3→1) and UI click.
- 2026-09-16: Added "Add Battalion" button + dialog on Station Management → Battalions card (data-testid add-battalion-btn / add-battalion-number-input / add-battalion-name-input / add-battalion-save-btn). Reuses existing POST /api/battalions. UI-verified.
- 2026-09-16: Station Management now has a battalion toggle strip (pill buttons + prev/next arrows + mouse-wheel cycling) bound to global selectedBattalion; station cards/table filter per battalion. Battalions overview card uses all-tenant stations for counts. Add Station defaults to selected battalion. UI-verified.

### 2026-09-18 Deployment Overtime Backfill Tracking (iteration_47: all backend+frontend pass)
- Overtime records carry backfill_deployment_id / backfill_deployment_type / backfill_for_personnel_name. BC Overtime page: assigning on a date with an active deployment opens "Deployment Backfill?" dialog (deployed person radio list + "Not a backfill"); badge shown in Notes column.
- New endpoints: GET /api/deployments/active?date=, GET /api/deployments/backfill-roster?start_date&end_date[&deployment_type], CRUD /api/deployment-apparatus (type, apparatus from station lists, location, departure/return date+time, notes).
- Deployment History page now tabbed: Deployment History | Overtime Backfill Roster (filters, totals, CSV) | Deployment Apparatus (CRUD).
- Reports → Deployment Summary split into TIFMAS and EMTF sections (components/reports/DeploymentTypeSummary.js): stats, apparatus sent out w/ departure time, deployed personnel with backfill OT shifts + hours.
- Note: reports excel/pdf export does not yet include the new deployment sections (screen only).
- 2026-09-18 FIX: backfill prompt/roster now unify both deployment sources (`deployments` per-person records AND grouped `deployment_history` entries via collect_deployments; history entries get ids `hist:{history_id}:{personnel_id}`) and treat empty end_date as ongoing. Verified: EMTF "TEST_Hurricane Response" (no end date) now prompts on 9/18 and tags Aj's OT as backfill.
- 2026-09-18 FIX: TIFMAS/EMTF Deployment Log delete returned 404 for rows aggregated from `deployments`/`deployment_log` (only `deployment_history` was checked). DELETE /api/deployment-history/{id} now falls back to delete_aggregated_deployment(): removes the whole group (same type/start/incident) from both collections, clears backfill tags on linked OT, reverts roster deployments_last_12mo + last_*_deploy. Curl-verified (deploy→delete→stats reverted).
- 2026-09-20: Apparatus Assignments now include personnel assigned overtime on the selected date/station (GET /overtime?date&battalion_id&status=assigned) in the station personnel picker and rosters, labeled "OT <rank> <name>" in yellow; resolves out-of-battalion names via full /personnel fetch. User menu: 2nd line now "Station N · X Shift" instead of duplicate role. Verified 9/24 Station 15 → "OT Battalion Chief Aj Castillo".
- 2026-09-20: User Management — per-row trash icon replaced with checkbox column + header select-all; "Delete Selected (n)" bulk bar (double confirm, sequential /users/{id}/permanent, own account not selectable). Verified: 2 test users bulk-deleted.
- 2026-09-20: Platform Settings → Hero Slideshow: tiles are drag-and-drop reorderable (HTML5 DnD with drop-target ring) plus hover ◀ ▶ arrows; order saved via existing Save Changes; landing page rotates in array order. Verified arrow + drag moves.
- 2026-09-20: Worksheet OT cell sync moved server-side: sync_worksheet_overtime() recounts assigned OT per date/station on OT create/update/delete, remove-duplicates, and personnel deactivation (which also deletes their upcoming OT). Frontend counter code removed. Stale cells corrected once in preview. Verified via API state machine (available→assigned→station move→available→assigned→delete).
- 2026-09-21: selectedDate + selectedBattalion persisted in sessionStorage (StaffingContext) — survives page navigation and refresh within the tab; "Today" button resets. New tab/session starts on today. Verified: worksheet 9/27 → Apparatus 9/27 → refresh 9/27 → Today → current date.
- 2026-09-21: Daily Worksheet "Next Form" placeholder replaced by "Today" button (data-testid today-btn): red/primary when viewing another date, outline+disabled when already on today; uses StaffingContext goToToday (tenant-timezone aware). Apparatus page Today button now shares the same helper.
- 2026-09-21: Deployment Summary report — Print now renders TIFMAS/EMTF sections incl. apparatus + backfill OT rows (components/reports/deploymentReportExport.js); Export menu offers CSV + PDF (jsPDF/autoTable) for this report. Verified print HTML, CSV rows, PDF text contain backfill personnel.
- 2026-09-27: Apparatus riding assignments carry over Day 1 → Day 2 of each 48h tour (staffing_routes.carry_over_to_day2): create/edit on Day 1 mirrors to Day 2 (`carried_from` link) unless Day 2 was edited directly (detaches); Day-1 delete removes untouched mirror; only station/shift regulars or Day-2 assigned-OT personnel carried (PT/volunteer/outsiders skipped). Apparatus page shows "X Shift · Day N of tour" badge + hint. API-verified lifecycle.
- 2026-09-27: Overtime rule — personnel cannot submit/move OT onto a date where their own shift (A/B/C per 48/96 rotation) is on duty; POST and PUT return 409 with a clear message, surfaced as toast on both OT pages. Curl-verified.
- 2026-09-29 FIX (iteration_48 pass): Weather heat-warning color keyed to max(temperature, feels_like) instead of feels_like only; bands now yellow-400 (80-89) / orange-500 (90-102) / orange-700 (103-124) / red-600 (125+); legend updated, no amber. Verified live: 93°/88° → orange.
- 2026-09-29: Per user, heat-warning color reverted to heat index (feels_like) basis — NWS-correct. Kept the clearer band colors (yellow/orange/deep orange/red) and updated legend. 93°/feels 88° → yellow CAUTION.

## Fill-In / Detail workflow — DONE 2026-09-29 (iteration_49: 11 backend pass, frontend e2e pass)
Proposed Option A: "Move Personnel" dialog on Daily Worksheet (person, from home station, to station, duration shift/date-range, reason) → auto-updates In/Out of Battalion Fill In (−)/(+) cells, person appears at receiving station in Apparatus Assignments ("Fill-In from Sta X" tag) and On Duty, in-app + webhook `personnel.fillin` notification, min-staffing warning, deployment-backfill prompt, undo w/ server recount, Fill-In History tab. Open questions: notify receiving BC for out-of-battalion? carry to Day 2 of tour?

- Implemented: backend/routes/fillin_routes.py (/api/fill-ins CRUD; auto in/out-of-battalion scope; server-side recount of 4 worksheet Fill In cells; drops home riding positions; min-staffing WARN ONLY via `warning` field; in-app notification + Make webhook `personnel.fillin`). Frontend: components/fillin/FillInDialog.js + StationCrewBoard.js (drag & drop or arrow button on Apparatus page), worksheet Fill In cells open dialog, new /battalion-chief/fill-ins page (nav 'Fill-Ins / Details'). Open follow-ups: On Duty page tag for fill-ins; carry fill-ins to Day 2 of tour (not requested yet); notify receiving BC for out-of-battalion.
- Marketing plan delivered in chat 2026-09-29 (positioning, pricing tiers, channels: peer BC demos, SAFE-D/TFCA, content videos, Founding Department offer, 90-day plan). Product asks that support it: landing-page Request-a-Demo form, Founding Department pricing section, Refer-a-Department link.

## Fill-In second moves: Return Home / Re-route + Movement History — DONE 2026-10-03 (iteration_50: 16 backend pass, 1 skipped FF RBAC; frontend e2e pass)
- Backend (routes/fillin_routes.py): POST /api/fill-ins/{id}/reroute {to_station_id,date,reason,notes} → shortens/removes current hop as of date, creates new hop (same chain_id, previous_station_id), recounts worksheet cells for home/old/new stations, clears riding positions at old station. POST /api/fill-ins/{id}/return {date,notes} → ends fill-in from date forward (removes if starts that day). GET /api/fill-ins/movements (date | start_date+end_date | personnel_id) → db.fill_in_movements log (fill_in / reroute / return / cancelled). Min staffing still warn-only (clamped ≥0). Notifications + Make `personnel.fillin` webhook now include `action`.
- Frontend: StationCrewBoard — fill-in tiles draggable (drop on home = Return, drop elsewhere = Re-route, hint label on target card); arrow menu on fill-in tiles (Return to home station / Move to another station) for mobile; History icon popover (MovementHistory.js) on crew tiles and riding-position chips showing Initial assignment → each move. FillInMoveDialog.js handles both modes. Fill-Ins page: chain column (Sta A → Sta B → Sta C, Returned badge) + Movement Log card.
- Dev-only: index.html error guard also swallows "ResizeObserver loop" overlay noise.
- Pending user verification in real use. Follow-ups still open: On Duty fill-in tag; carry fill-ins to Day 2 of tour; notify receiving BC for out-of-battalion.
- 2026-10-03 fix: iOS/Android touch drag for Station Crews. HTML5 DnD never fires on touch screens, so StationCrewBoard now has native touch handlers (press-and-hold ~220ms → ghost tile follows finger, touchmove preventDefault while dragging, elementFromPoint drop detection, auto-scroll near viewport edges). Verified with synthetic touch events at 390px: hold→ghost, drag→target highlight, release→Fill-In dialog prefilled; auto-scroll 650→0. Arrow menu remains the non-drag fallback. Real-device iOS confirmation pending from user.
- 2026-10-03 simplification (user-approved): (1) Drop with known destination → one-tap FillInQuickConfirm ("Fill in X at Station Y for this shift?" → Move | Move with details…) for both fill-in and re-route; arrow menu without destination still opens full dialog. (2) Return Home keeps its dialog (accountability: notes + confirm). (3) Fill-Ins page collapsed to ONE table: one row per detail/chain (Path Sta 15 → Sta 10 → Sta 11, Status Filling in/Re-routed/Returned/Removed), tap row to expand timestamped steps; separate Movement Log table removed. Chains with no remaining records (returned same day / removed) are rebuilt from fill_in_movements so history is never lost. Verified via mobile synthetic touch e2e + desktop screenshot.
- 2026-10-04: Fill-Ins page header card rebalanced (dates + Today reset button left, Details/In/Out stats right, stacks on phones; no overlap on tablet). Default range = today → tomorrow in department timezone; user can change; red "Today" button resets. Apparatus Assignments header wraps cleanly on phones (date/Today/shift badge wrap, Add Assignment full-width). On Duty page: fill-ins removed from home station, shown at receiving station with teal "Fill-In from Sta X" tag (apparatus groups + Not Assigned), "+N Fill-In" badge in station title. Screenshot-verified at 390px and 820px.
- 2026-10-04: Fill-Ins page date filter replaced native <input type=date> (overflowed/overlapped Today button on iPad Safari) with styled DateRangePicker (components/fillin/DateRangePicker.js: popover + range Calendar + presets Today & tomorrow / Last 7 / Last 30 / This month) + red Today reset. Fill-In / Detail Summary report added: GET /api/reports/fill-in-summary (start_date,end_date,battalion_id) → totals, by_station (received/sent hours, net), by_reason, by_personnel, records (24 h per fill-in day, clipped to period); Reports page option "Fill-In / Detail Summary" with This Month / Last Month presets, preview (components/reports/FillInSummary.js), print HTML, CSV, PDF (fillInReportExport.js). Verified: picker + presets, report render, PDF download.
- 2026-10-04 Scale-ready Apparatus Assignments (iteration_51 all pass, tested with temporary 24-station/264-person battalion, since removed): StationCrewBoard auto COMPACT mode when >12 stations (collapsible rows, last-name preview, red dot below min; Cards/Compact toggle persisted in localStorage crew_board_view), station/name search (crew-search), Below-min filter, Expand/Collapse all, "Other battalion / search…" dashed drop zone (opens full dialog). New components/fillin/StationPicker.js: StationPicker (Command popover grouped by battalion, selected battalion first) + PersonnelPicker (grouped by station) used in FillInDialog & FillInMoveDialog. Current Assignments table: per-station collapsible header rows (collapsed by default when >12), filter + Below-min + toggle all. Backend: removed to_list(1000) caps on /personnel, /personnel list variants, /staffing records, overtime personnel lookup (now to_list(None)). Remaining 1000-caps exist in reports/other routes (backlog). Combined /apparatus/board endpoint NOT built (backlog; current 5 fetches per battalion are fine).
- 2026-10-04 Minimum Staffing Alerts: services/min_staffing_service.py check_min_staffing(tenant,date,station,trigger) → projected = on-shift active regular − leave (leave_records overlapping, status≠denied) − fill-ins out + fill-ins in + assigned OT; if < station.minimum_staffing → bell notification (type min_staffing, link to Apparatus) to all admin/battalion_chief users in tenant with users.min_staffing_alerts != False, plus WS broadcast 'min_staffing_alert' (tenant-scoped) → red toast via components/layout/MinStaffingAlertListener.js (mounted in App). Dedupe collection min_staffing_alerts keyed tenant/date/station: re-alert only if projected drops lower; record cleared when station recovers. Hooks: fill-in resync (create/reroute/return/delete/update), overtime worksheet sync (assign/decline/move/delete), leave record create/delete (≤31 days). Preference: GET/PUT /api/users/me/preferences {min_staffing_alerts}; only admin/battalion_chief may change (403 otherwise); Settings page card 'Minimum Staffing Alerts' (min-staffing-alerts-toggle) shown to those roles. Fixed pre-existing bug: create_notification broadcast included Mongo _id → WS send failed (ObjectId not serializable) → bell never updated live. Verified via API (2 alerts, dedupe, pref off) + browser toast + toggle persistence. Note: future-dated tests always 'below min' because projected uses the date's shift crew.
- 2026-10-04 Alert scope + Tour carry-over: users.min_staffing_alert_scope 'department'|'battalion' (GET/PUT /users/me/preferences also returns my_battalion_id/name resolved via battalions.chief_payroll → else personnel(payroll).station.battalion). check_min_staffing skips battalion-scoped chiefs for other battalions; WS payload includes battalion_id and MinStaffingAlertListener filters client-side. Settings card: Alert scope select (disabled with hint if no battalion linked). Verified: Aj (BC, scope battalion, 8110) got only Station 10 alert; admin got both. Tour carry-over: utils/tourUtils.js (getTourDay/tourRangeFrom, mirrors StaffingContext); FillInDialog Duration chooser This shift / Whole tour (Day1 → through Day 2; Day 2 → ends tonight) / Custom dates; FillInQuickConfirm has 'Whole tour — also Day 2' checkbox on Day 1. Backend unchanged (end_date drives it). Screenshot-verified.
- 2026-10-04: MovementHistory popover (crew tiles + riding-position chips) now scoped to the selected shift/day: shows only the person's CURRENT detail (chain) for that date, time-only timestamps, scrollable list, and a "+N earlier moves this shift" toggle for other same-day details. Props date/chainId passed from StationCrewBoard/ApparatusPage.
- 2026-10-04 All Battalions board (Deputy Chief menu → /deputy-chief/all-battalions, pages/deputy-chief/DepartmentBoardPage.js): GET /api/staffing/department-board?date → services.min_staffing_service.department_board (bulk queries; per station regular/leave/fill-in in-out/OT/projected/minimum/status below|at|above|no_min; per battalion below count, short total, chief name). UI: date nav + Today + shift badge, totals strip, battalion cards (red border when below) with station cells colored by status, Below-minimum-only filter, Open battalion (sets selected battalion → Apparatus Assignments), live refresh on WS min_staffing_alert/staffing_update/apparatus_update. Preview test data cleanup done: all Medina fill_ins, fill_in_movements, min_staffing_alerts, min_staffing/fill_in notifications removed; worksheet fill-in cells reset to 0. Projections table (future tours) proposed, awaiting user decision.
- 2026-10-04 Tour Projections (Deputy Chief menu → /deputy-chief/tour-projections, pages/deputy-chief/TourProjectionsPage.js): GET /api/staffing/tour-projections?start_date&days(2-90) → services.min_staffing_service.tour_projections: snaps to Day 1 of the tour, iterates 48-h tours, department_board per day (now includes station leave_names), per-tour worst_short/worst_below, worst_tours top-5. UI: start date + horizon (2w/30/60/90), "Shortest tours in this window" chips (click → Apparatus on that date), table rows = tours (shift badge, per-battalion projected/min chip for worst day, dept totals, short), expand → Day 1/Day 2 rows with station chips (leave count tooltip), chip click → opens battalion Apparatus on that date, CSV export. Screenshot-verified (15 tours/30d, 7/2w).
- 2026-10-04: Apparatus Assignments layout — Station Crews board moved below the Current Assignments table (user request).
- 2026-10-04 WORKFLOW SIMPLIFICATION (user-directed): Day of Staffing (Deputy Chief) is now THE drag-and-drop fill-in surface. components/fillin/usePersonDrag.js (shared mouse HTML5 + touch press-and-hold hook; tiles data-drag-*, targets data-drop-station[/data-drop-apparatus]). Drop on a station card → fill-in unassigned; drop on an apparatus row → fill-in + seat (FillInDropDialog.js: timestamp, seat A/B/C/D with taken-seat hints, This shift/Whole tour, reason, notes). Fill-in dragged home → Return dialog; onto another station → Re-route dialog. Backend fillin_routes: FillInCreate.apparatus_name/position → seat_on_apparatus(); remarks logging append_fillin_remark() writes "— Fill-In / Detail —" heading + "[MM/DD/YYYY HH:MM dept tz] FILL-IN|RE-ROUTED|RETURNED HOME: person — from → to (Apparatus, Seat X) — reason — by user — notes" into BOTH stations' staffing_records.remarks for every day. Station Crews board REMOVED from Apparatus Assignments (StationCrewBoard.js, FillInQuickConfirm.js now unused but kept on disk; Fill-Ins history page + On Duty tags remain). Verified e2e in preview (touch sim → Ladder 10 Seat B → tile tagged 'from Sta 15', apparatus seat, remarks on both stations, return). Test data cleaned.
- 2026-10-04 NAV: "Fill-Ins / Details" moved from Battalion Chief menu to Deputy Chief menu (desktop dropdown + mobile section), placed right after Day of Staffing. Route is now /deputy-chief/fill-ins; old /battalion-chief/fill-ins redirects (Navigate replace). Access unchanged (same canAccessFullMenu gate). Screenshot-verified. NOTE: test_credentials BC account 100002/bc123 returned Invalid credentials in preview — verify/reseed before role-based testing.
- 2026-10-04 Battalion Fill-In remarks: every fill-in / re-route / return now also appends its timestamped line ("[MM/DD/YYYY HH:MM] FILL-IN: Rank Name — Sta A → Sta B (Apparatus, Seat X) — reason — by user — notes") to the Daily Worksheet → Remarks & Notes → "Battalion Fill-In" tab (db.remarks doc tagged [BATTALION_FILL_IN], per date, for the home AND destination battalions; whole-tour = one line per day). fillin_routes.append_battalion_remark()/log_remarks(). Tab renders each line as a log row (data-testid battalion-fillin-log / battalion-fillin-line-N) and is the ONLY place the log text is editable (existing Edit button). Fixed POST /api/remarks: now replaces the previous doc for the same date/battalion/tab (edits used to create duplicates and the oldest won on reload); created_by = current user name. RemarksPanel refetches when staffingRecords change (live). Verified via API lifecycle + screenshot; test data cleaned.
- 2026-10-04 Day of Staffing right-click: components/fillin/PersonContextMenu.js (shadcn ContextMenu, mouse only — touch long-press disabled so it never fights press-and-hold drag). Right-click any person tile (apparatus row or station list) → header (name + home/filling-in-from) → "Fill in / detail to…" → Station N → Unassigned | each apparatus → same FillInDropDialog as drag. Fill-in tiles show "Return to Station X (home)" + "Re-route to…" (station list) → same Return/Re-route dialogs. Routes through existing handleDrop(drag, target). data-testids: dos-ctx-move, dos-ctx-return, dos-ctx-station-{id}, dos-ctx-unassigned-{id}, dos-ctx-apparatus-{id}-{name}. Verified e2e in preview (fill-in → seat B → return dialog); test data cleaned.
- 2026-10-05 iOS fix for Day of Staffing menu: there is no right-click on iPad, so PersonContextMenu now opens the same menu on a quick TAP for touch/pen pointers (tracks pointerType; synthesizes a contextmenu event at the tap point). Press-and-hold still drags; usePersonDrag swallows the click that follows a long-press release so the menu never pops after a drag. handleDrop ignores drops back onto the person's own station. Verified via simulated touch (tap → menu → submenus → dialog; hold+release → nothing).
- 2026-10-05 "Chief" VOICE ORDERS (Day of Staffing, officers only): components/fillin/ChiefVoiceButton.js — mic button → tap to record (MediaRecorder; webm or mp4 on iPad, 30 s cap) → POST /api/voice-command/parse (routes/voice_command_routes.py; multipart audio OR transcript + date) → Whisper (whisper-1, Emergent key, vocabulary hint = stations/apparatus/on-duty names) → gpt-5.4 via LlmChat with full context (stations+apparatus, on-duty roster for that shift, active fill-ins) returns JSON {action fill_in|reroute|return|unknown, personnel_id, fill_in_id, to_station_id, apparatus_name, position, reason, notes, duration, clarification} → server validates every id against DB, auto-corrects action (fill_in→reroute if already detailed, return w/o fill-in → clarification), builds summary. Client shows transcript + proposal card; ALWAYS CONFIRM: "Confirm & record" executes via existing /fill-ins, /reroute, /return (same remarks/counts/alerts), "Edit details" opens FillInDropDialog/FillInMoveDialog prefilled (new drop.defaults / move.reason+notes), "Try again". Clarification card when ambiguous. Key is EMERGENT_LLM_KEY (swap to own OpenAI key = one env var if hosted off-Emergent). Verified e2e in preview with synthesized speech (fill-in w/ seat B recorded; return & reroute parse). Test data cleaned. Siri Shortcut entry point NOT built (user chose in-app first).
- 2026-10-05 Chief Talks Back: per-user pref `chief_talks_back` (default FALSE) on GET/PUT /api/users/me/preferences; Settings → "Chief Talks Back" card (chief-talks-back-toggle, shown to BC+/admin like the min-staffing card). POST /api/voice-command/speak {text} → tts-1 / onyx mp3 (Emergent key). ChiefVoiceButton loads the pref when opened; when on, auto-reads proposal.spoken (or the clarification) on the review card; speaker button (chief-speak-btn) replays/stops, shows muted icon with hint when the pref is off; speech stops on confirm/retry/close. Parse response now includes `spoken` (TTS-friendly summary + "Confirm to record it."); prompt tightened so notes don't repeat person/station/reason. Verified: pref default false, toggle persists, speak endpoint 200 audio/mpeg, browser auto-play on review.
- 2026-10-05 Return-home riding position: FillInReturn accepts apparatus_name/position; POST /fill-ins/{id}/return validates the apparatus belongs to the home station, seats the person there (seat_on_apparatus, from return date → fill-in end), remark line includes "(Engine 15, Seat B)". FillInMoveDialog return mode: "Riding assignment at Station X" select (Unassigned / home apparatus) + A–D seat buttons with taken-seat hints (move.getTakenSeats). Day of Staffing: dragging a fill-in onto a home apparatus row pre-selects that apparatus; right-click/tap menu "Return to Station X (home)" is now a submenu (Unassigned | each home apparatus); Chief voice return passes apparatus/seat too. Verified e2e; test data cleaned.
- 2026-10-05 CHIEF VOICE ASSISTANT v2 (testing agent iteration_52 all pass):
  * Everywhere: components/chief/ChiefLauncher.js mounted in App.js — floating "Chief" FAB (chief-fab) bottom-right on all tenant pages for officers (admin/BC/captain/lieutenant); hidden on Day of Staffing (header button), landing/login/platform. Per-user pref chief_everywhere (default TRUE) + chief_wake_word (default FALSE) + chief_talks_back (default FALSE) on /api/users/me/preferences; Settings → "Chief Voice Assistant" card with 3 toggles (chief-talks-back-toggle, chief-everywhere-toggle, chief-wake-word-toggle). Settings broadcasts 'min-staffing-pref-changed' which the launcher listens to.
  * Shared flow components/chief/ChiefDialog.js (+ useChiefAudio.js, chiefUtils.js executeOrder/matchVoiceAnswer). Record → POST /api/voice-command/parse (audio or transcript, date, page) → {intent orders|question|unknown, orders[], answer, clarification, spoken, log_id}. Orders: fill_in / reroute / return / leave(sick|vacation|holiday, 24h approved) / overtime(assigned|available, 12|24h, station default home). Multi-order per utterance (up to 10). Dates: "tomorrow" etc. resolved by LLM relative to working date. Server validates every id (validate_order) and auto-corrects action. Context = all stations+apparatus, all personnel (on-duty flagged), active fill-ins, staffing snapshot (count/min per station, leave, OT) → Q&A answers only from snapshot.
  * Voice confirm (always on): after card shows (and after talk-back finishes) listens 6 s → POST /api/voice-command/transcribe → "confirm/yes/go ahead…" executes, "cancel/no…" cancels, "edit" opens prefilled popup (single staffing move on Day of Staffing). Tap-to-skip; buttons always available. Confirm executes each order via regular endpoints (/fill-ins, reroute, return, /leave-records, /overtime) and shows per-order Recorded/error.
  * Chief log (locked transcript): db.chief_voice_log row per parse {transcript, intent, orders, answer, outcome pending|confirmed|partial|failed|cancelled|edited|answered|not_understood, results, confirmed_by_voice, user, dept_time, date, page}; POST /log/{id}/outcome (own rows). Reports → "Chief Voice Command" (components/reports/ChiefVoiceReport.js, live, date range) tabs Active/Archived/Audit; ADMIN ONLY archive/unarchive/delete (require_role admin → 403 for BC, verified) each writing db.chief_voice_audit {action, by, at, reason, entry snapshot}. Audit rows are never deletable via API.
  * Wake word: components/chief/useWakeWord.js (webkitSpeechRecognition continuous, "chief" → opens dialog + auto-record); best effort, opt-in, paused while dialog open. NOT verifiable in headless tests.
  * Cross-battalion: PersonContextMenu "Another battalion…" → StationPicker dialog → regular Fill-In/Re-route popup (Out of Battalion badge). handleDrop resolves `to` from allStations.
  * Test BC account 100002/bc123 re-created (user only, no personnel). Test data + chief logs/audit cleaned after tests.
- 2026-10-05 Chief auto-stop on silence: useChiefAudio.record({maxMs, silenceMs, graceMs}) attaches an AnalyserNode, calibrates the noise floor for ~400 ms, and stops the MediaRecorder after 1.5 s of quiet following speech (7 s if nothing was said); confirm window uses 0.9 s / 6 s. Exposes level (0..1) + voiceState (waiting|hearing|finishing). ChiefDialog shows a level ring (chief-level-ring) around the mic, button turns amber + "Finishing…" during the pause; tap still ends early. Verified: one tap → spoken question → auto-stop → answer in ~6.7 s.
- 2026-10-06 Chief v3: (1) answers to questions are ALWAYS spoken immediately (hands-free), order read-back still follows Talks Back; (2) system prompt now includes PLATFORM_KNOWLEDGE (pages/workflows/rules) so Chief answers how-to questions as an SME; (3) weather context from routes.weather_routes.get_weather_forecast (current + 3-day + alerts, labelled with the real dept date) → "what's the weather / heat index" answered aloud; (4) spoken text converts all dates to "October 10, 2026" (speakable()); answer prompt instructs long dates; (5) per-user mic sensitivity pref chief_mic_sensitivity quiet|normal|loud (Settings select chief-sensitivity-select) → SENSITIVITY profiles in useChiefAudio (threshold/floor multiplier/extra pause); (6) Daily briefing: "Chief, give me the daily briefing" or the "Daily briefing" button in the idle dialog (chief-daily-brief-btn) → spoken rundown (date/shift, weather+alerts, below-min stations, fill-ins, leave, OT). Verified via API + browser (briefing auto-played with Talks Back off).
- 2026-10-07 "Hey Chief" everywhere: wake word now DEFAULT ON (pref chief_wake_word default True; stored overrides cleared) and armed on every tenant page via ChiefLauncher even where the FAB is hidden (Day of Staffing). useWakeWord rewritten: matches "(hey|ok) chief", captures the rest of the same breath and launches the dialog with initialCommand (≥3 words → parsed directly, else auto-record); Safari-safe — re-arms on next pointerdown if start() needed a gesture; exposes active/blocked/supported; FAB shows "HEY CHIEF" + ear while listening, EarOff when mic blocked, tooltips explain. useChiefAudio: single persistent <audio> unlocked (muted silent wav) on first pointerdown so Chief can speak after a voice-only launch (Safari/Chrome autoplay); toast fallback "Tap the speaker icon". ChiefDialog waits for prefs before auto-start, talksBack via ref. Verified with fake SpeechRecognition: "hey chief what is the weather" → opened + answered + spoken, re-armed after close.

## ⏸ PARKED — SOC 2 READINESS (user asked to be reminded; re-ask these EXACT questions when they return)
Context given to user (2026-10-07): SOC 2 audits the organization, not software; app can be made SOC 2-ready. Emergent hosting: ISO certified, SOC 2 Type I (Type II in progress), TLS + AES-256 at rest, 7-day PITR backups, KMS secrets, US/India data; shared responsibility; Enterprise plan adds dedicated clusters/audit logs/SSO; self-host via GitHub export if auditor needs host Type II now; docs via support@emergent.sh.
Questions pending user answers:
1. Scope: (a) Phase 1 Security controls — tenant audit log of security events (logins/failed logins/password & role changes/user create-disable/exports/fill-in-leave-OT CRUD/settings) + admin Audit Trail report & CSV; password policy (min 12, complexity, no last-5 reuse, optional 90-day rotation); lockout 5 attempts + progressive delay; session controls (idle/absolute timeout, logout-everywhere, token revocation on password/role change); optional TOTP MFA enforceable per tenant; security headers (HSTS/CSP/X-Frame) + auth rate limiting; no secrets/PII in logs. (b) Phase 1 + Phase 2 Availability/Confidentiality/Privacy — per-tenant full data export, retention/deletion settings, quarterly access-review report, sub-processor list page, status/health endpoint, PII classification, right-to-be-forgotten per person. (c) Everything + SOC 2 Evidence Pack (System Description, InfoSec, Access Control, Change Mgmt, Incident Response, BCP, Vendor Mgmt, Data Retention policies pre-filled for Vanta/Drata/Secureframe).
2. MFA: (a) TOTP authenticator app (recommended) (b) email OTP (SendGrid failing; Make/Gmail works) (c) both.
3. Defaults OK? min 12 chars, upper+lower+number, no last-5 reuse, lockout 5 attempts/15 min, idle timeout 30 min, absolute 12 h — (a) yes (b) user gives numbers.
4. Audit log: (a) immutable (export/filter only — auditor-preferred) (b) archive/delete with audit like Chief log.
NOTE: auth changes require integration_expert playbook first.
- 2026-10-07 Chief runs reports hands-free: parse intent "report" {type (daily|overtime|deployment|fill-in|chief-voice|volunteer-hours|part-time-hours|time-off|leave-accrual-audit|shift-coverage-heatmap)|null, start_date, end_date, action show|print|export_csv|export_pdf}; date words resolved vs real dept date ("last month", "September", "YTD", "this tour"); type null = keep current report ("print it"). Log outcome "report_opened". ChiefDialog.openReport speaks "Opening the X for <long dates>" and navigates to /reports?type=&start=&end=&auto=1&say=1[&action=]&v=ts, closing itself. ReportsPage: useSearchParams → sets type/dates (pending flag; generates only once state matches URL) → generateReport → afterVoiceGenerate: POST /api/voice-command/summarize-report (gpt-5.4, 2–4 spoken sentences from report JSON, dates long-form) → spoken via useChiefAudio → optional print/export (window.open guarded with pop-up-blocked toast). Verified e2e with fake SpeechRecognition from On Duty → Reports rendered + 2 spoken plays.
- 2026-10-10 Weather auto-locates on login: WeatherWidget.loadDeviceWeather() runs on mount + every 30 min — shows cached device coords instantly (localStorage weather.deviceLocation, 24 h), then navigator.geolocation (maximumAge 10 min) refreshes to the real device position; "Current location" badge (weather-current-location-badge). Department saved location is NOT overwritten (only fallback when permission denied). Backend cache is per-coordinate so no stale tenant weather. Verified with emulated Austin TX geolocation.
- 2026-10-10 Weather manual location is sticky: setting a location via the weather settings dialog (detect or manual search) stores localStorage weather.manualLocation=1 → loadDeviceWeather() skips device geolocation on load/reload/pull-to-refresh/30-min timer and shows the saved department location (no "Current location" badge). Only the weather Refresh button (weather-refresh-btn → loadDeviceWeather(true)) clears the flag and switches back to the device's current position. Verified e2e.

## Chief mic permission — stop re-prompting on every reload — DONE 2026-10-10 (agent-tested via browser automation, iPad-Safari UA simulated)
- Root cause: Safari (iOS/iPadOS) treats mic access as per-session; the wake word auto-started on every load, so Safari prompted every reload. Chrome/Edge remember grants.
- Smart start: `useWakeWord` only enabled once mic is known-granted (Permissions API `microphone` query, `onchange`, or `chief_mic_granted` localStorage flag set after a successful getUserMedia in `useChiefAudio.record`). Until then FAB shows `data-wake="needs-mic"`; first Chief tap asks, then listening arms for the session.
- One-time tip (`MicPermissionTip.js`): shown on Safari/iOS only, after the first grant, if the browser doesn't already remember it; Safari aA → Website Settings → Microphone → Allow, Settings → Safari → Microphone, and Add to Home Screen. "Don't show again" → `chief_mic_tip_dismissed`. Not shown in standalone (home-screen) mode.
- Files: `components/chief/micPermission.js` (new), `MicPermissionTip.js` (new), `ChiefLauncher.js`, `useChiefAudio.js`, Settings wake-word copy.
- User still to confirm on real iPad Safari.
- 2026-10-10 follow-up: user (iPhone/iPad Safari) saw FAB stuck at "Chief" (not listening). Cause: Safari Permissions API reports "prompt" even when the site is set to Allow. Fix: `resolveMicGranted` = granted OR (not denied AND device flag `chief_mic_granted`) → Hey Chief arms on load for returning Safari users (Safari only prompts if site still on Ask). Added once-per-session sonner nudge "Still getting the microphone pop-up? → Show me how" opening the tip (hidden after "Don't show again" / standalone).
- 2026-10-10 Chief weather = widget weather (user chose option B): ChiefDialog sends `latitude/longitude` (from `weather.deviceLocation` cache unless `weather.manualLocation`=1) to `/voice-command/parse`; backend `load_weather(current_user, lat, lon)` and prompt tells Chief to say the place name. Curl-verified: Denver coords → "In Denver, Colorado… 78°", no coords → "In Castroville, Texas… 86°".

## Chief Heat Safety Callout — DONE 2026-10-10 (agent-tested: unit bands, live API Miami/Abu Dhabi/Phoenix, UI banner screenshot)
- NWS bands (match widget): Caution 80, Extreme Caution 90, Danger 103, Extreme Danger 125. Spoken callout from Extreme Caution (≥90 feels-like) up; forecast look-ahead when today's high ≥103 (Danger+) and worse than now.
- Fires on daily briefing + any weather/temperature question (`WEATHER_Q` regex on transcript). Callout is deterministic (`heat_safety()` in voice_command_routes.py), prepended to `answer` so it's spoken first; LLM told not to add its own warning. `result.heat_safety` → orange/red "Heat Safety" banner in ChiefDialog (`chief-heat-safety`).
- Side fix: weather_routes cache hit set `location.name=None` for coordinate lookups → now keeps the API place name.

## Chief™ branding decision — 2026-10-10
- Product/brand name: **Chief™** (shown with ™ in dialog title, Settings card, Reports "Chief™ Voice Command"). Wake phrase / marketing feature name: **"Hey Chief"** (FAB label when listening, Day of Staffing header button, all example prompts, Settings copy). User intends to trademark "Hey Chief" — advised: trademark (not patent) covers the name; patent would cover the confirm-before-execute voice staffing method; consult IP attorney before wide public demo.

## Weather location model — REVISED 2026-10-10 (replaces auto-GPS-on-login + sticky manual; agent-tested e2e in preview)
- Default on login/reload: department's saved city (no automatic GPS).
- Weather Location Settings → "Use My Current Location": per-device view override `localStorage weather.override={type:'device'}` — does NOT overwrite department city; sticks through browser refresh/swipe-down. Badge "Current location".
- Manual city entry: per-device override `{type:'city',lat,lon,name}` (badge "Custom"); admins get a checkbox "Save as the department's default city" which PUTs /weather/location and clears the override.
- Widget ↻ button (and "Department city" button inside the dialog): clears override → back to department city. 30-min auto-refresh respects the override.
- Chief™ reads the same location (`weatherWidgetLocation()` in chiefUtils reads weather.override / weather.deviceLocation).
- Old keys `weather.manualLocation` no longer used.
- 2026-10-10 fix: user got "Location unavailable" (POSITION_UNAVAILABLE, code 2) on iPhone/iPad for "Use My Current Location". `locateDevice` now tries low-accuracy (network) fix first → precise retry → last known device position (<24h, "last known location" toast); error toasts name the iOS Settings path. Agent-tested with mocked geolocation (fail→retry success; all-fail→guidance toast).

## Competitive note — EmergencyOps (emergencyops.net), reviewed 2026-10-10
- Positioning: all-in-one emergency ops/RMS for fire, EMS, police. Core: incidents, ICS command board, mapping/pre-plans, NERIS V1 reporting, hydrants, check sheets, training/ISO, ePCR (FIRE), code enforcement, public portal, LOSAP, health & wellness. React (Tailwind/lucide) SPA, Mapbox, REST + CAD API; 2-hour sandbox demo.
- Pricing: free core + $6/module/month flat + $2/seat/month + 1 GB storage ($0.50/GB). Scheduling module = "Shift scheduling, time-off requests, and trades" ($6). Weather module requires Incident Management. No published staffing depth.
- Overlap with BC Staffing 360: scheduling/time-off/trades (generic), push/email notifications, role-based access, audit logging, weather (incident-oriented), reports builder, mobile-responsive.
- NOT offered (our differentiators): daily staffing worksheet by tour/battalion/station, apparatus riding assignments & seat-level moves, Fill-In/Detail drag/tap workflow w/ remarks & worksheet reconciliation, minimum-staffing warn engine, tour-aware overtime rules (one/day, not on own 48), deployment tracking/reimbursement, Deputy Chief Day of Staffing, Chief™ "Hey Chief" voice assistant (moves, briefings, reports, heat safety), heat-index safety callouts, Make.com webhooks.
- They have what we don't: incident/NERIS reporting, mapping/pre-plans, hydrants, check sheets, training, ePCR, inspections, LOSAP, time clock/payroll.

## REMINDER (2nd request, 2026-10-10): SOC 2 — user parked it again. When resumed, re-ask the exact 4 questions: (1) scope Phase 1 / 1+2 / everything + evidence pack, (2) MFA type, (3) password/lockout/session defaults, (4) immutable vs archivable audit log. Context: EmergencyOps competitor has NO own SOC 2 (only "SOC 2 compliant infrastructure" via Supabase) — a Type I would be a differentiator.

## Competitive note — HEN Technologies STAR-IQ (hentechnologies.com/star-iq), reviewed 2026-10-10
- HEN = nozzle/hardware company (BLADE, TITAN IoT monitors, Crux AI pump control; NSF-backed). STAR-IQ = "application layer": real-time tactical command board on iPads, pilots include tablets, no public pricing, demo via HubSpot form.
- Features claimed: live board replacing T-cards (channels, supervisors, units, assignments, real-time multi-iPad), crew accountability at division level (entry time, air status, PAR, location, rotation needs), span-of-control delegation to division supervisors, Status/Assignments/Time/Resources "four signals", benchmarks, PAR checks, time on scene, mutual-aid units, equipment/channel tracking, "scored against NIOSH 5", anomaly flags/best-practice prompts, predictive intelligence from FLUID-IQ hardware telemetry (flow/pressure/GPS) when HEN hardware present.
- Gaps/our edge: no pre-populated crews from a staffing system (we have seat-level riding assignments), no voice (Chief™), no staffing/overtime/fill-in context, hardware-flywheel pitch irrelevant without HEN nozzles, no public pricing/self-serve.
- User considering building a Tactical Worksheet / ICS command board in BC Staffing 360 — proposed 4-phase plan (core board → benchmarks/PAR/mayday → live sync/delegation → Chief voice + AAR export).

## Tactical Worksheet / ICS Command Board — Phase 1 DONE 2026-10-13 (testing_agent iteration_53: 14/14 backend + full UI flow passed; tap-out/reopen/recent list self-tested)
- Placement (Option A): new top-level red **Command** nav (desktop `nav-link-command`, mobile `mobile-nav-command`) → `/command/tactical` (`pages/command/TacticalWorksheetPage.js`). Any officer role (admin/BC/captain/lieutenant).
- Backend `routes/tactical_routes.py` (`/api/tactical/...`): settings (dept PAR interval 10–120 step 10, default 30; default template; BC/admin edit), available-units (today's rigs from apparatus_assignments w/ seat crews; fallback = station on-duty roster on primary rig, `crew_source: seats|roster`), incidents CRUD (number YYYY-NNNN, templates standard/minimal, start_timer option, timer start/restart, tap-out closes + releases units, reopen), groups add/patch(supervisor,channel)/delete(units→Staging), manual units (mutual aid → Staging), assign (group | null=available | 'released'), notes; every action appends a timestamped timeline entry. Collections: `tactical_incidents`, `tactical_settings`.
- Frontend components `components/tactical/*`: StartIncidentCard, IncidentHeader (elapsed timer, PAR countdown + chime + "PAR due" ack → note, strategy offensive/transitional/defensive, alarm 1–5, inline edit address/IC/tac channel, Tap Out confirm, Reopen), AvailablePanel (+Add unit dialog, Released list), GroupColumn (drop target, supervisor, remove when empty), UnitCard (drag via usePersonDrag + tap DropdownMenu move/release/unassign, time-in-assignment, amber ring ≥20 min), TimelinePanel (+notes), BoardSettingsDialog. Polls every 10 s for multi-device sync (Phase 3 → WebSocket).
- Phase 2 (next): benchmarks checklist (360, water on fire, primary/secondary all-clear, under control, utilities, loss stopped), PAR runner per unit w/ history, mayday mode, air/rotation timers per crew, crew edit on units. Phase 3: live WebSocket sync, division-supervisor delegation, command transfer. Phase 4: Chief™ voice intents (assign/PAR/benchmarks/start board), AAR PDF export, Incident History under Reports.

## Tactical Worksheet — Phase 2 DONE 2026-10-13 (testing_agent iteration_54: 22/22 backend + full UI, no issues)
- Address: `AddressInput` (autocomplete via `/api/tactical/geocode` → Photon/OSM, keyless, needs User-Agent header; `/reverse-geocode`; "Current location" button; editable lat/lon; Apple Maps link). Incident stores latitude/longitude. Used on Start card and header edit.
- Benchmarks (`/benchmarks/{key}/toggle`): 360, water, primary, secondary, control, utilities, loss — tap to stamp (time+who), tap to clear; `BenchmarksBar`.
- PAR runner (`/par/start`, `/par/{run}/unit/{uid}`, `/par/{run}/complete`): tiles per on-scene unit ✓/✗, complete flags pending as MISSING → `units[].par_missed` (red ring + header alert), history; PAR countdown restarts from last PAR; chime when due.
- Mayday (`/mayday`, `/mayday/clear`): dialog pick unit/member/notes → `incident.mayday` (crew, last_group, assigned_at, RIT group `activated_at`, rit_units) → red pulsing `MaydayBanner`, auto-opens PAR, Clear with resolution → `mayday_history`.
- Chief™ tactical intents: tactical_start/assign/release/par/benchmark/strategy/mayday/tapout/note (validate_tactical; active board injected into prompt via tactical_block). Frontend `executeTactical` in chiefUtils → dispatches `tactical-updated` (board reloads instantly) and navigates to the board (`?open=par` for PAR/mayday).
- Navbar overlap fix (user report): logo `shrink-0`, logo text hidden at lg (1024–1279), nav `overflow-x-auto`, tighter px at lg, user name hidden at lg. Verified 1024/1180/1366.
- Phase 3 next: live WebSocket sync + division-supervisor delegation + command transfer; Phase 4: AAR PDF export + Incident History under Reports; crew edit on unit; air/rotation timers.
- 2026-10-13 follow-ups: benchmarks now 8 (added `supply` "Water Supply Established" after 360); benchmark gating (`BENCH_REQUIRES`/`benchmark_blocker` server + `benchmarkBlocker` client): needs a company *assigned* (not staging) to the matching group — supply→Water Supply, water/control→Fire Attack, primary/secondary→Search, utilities→Utilit*, loss→Salvage/Overhaul; 360 → any assigned company; if the board has no matching group, any assigned company qualifies. Locked chips show the reason. Strategy changes log "STRATEGY CHANGE — OFFENSIVE → DEFENSIVE" + `strategy_history[]` + `strategy_changed_at` shown as "since HH:MM · N changes". Closed incidents live in Mongo `tactical_incidents` (status closed, ended_at) and appear under Recent on the Command landing page.

## Tactical Worksheet — Phase 3 DONE 2026-10-13 (self-tested: two-tab live sync, command badge, priorities, focus view, Incident History + AAR)
- Unit in Command: unit menu "Assume Command" → `POST /command {unit_id}` → `incident.command_unit` (name, crew, since) shown as amber badge under the address; star on the card; available units move to Staging; "Release Command"; timeline "COMMAND — Engine 15 assumed command".
- RECEO-VS priorities strip (Rescue · Exposure · Confine · Extinguish · Overhaul · Ventilate · Salvage) in header; tap sets `priority_focus` (`POST /priority`), logged "TACTICAL PRIORITY — RESCUE".
- Live multi-iPad sync: `save()`/create broadcast `{type:'tactical_update', incident_id}` via websocket_manager (tenant-scoped); `useIncident` reloads on message (poll fallback 30 s). Division supervisor view: ⤢ on a group → `?focus=<groupId>` shows only that group + Available + timeline with banner; moves sync live to IC.
- Reports → "Incident History (Tactical Worksheet)" (`TacticalIncidentReport.js`, type `tactical`, Chief alias "incident history/after action/AAR"): list by date range → After-Action Report (header stats, strategy history, benchmarks, units & crews table, PAR history, mayday, full timeline) + Print/Save PDF (`#aar-print` print CSS in index.css). Landing page link "All closed incidents & after-action reports".

## 2026-10-13 — Chief fireground mode + header fit
- On `/command/tactical?id=…` ChiefDialog sends `incident_id`; backend sets `ctx.tactical_only` → prompt FIREGROUND MODE (only tactical_* orders for THAT incident; staffing orders → clarification "Leave the tactical worksheet to give staffing orders"; tactical_start blocked when already on a board; closed board → questions only). New `tactical_command` order ("Engine 11 assume command"). Dialog shows "Fireground mode" description.
- Header (user: Reports tab cut off): removed overflow clipping; nav `text-xs px-1.5` at lg–xl, "Worksheet" label <xl, logo text hidden lg–xl, user name only ≥2xl, header container full-width max 1800. Verified 1024/1080/1180/1280/1366/1440 — all items visible, no overlap. Command stays top-level.

## 2026-10-13 — Tactical fixes: drag/drop root cause, PAR on strategy change, PAR bulk, division tasks
- DRAG BUG root cause: `UnitCard` wrapped the whole tile in Radix `DropdownMenuTrigger asChild`; Radix opens on *pointerdown* (mouse AND touch) and takes the pointer → native HTML5 dragstart / press-and-hold never happened. Fix: menu is controlled (`open` state) and opened on **click** only; trigger is an inert 1px span inside the card. Mouse drag = native dnd; touch = press-and-hold (usePersonDrag) with post-drag click swallowed. NOTE: headless Playwright here does not emit HTML5 dragstart, so mouse drag could not be machine-verified — needs user confirmation on device (same hook already user-confirmed on Day of Staffing).
- Strategy change → PAR runner pops up (header buttons + Chief tactical_strategy navigates with `?open=par`).
- PAR runner: "Select all — accounted" / "Deselect all" (`POST /par/{run}/mark-all {status}`).
- Division tasks: unit in a group → menu "Assign task in <group>" → TaskDialog (quick picks: Fire Attack, Search, Ventilation, Water Supply, Exposure, Overhaul, Salvage, Utilities, RIT, Rehab, Medical, Backup Line, or free text) → `POST /units/{uid}/task` → `unit.task` shown in amber on the card, logged; cleared on release. Benchmark gating also satisfied by a tasked company (server + client).

## 2026-10-13 — Tactical: Command status, Division officer picker, PAR rule, drag verified (testing_agent iteration_55: 13/13 backend + all UI flows passed)
- Command unit: `POST /command` → unit `status:'command'`, `group_id:null` (NOT staging). Card rendered in IncidentHeader `command-card` slot beside the "X IN COMMAND" badge (draggable). Menu = Release from Command (→ available) / Release from Incident / Back to Available only. Dragging/moving the command unit into a group releases command (timeline "— released command"). Prev command unit → available when replaced/cleared. `ON_SCENE` = staging|assigned|command (PAR tile group "Command", Mayday, summaries, tap-out release). Chief `tactical_command` uses same endpoint.
- Division officer: free-text supervisor replaced by unit picker (`GroupColumn.OfficerPicker`, `sup-btn-{gid}` → `officer-pick-{gid}-{uid}` / `officer-clear-{gid}`). `PATCH /groups/{gid}` `{supervisor_unit_id}` | `{clear_supervisor:true}`. Eligible = units in the group + chief units (`is_chief_unit`: name word chief/battalion/deputy/command/bc/BC# or crew rank contains "chief"; mirrored in `tacticalUtils.isChiefUnit`). Chief from elsewhere is moved into the group (leaves available/staging/command). Group stores `supervisor_unit_id`, `supervisor` (label), `supervisor_since`. Officer badge on card (`unit-officer-{uid}`), card menu "Make X officer"/"Step down". Leaving the group / assuming command clears officer.
- Strategy → PAR only on a real change (prev strategy non-null); first selection does not prompt.
- Drag/drop: native drag now calls `dataTransfer.setData` (Safari/Firefox need it); touch path sets `tile.draggable=false` during the touch so iPadOS native long-press drag can't race the custom press-and-hold (180 ms); `boardRef` now wraps the whole Board so the command card is touch-draggable. Mouse + simulated-touch drags verified. Earlier "drag failed" automation results were Playwright `drag_to` scrolling the target off-screen — use raw mouse events.
- Pending user validation on real iPad: press-and-hold drag feel, command card, officer picker.

## 2026-10-13 — Chief hands-free loop, Tap Out vs Terminate, Lock worksheet, swipe-delete, "BC Staffing 360 Command" (testing_agent iteration_56: 15/15 backend + all UI passed)
- Chief™ dialog (`ChiefDialog.js`): after a clarification/“didn't catch it” Chief auto-listens ~10 s (`followup` phase, `chief-followup-listening`) — speak the order again, “confirm/yes” (accepts a “Do you want X?” suggestion via `proposalFromClarification` → re-parse “Yes. X.”), “no/try again” reopens mic, “close out / that's all” dismisses. After an order is recorded Chief says “Order recorded — next order, or say close out.” and listens again; anything else = next order. “close out” said at any point closes (client `classifyFollowUp` + prompt rule so it never maps to terminate). Tactical orders now render a red **Fireground** summary card (no staffing fields). Parser dedupes identical orders (“tap out, fire is out” → one tap-out).
- Tap Out (`POST /tap-out`) = fire/emergency stopped: stamps `tapped_out_at`, clock keeps running, units stay, board active, idempotent; header badge `tapped-out-badge`, button disabled after. **Terminate Command** (`POST /terminate`, `terminate-btn` + confirm) = old tap-out: stops clock, status closed, releases units. Chief: `tactical_tapout` / new `tactical_terminate`. Closed badge reads “COMMAND TERMINATED”.
- Lock (`POST /lock {password}` only when closed, ≥4 chars, bcrypt via auth.hash_password; `POST /unlock {password}` or `{force:true}` admin-only). `save()` raises 423 on any mutation while locked; reopen blocked. `public()` strips `lock.hash` from every response. UI `LockDialog.js` (`lock-btn`/`unlock-btn`, `lock-password`, `lock-password-confirm`, `lock-force-unlock-btn` for admin), badges `incident-locked-badge`.
- `DELETE /tactical/incidents/{id}` active-only. Landing page rows (`IncidentRow.js`): swipe left (touch) or hover (mouse) reveals Delete → confirm dialog. Heading now “BC STAFFING 360 COMMAND” (eyebrow “Tactical Worksheet”).
- Pending user validation on iPad: real-mic hands-free loop (speech timing, 10 s window), swipe feel.
- 2026-10-13: AAR header now shows a **Radio** line (Tactical channel + any group channels) under the type/date/shift line (`aar-channels`); stat tiles split into Tapped out / Command terminated. Incident numbering now = highest existing number + 1 (deletions no longer cause duplicate numbers).
- 2026-10-13: Chief "tap out" → proposal summary includes elapsed minutes + open benchmarks (backend `validate_tactical`); after execution Chief ALWAYS speaks "Tapped out at X minutes Y seconds elapsed. Benchmarks still open: … / All tactical benchmarks are complete." (`tapOutAnnouncement` in chiefUtils, `announce` result field, shown on the card `chief-order-announce`), then listens for the next order.

## 2026-10-13 — Brush / Grass Fire board (self-tested backend + UI + AAR)
- Incident type Brush/Grass/Wildland → template `brush` auto-selected (Staging, Left Flank, Right Flank, Head, Structure Protection, Water Supply / Tenders, Lookout, Rehab, Medical) and `incident.brush = {checklist, weather_log, briefing}`. Benchmarks become wildland set (`BRUSH_BENCHMARKS`: recon, life, anchor, flanks, mopup, customer — gated only by "a company is assigned"); structure keys 404 on brush boards. Chief benchmark parsing + tap-out open-benchmark readout are type-aware.
- `BrushPanel.js` under the benchmarks: IC watch-out strip, 12-item wildland checklist (`POST /brush/checklist/{key}/toggle`, timeline-stamped; red-flag pause item highlighted), weather log (`POST /brush/weather` temp/RH/wind/change, timeline "WEATHER — …"), briefing notes (`PATCH /brush/briefing {field,text}` on blur; situation/mission/communication/service/risk/questions), collapsible fire-danger reference table (NWCG-style thresholds). AAR shows a "Wildland checklist, weather & briefing" section. Content adapted (not copied) from the IDLH-style worksheet the user shared.
- 2026-10-13: **IRPG** button on the brush board (watch-out strip, `irpg-btn`) opens `IrpgPhone.js` — iPhone-style frame rendering NWCG PMS 461 (140 pages) via `react-pdf@9.2.1` (pdfjs-dist 4.8.69; worker copied to `public/pdf.worker.min.mjs`). Backend `GET /api/tactical/irpg` downloads once from the NWCG S3 URL and caches at `backend/cache/irpg_pms461.pdf` (gitignored; re-fetched automatically if missing). Prev/next, swipe, go-to-page, zoom. No upload needed — public-domain gov document. Note: `yarn add` invalidated the webpack cache → needed `rm -rf node_modules/.cache` + frontend restart.
- 2026-10-13: Brush board — **Pull current weather** (`POST /brush/weather/auto`, WeatherAPI current.json at incident lat/lon → tenant weather city fallback; rows tagged AUTO with condition). **IRPG button moved** to the right end of the Strategy/Alarm row in the header (`rowExtra` slot on IncidentHeader; dialog state lives in the page). IRPG phone: quick-jump chips (LCES p21, 10 & 18 p140, Fire Behavior p49, Medical/IWI p136, Briefing p139, Risk Mgmt p17 — PDF page = printed page + 16) and full-text **search** (pdf.js getTextContent index built once per session; hit list with snippets → tap to jump).
- 2026-10-13: **Weather reminder** (`WeatherReminder.js`, brush boards only): 30 min after the last weather observation (or board start) an AlertDialog chimes — Snooze 10 min / Log manually (scrolls+focuses the temp field) / Pull current weather. **IRPG by voice**: Chief intent `tactical_irpg {target}` (section name, page number or search words). Read-only lookups auto-execute without "confirm"; Chief dialog closes, `executeTactical` dispatches `tactical-irpg` window event → page opens `IrpgPhone` with `target` → `resolveJump()` maps LCES/10&18/fire behavior/medical/briefing/risk/page N, otherwise runs the text search and lands on the first hit. IrpgPhone now mounted on every board (button still brush-only).
- 2026-10-13: IRPG logo = orange recolor of the user's IRPG app icon (crossed Pulaski/shovel in a ticked ring), transparent PNG at frontend/public/irpg-icon.png; used on the header IRPG button and in the phone title.
- 2026-10-13: iPhone layout fix for the board header — action cluster wraps (`w-full flex-wrap` on <640px), address wraps instead of truncating, buttons h-11/px-3 on phones, "Terminate" short label on phones, `overflow-x-hidden` on the page. Verified at 390px: no horizontal scroll, all header buttons inside viewport.
- **USER REMINDER (parked, user will come back):** Vehicle And Hazmat Boards — give MVC/Extrication and Hazmat their own group layouts and benchmarks the same way as Brush/Grass.

## 2026-10-13 — ICS Forms (FIRESCOPE) fillable in-app (self-tested: API + browser + AAR)
- `backend/routes/ics_forms_routes.py` (prefix `/api/tactical`): catalog of 32 FIRESCOPE ICS forms (`ICS_FORMS` code→title/file), `GET /ics-forms`, `GET /ics-forms/{code}/pdf` (downloaded once to `backend/cache/ics/`, needs a User-Agent), per-incident values `GET/PUT /incidents/{id}/ics-forms/{code}` (collection `tactical_ics_forms`, tenant-scoped; 423 when worksheet locked), `GET /incidents/{id}/ics-forms` (saved list), `GET …/{code}/filled.pdf` (pypdf fills AcroForm fields, NeedAppearances). Prefill: Incident Name / Date / Prepared-by from the board.
- Frontend `IcsFormsDialog.js`: **ICS** button beside IRPG (all boards; IRPG stays brush-only). Picker (search, saved badges) → viewer renders every page with react-pdf `renderForms` (live AcroForm widgets); delegated `onInput/onChange` captures values by widget `name` → debounced auto-save; saved values injected into `pdf.annotationStorage` on document load (+ DOM hydrate fallback); Print/PDF opens the server-filled PDF. AAR shows an "ICS Forms" section listing saved forms (click → filled PDF).
- Gotcha: guard the PDF fetch effect with a ref — re-fetching recreated the pdf.js document mid-render ("sendWithPromise of null").
- Backlog: Chief voice "open ICS 214" (user agreed to later). Vehicle & Hazmat boards: BOTH DONE (Hazmat 2026-10-15, MVC/Extrication 2026-10-17).
- 2026-10-13: ICS forms **second window**: route `/command/ics?incident=<id>&form=<code>` (`pages/command/IcsFormsPage.js`, full-height viewer) opened via "Open in new window" in the dialog header or "New window" in the viewer (`openWindow()` in IcsFormsDialog.js; named window per incident). Shared `IcsFormsPanel`. **Field alignment fix** (iPad Safari): pages are measured once before first render (no ResizeObserver rescale) and `index.css` overrides Tailwind/iOS input resets for `.ics-pdf .annotationLayer` widgets (appearance none, padding 0 2px, line-height normal, 100% box, orange focus ring). Chromium verified; Safari fix pending user confirmation.
- 2026-10-14: **Personnel → ICS Forms / My ICS Forms** (`pages/personnel/PersonalIcsFormsPage.js`, routes `/personnel/ics-forms` + `/personnel/my-ics-forms`, nav links desktop+mobile, any role). Personal forms not tied to an incident: backend `GET /tactical/ics-forms-catalog`, `GET /ics-forms-catalog/{code}/pdf`, `POST/GET/PUT/DELETE /tactical/personal-ics-forms[/{id}]`, `…/filled.pdf` (collection `personal_ics_forms`, user-scoped, `get_current_user`). "My ICS Forms" also lists incident forms the user saved (opens the incident window). `FormViewer` is now generic (`urls` {pdf, values, filled}); "FIRESCOPE" removed from titles. **Print fix**: tab is opened synchronously (iOS popup rule), then Safari → `location.href = blob`; others → iframe embed of the blob (Chromium refuses top-level blob navigation from the opener).
- 2026-10-14: **My ICS Forms swipe-to-delete** — `components/personnel/MyFormRow.js` (same gesture as `IncidentRow`: swipe left on touch / hover on mouse reveals red Delete → AlertDialog confirm → `DELETE /tactical/personal-ics-forms/{id}` + toast). Trash icon removed; "Filled on incidents" rows stay read-only links. Browser-verified (hover → translateX(-104px), dialog, row removed). User confirmation pending (iPad/iPhone swipe).
- 2026-10-14: User reported swipe-left not working on device. Emulated touch (CDP) swipe worked, so cause is iOS Safari claiming the horizontal pan as scroll. Fix: `touch-action: pan-y` + `select-none` + `-webkit-touch-callout: none` on the sliding row, touch handlers moved to the whole row (`MyFormRow`, `IncidentRow`). Still awaiting user device confirmation; fallback if it persists = visible trash icon.
- 2026-10-14 (2nd report, iPad still failing): rewrote gesture into `hooks/useSwipeReveal.js` used by `MyFormRow` + `IncidentRow`. Root-cause candidates fixed: (a) axis lock fired on the very first noisy touchmove (|dy|>|dx| on a 2–3px move cancelled the drag) → now waits for 6px and needs dy > 1.3·dx to treat as scroll; (b) Pointer Events (touch/pen, with setPointerCapture) are primary, Touch Events fallback; (c) row has `cursor-pointer` + onClick on the sliding div (iOS needs a clickable target; pointer capture retargets click). Emulated noisy diagonal swipe, tap-to-close, tap-to-open, Share tap, delete all pass. Real-iPad confirmation still pending.
- 2026-10-14: User clarified the missing swipe was on **My ICS Forms → Filled on incidents** (those rows were plain links). Now `MyFormRow` (testPrefix `my-incident-form`, id `${incident_id}-${code}`): tap opens the board form in a new tab, swipe/hover → Delete → confirm → `DELETE /tactical/incidents/{id}/ics-forms/{code}` (officers; 423 if locked) which removes the form from the board's ICS dialog and AAR as well. Emulated-touch verified.
- 2026-10-14: **Locked worksheet seals ICS forms** (user: "the whole worksheet is locked"). Backend: `GET /incidents/{id}/ics-forms/{code}` (editor load) now 423 when locked, alongside PUT/DELETE; list + `filled.pdf` stay open so the AAR still shows filled forms. Frontend: board ICS button greys out with a lock icon and toasts; `tactical-ics` Chief event ignored with toast; `IcsFormsPanel` renders `LockedNotice` (`ics-locked-notice`) for dialog and `/command/ics` window; "Open in new window" disabled; My ICS Forms → Filled on incidents rows for locked boards show a lock, can't open or swipe-delete (`incident.locked` added to `personal-ics-forms` payload). Chief: `tactical_ics` on a locked board → clarification "This worksheet is locked…" (`locked` added to tproj; on_board no longer excludes closed boards). Verified via curl (423s, AAR 200s) + browser.
- 2026-10-14: **Board Linked Forms / Lock Shared Forms / Undo Delete** (testing agent iteration_58: 6/6 backend + all UI flows pass).
  - Board linked: `GET /incidents/{id}/shared-ics-forms` (officers) + `GET /shared-ics-forms?incident_id=`; `IcsFormsPanel` shows "Shared for this incident" (`ics-board-shared`, `ics-board-shared-<id>`) and opens `components/personnel/SharedFormViewer.js` inline (live merge); AAR `IcsFormsList` lists shared forms (`aar-ics-shared-<id>`, "shared by X", filled PDF). Locked worksheet → LockedNotice covers them; shared PUT also 423 when `board_locked`.
  - Lock: `POST /shared-ics-forms/{id}/lock {locked}` (sharer or officer, `can_lock`; no password per default), stored `locked` + `lock{by,at}`; PUT → 423 while locked; `FormViewer` props `onToggleLock`/`lockedReason`, `isLocked = locked || meta.locked || meta.board_locked`, Lock/Unlock button (`ics-lock-toggle`), status "Locked by X at time"; list rows show amber lock (`shared-form-locked-<id>`).
  - Undo: `utils/undoDelete.js` `deleteWithUndo({api,path,label,onUndo,onDone})` — optimistic hide, sonner toast with Undo (10 s), DELETE after timeout, `pagehide` flushes pending deletes via keepalive fetch. Used by My Forms, Filled on incidents, Shared forms, and Command-page active incidents. Note: a page reload within the 10 s window cancels the delete (row returns) — acceptable.
  - Where incident forms save (user Q): `tactical_ics_forms`, one record per incident+code, shared by dialog & pop-out window; shown in picker badge, AAR, and My ICS Forms → Filled on incidents.
- 2026-10-14: **Chief opens ICS forms** — new order `tactical_ics` (`voice_command_routes.py`: prompt lists all 32 codes/titles; `validate_tactical` normalises "ICS 214"/"two fourteen"/title → code). On a board (incident_id sent) → `chiefUtils` dispatches `tactical-ics` event → `TacticalWorksheetPage` opens `IcsFormsDialog` with `initialForm` (IcsFormsPanel reacts to initialForm changes). Off the board → POST personal form + navigate to `/personnel/my-ics-forms?doc=…`. No confirmation (lookup, like IRPG); lookup branch in `ChiefDialog.confirm` now honours `navigate_to`.
- 2026-10-14: **Shared ICS Forms** (Personnel tab, `/personnel/shared-ics-forms`, `pages/personnel/SharedIcsFormsPage.js`). Backend collection `shared_ics_forms` (tenant-scoped, any member): `GET /tactical/shared-ics-forms[/incidents]`, `POST` (code + incident_id|incident_label, or `from_personal_id` → values move over and the personal copy is deleted), `GET/PUT/DELETE /{id}`, `/{id}/filled.pdf`. PUT merges per-field (`patch:true`, '' unsets) so simultaneous editors don't clobber each other; `FormViewer` got `patch` (send dirty keys only), `poll` (5s refetch + merge, skips focused field) and `onShare` props + "Last edited by X at time". Delete = creator or officer (`can_delete`, 403 otherwise), swipe/hover row via generalised `MyFormRow` (`testPrefix`, `subtitle`, `action`). `ShareFormDialog` picks a tactical incident (select) or free-text label; Share button on My ICS Forms rows and in the personal viewer. Shared forms are NOT linked into the board's ICS dialog/AAR (user didn't choose). Testing agent iteration_57: 10/10 backend + all UI flows pass. Not user-confirmed.


- 2026-10-14: **Locked worksheets outlined in red** on the Command landing page (`IncidentRow`): red border + ring and a red LOCKED badge (`incident-row-locked-<id>`, `data-locked`). Screenshot-verified.
- 2026-10-14: Weather Check reminder dialog (`WeatherReminder.js`) footer overflowed on iPad (blue "Pull current weather" spilled outside). Fixed: `sm:max-w-xl` content, footer `flex-col-reverse` on phones (primary first) / single wrapping row on sm+, no nested flex div. Verified at 1024 and 390 px.
- 2026-10-14: Weather Check dialog: "Log manually" replaced by **"Cancel future weather checks"** → `POST /incidents/{id}/brush/weather/reminders {enabled:false}` sets `brush.weather_reminders_off` (timeline note; applies to all devices; survives reload). Re-enable via link in Weather Log header (`wx-reminders-toggle`). Dialog widened to `sm:max-w-2xl` so all 3 buttons share one row on iPad. Browser-verified.
- 2026-10-14: **Chief reminders + Chief shares forms** (testing agent iteration_59: 15/15 backend + all UI flows pass).
  - `POST /incidents/{id}/reminders {kind: weather|par|all, enabled}` (replaces brush/weather/reminders) → `brush.weather_reminders_off` / `par_reminders_off` + timeline note. Header shows "PAR prompts off" (`par-countdown-off`), no PAR-due chime/pulse while off; Board Settings has `inc-par-prompts-toggle`; Weather Log header keeps `wx-reminders-toggle`.
  - Chief order `tactical_reminders` ("cancel weather checks", "weather checks back on", "cancel PAR / timer checks", "PAR checks back on", "cancel all checks"); weather kind rejected on non-brush boards. `classifyFollowUp` now only treats a *bare* no/cancel as retry so "cancel weather checks" is a command.
  - Chief order `ics_share`: parse takes `form_id` (ChiefDialog sends `doc` param on /personnel/my-ics-forms); ctx gets `personal_form` + `incident_choices` (last 25 boards) so the LLM can match "Foxfire Drive" → incident_id, else `incident_label` as spoken; executes POST shared-ics-forms {from_personal_id,…} and navigates to the shared doc. Order card badge "ICS Form". Clarification when no form open.
  - Test/automation hook: `window.dispatchEvent(new CustomEvent('chief-command', {detail:'…'}))` opens Chief with that transcript (ChiefLauncher).
- 2026-10-14: **ICS 201 map / sketch attachments** (testing agent iteration_60: 21/21 backend + all UI pass). Photo (jpg/png/webp/heic) or PDF, 10 MB each, max 6 per form, stored in Emergent Object Storage (reuses `platform_routes.put_object/get_object`; path `bc-staffing/ics201/{tenant}/{scope}-{ref}/{id}.{ext}`), metadata in `attachments[]` on the form record (tactical_ics_forms / personal_ics_forms / shared_ics_forms). Endpoints `GET/POST /tactical/ics-attachments/{scope}/{ref}`, `GET/DELETE …/{att_id}` (scope incident|personal|shared; incident = officers, 423 when board/shared form locked; 201 only). `append_attachments()` adds photos as pages + merges PDFs into every filled.pdf (print + AAR). Sharing a personal 201 carries attachments. UI `components/tactical/IcsAttachments.js` rendered by FormViewer only for code 201 (upload, camera button on phones, thumbnails, open, delete w/ confirm; hidden controls when locked).
- 2026-10-15: **Sketch Pad + Form Activity Trail** (testing agent iteration_61: 7/7 backend + all UI pass, no page errors).
  - `components/tactical/SketchPad.js`: 1600×1100 canvas, pointer events (finger / Apple Pencil w/ pressure + palm guard / mouse), colors, 3 sizes, eraser (destination-out, flattened to white on save), undo, clear; "Draw sketch" in `IcsAttachments` saves PNG `Sketch HHMM.png` via attachments API; image cards have an edit (pen) button → reopens with the image as background and replaces the old attachment. Gotcha fixed: Dialog content mounts after `open`, so the 2D context is created in a ref callback (not the open effect).
  - Shared forms keep `activity[]` (`log_activity` in ics_forms_routes): kinds shared/edit/lock/unlock/attach/detach; same-user edits within 90 s coalesce (fields merged, latest `to`); cap 300. Logged on PUT (field diffs), lock/unlock, attachment add/remove, create. `SharedFormViewer` "Activity (N)" → `FormActivityDialog` (newest first, strike-through old → new). Personal/incident forms have no trail.
- 2026-10-15: User: sketches must appear **inside box 4 "Map/Sketch"** of ICS 201 (not as an appended page). `stamp_map_sketch()` merges the first photo/sketch attachment onto page 1 within `MAP_BOX=(38,259,573,670)` pts (fit, centred); remaining images/PDFs still append as pages. Viewer shows the same image as an overlay (`ics-map-overlay`) on page 1; first image card gets "Box 4 map" badge. Added `pillow-heif` so iPad camera-roll HEIC photos decode. Verified: filled.pdf page 1 has image XObject, rendered check shows sketch in box 4; viewer overlay OK.
- 2026-10-15: **Pick Box 4 image + Sketch stamps**. `map_attachment_id` on form docs; `POST /ics-attachments/{scope}/{ref}/{att_id}/map` picks it (images only; shared → activity entry); list now returns `{items, map_id}` (map_id falls back to first image). All three filled.pdf paths use `build_filled(..., map_id)` (incident path previously skipped the box-4 stamp — fixed). UI: "Use in box 4" star button on non-selected image cards, "Box 4 map" badge, overlay follows selection; replacing a sketch keeps the map pick. `sketchStamps.js`: Engine/Truck/Hydrant/Hazard/Exposure/Wind/Command stamps (tap to place, wind = drag for direction, size follows pen width, undo-able). "Draw on this photo" (pen icon on image cards) already allows drawing over any photo. Browser + PDF-render verified.
- 2026-10-15: **Sketch stamps v2 — sides, exposures, fire, editable unit labels**. `sketchStamps.js`: stamps grouped (`STAMP_GROUPS`) into Units (Engine, Truck, Command) · Sides (A–D dark squares) · Exposures (A Exp–D Exp dashed orange boxes; generic "Exposure" removed per user) · Hazards (Fire flame, Hazard, Hydrant, Wind). Engine/Truck/Command are `editable`: "Unit #" field (`sketch-stamp-label`, ≤10 chars, uppercased) sets the label for the next placed stamp and live-edits the stamp just placed; tapping a placed unit stamp (no stamp tool active, `hitLabelStamp` on recorded half-extents) reopens its label with a Done button. Unit boxes widen to fit text (e.g. "BC1 IC", "E10 ATTACK"). Hint row always reserved so the canvas doesn't jump when a stamp is picked. Browser-verified (place, live edit, tap-to-edit E10→E14, stroke after editing, save to form); test forms deleted.
- 2026-10-15: **Sketch stamps v3 — move, more units, back button**. Any placed stamp can be dragged to a new spot (press on it with no stamp tool active; `hitStamp` uses per-stamp half-extents recorded in `drawStamp`; <6px = tap, which opens the label editor for unit stamps). New editable unit stamps: Rescue (blue, "R"), Medic (teal, "M"), Brush (olive, "BR") via `UNIT_COLORS`/`DEFAULT_LABEL`. "Back to form" button (`sketch-back`) in the pad header; with unsaved strokes it asks Stay / "Discard & go back" (`sketch-leave-dialog`). Browser-verified; test form deleted.
- 2026-10-15: **Sketch stamps v4 — select/remove, text stamp, label reset**. Tapping any placed stamp selects it (dashed sky outline via `drawSelection`, screen-only — `redraw(true)` before export) and shows "<Kind> selected · [label field if editable] · Remove · Done" (`sketch-selected`, `sketch-stamp-remove`); Remove deletes just that stamp. New **Text** stamp group (`text`, editable, max 40, keeps case, drawn in the current pen colour with a white halo) for street names/notes. Label rules: switching stamp tools clears the field; typing after a placement live-edits that stamp; the next tap starts a new blank stamp (so type-then-tap and tap-then-type both work without duplicates). Browser-verified; test forms deleted.
- 2026-10-15: **Sketch stamps v5 — resize + move model**. Selected stamp row has − / + (`sketch-stamp-smaller/bigger`, ×1.2 steps, s clamped 24–260); two-finger pinch on the canvas while a stamp is selected resizes it (`pinch` ref, pointer Map). Move model per user: the stamp just placed stays draggable even with the stamp tool active (`hit === editing` → drag); pressing an *older* stamp with a tool active starts a 380 ms long-press — if held it "pops" (drawn ×1.15 + outline, haptic) and becomes movable/selected; a quick tap or early move still places a new stamp. With no tool active any stamp drags immediately. Canvas has `WebkitTouchCallout:none` + contextmenu suppressed for iPad long-press. Browser-verified (mouse + CDP touch pinch); test form deleted.
- 2026-10-15: **Building stamp**. New "Structure" group (first row) with `building`: square footprint (light slate fill, dark 6px outline, side = 2.8×s so it follows pen width and pinch/− +), optional centered name (editable, max 20, keeps case — `LABEL_CAPTION`/`LABEL_HINT` maps drive the field caption/placeholder). `st.ring = 22` → `hitStamp` only grabs the building by its edge, so strokes/stamps can be drawn inside it. Browser-verified; test form deleted.
- 2026-10-15: **Sketch pad fits the screen** (user: top of the pad was hidden on iPad). DialogContent now top-anchored (`top-2 translate-y-0`, slide-from-top animation) with `max-h-[calc(100dvh-1rem)] overflow-y-auto`; canvas is sized by height — `min(100dvh − 400px, min(96vw,1024px)×0.66)`, min 220px — and keeps its 1600×1100 intrinsic ratio (width auto, centered), so toolbar + canvas fit without the header being clipped. Verified at iPad landscape 1180×820 (pad 8→812) and portrait 820×1180. "Back to ICS form" button (`sketch-back`) sits top-left of the header; unsaved → Stay / Discard.
- 2026-10-15: **Rotate + stretch stamps**. All stamps now draw in a local frame (`translate(x,y); rotate(st.rot)`), so any stamp carries `rot` (radians). Two-finger gesture on a selected stamp = pinch to scale **and** twist to rotate (`pinch` ref stores `a0/r0`); ↺ ↻ buttons rotate ±15° (`sketch-stamp-rotate-left/right`). Hit testing / selection outline are rotation-aware via `toLocal`/`toWorld`. Building is now a rectangle (`bw`/`bh` half extents, set at placement = 1.4×s): when selected it shows 4 corner handles (`HANDLE` 26px, `hitCorner`) — dragging a corner stretches it with the opposite corner anchored (works while rotated); − / + and pinch scale `bw/bh` too. Browser-verified (corner drag → rectangle, rotate buttons, CDP touch pinch+twist on a unit); test form deleted.
- 2026-10-15: **ICS dialog / pop-out fixes** (user report + iPad screenshot). Removed the "Open in new window" button from the board ICS dialog header (`ics-open-window` gone; the per-form "New window" button stays). Fixed "All forms" in the stand-alone `/command/ics` window: `IcsFormsPanel`'s `initialForm` effect re-ran whenever the forms list refetched (list effect depends on `form`) and re-opened the form — now applied once per value via an `applied` ref. Verified in browser: back → picker, open 214 → back → picker.
- 2026-10-15: **Board ICS dialog no longer clips its header** (user: after a sketch upload you couldn't scroll to the top buttons). `IcsFormsDialog` DialogContent is top-anchored (`top-2 translate-y-0`), `flex flex-col max-h-[calc(100dvh-1rem)] overflow-y-auto`; `FormViewer` (non-fullPage) is `flex min-h-0 flex-1 flex-col` and the PDF pane is `flex-1 min-h-[260px]` (was `max-h-[70vh]`), so header + attachments stay visible and the PDF scrolls inside the remaining space. Verified at 1180×820: dialog 8→812, back/print buttons at y=63, pdf pane scrolls (7496/425).
- 2026-10-15: **Snap rotation + square-up; delete Recent incidents**. SketchPad `snap(st)` runs at pinch end, corner-drag end and after ↺/↻: rotation within 6° of 0/90/180/270 snaps exactly; a building whose `bw`/`bh` differ <8% becomes square. Verified (4° twist → top edge level at y=430 both columns). Command landing: Recent (closed) incidents now swipe-left/hover → Delete with the same confirm + 10 s Undo (`onDelete={remove}` on the Recent list; `remove` filters both lists). **Locked** worksheets are not deletable — `IncidentRow.canDelete = onDelete && !locked`, and `DELETE /tactical/incidents/{id}` now returns 423 for locked, allows closed, and also removes the incident's `tactical_ics_forms`. Verified: closed → 200, locked → 423, hover-delete + dialog on recent row, no delete on locked row. (This supersedes the earlier "active incidents only can be deleted" rule.)
- 2026-10-15: **Print/PDF — REVERTED to the original new-tab flow at the user's request** (the hand-off dialog `PdfExportDialog.js` was removed; the user confirmed the Safari native PDF tab already gives Print / Messages / AirDrop / Save to Files). `openFilled` once again opens a blank tab → Safari: `location = blob URL` (native viewer); other browsers: iframe. DO NOT replace this flow again. Reopen editable sketches: Sketch uploads carry an optional `sketch` form field (JSON `{v, strokes}`, ≤400 KB) stored on the attachment; list exposes `editable`; `GET /ics-attachments/{scope}/{ref}/{id}/sketch` returns it. Cards drawn in-app show an **Edit** badge → `SketchPad initial={strokes}` reloads strokes/stamps (labels, size, rotation) movable; saving replaces the attachment and keeps it editable. Drawings over a photo background stay flattened (no JSON). Pad now resets tool/eraser on open. Verified: reopen → tap engine → "E10" restored → move → re-save still editable.
- 2026-10-15: **Timeline dates + Transfer of Command**. `TimelinePanel`: a sky "Thu, Oct 15, 2026" divider (`timeline-day-{id}`) wherever the calendar day changes (and above the newest entry once the incident spans midnight); lock/unlock (`type: lock`, amber) and command entries always show full date · time. IC card menu: "Release from Command" replaced by **Transfer of Command** (`command-transfer-{id}`) → `TransferDialog` lists on-scene/available units (`transfer-command-pick-{id}`; candidates passed from the board as `transferCandidates`) → `POST /command` with the new unit; backend timeline text is now "TRANSFER OF COMMAND — Ladder 10 to Medic 10; Medic 10 is now Incident Commander". Verified in browser (menu, dialog, hand-off, timeline entry; 3 day dividers on the 36 h incident); test incident deleted.
- 2026-10-15: **Fix: iPad crash opening ICS forms** ("Type error canShare@[native code]" in `PdfExportDialog`). `navigator.canShare({ files: [file] })` ran on every render, including with `file = null`; Safari throws a TypeError for a non-File entry. Now evaluated only when a File exists and wrapped in try/catch. Reproduced with a strict `canShare` shim in Playwright → form opens, export dialog shows Print / Save / Share / Open.













- 2026-10-15: Print/PDF restored to the pre-dialog behaviour (new tab with native PDF viewer). Verified new tab opens with blob URL; no runtime error.
- 2026-10-15: **ICS picker scroll on first open (iPad)**: removed the nested scroller (`max-h-[62vh] overflow-y-auto`) from `FormPicker`'s grid; the DialogContent (`max-h-[calc(100dvh-1rem)] overflow-y-auto`) is now the single scroll container, which avoids iOS nested-scroll flakiness after the open animation. Verified landscape 1180×820: dialog scrolls (843/802), last form reachable; portrait shows all 32 without scrolling.
- 2026-10-15: **HAZMAT tactical board (phase 1 of "Vehicle & Hazmat boards"; MVC/Extrication still pending)**. Sources: user's hazmat benchmark PDF (Eight-Step Process, Level I/II/III), all-hazards tactical worksheet PDF, hazmat response plan PDF (no DOE-program references used). Backend (`tactical_routes.py`): `TEMPLATES["hazmat"]` (Staging · Hazmat Group / Entry · Backup Team · Decon · Research & Monitoring · Site Access / Isolation · Medical / Rehab · Protective Actions (Evac / Shelter) · Fire Protection / Water Supply), `is_hazmat()` (type keywords hazmat/hazardous/chemical/spill/leak/release), `incident.hazmat` state {material, zones, ppe, tactics{checks, decon_plan}, comms{notifications}, entries, weather_log}; `HAZMAT_BENCHMARKS` (isolate, identify, assess, ppe, notify, control, decon, turnover — any working company unlocks); routes `PATCH /hazmat/field`, `POST /hazmat/zones/{hot|warm|cold}/toggle`, `PATCH /hazmat/ppe`, `POST /hazmat/tactics/{key}/toggle`, `POST /hazmat/notify/{key}/toggle`, `POST /hazmat/entry` (requires hot zone; air 5–120 min), `/entry/{id}/exit`, `/entry/{id}/vitals/{pre|post}`, `DELETE /entry/{id}`; weather routes (`/brush/weather*`, `/reminders`) now use `wx_state()` so hazmat boards get the weather log + 30-min reminders. Frontend: `HazmatPanel.js` (summary strip w/ severity + product + wind; blocks: Material ID & risk, Control zones & protective actions, Entry log & air clock, PPE selection, Tactics & decon, Comms & notifications w/ CHEMTREC/NRC/poison numbers, Weather/wind log, Eight-Step reference), `AirAlarm` (red banner + chime + toast at ≤5 min / exceeded), `StartIncidentCard` auto-template, `BenchmarksBar` isHazmat/wxOf, `WeatherReminder` via wxOf, `HazmatReport.js` AAR section, sketch stamps group "Hazmat" (zone_hot/warm/cold rings w/ rim-only grab, decon corridor, CP labelled box). Testing agent `/app/test_reports/iteration_62.json`: 47/47 backend pytest (`backend/tests/test_hazmat_tactical.py`) + all frontend flows + regressions pass. Test incidents deleted.
- 2026-10-15: **ERG lookup + decon stamp (hazmat board)**. `backend/data/erg_2024.json` — bundled ERG 2024 index (2,767 UN entries: un, guide, name, TIH flag, note; 64 guide titles) parsed from the PHMSA ERG via PubChem's index. `services/erg_service.py`: `search(q)` (4-digit UN or all-words name match), `lookup(un)`, `distances(db, un)` — fetches NOAA CAMEO `/unna/{un}` (explicit UA), parses Table 1 (small/large isolate + day/night protect) and Table 3 (six bulk TIH gases by container/wind) and caches in `erg_cache` for 90 days. Routes `GET /tactical/erg/search?q=`, `GET /tactical/erg/{un}` (404 if not in index). Frontend `ErgLookup.js`: the Product / UN # field (`hz-material-product`) shows a dropdown (`hz-erg-results`, `hz-erg-pick-{un}-{i}`) while typing a UN # or name; picking fills product "Name · UN ####", `material.un`, `material.guide` ("ERG Guide 125 — Gases - Toxic and/or Corrosive · TIH / PIH"), `zones.isolation` and `zones.protective` (Table 1, with Table 3 hwy-tank/rail values when the ERG says "Refer to Table 3"); `ErgCard` (`hz-erg-card`) under the material block shows guide, TIH / water-reactive flags, Table 1 + Table 3 and a link to the public guide page. New field `material.guide` in `HAZMAT_FIELDS`. **Decon stamp**: `POST /hazmat/entry/{id}/decon` (requires exited_at; toggles) → `decon_at`, timeline "DECON COMPLETE — team: X min in hot zone, Y min total in suit"; entry row shows "in decon N min" → "Decon hh:mm · N min in suit" (`hz-entry-decon-{id}`, state `decon`); AAR entries table has Hot zone / Decon done / Total in suit columns. Verified in browser (UN 1005 → guide, distances, tables; name search) and API; test incident deleted.
- 2026-10-16: **Plume wedge stamp + hazmat worksheet PDF**. Sketch "Hazmat" row gained `plume`: tap the release point and drag downwind (sets `rot`); draws a 60° wedge (night PAD outer, day PAD inner, lengths proportional), an isolation ring sized `L × isolateFt / protectFt`, wind arrow, and labels (product, "PAD x mi day / y mi night", "ISO n ft") that stay upright when pointing left. ERG data flow: `IcsFormsPanel` → `FormViewer hazmat={incident.hazmat}` → `IcsAttachments` fetches `/tactical/erg/{material.un}` → `plumeFrom()` (uses Table 3 hwy-tank moderate-wind values when the ERG says "Refer to Table 3") → `SketchPad plume` → copied onto the placed stamp (so reopen keeps it). Without ERG data the wedge uses generic proportions and the hint says so. **Worksheet PDF**: `services/hazmat_worksheet.py` (reportlab, one Letter page: header w/ severity, 1 Material, 2 Zones/distances, 3 PPE, 4 Tactics + decon plan, 5 Comms & notifications, 6 Entry log w/ hot-zone/decon/total-in-suit, 7 Benchmarks, 8 Weather log; ZapfDingbats ✔/❏ checks w/ time stamps), `GET /tactical/incidents/{id}/hazmat/worksheet.pdf?tz=<minutes east of UTC>`; "Print worksheet" button (`hz-print-worksheet`) in the hazmat summary strip opens it in a new tab (Safari native viewer, same pattern as ICS Print/PDF — do not change to a dialog). Verified: PDF 1 page w/ all sections, browser plume placement; test incident deleted.
- 2026-10-16: Board layout order on the Command landing page: Minimal · Standard structure fire · Brush / grass fire · Hazmat (order = `TEMPLATES` dict order in tactical_routes.py; StartIncidentCard label map gained 'Hazmat').
- 2026-10-16: **ICS catalog switched from FIRESCOPE to FEMA / NIMS forms** (user: "Replace all ICS FireScope forms with the ones from training.fema.gov/emiweb/is/icsresource/icsforms/"). `ics_forms_routes.py`: `BASE` = FEMA ICS Resource Center assets, `ICS_FORMS` = 35 forms (201, 202, 203, 204, 205, 205A, 206, 207, 208, 208HM, 209, 210, 211, 213, 213RR, 214, 215, 215A, 217A, 218, 219-1…219-10 T-cards, 220, 221 v3.1, 225, 230CG, 233CG, 260); file names URL-encoded with `quote`. Cache `backend/cache/ics/` wiped and all 35 re-downloaded (200). FEMA ICS 201 Box 4 `MapSketch` rect is [38, 259, 573, 670] = existing `MAP_BOX`, so sketch/photo embedding is unchanged. Chief voice form list derives from `ICS_FORMS` automatically. NOTE: previously filled FIRESCOPE-only forms (e.g. 203UC, 209WF, 215AG/AWL/G/WL, 224, 225AH/G/W, 232, 256, 259, 267) no longer resolve; field values saved on forms whose FEMA layout differs will not map onto the new fields. Verified: picker shows 35 forms, ICS 204 renders 76 fillable fields, saves, Print/PDF opens.
- 2026-10-17: **MVC / EXTRICATION tactical board (phase 2 of "Vehicle & Hazmat boards" — both now DONE)** + **board-level Incident Sketch**. Baseline: user's Vehicle Extrication Tactical Worksheet PDF. Backend (`tactical_routes.py`): `TEMPLATES["mvc"]` (Staging · Extrication Group · Medical Group / Triage · Hazard Control / Fire · Traffic / Blocking · Transport · LZ / Air Medical · Rehab), `MVC_TYPES` (mvc/mva/extrication/rollover/pin-in/collision/crash/accident; `is_mvc()` yields to hazmat & brush when keywords overlap; 'Vehicle Fire' is NOT MVC), `incident.mvc` state {vehicles[], patients[], hazards{}, hazard_override, override_log[], blocking{plan,apparatus,upstream,notes}, lz{requested,location,contact,eta,unit}}; `MVC_BENCHMARKS` sizeup/stabilized/access/disentangle/extricated/control (frontend targets <2/<5/<5/<20 min from dispatch → amber ≥80 %, red past); **cutting benchmarks (disentangle, extricated) are blocked** until critical hazards verified (blocking, line, battery, stab, srs + hv when an EV/Hybrid vehicle is logged) unless an **Emergency extrication override** is logged (`POST /mvc/hazards/override {reason}` → timeline 'EMERGENCY EXTRICATION OVERRIDE…'; posting again withdraws it into `override_log`). Routes: `PATCH /mvc/field`, `POST/PATCH/DELETE /mvc/vehicles[/{id}]` (V1, V2…; EV/Hybrid logs HIGH-VOLTAGE alarm), `POST/PATCH/DELETE /mvc/patients[/{id}]` (P1…; triage R/Y/G/B; `/entrapped` toggles the 20-min clock, `/extricated` logs minutes trapped, `/transported {unit,destination}`), `POST /mvc/hazards/{key}/toggle`, `GET /mvc/worksheet.pdf?tz=` (`services/mvc_worksheet.py`, one Letter page: benchmarks + hazard checklist side by side, vehicles, patients, blocking & LZ, sectors/resources, progress log). Chief voice: `bench_table_for()` picks MVC benchmark keys on MVC boards. Frontend: `MvcPanel.js` (summary strip w/ counts + entrapped clock + air-medical/blocking chips + Print worksheet; blocks: Patient tracker, Safety & hazard checklist w/ HV red-pulse + "Clear / Not clear to cut" strip + override form, Vehicles quick-add, Blocking plan quick picks (Block left/right, Lane + 1, Full closure, Shoulder only), Air medical / LZ), `MvcPatients.js` (`EntrapmentAlarm` amber 15 / red+chime 20 "GOLDEN 20"), `BenchmarksBar.js` (isMvc, targets, hazard blocker; red "cutting" style only when the blocker is the hazard check), `MvcReport.js` AAR section (+ override history), `StartIncidentCard` auto-template + label, sketch stamps group **MVC** (vehicle, block rig, cones, patient, lz, tools). **Board Sketch** (`BoardSketch.js`): "Sketch" button in every board header (next to ICS) opens `SketchPad` directly (props backLabel/title/saveLabel/description) with ALL stamps; saves to `/tactical/ics-attachments/incident/{id}` with sketch JSON (so it fills ICS 201 box 4 and reopens editable); reopen loads the latest editable sketch and replaces it on save. Testing agent `/app/test_reports/iteration_63.json`: backend pytest (`backend/tests/test_mvc_board_sketch.py`) + Playwright desktop/tablet flows pass; it fixed one bug (missing `/tactical` prefix in BoardSketch base path). Follow-ups applied after the report: hazmat>MVC precedence, override_log in AAR/PDF, cutting style fix, target shown while blocked, pin-in regex parity. Known low-priority: deleting an incident leaves attachment objects in storage. **Pending user/device verification** (iPad): MVC panel usability, entrapment alarm sound, board Sketch pop-up on iPad, Print worksheet in Safari.
- 2026-10-20: **Sketch in its own window + Vehicle hazard lookup + Chief patient orders + Golden-20 report.** (1) `pages/command/SketchWindowPage.js` at `/command/sketch?base=/tactical/ics-attachments/{scope}/{ref}&mode=board|form[&att][&bg][&un][&title][&back]`; `SketchPad` gained `standalone` (full-window flex layout, compact one-row stamp palette, canvas fills remaining height), `fileName`, a **Save to device** button (`sketch-download`: navigator.share with the PNG file on iOS → Files/Photos/AirDrop; anchor download elsewhere), a dirty-flag (`serialize()` snapshot at load/save) so Back only prompts when unsaved, and a `beforeunload` guard in standalone. `sketchWindow.js`: `openSketchWindow()` opens a named tab per attachments base and **focuses it (no reload) if already open** (toast if a different sketch was requested); `sketchChannel()` BroadcastChannel('ics-attachments') — `IcsAttachments` and `BoardSketch` refresh on message or window focus. Board "Sketch", ICS 201 "Draw sketch", "Edit" (reopen editable) and "Draw on this photo" all use the window; the inline dialog is only the popup-blocked fallback. Chief FAB hidden on `/command/sketch`. Save in the window keeps it open, replaces the opened attachment, sets box-4 map when none/replaced. (2) `services/vehicle_rescue.py` + `GET /tactical/vehicle-rescue?year&make&model[&refresh]` — gpt-5.4 (Emergent key) structured rescue sheet (powertrain, HV battery/cables/disconnect, shutdown steps, 12V, airbags, pretensioners, struts, no-cut zones, stabilization, fuel, notes, confidence) cached in `vehicle_rescue_sheets` (global reference data, ~20-30 s first time), 400 if make or model missing, links to manufacturer-sheet search + NFPA EFG. UI `VehicleRescueDialog.js` with AI disclaimer banner; MVC Vehicles block button + per-vehicle `make_model` field (new `MvcVehicle.make_model`, shown on PDF/AAR) + "Hazards" button; "Apply to vehicle" sets type EV/Hybrid + HV notes. (3) Chief: `tproj` includes `mvc`; `tactical_block()` lists MVC vehicles + patients (patient_id, label, triage, entrapped state); new order types `tactical_patient_add {vehicle, triage, entrapped, condition}` and `tactical_patient {patient_id, action entrapped|extricated|transported|triage, triage, unit, destination}` validated in `validate_tactical` (duplicates like "already extricated" → clarification; non-MVC board → clarification); `chiefUtils.executeTactical` posts to `/mvc/patients…`. Verified by `backend/tests/test_chief_patient_orders.py` (real LLM). (4) `GET /tactical/reports/extrication?start&end` → per-MVC-incident step minutes (from started_at/created_at to each benchmark), per-patient trapped_min, aggregates (avg/max/n/within_target per step, longest_leg_counts, stamped_incidents, patients avg/max/within_20). UI `reports/ExtricationTimesReport.js` "Extrication times — Golden 20" section at the top of Reports › Incident History (same date filter; collapsible; 6 stat cards + per-incident table; red past target / amber ≥80 %). Testing agent `/app/test_reports/iteration_64.json`: 13/14 backend + all UI flows pass; follow-ups applied: empty-model 400, no re-navigation of an open sketch tab, dirty-only leave prompt, wider make/model input, slowest-leg denominator = stamped incidents, error-state close button. **Pending user/device verification (iPad Safari):** new-tab sketch flow, Save to device share sheet, Apple Pencil in the full-window pad.


- 2026-10-20 (fix): **MVC board header** — no Strategy row (offensive/transitional/defensive) on MVC boards (UI hidden, `PATCH strategy` → 400, Chief `tactical_strategy` → clarification); Priorities strip uses extrication phases **Scene Safety · Hazard Control · Stabilization · Patient Access · Disentanglement · Patient Care · Transport** (`MVC_PRIORITIES`, server validates per board type via `priorities_for()`; testids `priority-patient-access` etc., `priorities-strip[data-set=mvc]`). Root cause of the "labeled Structure Fire" report: picking the MVC layout while the type stayed "Structure Fire" produced MVC groups on a structure-fire-typed board — now the Start card flips the type when a type-specific layout (mvc/hazmat/brush) is chosen, and `create_incident` enforces the same server-side.
- 2026-10-21: **Chief priority prompts (MVC)** — `components/tactical/MvcPriorityPrompt.js` watches `incident.benchmarks` on MVC boards; when a new benchmark lands (any path: bar tap, Chief voice, other device) it toasts `Chief: <Benchmark> — move to <next priority>?` with a one-tap "Set <priority>" action (POST /priority) and speaks it when the user's `chief_talks_back` preference is on. Map: sizeup→Hazard Control, stabilized→Patient Access, access→Disentanglement, disentangle→Patient Care, extricated→Transport; skipped when the IC is already at/after that priority. **Sketch stamps are one-shot**: after a stamp is placed the tool returns to the pen (the placed stamp stays selected: drag / pinch / +/− / rotate / label); tapping empty canvas no longer drops another copy — tap the legend again for the next stamp. Tapping or dragging any placed stamp now selects it. Applies to ICS 201 and board sketches (same SketchPad).
- 2026-10-21: **Hazmat priority strip** Isolate · Identify · Protect · Contain · Decon (`HAZMAT_PRIORITIES`, server-validated via `priorities_for()`; strategy row kept on hazmat). `PriorityPrompt.js` (replaces MvcPriorityPrompt) drives Chief suggestions for MVC and Hazmat boards (hazmat map: isolate→Identify, identify/assess→Protect, ppe/notify→Contain, control→Decon). **MVC worksheet PDF page 2+ "Vehicle rescue sheets — cutting crew copy"**: for every vehicle with a make/model, the cached AI rescue sheet (`cached_sheet()` — exact key, else make+model regex match) is laid out (HV battery/cables/disconnect in orange when HV, shutdown steps, no-cut zones, airbags, 12V, pretensioners, struts, structure, fuel, notes); vehicles without a cached sheet get a "tap Hazards on the board, then reprint" line. No LLM call during printing. iPad stamp check remains a USER action.
- 2026-10-21: **Two-finger pinch works on any stamp** — second finger on the canvas now targets the selected stamp, the stamp under the first finger (drag / long-press pending) or any stamp under either finger; an accidental pen dot from the first finger is dropped; the stamp becomes selected. Verified with a touch-emulated Playwright context (CDP touch events). **Hazmat worksheet PDF page 2** "ERG guide summary & decon log": `erg_service.guide_text(guide)` parses the ERG 2024 orange page from the PubChem mirror (HTML cached 90 days at `backend/cache/erg/guide_2024.html`) into Potential Hazards / Public Safety / Emergency Response bullets (capped per subsection), Table 1 small/large + Table 3 rows, then the decon plan / warm-zone corridor and the entry-team decon log (in / out / hot-zone time / decon complete / total suit time). Page 2 only when a UN is set and found. **Chief priority prompt by voice**: `PriorityPrompt` now speaks the suggestion and (only when Chief talks back AND mic permission is already granted) records ~5-7 s, transcribes, and `classifyFollowUp` → "yes/confirm/go ahead" sets the priority (Chief answers with the priority name), "no/hold/not now" dismisses ("Holding."); a floating "Chief is listening" pill (testid `priority-voice-listening`) shows while recording; toast buttons keep working. Voice path is device-dependent → user to verify on iPad.
- 2026-10-21 (fix): **Clear + "Discard & go back" deletes a saved sketch.** `SketchPad` gained `onDiscard({ empty })`; when the canvas is empty (cleared, no photo) the leave dialog reads "Delete sketch & go back" and the host (SketchWindowPage / BoardSketch / IcsAttachments inline fallback) deletes the reopened attachment and refreshes (BroadcastChannel) so the board Sketch badge count drops. Discarding with strokes still present just drops the unsaved changes (saved version kept).
- 2026-10-21: **ERG guide in app** — `GET /tactical/erg/{un}/guide` (orange-page sections from `erg_service.guide_text`); `ErgGuide` inside `ErgCard` (Hazmat Material block) as a collapsed "Guide NNN — orange-page summary" with tabs Potential Hazards / Public Safety / Emergency Response and sub-section cards (testids hz-erg-guide-toggle, hz-erg-tab-*, hz-erg-guide-section). **Sketch gallery** — `SketchGallery.js`: tapping the Sketch badge count or the images icon opens a strip of all ICS 201 images (+ PDFs) for the incident: thumbnails, Box 4 star, Reopen (editable sketch → sketch window with att) / Draw on it (photo → window with bg), View, "Box 4" (set map), Delete with confirm (box-4 fallback handled server-side); refreshes BoardSketch + ICS panel via BroadcastChannel. Badge click no longer opens the sketch window (stopPropagation).
- 2026-10-21: **Gallery photo capture + Decon timer alerts + Chief benchmark/checklist by voice.** (1) `SketchGallery.js`: "Take photo" (`sketch-gallery-camera`, `<input capture="environment">`) and "Upload photo / PDF" (`sketch-gallery-upload`) at the top of the strip; upload → incident ICS 201 attachments; no box-4 yet → becomes box 4 automatically, otherwise AlertDialog "Make this box 4?" (`sketch-gallery-askmap-dialog`, yes/no). The gallery/images button (`board-sketch-view`) is now always visible so a photo can be taken before any sketch exists. (2) Hazmat decon timer: `HAZMAT_FIELDS.tactics` += `decon_warn`, `decon_alert` (strings; `deconLimits()` defaults 10 / 15, alert ≥ warn); inputs in Tactics & decon block (`hz-decon-warn-min`, `hz-decon-alert-min`); `DeconAlarm` banner (`hz-decon-alarm[data-stage=warn|alert]`, chips `hz-decon-chip-{id}`) + chime + one toast per stage (ref-guarded; no repeat on reload when already logged); entry row `data-state` decon-warn / decon-overdue with pulsing amber/red; `POST /hazmat/entry/{id}/decon-alert {stage}` logs "DECON WARNING — …" / "DECON OVERDUE — …" once per stage (`decon_warn_at` / `decon_alert_at`). (3) Chief: `HAZMAT_BENCHMARKS_VOICE` (bench_table_for returned structure-fire keys on hazmat boards before — bug); `tactical_benchmark` validation rejects already-done ("already marked at HH:MM UTC") and the frontend posts to new idempotent `POST /benchmarks/{key}/complete` (never un-checks); new order `tactical_check {kind, key}` for worksheet checklist items (hazmat_tactic / hazmat_notify / hazmat_zone / mvc_hazard / brush_check — tables imported from tactical_routes, CHECKLIST block with DONE flags in the prompt, `tproj` += hazmat, brush) executed via idempotent `POST /checks/complete`. Tests: `backend/tests/test_iter65_voice_checks_decon.py` (real LLM; ALL OK), testing agent `/app/test_reports/iteration_65.json` all flows pass; low-priority follow-ups applied (rounding parity, empty-state text, box-4 failure toast, no repeat toast on reload). **Pending user/device verification (iPad):** camera capture from the gallery, decon chime/toast, Chief hazmat benchmark + checklist by real voice.
- 2026-10-21: **Chief answers any worksheet question + "Chief, status" readback.** `voice_command_routes.py`: `tproj` now also pulls ic_name, command_post, tactical_channel, alarm_level, created_at and the last 10 timeline events; `tactical_block()` gained IC/elapsed/priority/CP/channel header, BENCHMARKS DONE (with times) + BENCHMARKS OPEN (from `bench_table_for`), RECENT TIMELINE, and board detail blocks: `hazmat_detail()` (material product/UN/guide/placards/container/state/source/quantity/level, zones set + wind/isolation/protective/CP/staging, PPE by level, decon plan + timer limits, every entry team with IN hot zone + air left / WAITING ON DECON n min (+ warning/overdue) / DECON COMPLETE + suit time, last weather reading, comms), `brush_detail()` (last weather + briefing), `mvc_detail()` (vehicles w/ make-model/position/stabilization, hazard checklist DONE/OPEN with times, override, blocking, LZ); patients now include minutes trapped. Prompt: questions about anything on the worksheet => intent question answered only from the block; "Chief, status / status report / sitrep / where are we" => radio-style readback (type+elapsed, strategy/priority, open benchmarks, units by group, hazmat teams in hot zone w/ air + anyone waiting on decon + PPE, MVC entrapped patients + open critical hazards, PAR/MAYDAY first). Verified with real LLM: `backend/tests/test_iter66_chief_status.py` (ALL OK) + MVC spot check; iteration-65 regression still ALL OK. Frontend unchanged (question answers already spoken via Chief talk-back).
- 2026-10-21: **Weather on every board + Brush worksheet PDF.** `wx_state()` now returns `incident.weather` ({weather_log, weather_reminders_off: True}) for structure-fire / MVC boards (hazmat/brush unchanged), `has_weather()` always true, `/reminders kind=weather` works on any board. Frontend: `WeatherBlock.js` (collapsed "Weather · temp · RH · wind" block under the benchmarks on non-brush/non-hazmat boards, reusing `WeatherLog` with Pull current weather / manual log / 30-min checks opt-in), `wxOf()` falls back to `incident.weather`, AAR gains "Weather on scene" section (`aar-weather`), Chief context gets "WEATHER ON SCENE". Pull source: incident GPS (picked address / my location) → department weather location → 400. **Brush worksheet**: `services/brush_worksheet.py` (one Letter page: header w/ strategy+priority, IC watch-outs, benchmarks, 12-item wildland checklist, weather log, fire-danger quick reference, briefing notes, divisions & resources, progress log) at `GET /tactical/incidents/{id}/brush/worksheet.pdf?tz=` (400 on non-brush boards); shared `PrintWorksheet.js` (kind hazmat|mvc|brush; replaces the two duplicated buttons) — brush button `brush-print-worksheet` sits in the IC watch-out strip. Verified: auto pull on structure board (WeatherAPI), manual log on MVC board, brush PDF 1 page w/ all sections (rendered & reviewed), UI smoke on structure + brush boards; test incidents deleted.
- 2026-10-21 (fix): **Worksheet PDFs show the current IC.** `hazmat_worksheet.ic_line()` (shared by hazmat / MVC / brush PDFs): "IC: <command unit> (command since HH:MM) · Opened by <creator> HH:MM" when a unit holds command (follows transfers via `command_unit`); falls back to "IC: <ic_name> · Board opened HH:MM" before anyone assumes command. Verified on all three PDFs before/after `POST /command`.
- 2026-10-22: **Structure fire worksheet PDF.** `services/structure_worksheet.py` → `GET /tactical/incidents/{id}/structure/worksheet.pdf?tz=` (400 on brush/hazmat/MVC boards). One Letter page: header (#, type, date, alarm, address, current-IC line, strategy, priority, elapsed, PAR interval, CP, TAC), 1 Strategy & priorities (offensive/defensive/transitional check w/ time, RECEO-VS strip with current underlined, strategy-change history), 2 Benchmarks (8 w/ times), 3 Sketch/plot — the ICS 201 box-4 image (map_attachment_id or first image via platform get_object + load_image; HEIC ok) or a blank A/B/C/D plot to draw on, 4 Assignments (Command unit + crew, each group w/ officer + units·task, RIT activation), 5 PAR log (started/done/result incl. MISSED units), 6 Mayday / safety (active + last 2 maydays, latest weather, utilities blanks), 7 Progress log (last 12). "Print" button (`structure-print-worksheet`) in the header row next to Sketch/ICS on non-brush/hazmat/MVC boards via shared `PrintWorksheet kind="structure" big`. Verified: blank + populated PDFs rendered and reviewed (1 page, sketch embedded, all sections), new-tab open from the board; test incidents deleted.
- 2026-10-22 (bug fix): **"Hey Chief" dead on any board with a command unit.** Root cause: the status-readback header added 2026-10-21 concatenated `t['command_unit']` (a dict) into the prompt string → `TypeError` → 500 on every `/voice-command/parse` once a unit held command. Fixed (`command_unit['name']` + `since`). Also Chief now speaks department-local clock times (`set_dept_zone()` per tenant → `_hm()`; no more "02:04 UTC" in answers, benchmark/checklist "already marked" replies, tapped-out and entrapment lines). Regression: parse 200 on structure/hazmat/MVC/brush boards with a command unit, dashboard questions, iteration-65 voice script ALL OK.
- 2026-10-22: Board header line (`incident-ic`) now reads "Board opened by: <name> <time>" (tactical channel after it) instead of "IC: <name> · Board opened <time>" — the IC is the command-unit chip above it. Edit field placeholder renamed to "Board opened by".
- 2026-10-22: **Chief announces PAR due.** `IncidentHeader.js`: when the PAR clock trips, the existing chime + fuchsia flashing board stay; ~0.9 s after the chime Chief speaks "Chief. PAR is due. N companies on scene — start your personnel accountability report." once per PAR cycle (guarded by the same `chimed` ref keyed on the PAR anchor; speak/units read through a ref so re-renders don't cancel it). Uses `useChiefAudio().speak` (OpenAI TTS; audio unlock on first tap). Verified: 1-min PAR board with backdated start → header pulses, button "PAR DUE", one `/voice-command/speak` request fired.
- 2026-10-23: **Chief too quiet on iPad/iPhone.** Cause: iOS routes HTML audio through the ducked "voice call" session whenever the microphone is open; the wake-word listener keeps the mic open, so Chief always spoke at receiver-level volume. Fix in `useChiefAudio.js`: global `onChiefSpeaking()` signal (module pub/sub) → `ChiefLauncher` pauses the wake-word recognizer while any Chief instance speaks (re-arms on end); `speak()` waits 350 ms after releasing the mic before play; output routed through Web Audio GainNode (1.9×) + DynamicsCompressor limiter (`createMediaElementSource` built once per player, context resumed on the pointerdown unlock). Verified in browser: speech fetched & played, no runtime errors. Needs the user's iPad/iPhone volume check (iPhone silent switch still mutes web audio).
- 2026-10-23: **Chief voice volume slider + PAR nag.** Pref `chief_voice_volume` (normal|loud|bay; default loud) on `/users/me/preferences`; `ChiefVolumeSetting.js` (3-stop shadcn Slider + Test button, `chief-volume-slider` / `chief-volume-test` / `chief-volume-label`) under Mic sensitivity in Settings; `useChiefAudio` gains `CHIEF_VOLUMES` {1.3, 1.9, 2.8} applied to the Web Audio gain on every speak, mirrored in localStorage (`setChiefVolume` / `getChiefVolume`) and applied from prefs by `ChiefLauncher`. **PAR repeat**: `IncidentHeader` nags every 120 s while PAR is due and not started — chime + "Chief. PAR still due — N minutes overdue. Start your PAR." (N from the real PAR anchor); interval cleared when the PAR starts / clears. Verified live: slider updates label + localStorage + saves pref, test line plays; PAR board → first announce, 2-min repeat ("5 minutes overdue"), stops on PAR start.
- 2026-10-23: **PAR announcement: no delay, no clipped "Chief", minutes + seconds.** `useChiefAudio`: TTS bytes cached per line (in-flight promise cached too, so prefetch + speak share one request); `prefetch(text)` exported; `speak()` now decodes the mp3 and plays it as an AudioBufferSource through the gain/limiter chain with a 450 ms silent lead-in (iOS finishes switching off the mic route before the first word) — falls back to the <audio> element when the context is locked; `sayDuration(sec)` → "13 minutes 7 seconds". `IncidentHeader`: the PAR line is deterministic (elapsed at due = interval + (anchor − start)), so it is prefetched 45 s before due; at due → chime, then speak from cache 650 ms later; nag lines ("Chief. PAR still due. 4 minutes 20 seconds overdue. Start your PAR.") are prefetched one cycle ahead. Verified live: single TTS request 22 s before due, zero requests at due time, nag line pre-fetched.
- 2026-10-23 (bug fix): **No PAR announcement when opening a board that is already PAR-due.** Cause: each `useChiefAudio` instance built its own AudioContext/<audio> and only unlocked on a tap *after* it mounted — the tap that opened the incident happened before the header mounted, so the context was still suspended and Safari blocked playback. Fix: one module-level shared engine (`engine` = audio element + context + gain/limiter) unlocked by a window-level pointerdown/touchend/keydown listener registered at import time (so the tap on the incident row already unlocks it); if a line is requested while still locked it is queued (`engine.pending`) and plays on the next tap ("Tap anywhere to hear Chief"). Verified with the user's exact flow (login → Command list → tap incident, no other gesture) on two PAR-due boards: both announce, no locked toast.
- 2026-10-23 (bug fix): **No beeps / no Chief when re-opening a PAR-due board.** Cause: every chime, alert tone and Chief instance created its *own* AudioContext and never closed it; iOS Safari goes silent once a page holds a handful of contexts, so after the first open/close cycle the chime (new context per call) and later Chief lines produced no sound. Fix: `frontend/src/utils/audioContext.js` — one app-wide shared AudioContext (`getSharedAudioContext`, resumed by any pointerdown/touchend/keydown) + `playTones()` helper; `chime()` (tacticalUtils), WebSocket notification sound, NotificationBell tone, Settings test tone and the Chief engine all use it. Also an interrupted Chief line (board closed mid-sentence) now settles its promise (`endRef`) so the wake-word/speaking counter can't get stuck. `speak()` dispatches a `chief-speak` window event (test hook). Verified: 3× open → back → re-open cycles each announce; no runtime errors.
- 2026-10-23: PAR announcements read whole minutes only ("Elapsed time 15 minutes", "4 minutes overdue") — `sayMin()` in IncidentHeader (module-level with `nagLine`). When a board is opened already well past due, the line uses the real current elapsed minutes (`lineNow`) instead of the pre-fetched "at due" value; the pre-fetched line is still used when within a minute of due. User confirmed the re-open fix works ("This is perfect").
- 2026-10-23: PAR voice rules finalized: first PAR of the incident → "Chief. PAR is due. Elapsed time N minutes. X companies on scene. Start your personnel accountability report."; every later PAR → "Chief. PAR is due. Start your personnel accountability report." (no elapsed); while any PAR stays un-started → chime + "Chief. PAR still due. N minutes overdue. Start your PAR." every 2 minutes. `firstPar = !par_runs.length` in IncidentHeader. Verified on a board with one completed PAR and the second due.
- 2026-10-23: **Live view of active tactical worksheets for every rank; Lt+ run them.** Backend: `GET /tactical/incidents`, `/incidents/{id}`, `/settings`, `/benchmark-keys` and ICS-attachment reads (incident scope) → any authenticated user; all mutations still `require_role(OFFICERS)` (403 for firefighters). Frontend: Command nav link for all ranks; `TacticalWorksheetPage` `viewOnly = !canEdit` → "Live view" card (`viewonly-card`) instead of Start Incident, lists without swipe-delete, `act` wrapper toasts "View only"; `Board`/`IncidentHeader` `ro = closed || viewOnly` hides PAR/Mayday/Tap out/Terminate/settings/lock/reopen/ICS/add-unit/new-group/timeline note, disables strategy/alarm/drag, `LIVE · VIEW ONLY` badge (`incident-viewonly-badge`); Sketch opens the read-only gallery; watchers get the flashing PAR-due board but no beeps/Chief. Live updates ride the existing `tactical_update` WebSocket (≈1 s) + 30 s poll. Testing agent iteration_66: 17/17 backend + all frontend flows pass; tester fixed two view-only gaps (lock/reopen buttons, panels gated on `closed` only). `backend/tests/test_tactical_viewonly.py` added.
- 2026-10-23: Hazmat template group renamed **"RIT / Backup Team"** (was "Backup Team"); `is_rit_group()` in tactical_routes treats RIT / RIC / FAST / "RIT …" / any "Backup" group as the RIT crew, so a Mayday on a hazmat board activates that group and lists its units ("RIT ACTIVATED — Ladder 10"). Existing active hazmat board(s) renamed in place (1 updated). 47 hazmat tests + mayday check pass.
- 2026-10-24 (bug fix): **Chief's spoken answers silent after a voice question.** Cause: the mic silence-watcher (`watchSilence`) opened and closed a private AudioContext per recording; on iOS that leaves the shared context 'interrupted' after the mic is used, and since the shared <audio> element is wired into that context, the element fallback was silent too. Fix: silence-watcher uses the shared context (MediaStreamSource → analyser, disconnected on cleanup, never closed); `speak()` retries `resume()` once after 250 ms when the context isn't running; the fallback path now uses a separate plain <audio> element (`engine.plain`, primed on unlock) that bypasses the context. Verified in browser: record → (stubbed) question answer → `chief-speak` fired, `/speak` 200, no locked-audio toast, no errors.
- 2026-10-24 (bug fix): **PAR announcement silent on iPad after the Q&A fix.** Hardened `speak()`: Web Audio playback now has a watchdog — if the shared context is not 'running' or its clock hasn't advanced ~400 ms after start (iOS 'interrupted' when the wake-word mic releases), the buffer node is stopped and the line replays through the plain <audio> element. `holdMic()` (exported) releases the wake-word mic *before* the PAR beeps (`announce()` in IncidentHeader holds → chime → speak → release) so iOS re-routes audio before Chief talks. Browser regression: PAR-due board announces, no locked toast, no errors. Needs iPad confirmation.
- 2026-10-24: **Mayday voice alert on every connected device.** `frontend/src/components/tactical/MaydayAlert.js` (rendered in the Board for officers *and* view-only watchers): when `incident.mayday.active` appears (WebSocket update) → mic hold, 2.3 s alternating two-tone alert, then Chief: "Mayday. Mayday. Mayday. Ladder 10, FF Lopez. Last assigned Fire Attack. 2nd floor Charlie side. RIT activated — Medic 10 deploying." (or "RIT activated — no companies staged in RIT. Assign a RIT now." / "No RIT group on the board…"); when cleared → short rising tone + "Mayday cleared. Ladder 10 is accounted for — <resolution>. Resume operations." Spoken once per declaration per browser session (module-level Set keyed on declared_at / cleared_at). `/voice-command/speak` now allows any authenticated rank (watchers hear it too). Verified live: firefighter watching the board heard both lines when the admin declared/cleared via API.
- 2026-10-24 (bug fix, iOS silence after beeps): **Chief speech moved off Web Audio entirely.** Beeps played (shared AudioContext running) but speech was silent on the iPad → the decode/buffer-source path is unreliable when iOS re-routes audio (wake-word mic release). Now `/voice-command/speak` takes `{text, volume: normal|loud|bay, lead_in_ms}` and returns a **WAV** from OpenAI TTS (`response_format="wav"`), amplified server-side with numpy soft-clip (gains 1.0 / 1.7 / 2.6) and a 400 ms silent lead-in (`_loud_wav`; OpenAI's streamed WAV has a bogus frame count — read to EOF, write header fields individually). Frontend `useChiefAudio`: speech always plays through the single shared plain `<audio>` element (no MediaElementSource/gain/compressor, no decodeAudioData); TTS cache keyed by volume+text; chime/tones still use the shared AudioContext. Verified: WAV 200 (bay ≈ 2.3× RMS, silent lead-in), PAR-due board announces with `audio/wav`, no errors.


## 2026-06 — Chief pronunciation
- `/api/voice-command/speak` now runs text through `pronounce()` (voice_command_routes.py): RIT/R-I-T → spoken as the word "rit" (never spelled out), PAR stays a word. User confirmed preference: "rit" as one word.
- Mayday post-tone audibility on iPad/iPhone still awaiting user confirmation.

## 2026-06 — Custom pronunciations + RIT deployed readback / air clock (iteration 67, tested)
- Settings → Chief card → "Custom pronunciations" (admin/BC): dept-wide say-it-like-this list, stored in `chief_pronunciations` (tenant); `GET/PUT /api/voice-command/pronunciations`; applied in `/speak` via `pronounce()` (custom first, then built-in RIT→"ritt", PAR→"par"; a custom RIT/PAR entry overrides the built-in).
- Mayday banner RIT clock (`RitClock` in MaydayPanel.js): "RIT deployed" → `POST /mayday/rit/deploy` logs entry + starts air clock (dept default 15 min, 5–60, can be disabled); "RIT out" → `POST /mayday/rit/out`. Clearing a Mayday auto-logs RIT out. Voice: "Chief, RIT deployed" / "RIT out|clear" → `tactical_rit_deploy` / `tactical_rit_out` (needs active Mayday). Chief status readback includes RIT state.
- Chief call-outs on every device (`RitAlert.js`): entry, every 5 min "RIT N minutes in, M minutes of air left", expiry red tone, exit. Dept settings in Board settings dialog: rit_clock_enabled, rit_clock_min, rit_callouts_enabled (`/api/tactical/settings`).
- Tests: backend/tests/test_iter67_rit_pronounce.py, test_iter68_rit_perms_voice.py; report test_reports/iteration_67.json (all pass). Real iPad audio for the call-outs still awaits user confirmation.

## 2026-06 — Multiple numbered RIT teams (iteration 68, tested)
- `mayday.rit_teams = [{n, deployed_at, air_min, out_at, by}]` replaces `mayday.rit`. Deploy with no team → next number (unlimited, ≤20); `{team:n}` targets a team. Out with 2+ inside and no team → 400 "Which team?". Clear Mayday logs all inside teams out.
- Banner: one `TeamClock` per team inside (`rit-clock-{n}`, `rit-out-btn-{n}`), "Deploy RIT n" button; voice `tactical_rit_deploy/out {team}` ("backup RIT deployed" = next team). Separate Chief call-outs per team, serialized; disabled via `rit_callouts_enabled`.
- Tests: test_iter67, test_iter68, test_iter69_rit_teams.py; report test_reports/iteration_68.json (all pass).

## 2026-06 — PAR complete on Mayday clear (tested)
- `clear_mayday` resolves the located firefighter's company (mayday unit_id, else crew-list last-name match) → marks it `ok` in the open PAR (opens a PAR if none), logs "PAR COMPLETE — Ladder 10 (FF Lopez located)", stores `par_company` on the mayday record; Chief's cleared call-out adds "… Ladder 10 PAR complete." Tests: backend/tests/test_iter69_par_on_clear.py.

## 2026-06 — RIT Established benchmark (tested)
- Structure benchmarks now: 360 → RIT Established → Water Supply → Utilities Secured → Water on Fire → Primary → Secondary → Under Control → Loss Stopped. Hazmat adds "RIT / Backup Established" after Site Isolated.
- Auto-stamped (green, `auto: true`) when the first company is assigned to the RIT / RIC / FAST / Backup group (`stamp_rit_established` in assign_unit); manual tap blocked until RIT is staffed. Stays stamped; when the last company leaves RIT the tile turns amber "RIT VACANT — assign another company" + toast, timeline "RIT VACANT — assign another company to RIT". No Chief call-out (user choice).
- Print worksheets (structure + hazmat) use `bench_rows()` for 9-item grids; fixed latent hazmat PDF crash when benchmarks existed (bm was a list). Voice key "rit" added. Tests: backend/tests/test_iter70_rit_benchmark.py (+ hazmat/iter66 regression 50 passed).

- 2026-06: Hazmat benchmark order now Product Identified → Site Isolated → PPE Level Selected → RIT / Backup Established → Assess → Notify → Control → Decon → Turnover (board, voice, print worksheet).
- 2026-06: Hazmat `PATCH /hazmat/field` material.product (typed or ERG pick) auto-stamps the Product Identified benchmark (auto:true, once); timeline 'BENCHMARK — Product Identified — <product>'. Test in test_iter70_rit_benchmark.py.

## 2026-06 — Hazmat auto-fill, auto-stamps, Chief product prompt, benchmark order editor (iteration 69, tested)
- `PATCH /hazmat/field?tz=` product → `erg_autofill`: UN + guide + Table 1 isolation + protective ("NOW (DAY|NIGHT) …" by client clock); only for 'UN nnnn' text, ERG pick, or exact unique ERG name. Weather stamps (`/brush/weather[/auto]?tz=`) on hazmat refresh zones.wind ("SE 12 mph → downwind NW (hh:mmZ)") + day/night protective (`weather_to_zones`, WeatherAPI is_day).
- Auto-stamps via `auto_stamp()`: identify (product), ppe (team on a level), isolate (hot+warm+cold set), rit (RIT group staffed).
- `ProductIdPrompt.js`: Chief "Hazmat product not yet identified…" every 5 min on hazmat boards until product set (board runners only). Not audio-verified by agent.
- Dept setting `benchmark_order {kind: [keys]}` (validated complete per kind), `GET /benchmark-keys?kind=`, applied in BenchmarksBar (`benchmarksFor(inc, settings)`) and all four print worksheets (`order_bench`). UI: `BenchmarkOrderEditor.js` in Board settings (drag or ▲▼; admin/BC).
- Tests: test_iter71_hazmat_autofill_order.py, test_iter72_hazmat_review.py; report test_reports/iteration_69.json (all pass).

## 2026-06 — NIOSH Pocket Guide (tested)
- Parsed DHHS 2005-149 PDF (454 pp, 669 chemicals) into `backend/data/niosh_npg.json` (name, CAS, UN/ERG guide, IDLH, Fl.P, VP, Sp.Gr/RGasD, IP, LEL/UEL, BP, fire class, PDF page). `services/niosh_service.py` find/search. PDF cached at backend/cache/niosh_npg_2005-149.pdf (gitignored; re-fetched from web.archive.org since cdc.gov blocks datacenter IPs).
- `GET /tactical/niosh?un=&q=` (entry, matches, jumps) and `GET /tactical/niosh/guide.pdf`. `erg_autofill` attaches `hazmat.niosh` on product identification (None when no match).
- UI: `NioshStrip.js` in the Material (yellow) block — LEL / UEL / Flash point / IDLH + VP/RGasD/Sp.Gr/fire class line, and "NIOSH Pocket Guide · p.N" button opening `PocketGuidePhone` (IrpgPhone.js generalized; IRPG unchanged, testids irpg-*/niosh-*) on the chemical's page. Voice `tactical_niosh {target}` → window event `tactical-niosh`.
- Tests: backend/tests/test_iter73_niosh.py (3 pass). UI smoke-verified (strip + guide at p.45 for ammonia).

## 2026-06 — Meter readings, NIOSH on worksheet, Chief NIOSH readback, daylight mode (iteration 70, tested)
- `POST/DELETE /hazmat/meter`: lel/ppm/o2/co/h2s + note; `meter_flags()` → 10% LEL, product IDLH (niosh_service.num), O2 19.5–23.5, CO 35, H2S 10; timeline type alert with ⚠. UI `MeterLog.js` in "Meter readings" block (hz-meter-*). Screen flag only (user choice).
- Hazmat worksheet material box prints NIOSH LEL/UEL/IDLH/flash point. `hazmat_detail()` gives Chief NIOSH numbers + last meter reading ("Chief, what's the IDLH").
- `niosh_service.find` no longer guesses when several chemicals share a UN (e.g. 1993) unless the name disambiguates.
- Daylight mode: `frontend/src/tactical-daylight.css` (generated remap of dark-first color utilities, scoped `html.light .tactical-daylight`; Mayday banner stays deep red, action buttons stay dark chips). Wrapper class on TacticalWorksheetPage root. Regenerate/extend when new dark-only utilities are added to components/tactical.
- Tests: test_iter73_niosh.py, test_iter74_meter_daylight.py; report test_reports/iteration_70.json (all pass; testing agent added 2 banner contrast overrides).
- 2026-06 fix: NIOSH matching — re-parsed synonyms + all DOT UNs per entry; `find()` matches ERG shipping names (qualifiers stripped: anhydrous/solution/compressed…), synonyms (Hydrochloric acid→Hydrogen chloride, Ethanol→Ethyl alcohol, LPG), shared UNs split by name; `load_incident` back-fills `hazmat.niosh` on older boards. Tests in test_iter73_niosh.py.
- 2026-06 fix: products outside the NIOSH guide (user hit Sodium nitrite/peroxide, Diesel) — `chem_lookup()` = NIOSH → `pubchem_service.props()` (PubChem PUG View: flash point, LEL/UEL, IDLH, VP, vapor density, density, BP, autoignition; cached 90d in `chem_cache`) → built-in MIXTURES table (diesel/fuel oil, jet fuel, natural gas, E85) → `{missing:true}` marker. Strip labels the source and explains when nothing is found. Fallback entries have `source` and no `page`.

## 2026-06 — Hazmat benchmarks = NIMS/OSHA Eight-Step + Scene Turned Over agency (self-tested: 13 new/updated backend tests + UI)
- Hazmat benchmark order now: Site Management & Control → Identify the Problem → Hazard & Risk Assessment → RIT Established → Select PPE → Information & Resource Coordination → Implement Response Objectives → Decontamination → Termination → Scene Turned Over.
- Keys kept (isolate/identify/assess/rit/ppe/notify/control/decon/turnover) so auto-stamps still fire: zones → Site Management, product → Identify the Problem, PPE team → Select PPE, RIT assignment → RIT Established. New key `terminate`.
- Tapping Scene Turned Over on a Hazmat board opens a popup (TurnoverDialog.js) requiring the receiving agency; stored as `benchmarks[].agency`, logged "BENCHMARK — Scene Turned Over — to <agency>", shown on the chip and printed worksheet. POST /benchmarks/{key}/toggle accepts optional body {agency}.
- Saved department benchmark orders that no longer match the benchmark key set (stale 9-key hazmat orders) fall back to the default order (backend ordered_bench/order_bench + frontend orderBench).
- Tests: backend/tests/test_iter75_eight_step_turnover.py; older hazmat tests updated to the new labels.

## 2026-06 — Benchmarks unlocked + Hazmat Termination mini-checklist (self-tested: backend 77 passed incl. test_iter75; UI verified)
- All tactical benchmarks on every board (structure, hazmat, MVC, brush) are unlocked: `benchmark_blocker` returns None, frontend lock/blocker UI removed. Auto-stamps (RIT, product, zones, PPE, termination) still fire; RIT-vacant warning kept. MVC "verify before cutting" guard removed from benchmarks (hazard checklist itself remains in the MVC panel).
- Hazmat Termination mini-checklist under the Termination chip: Turnover briefing / Debrief held / Documentation (TerminationChecklist.js). POST /hazmat/termination/{turnover|debrief|docs}/toggle; all three auto-stamp the Termination benchmark (once). Voice check kind `hazmat_term`; printed in worksheet benchmark box.
- Stale tests updated (blocked→unlocked; tap-out test aligned with iteration-56 Tap Out semantics).

## 2026-06 — Entry-log baseline vitals popup + Chief termination reminder (self-tested: backend test_iter75 6 passed, hazmat suite 47 passed; UI verified)
- Pre / Post buttons on each Hazmat entry-log row open VitalsDialog.js: one row per team member (name, BP, pulse, resp, temp °F, SpO₂), add/remove rows, Post pre-fills names from Pre. NFPA 1584-style flags (pulse > 100, SBP > 160 or < 90, temp > 100.4, SpO₂ < 95) turn red live and on the server (`members[].flags`). Chip shows "PRE 2 · 1 FLAG" (red) / green when clean. Timeline logs FLAG members as alarm. Printed worksheet adds a per-member vitals table; AAR shows flags.
- POST /hazmat/entry/{id}/vitals/{pre|post} now takes {members:[...]} (or {clear:true} / no body to clear).
- TerminationPrompt.js: after Decontamination is stamped, Chief says "Decon is complete. Run termination: … still open" at stamp time and every 5 minutes until the three termination items are checked (board runners only).

## 2026-06 — Rehab holds, IC response objectives, decon plan on print (self-tested: test_iter75 7 passed + hazmat suites 59 passed; UI verified)
- Rehab hold: flagged members in the vitals popup get a "Hold" toggle → `hazmat.rehab_holds[]` ({name, reason, team, at, by, released_at}). "Held from entry" strip in the Entry Log (RehabHolds.js) with Release + manual "Hold a member". POST /hazmat/entry refuses a team whose text names an active hold (400 "X is held from entry (rehab: …) — release the hold first"). Endpoints: POST /hazmat/rehab-hold {name, reason}, POST /hazmat/rehab-hold/{id}/release. Printed worksheet lists all holds (STILL HELD / released); AAR + Chief context include them.
- Incident response objectives: tactics.objectives textarea (hz-objectives) in Tactics & Decon; printed in new box "4B · INCIDENT RESPONSE OBJECTIVES & DECON PLAN / SETUP" alongside the decon plan + decon timer limits (decon plan line removed from the tactics grid). AAR and Chief status context include objectives.

## 2026-06 — Board drag: full group names + edge auto-scroll (self-tested in browser with synthetic touch drag)
- GroupColumn header no longer truncates: names wrap (text-lg, break-words) — e.g. "Protective Actions (Evac / Shelter)" fully visible.
- usePersonDrag touch auto-scroll now scrolls the nearest horizontal scroller (board columns) when the finger is within 90 px of its left/right edge, and the nearest vertical scroller / window near top/bottom; drop target re-evaluated while scrolling. Shared with fill-in / day-of-staffing boards.

## 2026-06 — My Profile page (self-tested: backend/tests/test_iter76_profile.py 2 passed; UI verified)
- Account dropdown: name/rank block is now a link ("View my profile →") to /profile; mobile menu has "My Profile". Own profile only (no officer view of others, per user).
- GET /api/profile/me?today=YYYY-MM-DD → user (name/rank/payroll/phone/email), assignment (station, battalion, shift, today's apparatus + seat from apparatus_assignments), service (hire date, years of service, certifications, type), balances (reuses get_leave_balances + hours balances), upcoming (approved/pending leave, assigned OT, fill-ins from today), overtime (hours/shifts this leave year, lifetime, recent 10). Safe when the login has no personnel record. PATCH /api/profile/me/contact {phone,email} updates users + personnel.
- Frontend: pages/ProfilePage.js, components/profile/{ProfileHeader,BenefitTime,ProfileCards}.js. Shift trades do not exist in the system — "Upcoming" shows leave, OT and fill-ins.

## 2026-06 — Leave Management hub, member leave requests, shift trades, profile PDF (testing agent iteration_71: all UI flows pass; backend 20 tests pass incl. date validation added after report)
- /battalion-chief/leave = LeaveHubPage with centered tabs Sick (default) · Vacation · Holiday · Shift Trade; old /sick /vacation /holiday redirect; BC menu shows single "Leave Management". LeaveManagementPage accepts `embedded` + `topPanel` props.
- Requests (collection member_requests; approved trades in shift_trades): POST /api/requests/leave|trade, /{id}/accept|decline (coworker), /{id}/cancel (requester), GET /api/requests (officers), /{id}/approve|deny|reverse (officers), GET/PUT /api/requests/approvers (BC/admin flag users.can_approve_leave for lieutenants/captains who ride up as BC), GET /api/requests/coworkers, GET /api/requests/mine. Dates must be ISO and not in the past.
- Rules: trades need coworker acceptance (pending_coworker → pending) then Lieutenant+ approval; benefit time needs BC/admin or flagged officer. Leave balance deducted only on approval (creates leave_record via create_leave_record); Reverse deletes the leave record (balance restored) or voids the trade. Bell notifications to approvers and members at each step.
- Profile: "Request time off" / "Request shift trade" buttons + dialogs, incoming trade Accept/Decline, pending request cards with Cancel, Upcoming shows approved trades (who works for whom), "Download PDF summary" → GET /api/profile/me/summary.pdf (services/profile_pdf.py).
- Not yet: approved trades do not change daily worksheet staffing counts/apparatus rosters (shown on profiles + Shift Trade tab only).

## 2026-06 — Request Calendar, max-off setting, trades on worksheet/rosters, payback tally (testing agent iteration_72: all pass; backend test_iter79 + agent's test_iter80 pass)
- Admin settings (Tools → Department/Branding settings → "Leave Requests & Shift Trades"): settings.max_off_per_shift (0 = none), settings.trade_payback_tracking. PUT /api/tenants/settings.
- Leave Calendar (/battalion-chief/leave-calendar?month=YYYY-MM&shift=A): pending member requests as dashed amber "?" chips, per-day badge "N/MAX off" for the on-duty shift (or the filtered shift), red at/over max; day dialog lists pending + count. Approval panel rows show "X Shift on date: N already off · P more pending · max M — AT / OVER MAX" + "calendar" link (pre-filters month + shift). GET /api/requests annotates leave rows with shift/off_count/pending_count/max_off/over_max.
- Trades on worksheet: GET /api/requests/trades/day?date= (any user) → off/working person, station & shift of the covered member. hooks/useDayTrades.js. Daily worksheet Remarks/Notes shows "Shift Trades" block; Apparatus page roster pool shows "Trade <rank> <name> (for X)" (sky) and drops the off member; On Duty + Day of Staffing tag "Trade for X" and drop the off member. Reversed trades disappear everywhere.
- Payback: GET /api/requests/payback (enabled flag; members see self, officers all) — covered_for_me / i_covered / balance (+ owed, − owes) / history. Shift Trade tab "Trade payback tally" table; profile "Trade payback" section (profile.payback, null when off).
- Settings reset to 0 / off after testing; UIREQ1/2/3 test members remain (see test_credentials.md).

## 2026-06 — Personnel › Shift Trade page, ranks on trade labels, off member stays rostered (testing agent iteration_73 + iteration_74: all pass; backend test_iter77/79/80 pass)
- New route /personnel/shift-trade (pages/personnel/ShiftTradePage.js) in the Personnel dropdown (nav-shift-trade / mobile-nav-shift-trade) for every rank: Request shift trade dialog, incoming/my requests (MyRequests), approved trades list, payback card. Unlinked logins see a warning, no button. Trade notifications now deep-link to /personnel/shift-trade.
- Ranks: backend attach_ranks()/label() in requests_routes add requester_rank/partner_rank to member_requests (stored at creation + refreshed on read), /requests, /requests/mine, profile requests/incoming/upcoming.trades.other, payback names/history. Frontend `who(rank, name)` in RequestBits; ShiftTradeTab rows "Rank A ⇄ Rank B", describe(), MyRequests, partner dropdown "Rank Name · Shift · Sta", trade tags "Trade for Rank Name" (offLabel in useDayTrades).
- Off member stays rostered: markTradedOff() tags home crew (isTradedOff, coveredBy) instead of removing them on Apparatus page, On Duty, Day of Staffing. Tagged "off, trade (Rank Name covering)", dimmed, not draggable / no context menu, checkbox disabled in Apparatus dialogs, excluded from Day of Staffing totalAssigned and Apparatus crew count / below-min filter. trades_for_day skips trades whose off/working member is inactive.
- Follow-up (user saw nothing on 11/24): 11/24/2026 is a B-shift day while Dana Ortiz/Mike Chen are A shift, so the off member was never on that day's roster. Fix: POST /requests/trade now rejects a date the member's shift doesn't work (shift_on() honors tenant shift_reference_date/shift); TradeRequestDialog shows live "X Shift day" hint per date (trade-day-hint-me/partner) and disables Send on a mismatch (myShift prop from profile.assignment.shift). markTradedOff also tags a same-crew covering partner as "Trade for …". Backend tests pick dates via next_shift_day(). Demo trade left in place: Dana off 12/03 (Mike covers), Mike off 12/09 — both A days. The old 11/24 trade should be reversed by an officer.

## 2026-06 — Shift-day trade picker, day-before trade reminders (cron), rank-ordered personnel lists (testing agent iteration_75 pass; backend tests iter77/79/80/81 pass)
- ShiftDayPicker (components/requests/ShiftDayPicker.js): Popover+Calendar; only future days where the member's shift works are enabled (partner picker fully disabled until a coworker is picked). Used in TradeRequestDialog for both dates.
- Trade reminders: .emergent/crons.yml `trade-reminders` hourly → POST /api/cron/trade-reminders (Bearer WEBHOOK_CRON_SECRET from backend/.env, run_id dedupe in cron_runs, background work). send_trade_reminders(): per tenant, if local hour == 8 (morning) or 18 (evening) and tenant setting trade_reminder_morning/evening (default on) → bell notifications to both members for tomorrow's approved trades; idempotent via trade_reminders_sent (trade:date:slot). /api/cron/trade-reminders/run-now?slot=&date= for verification. Admin toggles in Settings › Leave Requests & Shift Trades (reminder-morning-switch / reminder-evening-switch).
- Rank ordering: utils/rankSort.js sortByRank (Fire Chief … Firefighter, Part-Time, Volunteer + aliases) applied to Day of Staffing station lists, On Duty station lists, Apparatus Assignments pool/dialogs.
- ShiftDayPicker days are color-coded by shift (A red / B green / C blue, matching the rest of the app) with a legend; non-selectable days dimmed. User's iPad screenshot showed the native iOS date input = stale bundle; a page reload shows the new picker.
- Trade calendar reworked: inline large calendar inside the dialog (ShiftDayButton + ShiftDayCalendar) instead of a Radix Popover (popover-in-dialog didn't take taps on iPad and clipped on short screens). Dialog sm:max-w-lg, scrollable. Days color-coded A/B/C, 48px tap targets, selecting a day closes the panel.

## 2026-06 — Battalion Chiefs may accept/approve their own trades (backend tests/test_iter82_self_approve.py 3/3 pass; UI verified)
- can_self_approve(user): role battalion_chief or admin. Profile /me returns can_self_approve_trades.
- POST /requests/{id}/accept body {approve: true} → accept + approve in one step (403 for non-BC, checked before accepting). Approval logic refactored to _approve(r, note, user).
- MyRequests: BC sees "Accept & approve" on incoming trades (trade-accept-approve-<id>) and "Approve" on their own pending trade (request-self-approve-<id>).

## 2026-06 — Reopen/edit trade requests + TBD payback day (testing agent iteration_76 pass + follow-up fixes; backend tests/test_iter83_tbd_reopen.py pass)
- TradeRequestIn.partner_date optional (None = TBD). "I don't know the payback day yet (TBD)" checkbox in dialog (trade-request-tbd). TBD shown everywhere ("works TBD"); payback tally counts only the covered leg until a day is set; profile upcoming shows "Payback day TBD"; PDF sorts TBD last.
- PUT /requests/{id} (edit_trade): requester only; statuses pending_coworker/pending/denied/approved → resets to pending_coworker, clears acceptance/decision; approved → shift_trades status "reopened" (off roster), officers notified. UI: Edit / "Reopen & resubmit" on my-request cards (request-edit-<id>), "Reopen" on approved trades (reopen-trade-<id>) on ShiftTradePage + Profile UpcomingCard; dialog edit mode with amber warning for approved.
- TBD payback: POST /requests/{id}/payback-date {date} (either member proposes; must be partner's shift day, ≠ my_date, future) → POST /requests/{id}/payback-date/confirm|decline by the other member → partner_date set on member_requests + shift_trades, officers notified. Profile returns tbd_trades (with partner_shift, i_requested, payback_proposal). UI: TbdPayback card in MyRequests (payback-propose/confirm/decline-<id>, inline ShiftDayCalendar with excludeDate).
- Profile requests now include denied (last 60 days) so they can be reopened.

## 2026-06 — Leave Management request panels broken out per shift (self-tested via screenshots)
- RequestBits: SHIFT_STYLE + ShiftGroups component (A · B · C columns, colored headers, counts, "No shift assigned" column only if needed). attach_ranks now also returns requester_shift / partner_shift.
- LeaveRequestsPanel (sick/vacation/holiday pending requests) and ShiftTradeTab (grouped by the shift of the member who is off) use ShiftGroups; recently-decided rows carry a shift dot.

## 2026-06 — Shift-colored leave date picker + work-day enforcement (backend tests/test_iter84_leave_days.py pass; UI smoke-tested)
- GET /requests/work-days?start&end → member's shift + extra scheduled days (assigned overtime_records, fill_ins ranges, approved trade coverage legs). POST /requests/leave now rejects any requested day that is neither the member's shift day nor an extra work day (check_leave_days).
- ShiftDayPicker.js: useShiftModifiers(extraDays) + ShiftLegend shared; ShiftDayCalendar supports extraDays (amber ring), minDate, note. LeaveRequestDialog uses inline picker (Day off / First+Last day when hours > 24), myShift + initialType props.
- New Personnel › Leave Request page (/personnel/leave-request, nav-leave-request): balances, Request sick/vacation/holiday buttons, MyRequests, upcoming time off. Profile › Benefit time "Request time off" uses the same dialog. Officer Leave Management add/edit/view calendars are shift-colored with a legend (officers may record leave on any date; personnel list is already filtered to the on-duty shift).

## 2026-06 — Multi-day leave requests with partial approval + status tabs (testing agent iteration_77 pass; backend tests/test_iter85_multiday_leave.py pass)
- LeaveRequestIn.days (list of shift days, non-contiguous ok) + hours = per day; stored days/hours_per_day/hours(total)/start_date/end_date(min/max)/day_status/leave_record_ids. Legacy start/end still accepted (expanded to days). request_days() helper; check_leave_days(days).
- annotate_leave_staffing → per-day day_staffing {date: {off, pending, over}}; off_count/pending_count/over_max are the worst day.
- Decision.days → _approve(only_days): one leave_record per approved day, approved_days/denied_days/day_status, hours = approved total; reverse deletes all leave_record_ids. Notification "partly approved … Not approved: …".
- UI: LeaveRequestDialog multi-select ShiftDayCalendar (multiple prop) with day chips; LeaveRequestsPanel: Pending · Approved · Denied · All tabs (leave-filter-<type>-<k>), RequestRow with DayChip checkboxes (request-day-check-<id>-<date>), DecisionButtons days prop ("Approve all N days" / "Approve n of N" / "Deny all"); reversed chips neutral. Request Calendar shows pending multi-day requests on every day.

## 2026-06 — "Awaiting approval" label + in-place leave type switch (backend tests/test_iter86_switch_type.py pass; UI verified)
- STATUS_LABEL pending → "Awaiting approval".
- POST /requests/{id}/type {leave_type}: member while pending; officers (can_approve_leave) while pending or approved (approved → old leave_records deleted, re-created under new type → balances move). P-021 rule: vacation/holiday may go negative (balance_warning returned), sick cannot (400 when short). Records type_changed_from/by/at; notifications to the other party.
- UI: LeaveTypeSwitch (request-type-switch-<id>) on member cards (pending) and officer rows (pending/approved); officer row shows "switched from X by Y".

## 2026-06 — Leave projections to shift BCs + Deputy Chiefs (backend tests/test_iter87_leave_projections.py pass; run-now verified)
- cron_routes.send_leave_projections(): hourly cron `leave-projections` (.emergent/crons.yml) → at 7 AM dept time on the FIRST day of the working shift's tour, bell notification to users whose linked personnel is a Battalion Chief on that shift (or BC-role users unlinked) and any Deputy Chief: approved vacation/holiday per day for the next two tours (_tours skips the rest of the current tour), with station, type, per-day off counts and ⚠ at/over max_off. Idempotent via leave_projection_sent (tenant:date). Link → Request Calendar for that month/shift. POST /api/cron/leave-projections/run-now?date=YYYY-MM-DD (forced) for verification.
- Demo: Dana Ortiz approved vacation 2026-12-10 left in place.

## 2026-06 — Projection settings + edit pending leave days (backend tests/test_iter88_edit_leave_projection_settings.py pass; UI verified)
- Tenant settings leave_projection_hour (0-23, default 7), leave_projection_captains, leave_projection_lieutenants (Captains/Lieutenants on the working shift added to recipients). Admin UI: Settings › Leave Requests & Shift Trades (projection-hour-select, projection-captains-switch, projection-lieutenants-switch).
- PUT /requests/{id}/leave {days, hours?, notes?}: requester only, pending only, same shift-day validation; recomputes start/end/hours; approvers notified "added …/removed …". UI: "Edit days" (leave-edit-<id>) on member cards → LeaveRequestDialog edit mode (type locked, chips prefilled, "Save changes (n days)").

## 2026-06 — Swipe-to-delete notifications under the bell (UI verified via browser automation)
- New `frontend/src/components/layout/SwipeableNotification.js`: pointer-based swipe left reveals a red Delete button (tap confirms); desktop also gets a hover trash icon per row. Reuses existing `DELETE /api/user-notifications/{id}`.
- Bell header "Clear all" now shows an inline confirm bar (Cancel / Delete all) before calling `DELETE /api/user-notifications/clear-all`; confirm resets when dropdown closes.
- Unread badge decrements when an unread notification is deleted. Shipped; not yet user-confirmed on iPad touch.

## 2026-06 — No stacking benefit time (backend tests/test_iter89_no_stacked_leave.py pass; UI verified)
- `check_no_stacked_leave` in requests_routes.py blocks POST /requests/leave and PUT /requests/{id}/leave when any day is already covered by the member's approved leave record or another pending leave request (any of vacation/holiday/sick). 400 message names the day and the existing leave ("already covered by your approved vacation").
- GET /requests/work-days now returns `taken: {date: "approved vacation" | "pending sick" ...}`; ShiftDayCalendar greys/crosses those days out (`takenDays` prop) with an "Already off (benefit time)" legend. Editing a request still allows its own days.

## 2026-06 — Marketing videos (12 MP4s, self-verified frames/loudness)
- Pipeline in `/app/marketing/` (see README): Kling v3 pro AI clips + Playwright screen recordings + OpenAI TTS VO + Lyria2 music, assembled with ffmpeg. Outputs served at `/marketing/index.html` (gallery with downloads) from `frontend/public/marketing/`.
- Six spots x (16:9, 9:16): staffing_real, staffing_ai, command_real, command_ai, problems_ai, problems_real. Demo roster used for recording was seeded then removed (`seed_demo_day.py --cleanup`).
- Shipped, not yet user-reviewed. Platform guidance for custom domain/deploy given via support agent.

## 2026-06 — Cinematic concept re-shoot (staffing_ai, command_ai)
- Keyframe-first workflow: Gemini image keyframes (white shirt, gold crossed-bugle badge + collar brass, gold A. CASTILLO plate, logo sleeve patch; BATTALION CHIEF SUV lettering) -> exact screen graphics (`render_screens.py`) perspective-composited onto the tablet (`composite_screen.py`) -> Kling v3 pro image-to-video (`gen_i2v.py`) -> per-frame SIFT/homography re-composite so screen text stays crisp (`track_screen.py`). Third shot of each spot reused from original clips. Rebuilt all 4 files.

## 2026-06 — Real-UI tablets, problems re-shoot, landing reel
- Tablets in every concept shot now show real app captures (`marketing/shoot_ui.py` -> assets/ui_worksheet_tab.png, ui_command_tab.png) composited with `screen_blend.py` (scene light map, specular-only reflections, bezel shadow, grain, softening) and a bezel ring (`device_warp.py`) so drift never shows as overflow. Command tablet shot uses first 2.6s slowed (segment speed field in build.py) because Kling drifts afterwards.
- problems_ai re-shot: English whiteboard (A/B/C SHIFT, OPEN SEAT, SICK, TRADE?) + tablet-on-table with real worksheet; sunrise aerial retained.
- Landing page: `components/landing/PlatformReel.js` section (4 spots, posters at /marketing/posters, mute toggle, auto-advance) inserted before Features.

## 2026-06 — Concept spots v3 (realistic)
- Chief is now the man from the uploaded intro video (keyframes/chief_ref.jpg), white shirt, gold crossed-bugle badge (left chest) + collar brass, gold plate A. COSTELLO (plate re-lettered in PIL on the landscape keyframe). Tablet shots generated with a PLAIN navy screen, then real portrait/landscape worksheet captures composited per frame with occlusion handling (`PLAIN_SCREEN=1`, screen_blend.occluders) + anti-alias pre-shrink (device_warp).
- command_ai: no tablet anywhere — SUV (BATTALION CHIEF) -> IC on radio pointing at the fire -> firefighters making entry (all i2v from realistic keyframes). problems_ai ends on STATION 1 aerial. Film grade (desat/vignette/grain) on all generated footage. fal_media retries 502/503.

## 2026-06 — Cinematic spots v4: no tablets anywhere
- staffing_ai = chief (Costello, white shirt) with coffee at dawn -> handshake in the bay -> sunrise crew boarding (i2v from photoreal keyframes s3_table/s3_bay/s5_sunrise). problems_ai middle shot = lieutenant wiping the whiteboard (s3_wipe). command_ai unchanged (SUV / IC on radio / entry). All text English, app footage already °F/mph. Tracking/compositing scripts retained but unused.

## 2026-06 — Pre-publish purge (marketing/purge_preview.py)
- Deleted all test personnel/users except 100001 Admin and 123456 Aj Castillo; wiped requests, leave, trades, notifications, worksheet/apparatus/fill-in history, alerts, cron/webhook logs, voice logs, part-time, imports. Kept stations/battalions/tenant settings/platform settings/tactical settings/deployment roster+history/reference caches. Backup gz in /app/memory/backups.

## 2026-06 — Bereavement / Military / Maternity leave (P-021) — backend tests/test_iter90_special_leave.py 3 passed; hub tab screenshot-verified
- LEAVE_TYPES += bereavement, military, maternity (SPECIAL_TYPES). District-paid: no balance deduction (overtime_routes create_leave_record only debits vacation/holiday/sick). Never count toward max-off (calendar annotations + projection ⚠ flag) but DO appear in projections and as taken days.
- Bereavement: relationship must be immediate family (incl. spouse side) else 400 pointing to holiday/vacation; service_date required; days limited to day before/of/after service. Military: orders_note required; cap 15 workdays per fiscal year (Oct 1–Sep 30) counting approved + pending. Maternity: dates + note. Switching type restricted to vacation/holiday/sick.
- UI: RequestDialogs type list + bereavement/military fields; Personnel → Leave Request buttons; Leave Management hub tab "Bereavement · Military · Maternity" (LeaveRequestsPanel leaveType=other) shows relationship/service date/orders on cards. Document upload NOT built (note only).
- Lesson: DELETE /personnel soft-deactivates; tests must hard-delete TEST_ docs afterwards.

## 2026-06 — Special Leave tab · worksheet Scheduled Other · optional documents (backend tests/test_iter91_leave_documents.py passed; frontend test_reports/iteration_78.json all pass)
- Hub tab renamed "Special Leave" (between Holiday and Shift Trade) with hint line; approvals happen there (LeaveRequestsPanel leaveType=other).
- Daily Worksheet: approved bereavement/military/maternity leave records for the selected date/shift add to "Scheduled Other (-)" (manual value + auto count) in StaffingGrid; RemarksPanel Remarks/Notes tab auto-shows "Scheduled Other — Special Leave" lines ("<Rank Name> is off on <type> leave under Scheduled Other (24 hrs) · shift · station").
- Optional supporting document (PDF/JPG/PNG/HEIC/WebP, 10 MB, max 3) on special-leave requests via Emergent Object Storage (platform_routes put/get_object): POST/GET/DELETE /api/requests/{id}/documents[/{doc_id}]; storage_path never returned. UI: file input in LeaveRequestDialog (uploaded after create), RequestDocuments chip/add/remove in MyRequests and the BC panel. Not mandatory — member may email BC instead.
- Still open: outbound email to BC on submission (user says email is optional path, not built).
- 2026-06: Removed the "Untick a day to approve only part…" helper line from leave request cards (all tabs) per user; per-day checkboxes still work.
- 2026-06: iOS Safari fix — native date/time inputs reset (-webkit-appearance:none, min-width:0, max-width:100%) in index.css so "Date of service" no longer overflows the bereavement box; grid cells min-w-0.

## 2026-06 — FMLA-offered flag + maternity pay source (backend tests/test_iter92_fmla_maternity_pay.py 3 passed; UI smoke-tested member + BC)
- Sick & maternity requests carry `fmla_offered` (member checkbox under "Note to the Chief"; member may change while pending, officer any time before denial via POST /api/requests/{id}/fmla). Shown as a green "FMLA offered to member" chip on BC cards and My Requests with who marked it.
- Maternity requires `pay_source` ∈ sick/vacation/holiday/unpaid ("Paid from" dropdown with shifts-left). Leave records keep leave_type=maternity (+pay_source) so it stays under Special Leave / Scheduled Other and never counts toward max off; create/delete_leave_record debit/credit the pay_source bank. Sick can't go negative (blocked at request/switch); vacation/holiday follow pto allow-negative settings.
- POST /api/requests/{id}/pay-source: member while pending, BC while pending or approved (records re-booked, balances move; "unpaid" credits everything back). PaySourceSwitch/FmlaToggle in components/requests/SpecialLeaveControls.js.
- Bug fixed along the way: delete_leave_record used to credit `<type>_current_balance` for any type (would have created military_current_balance); now banks only.

## 2026-06 — Military member flag + fiscal-year counter (tests iter90 (4 incl. new counter test) + iter92 pass; UI screenshot-verified)
- Personnel.is_military (Create/Update too). Tools › Personnel Management PTO section has a "Military member" switch (data-testid military-member-switch). Aj Castillo (123456) flagged military in preview.
- requests_routes.military_counter(pid, user, on_day): FY Oct 1–Sep 30, allowance 15, used (approved leave_records) / pending / remaining; resets automatically by FY math. Military requests require the flag (400 pointing to Personnel Management) and the counter.
- Surfaces: profile /api/profile/me balances.military (only when flagged) → BenefitTime 4th card "Military" (benefit-military / -remaining); compact line in the request dialog (military-counter-compact) and on BC request rows (military_counter annotated by attach_ranks). "Request military" button + dropdown option hidden for non-military members.

## 2026-06 — Training leave · Special Leave Management · FMLA? designation · military over-cap · FMLA report (backend tests/test_iter93 4 passed + iter90-92 8 passed; frontend test_reports/iteration_79.json all 7 flows pass)
- Training (special type): training_desc/start/end HH:MM required; hours auto in 2-hr blocks (trainingHours in RequestDialogs, editable, min/step 2). Approvers: TRAINING_APPROVERS = admin + battalion_chief (require_decider / can_approve_training). Worksheet: Scheduled Other (-) + Remarks line "is out for training — X · left station HH:MM, back on duty HH:MM" (parsed from record notes).
- POST /api/requests/leave/on-behalf (can_approve_leave; special types only; past dates allowed; approved immediately via _approve, on_behalf/entered_by). UI: components/requests/SpecialLeaveManagement.js on the Special Leave tab (member select, type fields, ShiftDayCalendar allowPast, records list with delete + maternity FMLA?).
- Leave Request page: subtitle "Benefit Request Time Off. You are assigned to Fire Station N, X Shift." + Benefit Leave / Special Leave sections.
- FMLA designation: leave_records.fmla + member_requests.fmla_used. POST /api/requests/{id}/fmla-used (officers; sick/vacation/holiday/maternity) and PUT /api/leave-records/{id}/fmla (syncs back to request). Worksheet StaffingGrid buckets fmla → 'FMLA (-)' (manual + auto), RemarksPanel "FMLA" section; annotate_leave_staffing excludes fmla records/requests from max-off. Benefit time still deducted. Records table in LeaveManagementPage has FMLA? column; request cards FmlaUsedToggle; window event 'leave-records-changed' keeps panel in sync.
- Military over-cap: LeaveRequestIn.overflow_source (vacation/holiday/unpaid) required when days > remaining; day_pay_sources {date: source} on request; approve passes per-day pay_source; create/delete_leave_record bank logic covers military pay_source; military_counter counts only records with pay_source None/"military".
- GET /api/requests/fmla-report?start_date&end_date → rows (requests of FMLA_USED_TYPES + unlinked fmla records). UI pages/FmlaReportPage.js at /reports/fmla, link from Reports header, CSV export.
- Bereavement service_date no longer uses check_dates (past allowed for on-behalf); must be ≥ first leave day − 1.

## 2026-06 — "+ Add Sick / Vacation / Holiday" now goes through the request pipeline (tests/test_iter94 2 passed + iter93 4 passed; UI verified)
- LeaveManagementPage.handleAddRecord → POST /api/requests/leave/on-behalf (benefit types now allowed; approve=false leaves it pending; end_date expands start..end to the member's work days via work_days_between; 'denied' status blocked with a hint). Raw POST /api/leave-records still exists for internal use by _approve.
- check_no_stacked_leave(who=member name) blocks a BC entry on a day already covered by any leave (approved or pending), and members can't stack on BC entries.
- Entries show in the approved "requests from members" panel under their type with "entered by X" chip (data-testid entered-by-<id>) + "approved by Y"; record notes say "(entered by X on the member's behalf)". Panel refreshes via 'leave-records-changed' event.
- 2026-06 fix: cancel_request ownership now matches by requester_personnel_id too (BC-entered requests have requester_user_id=None) — members can cancel a pending BC entry; approved ones get "ask your Battalion Chief to reverse it". Test in test_iter94.

## 2026-06 — Tactical board: divisions over assignments + outside-agency requests (tests/test_iter95 2 passed; UI verified)
- groups[].parent_id (one level): PATCH /api/tactical/incidents/{id}/groups/{gid} {parent_id} / {clear_parent:true}; staging never nests; deleting a division frees children. UI: PlacementMenu (Layers icon, data-testid group-place-<gid>) on each column; DivisionBlock.js renders a division with its "direct" column + nested assignment columns, collapsible to a summary tile (division-toggle-<gid>); focus view works on a division.
- agency_requests {le_traffic|fire_marshal|red_cross: {step requested|on_scene, requested_at, on_scene_at, by}} via POST /requests/{key}/toggle (3-step cycle, timeline entries). UI AgencyRequests.js chips under the benchmarks on structure + MVC boards (hidden on brush/hazmat).
- 2026-06 Reorder columns: POST /api/tactical/incidents/{id}/groups/reorder {order:[sibling ids]} (same level only, renumbers only the listed slots; Staging stays). UI: grip (HTML5 drag onto another column/block, desktop) + Arrange menu (Layers icon → Move left / Move right / Place under / Stand alone) on columns and division blocks; nested assignment columns reorder within their division. Test in test_iter95 (3 passed).
- 2026-06 Whole-column drag: components/tactical/useColumnDrag.js (HTML5 drag on headers for mouse; press-and-hold 200ms + slide for touch, auto-scrolls board, ghost "<name> → drop on a column"); GroupColumn/DivisionBlock take colDrag; unit-drop and column-drop handlers composed by dataTransfer type; disabled in focus view / read-only; grip removed, Arrange menu Move left/right kept.
- 2026-06 Standard (structure) template order: Staging, Division A–D, Fire Attack, Search & Rescue, Ventilation, Water Supply, RIT, Rehab, Medical. Applies to new incidents; existing boards keep their saved order.
- 2026-06 Unit function dropdown: UnitCard FunctionSelect (native <select>, data-testid unit-function-<uid>) shown on any unit assigned to a group — picks Fire Attack / Backup Line / Primary Search / Secondary Search / Ventilation / Water Supply / Exposure Protection / Utilities / Forcible Entry / Salvage / Overhaul / RIT / Rehab / Medical → POST units/{id}/task. Custom text still via menu dialog. usePersonDrag ignores touches starting on select/input/combobox. "Fire Attack" column removed from the standard template (now Staging, Div A–D, Search & Rescue, Ventilation, Water Supply, RIT, Rehab, Medical).
- 2026-06 ICS expansion positions beside the IC (tests/test_iter96_ics_positions.py 3 passed; UI verified): POST /api/tactical/incidents/{id}/positions/{operations|safety|accountability|pio} {unit_id} or {name}; {} clears. Stored in incident.ics_positions[key] = {name, unit_id, since, by}; every assign/transfer/clear is a "command" timeline entry (e.g. "OPERATIONS — Battalion 2 assigned"). UI: components/tactical/IcsPositions.js (exports PositionSlot) rendered in IncidentHeader under "Board opened by" — dropdown of non-released units on the incident + "Other — type a name" + Clear (data-testid position-<key>, position-<key>-name, position-<key>-menu, position-<key>-other, position-<key>-clear). Agent-tested, awaiting user confirmation.
- 2026-06 Positions on print + ICS 201: services/hazmat_worksheet.ic_line appends "Ops: … · Safety: … · Accountability: … · PIO/Liaison: …" (all four worksheet PDFs). ics_forms_routes.org_fields fills ICS 201 box 9 (Incident Commanders ← command unit / opener, Operations Section Chief_2, Safety Officer, Public Information Officer + Liaison Officer ← pio, Accountability → "9 Current Organization…" notes field); with_board_staff merges live board values into blank boxes of a saved 201 on GET and filled.pdf (typed values win).
- 2026-06 Safety Officer vacancy prompt: components/tactical/SafetyOfficerPrompt.js (under MaydayBanner on TacticalWorksheetPage) — alarm ≥ 2 with no ics_positions.safety → amber banner with inline Safety Officer PositionSlot + "Not now" (data-testid safety-officer-prompt, safety-officer-prompt-dismiss); one chime + Chief line per alarm level; dismissal holds until the alarm climbs. Hidden for view-only / closed boards.
- 2026-06 Tap Out confirmation: IncidentHeader AlertDialog "You are about to tap out this incident" (data-testid tap-out-dialog / tap-out-cancel / tap-out-confirm) before POST /tap-out.
- 2026-06 PAR from any device (tests/test_iter97_par_any_device.py 1 passed; 2-device browser run verified): par/{run}/unit, mark-all, complete now accept any signed-in member while a run is open (par/start stays Lt+). Marks store `by`, completion stores `completed_by`. Frontend: TacticalWorksheetPage act() lets view-only users through for /par/* (not /par/start) while a run is open; ParRunner viewOnly prop skips auto-start; header shows "PAR in progress — help" (par-join-btn) to watchers, live "PAR x/y accounted · n missing" (par-live-progress) for all, and flashes the header red (data-par-missed) while an open run has a missed unit. ParResultAnnouncer (IC devices only): Chief reads the result when a run completed by someone else lands. Note: DELETE /api/users/{id} 404s for personnel-created users — tests use /permanent.
- 2026-06 PAR by Division (tests/test_iter97 2 passed; browser verified focused + IC views): PAR run units now carry group_id + division_id (parent of nested assignment group). POST /par/{run}/group/{group_id} {status ok|pending} marks the division's direct units + nested-group units (any signed-in member; timeline "PAR — Division A: 2/2 accounted"). ParRunner groups tiles into sections (Command / top-level groups / On scene) each with "<name> all accounted" (par-group-ok-<gid>) / Reset; with ?focus=<gid> (Division view) it shows only that division's companies, title "PAR — Division A", no bulk/complete/history (par-runner data-focus).
- 2026-06 Division PAR nudge (2-device browser verified): components/tactical/DivisionParNudge.js rendered in Board when ?focus=<gid>. When a new open PAR run arrives over the live feed and the division still has pending companies → navigator.vibrate + chime + Chief "PAR. Division A, answer for your companies." once per run, plus a pulsing banner (division-par-nudge, data-pending) with "Answer PAR" (division-par-answer-btn) opening the focused ParRunner; banner clears when all the division's companies are answered or the run completes. A PAR already open when the view loads shows the banner without buzzing.
- 2026-06 Division officer login link (tests/test_iter98_division_landing.py 1 passed; browser verified QR dialog, deep-link login, auto-landing): components/tactical/DivisionQr.js (qrcode.react) — QR icon on every top-level group/division header (group-qr-<gid>) opens a dialog with a QR + copyable link to /command/tactical?id=<inc>&focus=<gid>. App.js ProtectedRoute now passes state.from to /login and AfterLoginRedirect / LoginPage honour it (deep links survive login; plain login unchanged). GET /api/tactical/my-division → {incident_id, group_id, group_name, unit, number} when the member's personnel id is on the crew of a division's supervisor_unit_id on an active board (else null); TacticalWorksheetPage opens that view automatically once per visit when loaded without ?id (toast explains, "Full board"/back are not trapped).
- 2026-06 NIOSH Pocket Guide opens on the identified product (niosh regression 12 passed; browser verified Chlorine p.89 / voice "ammonia" p.45 / "UN1017" p.89): IrpgPhone.PocketGuidePhone — numeric target sets the page immediately (no page-1 flash while the 6 MB PDF loads), `resolve` may be async, text-search hits ranked chemical-title page → chemical section → front matter, optional `badge` chip (★ CHLORINE · P.89, niosh-product-chip). NioshStrip resolves voice/typed targets through GET /tactical/niosh (name or UN) before falling back to text search. niosh_service: QUALIFIERS now strip gas/gases/vapors/fumes ("Chlorine gas" → Chlorine); fuzzy fallback ignores parenthesised name parts ("Natural gas" no longer → Graphite (natural)).
- 2026-06 Hazmat Group organization — FOG-style positions + checklists (tests/test_iter99_hazmat_org.py 3 passed; browser verified assign, dialog tick, role view, settings editor + live refresh). Existing hazmat worksheet blocks untouched; new Block "Hazmat Group organization" (hz-org-block) at the top of HazmatPanel. Positions: hmgs/entry/backup/decon/research/hmso/access (labels in services/hazmat_worksheet.HAZMAT_POSITIONS, imported by routes). POST /incidents/{id}/hazmat/positions/{key} (Lt+; shared assign_position helper with ICS slots; timeline "HAZMAT ENTRY TEAM LEADER — X assigned") stored at hazmat.positions. Checklists: DEFAULT_HAZMAT_CHECKLISTS (our plain-language wording, FOG order), Admin/BC override via PUT /tactical/settings {hazmat_checklists: {key: [items]}} ([] = built-in), GET /tactical/hazmat/checklists returns positions/effective/defaults. POST /incidents/{id}/hazmat/checks/{key}/{idx} {done} — any signed-in member (view-only act() lets /hazmat/checks/ through); stored hazmat.checks[key][idx] = {at, by}; timeline "Decon Leader: ✓ item". UI: HazmatOrg.js (PositionSlot basePath="/hazmat/positions", checklist dialog hz-pos-checklist-<key>, device button hz-pos-device-<key>), HazmatChecklist.js (useHazmatChecklists hook refetches on 'hazmat-checklists-changed'), HazmatRoleView.js (?role=<key> own-device view: holder, product/UN/level/PPE strip, checklist, Full board), HazmatChecklistEditor.js in BoardSettingsDialog. Printed hazmat worksheet: "HAZMAT GROUP — POSITIONS (FOG)" table (holder + time + items done) above benchmarks when any position/tick exists.
- 2026-06 Wildland live map, Phases 1+2 (tests/test_iter100_wildland_map.py 3 passed; browser verified topo/aerial, simulated GPS share, LCES marker place/remove, wind chip). New routes/geo_routes.py (prefix /api/tactical): POST/GET /incidents/{id}/locations + DELETE /locations/me (any signed-in member; collection tactical_locations {incident_id,user_id,name,unit(from crew membership),last,trail≤240,sharing}; stale >120 s; websocket events tactical_location / tactical_location_stop; deleted with the incident), POST/DELETE /incidents/{id}/markers (Lt+; incident.map_markers, types lookout/escape_route/safety_zone/anchor/drop_point/origin/spot_fire/hazard/water/helispot; returns public incident; timeline note), GET /geo/perimeters (NIFC WFIGS current perimeters GeoJSON, 10-min cache), GET /geo/hotspots (NASA FIRMS, merges VIIRS NOAA-21 + NOAA-20 + S-NPP NRT 24 h CSV→GeoJSON — S-NPP feed lags days at times; FIRMS_MAP_KEY saved 2026-06, else {available:false}). Frontend: maplibre-gl (import * as maplibregl), components/tactical/mapLayers.js (USGS topo/imagery rasters, overlays, parseWind), WildlandMap.js (Block "Live map" at top of BrushPanel; basemap toggle, layer toggles, LCES placing toolbar with prompt label, crew dots coloured by group with trails/popups, marker list, Share my location button), useLocationShare.js (watchPosition 15 s / 20 m throttle, 60 s heartbeat, screen wake-lock, localStorage offline queue replayed on 'online'). CSS in index.css (.bc-crew-dot, .bc-map-marker, dark popups). FIRMS key verified live (51 detections near LA, 19 near San Antonio).
- 2026-06 Offline map tiles (browser verified: 104-tile download, "Offline ready", topo drew from cache with the browser offline): components/tactical/tileCache.js — maplibre addProtocol('cached') serves USGS tiles from Cache Storage 'bc360-map-tiles-v1' first, network second, and stores anything viewed online; tileUrls/downloadArea (6 parallel fetches, abortable, navigator.storage.persist) + per-incident meta in localStorage. mapLayers.styleFor prefixes tiles with cached://. OfflineTiles.js dialog on the map toolbar (map-offline-btn, offline-radius-8/16/32, offline-zoom-14/15/16, offline-layer-topo/imagery, offline-estimate, offline-download/cancel/clear, offline-meta/stats). Crew dots/perimeters/heat still need a connection; the app shell itself is not offline-cached (no service worker) — the board must already be open when coverage drops.
- 2026-06 Offline app shell (browser verified: SW active; airplane-mode reload of a brush board rendered header, panel, map from cache; incident list cached; mutation shows "No signal — change not saved"): public/sw.js registered from src/index.js (secure contexts only). Caches bc360-sw-v1-shell (navigations network-first → cached "/", static assets stale-while-revalidate) and bc360-sw-v1-data (GET /api/auth/me, /api/tactical/**, /api/stations, tenant settings — network-first, last good copy offline, cache key without auth header; 503 {detail:"offline"} when nothing cached). Non-GET, websockets and PDFs are never cached. public/manifest.json + apple-mobile-web-app meta in index.html (title "BC Staffing 360", start_url /command/tactical, icon medina-logo.png — swap for a product icon before launch). AuthContext: /api/auth/me network failure no longer logs out (only 401/403); last user cached in localStorage bc360-user. useIncident: offline-aware error toast.
- 2026-06 Crew dot label fix: worksheet_units roster fallback (no seating assignments that day) now seats ranks containing "Chief" on the station's Battalion/BC/Chief/Command/Car vehicle and everyone else on the primary rig (Aj → Battalion 15, not Engine 15). Live map: "Riding as" select (map-riding-as: today's rig / any unit on the board / just my name) → Ping.unit_id override, pinned on the tactical_locations doc (unit_pinned) so later pings keep it; "" = name only.
- PARKED (user: "Let's come back to this. Remind me") — True background GPS tracking. Web/PWA cannot track with the iPhone locked (iOS limit; expect 1–3 min then stale). Options presented: A) companion tracker app (Traccar Client or OwnTracks) → new backend receiver endpoint keyed by per-member device code + QR in profile, dots visible only while on an active board (recommended); B) native Capacitor shell + background-location plugin (needs Mac/Xcode + Apple Developer account to ship); or both. User has not chosen yet — re-ask the three questions (approach, tracker app, visibility rule) when they return.

- 2026-06 Tour carry-over follow-up — open seats + officer scope (tests/test_iter101_open_seats.py 3 passed; browser verified chip, station badge, "Staffing OK"). Day 1 → Day 2 mirror already existed (staffing_routes.carry_over_to_day2). New services/seat_reconcile.py `reconcile_open_seats(date, scope, assigns)` runs on GET /api/apparatus-assignments?date= and in tactical worksheet_units (dates ≥ yesterday UTC): a seated member with APPROVED leave or an approved trade that day is removed from personnel_ids/position_assignments and stored in `open_seats[] {personnel_id,name,rank,position,reason(Sick/Vacation/…/Shift trade),covering_personnel_id,covering_name,since}`; cancelled leave puts them back in their letter; seat auto-clears when the covering member or anyone in that letter is seated. DELETE /api/apparatus-assignments/{id}/open-seats/{pid} (Lt+) = "Staffing OK" (dept running short). PUT drops open_seats entries for ids being re-seated. Station scope: `assert_station_access` — Lt/Capt only at their own station (user.station_id or personnel by payroll), BC/Admin anywhere; DELETE assignment now Lt+ too (was BC/Admin). UI ApparatusPage: OpenSeatChip (components/dashboard/OpenSeatChip.js: amber dashed chip, struck name, reason, NEEDS FILL, "Seat <covering>" for trades, "Staffing OK"), station header badge "<n> seat(s) to fill" (station-open-seats-<sid>), hint text updated, edit/delete/Add-station list hidden for other stations when Lt/Capt. NOTE: Aj has approved maternity records on 2026-11-13/14 and 11-25/26 (user data) and Lauren Simpson is seated on Ladder 10 on 11-25 (+ mirror 11-26) — leave them alone.
- 2026-06 Hazmat position → column officer mirror (tests/test_iter102_hazmat_column_officer.py 3 passed; iter99 timeline assertion loosened to startswith). set_hazmat_position passes a `mirror` callback into assign_position: holder becomes `supervisor`/`supervisor_unit_id` of the matching board column (hazmat_column keyword map: hmgs/entry→"Hazmat Group / Entry", backup→RIT/Backup, decon→Decon, research→Research & Monitoring, access→Site Access / Isolation; hmso has no column). Board units move into the column (chief units stay); HMGS keeps the Hazmat Group column over the Entry Leader; clearing the position clears the column officer only if that holder still sits there. Timeline text gets "; <Column> officer" suffix.
- 2026-06 Wildland heat UX: chip shows "Heat (n · nearest X mi DIR)", "Zoom to heat" fits incident+detections, tap a dot → popup (satellite, UTC time, FRP MW, confidence, distance/bearing). headingTo() in mapLayers.js. Search radius is km=120 (~75 mi).
- 2026-06 Landing: PlatformReel shows only Command With Confidence video with user-supplied copy; features grid gained "Command Tactical Worksheets" (7 cards). Competitor PDF at /competitor-stationboss.pdf (marketing/build_competitor_pdf.py).
- 2026-06 PER-TENANT FEATURE SWITCHES (user: every leave type / staffing module / command board individually; SUPER ADMIN ONLY may flip; Career / Combination / Volunteer presets). backend/features.py: FEATURE_CATALOG (21 keys: fmla, military, bereavement, maternity, training_leave, shift_trades, leave_calendar, apparatus_assignments, fill_ins, overtime, part_time, volunteers, deployments, min_staffing_alerts, tactical_structure, tactical_hazmat, tactical_wildland, tactical_vehicle_rescue, ics_forms, chief_voice, reports), PRESETS, effective_features (missing key = ON), feature_gate(key, writes_only) router/route dependency, require_feature(user,key) inline. Stored at tenant.settings.features. Routes: GET /api/tenants/features/catalog (SA), GET /api/tenants/features (own effective), GET/PUT /api/tenants/{id}/features (SA; unknown key 400). Onboard accepts preset + features. Gates: FMLA endpoints + fmla_offered stripped; leave types via LEAVE_FEATURE in request_leave/on-behalf; POST /requests/trade; create_incident via BOARD_FEATURE; overtime POST/PUT; apparatus POST; routers deployments/part-time/volunteers/fill-ins/ics-forms = writes_only (GETs still load), reports + voice-command = full. Frontend: context/FeaturesContext.js (FeaturesProvider, useFeatures().has, Feature, ROUTE_FEATURES + FeatureGuard redirect w/ single toast), Navbar on(path) wrappers desktop+mobile, RequestDialogs LEAVE_TYPE_FEATURE + FMLA checkbox, LeaveRequestPage special buttons, SpecialLeaveManagement types, Fmla toggles, LeaveManagementPage FMLA? column, ReportsPage link, StaffingGrid ROW_FEATURE rows, StartIncidentCard templates, ProfilePage trade buttons, App.js ChiefLauncher/MinStaffingAlertListener. Super admin UI: components/admin/TenantFeatures.js (FeatureSwitches + TenantFeaturesDialog, features-btn-<subdomain> on tenant row), wizard Features step (case 3) + Review badges; wizard dialog now scrolls (max-h-[90vh]). Tests: test_iter103 (4) + test_iter104 (5, by testing agent) pass; frontend test_reports/iteration_80.json all pass. All 21 switches ON for tenant-medina-county.
- 2026-06 BENEFIT-TIME SWITCHES + CUSTOM LEAVE TYPES (super admin only). features.py: leave_vacation / leave_holiday / leave_sick switches (catalog now 25 keys incl. station_display); BUILTIN_BANKS, BANK_FEATURE, slug_key, custom_leave_types(tid), bank_types(user). tenant.settings.custom_leave_types [{key custom_<slug>, label, annual_hours, allow_negative}] via PUT /api/tenants/{id}/leave-types (SA; reserved names 400; new type seeds <key>_current_balance on all personnel; removed type $unsets it). GET /api/tenants/features + /{id}/features return custom_leave_types. requests_routes.check_leave_type (built-ins need their switch; customs must exist). overtime_routes.create_leave_record deducts custom banks (<key>_current_balance), floors at 0 unless allow_negative, and now stores LeaveRecord.deducted_hours; delete credits back deducted_hours (fixes inflation bug found by testing agent). PersonnelBase.custom_balances (model_validator collects custom_*_current_balance). profile balances include custom banks. Frontend: FeaturesContext customLeaveTypes/bankOptions/leaveLabel; RequestDialogs + LeaveRequestPage buttons use bankOptions; BenefitTime cards; StaffingGrid dynamic rows (custom "LABEL (-)" after SICK, built-ins gated); TenantFeatures.LeaveTypesEditor inside super-admin dialog. Tests: iter105 (2), iter107 (1, testing agent), all pass.
- 2026-06 STATION DISPLAY BOARDS. routes/display_routes.py: officer router (gated station_display writes_only) — GET/POST /api/display/links (BC/Admin; one link per station, POST again rotates code "<station#>-XXXX", token never returned), DELETE revokes (TVs 401 → claim screen); GET/POST/DELETE /api/display/announcements (Lt+; station_id null = all; expires after `hours`). tv_router (NO auth): POST /api/display/claim {code, station} → token (station must match code prefix; 10 bad tries / 15 min per station → 429), GET /api/display/board?token= → department, station, shift, tour_day, apparatus[{name,riders(pos-sorted),open_seats,carried}], unseated, off_today (seat_reconcile.off_duty_map), announcements, incidents (active tactical, units with status assigned/staging/command, our_units), weather (weather_routes.get_weather_forecast tenant location). Frontend: /display/:station public (pages/StationDisplayPage.js, token in localStorage bc360-display-<n>, polls 20 s, red pulsing incident banner, .display-root CSS in index.css); /battalion-chief/displays (pages/battalion-chief/StationDisplaysPage.js: announcements composer + per-station link/code/rotate/revoke); Navbar "Station Display Boards" (nav-displays). Station 15 has a live link in preview. Tests iter106 (2) pass; testing agent iteration_81 all flows pass. TODO (user said "soon"): other units on incidents / in service across the department.
- NOTE 2026-06: the user's Castroville (800 Madrid St) tactical incident no longer exists in preview DB — not deleted by agent tests (iteration_81 confirmed); likely removed by the user. Aj's stray custom_kelly_day balance (72) from test runs was unset.
- 2026-06 Two-level Station Display switch. features.ADMIN_TOGGLEABLE=("station_display",): effective = super-admin switch AND tenant.settings.admin_toggles[key] (default true); available_features() = SA only. GET /api/tenants/features adds admin_toggles[{key,label,available,enabled}]. PUT /api/tenants/settings/admin-toggles {toggles} — department Admin (or SA) only; turning on while SA has it unavailable → 403; non-toggleable key → 400. SettingsPage (Tools → Admin Settings) "Department Features" card (admin only, data-testid dept-feature-toggle-station_display; disabled with hint when not available). Super-admin dialog row shows the "Admin can toggle" hint. Verified by API + browser; nav link hides immediately when off.
- 2026-06 Feature switch `weather_widget` ("Weather on the Daily Worksheet", staffing group) — DashboardPage wraps <WeatherWidget/> in <Feature k="weather_widget">. Catalog now 26 keys; test_iter104 KEYS list is generated from features.FEATURE_KEYS. Verified off/on in browser. Station TV + wildland map weather unaffected.
- 2026-06 PER-TENANT SHIFT ROTATION (super admin only; user: 48/96, 24/48, 24/72, Kelly, 24/24/24/120 + fully custom; 4th shift goldenrod; color wheel; paydays underlined; apply now OR from a chosen date (both offered); 24-hr shifts don't carry riders unless SA switch on). backend/shift_schedule.py: PRESETS (cycle = one shift letter per day; kelly = A,C,A,B,A,B,C,B,C; 24_24_24_120 = A,B,A,B,C,D,C,D), schedule_of(settings) (falls back to legacy shift_reference_date/shift → 48/96), pattern_for/shift_for_date/tour_info{shift,day,length}/next_tour_day/is_payday/validate_cycle/rotate, in-memory per-tenant cache (load_cache at startup, refresh_cache on save; auth.get_shift_for_date(date, tenant_id) delegates — ALL call sites now pass tenant_id/scope). Stored at tenant.settings.shift_schedule {patterns[{effective_from|null, preset, cycle(rotated so anchor_shift Day1 = index 0), anchor_date, anchor_shift}], colors{A..F hex}, paydays{enabled,frequency weekly|biweekly|semimonthly|monthly, reference_date}, carry_over_24hr}; settings.shifts + legacy refs kept in sync (only for apply_mode=now). Routes (SA): GET /api/tenants/shift-schedule/presets, GET/PUT /api/tenants/{id}/shift-schedule (body {pattern{preset,cycle,anchor_date,anchor_shift,apply_mode now|from_date,effective_from}, colors(merged), paydays, carry_over_24hr}; 400s on bad letters/anchor/frequency); GET /api/tenants/settings/timezone returns shift_schedule; PUT settings/timezone no longer edits reference fields from the UI (TimezoneSettings is read-only summary shift-rotation-summary). Onboard accepts shift_preset/shift_cycle/shift_anchor_date/shift_anchor_shift (wizard Structure step). staffing_routes.carry_over_to_day2 → next_tour_day (Day n→n+1 of the same tour; 24-hr shift → next duty day only when carry_over_24hr). display_routes/cron_routes/requests_routes.shift_on use shift_schedule. Frontend: utils/shiftSchedule.js (setActiveSchedule, shiftForDate, tourInfo, isPayday, shiftList, shiftColor, applyShiftCssVars → CSS vars --shift-A..F; classes .shift-badge-X/.shift-soft-X/.shift-day-X/.payday-day in index.css), TimezoneContext (fixed: derives isAuthenticated from token — previously never fetched settings) exposes getShiftForDate/getTourInfo/getShiftDay/isPayday/shifts/shiftColor/shiftSchedule; StaffingContext consumes it (+currentTourLength); tourUtils delegates. ShiftCalendar/ShiftDayPicker/useShiftModifiers build modifiers per letter + payday (underline only — no "15 Payday" legend sample, removed at user request); ~20 hardcoded A/B/C color maps replaced with shiftBadgeClass/shiftSoftClass; shift dropdowns (Personnel/User/PartTime/LeaveCalendar) list shifts from the rotation. Super admin: components/admin/ShiftScheduleDialog.js (shift-schedule-btn-<subdomain>, 3-week preview strip, change switch, preset/custom cycle/anchor/apply mode, color wheel + swatches, paydays, carry-24). Tests: tests/test_iter107_shift_schedule.py 10 passed; regression iter101/103/106 pass; testing agent test_reports/iteration_82.json all flows pass. Medina restored to 48/96 C on 2026-03-24, default colors, paydays off.
- 2026-06 DAILY STATION LOG + OFFICER TAB (user choices: new top-level OFFICER dropdown with Apparatus Assignments moved from Battalion Chief + Daily Officer Log; visible/writable for admin, chiefs (rank contains Chief), Lt/Capt, Engineers and personnel flagged can_ride_officer (own station only for non-chiefs); editable timestamped entries; open equipment items roll forward (super-admin switch); PDF per station per shift day or date range). backend/routes/station_log_routes.py (/api/station-log: GET access, GET/POST entries, PUT/DELETE entries/{id}, POST entries/{id}/resolve, GET pdf — reportlab; router gated by feature `station_log` writes_only; `station_log_carry` controls open_items). Collection station_log_entries {id,tenant_id,station_id,date,shift,time HH:MM dept-local,category event|visitor|equipment|training|maintenance|other,text,author,author_id,created_at,updated_at,edited_by,resolved(None unless equipment),resolved_at,resolved_by}. models.PersonnelBase/Create/Update.can_ride_officer. features catalog now 28 keys (station_log, station_log_carry in admin group). Frontend: pages/officer/StationLogPage.js (station select, date nav, open-items strip, inline edit rows, composer pills, PrintDialog), Navbar OFFICER dropdown (officer-dropdown; officerAccess from /station-log/access) desktop+mobile, routes /officer/apparatus + /officer/station-log (+ redirect from /battalion-chief/apparatus; DepartmentBoard/TourProjections/MinStaffing alerts navigate to /officer/apparatus), ROUTE_FEATURES, DashboardPage shortcut link (dashboard-station-log-link), PersonnelManagementPage "Approved to ride officer" switch (ride-officer-switch). Tests: tests/test_iter108_station_log.py 7 passed + tester's tests/test_iter109_station_log_roles.py 6 passed; test_iter104 KEYS updated; testing agent iteration_83 all pass (fixed: can_ride_officer missing from PersonnelCreate/Update + edit payload). TODO ideas: officer-on-duty auto header from apparatus seats; department-wide log search.
- 2026-06 renamed Daily Station Log → Daily Officer Log everywhere user-visible (nav, page, PDF header, feature switch labels, dashboard link). Routes/keys unchanged (/officer/station-log, station_log).
- 2026-06 Officer Log flow: journal table (JournalRow, tap text to edit) + notepad Composer (lines w/ time+category+text, Enter=new line, Shift+Enter=break, Backspace on empty removes, default category pills apply to empty lines, draft persisted in localStorage officer_log_draft:<station>:<date>, 'Add N entries to log' → POST /api/station-log/entries/batch {station_id,date,entries[{category,text,time?}]} skips blanks). NOTE: @emergentbase/visual-edits babel plugin throws 'Maximum call stack' on malformed/unbalanced JSX — if frontend shows that error, the file is syntactically broken, not the plugin.
- 2026-06 TRUCK CHECKS (PERSONNEL → Truck Checks, /personnel/truck-checks; rig page /personnel/truck-checks/:stationId/:apparatusName). Rigs = station.apparatus names (keyed station_id + apparatus_name). backend/routes/truck_check_routes.py: GET/PUT /api/truck-checks/config (settings.truck_checks {who anyone|assigned, shift_cadence tour|daily, scba_psi_min, o2_psi_min}), POST /seed (needs feature truck_checks_templates; SEED groups vehicle/pump/aerial/scba/medical/tools by rig type), GET /overview (due states per cadence: shift uses tour Day1 unless daily; weekly 7d; monthly 30d; alerts = unresolved station_log_entries with source.type truck_check), GET /rig, compartments/items CRUD (admin), POST /rig/checks (_evaluate: quantity<min → fail, expiration ≤30d warn / past fail, scba bands 4500-4300|4200-4000|<4000 vs item.psi_min or cfg.scba_psi_min, O2 number items (name has o2/oxygen, unit psi) vs cfg.o2_psi_min, number items named mileage/engine/pump fill check.readings; fail requires note; failures → station_log_entries category apparatus (cab/fluids/exterior/pump/aerial compartments) or equipment with source{type,check_id,station_id,apparatus_name,item_id}). Collections truck_compartments, truck_items, truck_checks. Officer Log gained 'apparatus' category (resolvable like equipment). Features: truck_checks (admin-toggleable → Department Features) + truck_checks_templates; catalog now 30 keys. Frontend: pages/personnel/TruckChecksPage.js (rig cards, due chips, seed button when can_seed), TruckCheckRigPage.js (cadence picker, Tri pass/fail/na, qty/expiration/scba band inputs, sticky submit bar, admin Edit setup with CompartmentHeader/ItemEditor, open-alerts card, history), components/admin/TruckChecksSettings.js in SettingsPage (admin). Tests tests/test_iter110_truck_checks.py 4 passed; testing agent iteration_84 all pass; follow-up fixes applied (PSI minimums used, readings recorded, dept-feature description from catalog, '#' stripped from asset numbers, seed button gated by can_seed, SA hint for admin-toggleable). Medina rigs seeded with starter templates.
- 2026-06 TRUCK CHECK HISTORY & RETENTION (/personnel/truck-checks/history; pages/personnel/TruckCheckHistoryPage.js with CheckDetailDialog + openPdf helper). Backend truck_check_routes.py: submit_check now snapshots item_name/compartment/kind/unit/asset_number into each result (older checks fall back to current setup in _detail); GET /api/truck-checks/history (filters station_id, apparatus_name, cadence, start, end, fails_only; paginated 50; returns stations + retention_years), GET /rig/checks/{id} → groups[] by compartment + log_entries (resolved state), GET /pdf?check_id= (full record) or ?start&end[&filters] (range report: summary table + ISSUES FOUND page, ≤366 days). Config retention_years ∈ {0 forever,1,3,5,7,10} (admin chips in TruckChecksSettings); purge_expired_checks() deletes truck_checks older than N years per tenant (Officer Log items untouched); cron truck-check-retention daily 09:00 UTC (.emergent/crons.yml) → POST /api/cron/truck-check-retention (+ /run-now). Links: Truck Checks header 'History & reports', rig Recent checks rows → detail, 'Full history & PDF reports →'. Tests tests/test_iter111_truck_check_history.py 5 passed; testing agent iteration_85 all frontend flows pass. Retention left at Forever for Medina.
- 2026-06 RENAME: "Truck Checks" → "Apparatus Checks" in all visible wording (nav desktop/mobile, page title, history back-link, admin settings card, toasts, Super Admin feature catalog labels, API tag). Routes (/personnel/truck-checks…), API prefix (/api/truck-checks), feature keys (truck_checks, truck_checks_templates), data-testids and file names unchanged on purpose. Screenshot + catalog curl verified.
- 2026-06 APPARATUS CHECKS WORKFLOW v2 (tests/test_iter112_truck_check_workflow.py 6 passed; testing agent iteration_86 all pass). Per-compartment saves: check doc has compartment_ids; _coverage/_due → states due|partial|done (done only when every compartment of that cadence saved in window); GET /rig returns progress{cadence:{cid:{by,at,check_id}}}, due, expiring, inspections, inspection_defaults; rig UI has 'Save compartment (n)' per card + 'Saved HH:MM · by' + 'In progress k of n', bottom 'Save all answered'. Inspection templates: collection truck_inspection_templates {name, applies_to pack|cylinder|any, steps[{id,text,detail,kind check|psi|date|number,requires_note}]}; starters auto-seeded on first GET /inspections (settings.truck_checks.inspections_seeded), CRUD + POST /inspections/seed (admin); items carry inspection_template_id / cylinder_template_id (null=default for SCBA, 'none'=no steps; spare cylinders = cylinder steps only); results[item].steps snapshot via _eval_steps (psi band vs min, date past → fail, ≤30d warn, failed step needs note; item fails if any step fails). Admin editor components/admin/InspectionTemplatesEditor.js inside TruckChecksSettings. DELETE /rig/checks/{id} (submitter/chiefs/admin) removes the check + ALL its Officer Log items (resolved or not) → due again; UI 'Delete check' in history detail. POST /alerts/{log_entry_id}/fix (anyone who can check the rig) resolves the Officer Log entry, appends '— FIXED HH:MM by X: note'; 'Mark fixed' on rig open-alerts card + history detail. Expiring: items kind expiration ≤30 days → red text, rig 'Expiring (n)' dialog, overview red 'n expiring' chip. Frontend shared parts pages/personnel/truckCheckParts.js.
- 2026-06 APPARATUS CHECKS SHIFT HEADER (tests/test_iter113_shift_tabs_bulk.py 2 passed; testing agent iteration_87 pass; timezone bug in today()/addDays fixed → uses TimezoneContext.getTodayDate + UTC-noon day math). Overview returns shifts, tour_day/tour_length, per-rig contributors (distinct 'by' of shift-cadence checks in the current window, first = starter), recurring[{name,cadence,rigs,done}] for weekly/monthly sections. Frontend pages/personnel/truckCheckHeader.js: ShiftTabs (tap A/B/C → most recent duty day via lastDutyDay, shift colour, 'Day x/y', date picker, Today), ShiftSummary (done/in progress/due/open issues/expiring + 'Checked by'), RecurringStrip (weekly/monthly chips done/total rigs) + admin BulkCheckDialog → POST /api/truck-checks/bulk-compartment {name,cadence,items[{name,kind}],all_rigs|types|rigs} (skips rigs already having name+cadence). Rig cards show 'Started by X · with Y'.
- 2026-06 PHOTOS + EQUIPMENT ALERTS + SHIFT COMPARISON (tests/test_iter114_photos_alerts_report.py 4 passed; testing agent iteration_88 all pass; follow-ups fixed: roster inputs disabled while saving, open-issues card shows photo thumbs, rig 'Saved HH:MM' uses tenant timezone). Photos: POST /api/truck-checks/photos (multipart, ≤8MB, jpg/png/webp/heic → Emergent Object Storage via platform_routes.put_object, collection truck_check_photos), GET /photos/{id} streams with auth (frontend components/AuthImage.js blob loader); results[item].photo_ids (≤3) → Officer Log entry.photos, check.failures[].photo_ids, detail items.photo_ids, embedded in single-check PDF; deleted with the check. Alerts: services/alerts.py dispatch_alert() (in-app via create_notification; email/SMS rows in `alert_outbox` status queued — email attempts SendGrid; see memory/notifications_backlog.md); roster settings.truck_checks.alert_roster {roles, station_officers, user_ids, channels} GET/PUT /api/truck-checks/alert-roster, GET /alert-outbox; submitter excluded; UI components/admin/EquipmentAlertRoster.js. Report: GET /api/truck-checks/report/shifts?month=YYYY-MM (+ /pdf) → per shift expected/done/partial/rate (tour windows or duty days through today), weekly/monthly done, issues raised/fixed/open, avg days to fix; per-rig matrix; page pages/personnel/TruckCheckShiftReportPage.js at /personnel/truck-checks/report, linked from overview + history.
- 2026-06 TOUR-MODE DATE NAV: Apparatus Checks overview uses a local view date (not the global Daily Worksheet date). In tour mode (settings shift_cadence=tour) tabs/date picker/'This tour' always snap to the tour's first day (tourStart in truckCheckHeader.js), the Day x/y badge is hidden and subtitle shows 'covers Sun–Mon'; the admin 'Shift check every shift day' switch restores day-by-day navigation with Day x/y. Date picker is now a centered styled label with invisible native input (iPad sizing fix).
- 2026-06 SCBA CYLINDER INVENTORY + AIR FILL LOG (tests/test_iter115_cylinders_air_fill.py 2 passed; testing agent iteration_89 pass; table narrowed to fit the settings card). Collections scba_cylinders {equip_type 'cylinder', asset_number, serial (unique per tenant), status in_service|out_of_service, station_id/apparatus_name assignment, last_fill} and scba_air_fills {cylinder_id, serial, psi_band 4500-4300|4200-4000, station/apparatus, date, shift, time, note, by}. API: GET/POST/PUT/DELETE /api/truck-checks/cylinders, POST /cylinders/bulk (paste serials), POST /air-fills (any member), GET /air-fills?cylinder_id|station_id&apparatus_name; GET /rig now returns air_fills (10) + in-service cylinders. UI: components/admin/CylinderInventory.js (Type|Asset|Serial|Status|Assigned to|Last fill, inline edits, bulk paste) in TruckChecksSettings; pages/personnel/AirFillDialog.js (searchable list, this rig first, out-of-service hidden, band buttons, note) opened from overview 'Air fill' and rig 'Air fill'; rig 'Recent checks & air fills' shows fills.
- 2026-06 HYDRO DUE + STATUS DROPDOWN (tests/test_iter115 → 3 passed; screenshot-verified). Cylinders carry hydro_due (YYYY-MM-DD; PUT clear_hydro to remove); GET /cylinders adds hydro_days, hydro_flag (≤90 days or past, HYDRO_WARN_DAYS), hydro_due_count, today. Inventory now opens in a wide dialog ('Manage inventory' button, data-testid cyl-open / cylinder-inventory-dialog) with columns Type|Asset|Serial|Status (dropdown In service / Out of service)|Hydro due (date, red + 'NNd'/'overdue' flag)|Assigned to|Last fill; card shows red '{n} hydro due within 90 days' pill. AirFillDialog shows 'hydro NNd / overdue' tag on flagged cylinders.
- 2026-06 ITEM DESCRIPTIONS: rig Edit setup item editor has a multi-line "What to inspect" description (item.hint, data-testid item-editor-description); shown under the item in the edit list (edit-item-desc-*) and to crews under the item name while checking (item-desc-*), whitespace preserved. Screenshot-verified, Medina data restored.
- 2026-06 INVENTORY → CHECKLIST SYNC (tests/test_iter115 → 4 passed; screenshot-verified on Ladder 10). An in-service cylinder assigned to a rig is mirrored as a truck_item (kind scba, name 'SCBA cylinder SN <serial>', cylinder_id, inspection_template_id 'none' → cylinder steps only) inside an auto-created shift compartment 'SCBA Cylinders' (managed:'cylinders'). Sync runs on cylinder create/update/bulk/delete and on every GET /rig (_sync_rig_cylinders, idempotent); out-of-service/unassigned/moved/deleted cylinders are removed from the old rig and empty managed compartments pruned. Edit setup shows 'from SCBA inventory →' instead of edit/delete for these items and 'managed by the SCBA inventory' on the section.
- 2026-06 SPARE CYLINDERS SECTION + SECTION REORDER (tests/test_iter115 → 5 passed; drag + arrows verified by automation on Ladder 10). Starter SEED splits SCBA into 'SCBA' (packs, RIT) and 'Spare Cylinders'; _split_spares() runs on rig open and moves spare-cylinder items out of 'SCBA' into 'Spare Cylinders' (created directly under SCBA via _spare_compartment, orders renumbered). Inventory-assigned cylinders now land in that same 'Spare Cylinders' section (SCBA_COMP_NAME). PUT /api/truck-checks/rig/compartments/order {ids} (admin, must list every compartment). Edit setup: press-and-hold grip (250 ms, pointer events, touch-none) drags a section; up/down arrows as fallback (comp-drag-/comp-up-/comp-down-*), order saved immediately.
- 2026-06 AIR FILL LOG (admin) + 5/7/10-YEAR RETENTION + HYDRO DUE ON CHECKLIST (tests/test_iter116_air_fill_log.py 5 passed; testing agent iteration_90 all pass). Config fill_retention_years ∈ FILL_RETENTION_YEARS (5 default|7|10) via PUT /api/truck-checks/config; nightly cron truck-check-retention (purge_expired_checks) now also deletes scba_air_fills older than each tenant's window (fills_removed/fills_total in response; every tenant gets default 5). Admin-only GET /api/truck-checks/air-fills/log (start,end,cylinder_id,station_id,apparatus_name,page,page_size → fills, by_cylinder totals+last, cylinders w/ hydro_days, rigs, fill_retention_years) and GET /api/truck-checks/air-fills/pdf (start+end required, ≤10 yrs; section 1 chronological all-fills table, section 2 per-cylinder history with asset/status/hydro/assignment) — crews still POST fills (recorded under the logged-in member) but get 403 on log/pdf. UI: pages/personnel/AirFillLogPage.js at /personnel/truck-checks/air-fills (filters, table, per-cylinder aside, cylinder card, Log PDF, 'Admins only' notice on 403); overview 'Air Fill Log' link (admin); TruckChecksSettings 'Keep the SCBA air fill log for' chips (tc-fill-retention-5/7/10) + Open Air Fill Log; CylinderInventory row 'fill history →' link. Checklist: StepsPanel (truckCheckParts.js) shows 'Next hydro due <date> · Nd' (red ≤90d) with a 'use' button next to the Hydrostatic test date step for inventory cylinders (step-hydro-*, step-hydro-use-*). Old iter115 spare-split test relaxed: department may delete seeded spare items.
- 2026-06 AIR FILL EXACT PSI + WHEEL (tests/test_iter116 → 6 passed incl. test_exact_psi_fill; browser-verified). POST /air-fills accepts `psi` (1–6000, PSI_MAX) in addition to/overriding `psi_band`; band derived via _band_of_psi (≥4300 → 4500-4300, ≥4000 → 4200-4000, else '<4000' partial fill); fill docs + cylinder.last_fill carry `psi`; fill_label() used in PDFs, frontend fillLabel() (exported from AirFillDialog.js) used on log page, rig recent fills and inventory last-fill. AirFillDialog: band buttons (clear psi) + "Exact PSI" numeric input + components/PsiWheel.js (iOS-style snap wheel 2000–5500 step 50, parks on 4500 without selecting; only user scroll/tap changes value; follows typed value). data-testids: air-fill-exact, air-fill-psi, air-fill-psi-clear, air-fill-wheel(-scroll, -<value>).
- 2026-06 Air Fill dialog: range buttons removed per user; 'Filled to' is now the PSI box + wheel only, PSI required (Log fill disabled until entered). Backend still accepts psi_band for old clients/tests.
- 2026-06 Air Fill: 'Filled at station' Select (air-fill-station) — defaults to the rig's station when opened from a rig page, else to the picked cylinder's station; required. Fill stores station_id/station_number = fill location, apparatus_name = cylinder's rig; log/PDF column renamed 'Filled at · Rig' (_fill_where).
- 2026-06 Air Fill Log: separate 'Filled at' (Station N) and 'Rig' columns on the log page (air-fill-station-<id>) and in both PDF tables.
- 2026-06 Air Fill Log delete (admin): DELETE /api/truck-checks/air-fills/{id} (403 non-admin, 404 unknown; recomputes cylinder.last_fill from remaining fills). Log page trash icon per row (air-fill-delete-<id>) → AlertDialog (air-fill-delete-dialog, -cancel, -confirm). tests/test_iter116 → 7 passed.
- 2026-06 CYLINDER SIZES (30/45/60 min): config cylinder_durations (list ⊆ CYLINDER_DURATIONS, default []) via PUT /config; Settings chips tc-cyl-duration-30/45/60 (multi-toggle). Cylinder docs carry duration_min (CylinderIn/Patch/Bulk, clear_duration; validated); list_cylinders returns cylinder_durations; inventory shows a Size column (cyl-size-<id>, cyl-new-size, cyl-bulk-size) only when ≥1 size is on; rig checklist item name appends '· 45 min'; Air Fill dialog + log cylinder card show size badge; PDF per-cylinder meta shows '45-minute'. CylinderInventory reloads when its dialog opens. tests/test_iter116 → 8 passed.
- 2026-06 EMS SUPPLY & EXPIRATION BOARD (iter117; tests/test_iter117_ems_supply.py 6 passed; testing agent iteration_91 all flows pass; banner placement fixed after). Feature key `ems_supply` (admin-toggleable, FeaturesContext route /personnel/ems-supply). backend/routes/ems_supply_routes.py (prefix /api/ems-supply): collections ems_supply_items {name, category∈CATEGORIES, unit, par_level, on_hand, expiration, next_expiration, lot_number, controlled, location, notes, alerted{}} and ems_supply_log {item_id, kind restock|use|waste|adjust|signout, change, on_hand_after, witness, lot_number, note, by, date/time/shift}. decorate(): days_to_expiry, expiry_level expired|30|60|90|ok|none, low (on_hand<par), out, short_by. Endpoints: GET /board (items+summary+recent, can_edit=officer_access||admin), POST/PUT items (officer+), DELETE (admin), POST items/{id}/adjust (controlled signout/waste require witness; cannot remove more than on hand; restock keeps EARLIEST expiration while old stock remains, later lot → next_expiration), GET /log (officer+, item_id/controlled_only/start/end), POST /seed-starter (admin, ~60 ALS/BLS items, skips existing), POST /import {csv, replace_counts} upsert by name (dates YYYY-MM-DD / MM/DD/YYYY / YYYY-MM), GET /export CSV. run_supply_alerts(): per-tenant digest (expired/≤30d/low, de-duped via item.alerted) → roster_recipients + equipment_roster channels (sms off), kind 'ems_supply', link /personnel/ems-supply; cron /api/cron/ems-supply-alerts (+/run-now) daily 12:00 UTC in .emergent/crons.yml. Truck rig response includes ems_supply summary (board_summary) → red banner at top of TruckCheckRigPage (rig-ems-supply-banner). UI: pages/personnel/EmsSupplyBoardPage.js + emsSupplyParts.js (ItemDialog, AdjustDialog, ImportDialog, LogDialog); nav PERSONNEL → EMS Supply Board (nav-ems-supply, mobile-nav-ems-supply); Apparatus Checks overview button. User's schema.sql / index.html were NOT received — ask again; adapt fields/layout when provided. Board is currently empty in preview (user to load starter catalog or CSV).
- 2026-06 EMS SUPPLY → ISSUE TO STATIONS (tests/test_iter117 → 7 passed; testing agent iteration_92 all flows pass; polish fixes after: decline refreshes parent, Select placeholder, line qty testids/guard, station 'After' label). Collections: ems_station_stock {station_id, item_id, item_name, unit, category, controlled, on_hand, par}, ems_issues (slips: station, lines[{item_id,item_name,qty,board_after}], note, request_id, by/date/time/shift), ems_requests {station, lines, note, status open|filled|declined, filled_by, issue_id}. Endpoints: GET /stations (overview: items/low/out/open_requests per station, can_issue, my_station_id), GET /stations/{id}/stock (rows+recent issues), POST /issues (officer+; validates qty ≤ board on_hand; deducts board; log kind 'issue' w/ station_id+issue_id; upserts station stock; marks request filled), GET /issues, POST /stations/{id}/use (any member; log 'station_use'), PUT /stations/{id}/stock/{item} (officer+; par / count → 'station_adjust'), POST /requests (any member), GET /requests?status, PUT /requests/{id}/decline (officer+). board_summary(tid, station_id) adds station.low → rig banner shows 'this station: Item 4/5' (rig-ems-station-low). delete_item also removes that item's station stock rows. UI: board page view tabs (ems-view-board/stations/requests), header 'Request supplies' (all) + 'Issue to station' (officer+); emsSupplyStations.js: LinesEditor, IssueDialog, RequestDialog, RequestsPanel (Fill → prefilled slip / Decline), StationsPanel (per-station table: Used prompt, station par, Count prompt, recent slips). User has loaded the 62-item starter catalog (all 0 on hand) in preview; station stock is empty.
- 2026-06 AIR FILL REDESIGN (batch fill layout; tests/test_iter116 → 9 passed incl. test_batch_fill_start_psi_and_issue_alert; browser-verified validation states). Backend: AirFillIn gains start_psi/issue/issue_note; new POST /api/truck-checks/air-fills/batch {lines:[{cylinder_id,start_psi,psi?}], psi, station_id, apparatus_name, note, issue, issue_note} via _fill_batch/_record_fill (start ≤ end, 0–6000, issue requires note). Fill docs carry start_psi, issue, issue_note, log_entry_id; cylinder.last_fill includes start_psi/issue and cylinder.issue_flag set when issue. Issue → station_log_entries equipment item (source.type 'air_fill', serial, fill_id) + equipment roster alert (_alert_fill_issues, kind equipment_alert, link Air Fill Log). fill_label shows 'start → end PSI ⚠'. PDFs show ISSUE note in red. UI AirFillDialog.js rewritten: Selected cylinders table (orange header: Type/Serial/Asset/Starting PSI per row, remove, 'Add cylinder' picker), Ending PSI typed+wheel shared, 'Any issues noted while filling?' No/Yes (+ required note), station (cascade) select, notes, orange 'Log air fill (n)'. Air Fill Log rows show issue in red. Attachments NOT implemented (not requested). Department has one in-service cylinder (342552) in preview; cylinder_durations currently [45].
- 2026-06 Fill from checklist: ItemRow shows 'Log air fill for this cylinder / this pack's cylinder' under the inspection steps for inventory cylinders and scba-kind items (fill-cyl-<itemId>); each SCBA/Spare section gets a footer 'Log air fill — N inventory cylinders in <section>' (fill-section-<cid>). Both open AirFillDialog with preselect (cylinder ids) → selected table prefilled, picker hidden; fills go to the same air fill log. Browser-verified.
- 2026-06 STATION-FIRST CHECKS + SCBA SEATS + PACK INVENTORY (tests/test_iter118_scba_seats.py 4 passed; testing agent iteration_93 all pass; follow-up fixes: picker placeholders, truncation/min-w-0, stale tc_station fallback, seat items ordered pack→cylinder at top of SCBA). Backend (truck_check_routes.py): scba_packs collection {serial, asset_number, status, flow_test_due, station_id, apparatus_name, seat, notes} + GET/POST/PUT/DELETE /api/truck-checks/packs (admin; flow_days/flow_flag ≤90d). truck_rig_scba {station_id, apparatus_name, seats:[{id,name}], spare_count} defaulted by rig_type (DEFAULT_SEATS; medic: Driver/Officer; default 4 seats). GET /rig-scba → seats w/ pack+cylinder, spares (assigned cylinders w/o seat), spare_count, packs_available/cylinders_available (in service, 'where' label), can_assign (= can_check). PUT /rig-scba (admin: rename keeps gear, removed seat → gear becomes spare, spare_count 0–20). POST /rig-scba/assign (crew with can_check): seat_id + pack_id/cylinder_id or clear_*; spare_cylinder_ids (removed spares → unassigned); displaced seat occupant → spare; logs scba_assign_log; syncs checklist items. _sync_pack_items: seated in-service pack → SCBA-section item '<Seat> — pack SN X' (kind scba, pack_id, cylinder_template_id 'none' → pack steps only); _sync_items: seated cylinder → SCBA section '<Seat> — cylinder SN X', unseated → Spare Cylinders. Overview returns my_station_id. UI: TruckChecksPage station Select (station-picker/station-select; default user's station else All; localStorage tc_station, falls back to All if stale); TruckCheckRigPage shows RigScbaPanel (seat rows with Pack/Cylinder pickers, spares chips + add, admin Edit seats editor); Settings PackInventory (pack-inventory, Manage packs dialog). Old template items 'SCBA Pack 1–4 + cylinder' remain until admins delete them (hint shown in seat editor). Known optional follow-ups: summary chips/weekly strip still count all stations when a station is selected; pack inputs use defaultValue/onBlur.
- 2026-06 SCBA PANEL = CHECKLIST (merged per user): TruckCheckRigPage hides the SCBA and Spare Cylinders compartment cards when not editing and passes their items into RigScbaPanel (`check` prop: items, results, setResult, onSave→submitItems(items,'scba'), saving, saved, canCheck, openFill, psiBands, cadence). Panel renders: seat rows (pack/cylinder pickers) + the seated pack's ItemRow (Inspect button) under each seat; spares chips; 'Cylinders on this apparatus' (seat + spare cylinder ItemRows, 'Inspect all cylinders' → ItemRow forceOpen tick); 'Other SCBA items' (template rows); footer 'Log air fill — N cylinders (seats + spares)' + 'Save SCBA (n)'. ItemRow gained forceOpen prop. Edit setup still shows the raw SCBA/Spare compartments for admins. Browser-verified.
- 2026-06 SCBA SEAT-BY-SEAT INSPECT + LOG CHECK (per user; tests/test_iter119_scba_seat_log.py 2 passed + iter118 4 passed; browser-verified on Ladder 10 with temp packs/cylinders, then cleaned up). Backend: check docs now store item_ids; GET /rig returns saved_items{shift|weekly|monthly:{item_id:{by,at,check_id}}} via _item_coverage (same window as _coverage; legacy checks fall back to results keys); config scba_all_pass (bool, default False) via PUT /config. RigScbaPanel.js rewritten: each seat row = Pack picker · Cylinder picker · 'Inspect · n/total' button (disabled until BOTH pack and cylinder are picked; total = pack steps + cylinder steps, e.g. 0/17); collapsed by default, one group open at a time (seat | spares | other); opening shows the pack + cylinder ItemRows with template steps expanded (forceOpen) and a footer 'Log Check — <Seat>' that saves only that group's items (submitItems(items, key); enabled only when every row is answered). Spares: one 'Inspect · n/total' for all spare cylinder rows + 'Log Check — Spares'; 'Other SCBA items' (template rows) same pattern. Logged state per group from saved_items → 'Logged HH:MM · by' under the seat name, green tint, button shows 'Logged'; header pill 'k/N inspected'. Admin setting 'SCBA seat inspection shortcut' (tc-scba-all-pass-off/on) shows an 'All pass' button inside an opened group (marks every step pass; rows can still be flipped to fail). Different members can log different seats independently; the global 'Save all answered' bar still works for the rest of the rig. StepsPanel uses a ref for the latest result so rapid taps are not lost. data-testids: scba-overall, scba-inspect-<seatId|spares|other>, scba-group-<key>, scba-log-<key>, scba-all-pass-<key>, scba-seat-logged-<seatId>, scba-spares-logged, scba-other-logged.
- 2026-06 SEAT ↔ TEMPLATE ROW LINK (per user screenshot; tests/test_iter119 → 3 passed; browser-verified). GET /rig-scba seats now carry template_item_id: explicit seat.item_id (admin, stored in truck_rig_scba.seats[].item_id; 'none' = no template) else auto Pack 1 → seat 1, Pack 2 → seat 2… (template SCBA rows = kind scba without pack_id/cylinder_id whose name matches /pack\s*\d/, ordered by compartment+item order); response also has template_options [{id,name}]. PUT /rig-scba validates item_id on-rig + unique per seat (400). RigScbaPanel: a seat inspects its inventory pack+cylinder rows when BOTH are seated, otherwise its linked template row (e.g. 'SCBA Pack 1 + cylinder' → Inspect · 0/17; name shown under the seat, scba-seat-template-<seatId>); linked rows leave 'Other SCBA items' (RIT pack remains). Edit seats editor gained a 'Checklist item when no pack / cylinder is seated' Select per seat (scba-seat-item-<i>, already-linked rows disabled). Ladder 10 defaults: Pack 1→Driver, 2→Officer, 3→Backseat Driver, 4→Backseat Officer.
- 2026-06 PACK BULK PASTE + FLOW/HYDRO TEST INTERVALS + RESET (tests/test_iter120_test_intervals.py 3 passed; browser-verified; temp ZZUI packs removed). Config: flow_test_months 12|6 (default 12), hydro_years 3|5|7 (default 5) via PUT /config (400 otherwise); Settings → Apparatus Checks has 'SCBA pack flow test interval' (tc-flow-12/6) and 'Cylinder hydrostatic test interval' (tc-hydro-3/5/7). POST /packs/bulk {serials, station_id?, apparatus_name?, flow_test_due?} skips existing serials (PackInventory 'Paste a list': pack-bulk-toggle/text/rig/flow/save). POST /packs/{id}/tested and POST /cylinders/{id}/tested {date?} (admin) set last_flow_test/last_hydro and roll flow_test_due/hydro_due forward by the interval (_add_months clamps month-end). 'Tested' reset buttons on PackInventory rows (pack-tested-<id>) and CylinderInventory rows (cyl-tested-<id>), plus admin-only 'tested' chips in RigScbaPanel next to red FLOW/HYDRO warnings on seats (scba-flow-<seat>, scba-hydro-<seat>, -reset) and spares (scba-spare-hydro-<cyl>). _test_expiring adds pack flow tests and cylinder hydro tests due ≤90d to GET /rig expiring (kind flow|hydro, equip_id, compartment = seat name or 'SCBA pack'/'Spare cylinder') and to the overview per-rig expiring count, so the rig 'Expiring' dialog lists them in red. /packs returns flow_due_count + flow_test_months + hydro_years; /cylinders returns hydro_years.
- 2026-06 SCBA TEST RECORD (flow/hydro test history; tests/test_iter120 → 4 passed incl. PDF text check; browser-verified). Every POST /packs/{id}/tested and /cylinders/{id}/tested (now accept optional note) writes a permanent entry to db.scba_test_log {kind flow|hydro, equip_id, serial, asset_number, station_id/number, apparatus_name, seat, duration_min, test_date, next_due, interval ('annual'|'semi-annual'|'N yr'), note, by, by_id, at} and returns it as r.log. Admin-only GET /test-log?start&end&kind&equip_id&page (entries newest-first, by_equipment, equipment list with days-to-due, intervals), DELETE /test-log/{id} (entry only, due date untouched), GET /test-log/pdf (all tests chronological → history by unit → current in-service status table with OVERDUE/Due/Current). Frontend: /personnel/truck-checks/test-log → TestLogPage.js ('Test Record' button on Apparatus Checks for admins; 'Test record' links in Pack/Cylinder inventory headers), filters kind/unit/date, unit card, due-within-90-days aside, per-unit summary, delete w/ confirm, 'Print record' PDF. Shared components/admin/TestedDialog.js (test date default today + tester/vendor note) replaces the window.confirm resets in PackInventory, CylinderInventory and RigScbaPanel (tested-dialog/date/note/save/cancel).
- 2026-06 SCBA CHECKS ON OTHER APPARATUS (admin switch; tests/test_iter121_scba_rig_groups.py 3 passed; browser-verified on Medic 10 then restored). rig_type gained 'chief'. SCBA_ALWAYS = engine/ladder/quint/truck/rescue/squad; SCBA_GROUPS medic{medic,ambulance} | brush | tender{tender,tanker} | support{battalion,chief,utility,boat,other}. Config scba_rig_groups (list, default []) via PUT /config (400 on unknown). scba_enabled(cfg,name); GET /rig returns scba_enabled + scba_group and, when a switched-on group rig already has a checklist but no SCBA sections, lazily seeds 'SCBA' (one 'SCBA Pack N + cylinder' row per default seat, no RIT) + 'Spare Cylinders' (2 rows; 1 for support) once (_ensure_scba_sections). Starter seeding (/seed) also adds the scba group when enabled. DEFAULT_SEATS added for brush/tender/tanker (Driver+Officer), chief/battalion (Chief SCBA), boat/other (Driver). Frontend: RigScbaPanel and SCBA/Spare Cylinders compartments render only when rig.scba_enabled (edit mode still shows everything); Settings → Apparatus Checks 'SCBA pack + cylinder checks on other apparatus' toggle pills tc-scba-group-{medic|brush|tender|support}.
- 2026-06 CONTROLLED SUBSTANCE CHAIN OF CUSTODY + NARCOTIC CHECK-OFF (tests/test_iter122_narcotic_custody.py 3 passed; browser-verified on Medic 10, setting restored to off). EMS Supply: AdjustIn gained issued_by_name + signature (PNG data URL) — required (with witness) for controlled signout/waste (_custody_ok); IssueIn gained issued_by_name/signature/witness — required when any slip line is controlled; stored on ems_supply_log (issued_by, signature) and ems_issues (controlled, issued_by, signature, witness). Frontend AdjustDialog + IssueDialog show printed-name fields and a SignaturePad (components/SignaturePad.js, pointer-events canvas → data URL). New backend/routes/narcotic_routes.py (/api/truck-checks/narcotics): config narcotic_enabled (default False) + narcotic_cadence tour|shift; GET /rig (controlled catalog items from ems_supply_items.controlled, per-rig carried/expected from narcotic_rig_items, last counts, due state, recent); PUT /rig-items (admin); POST /checks (count every carried item, oncoming_name + signature required; reason custody also needs offgoing_name + signature; count ≠ expected requires a note, sets discrepancy and dispatches in-app+email alert to roster_recipients); GET /checks (admin, paged, no signatures), GET /checks/{id}/signatures, DELETE /checks/{id}, GET /pdf (signatures embedded). GET /rig returns narcotic {enabled, cadence, due, covered_by, last}; window = tour start or same day. Frontend: NarcoticPanel.js on rig page when enabled (purple header, due/signed badge, Shift count | Change of custody, counts/lot/note, seal #, name defaults to logged-in user, SignaturePad(s), admin Edit items), NarcoticLogPage.js at /personnel/truck-checks/narcotics ('Custody Log' button on Apparatus Checks for admins when enabled), Settings toggles tc-narcotic-off/on + tc-narcotic-tour/shift.
- 2026-06 CONTROL # + WASTE WITNESS SIGNATURE (iter122 → 4 passed; browser-verified). ems_supply_items gained control_number (ItemIn/ItemPatch, CSV import/export column, board column 'Lot # · Control # · location', item dialog 'Control #' when controlled, search matches it). AdjustIn gained witness_signature + control_number: controlled WASTE now requires lot_number, control_number and witness_signature (400s) in addition to issued_by_name + signature + witness; log rows store control_number/witness_signature; log text shows 'By: X ✍ · Witness: Y ✍ · Control # · Lot'. AdjustDialog widened (max-w-2xl) with Lot #/Control # fields and two SignaturePads for waste. Narcotic check-off: CountIn.control_number per item (panel input 'Control #' beside 'Lot #', last_control prefill), PDF/log show Control # + Lot #.
- 2026-06 CUSTODY CHECK-OFF: SWIPE TOGGLES + FIXED UNIT NUMBERS (iter122 → 5 passed; browser-verified; settings restored off). Config narcotic_track_numbers (default False): when on, admin 'Edit items' sets per-unit count + Control # + Asset # + Lot # (narcotic_rig_items.items[id].{expected,control_number,asset_number,lot}); crews see them read-only on the check-off (narc-fixed-<id>) and POST /checks records the unit's fixed numbers, ignoring typed ones. CountIn.accounted (bool): components/SwipeToggle.js — swipe left/tap = green 'Accounted', swipe right = red 'Missing'; red requires a note and flags discrepancy; green with count ≠ assigned → 400 'must match'. Rows store accounted/asset_number; PDF has Accounted YES/NO + Asset # columns; recent list shows ✓/✗. 'Shift count' chip removed — single checkbox 'Change of custody — both people sign' (narc-reason-custody). Settings: tc-narcotic-track-off/on.
- 2026-06 ISSUE TO UNIT (iter122 → 6 passed; browser-verified rig picker). GET /ems-supply/stations now returns apparatus[] per station; IssueIn.apparatus_name (must be an apparatus at that station, else 400) + Line.control_number/asset_number. When a slip goes to a rig, every controlled line upserts narcotic_rig_items for that rig: carried=true, expected += qty, control_number (line → item → previous), asset_number (line → previous), lot (item). Slip stores apparatus_name and per-line controlled/control_number/asset_number/unit_assigned. IssueDialog: 'Deliver to apparatus (optional)' Select (ems-issue-rig) once a station is picked; controlled lines get Control # / Asset # inputs (ems-issue-control-<id>, ems-issue-asset-<id>); toast names the rig.
- 2026-06 FIXED NUMBERS ALWAYS ADMIN-SET; TENANT PICKS CONTROL # / LOT # (iter122 → 6 passed; browser-verified; settings restored off). Replaced narcotic_track_numbers with narcotic_numbers (list ⊆ {control, lot}, default both; 400 if empty). Crews never type control/lot on the check-off — rows show the unit's fixed numbers (narc-fixed-<id>) and POST /checks records unit control_number / lot only for the tracked kinds (asset # always). Edit items editor shows Control # / Lot # columns per tenant choice (+ Asset #). Issue slip Line.lot_number added (fixed on unit alongside control/asset). Settings: 'tc-narcotic-numbers' pills tc-narcotic-number-control / -lot.
- 2026-06 STATION SUPPLY CARD (browser-verified). Apparatus Checks overview renders a 'Station Supply — Medical equipment & supplies kept at Station N' card (StationSupplyCard, station-supply-card-<num>) in every station's rig grid (also when a station has no rigs), fed by GET /ems-supply/stations (items / out / low / open requests); data-driven from the stations list so new stations get one automatically. Card links to /personnel/ems-supply?view=stations&station=<id>; EmsSupplyBoardPage reads ?view= and ?station= (StationsPanel initialStation prop) to open that station's stock directly.
- 2026-06 STATION STOCK SHOWS APPARATUS ASSIGNMENT (curl + browser-verified). GET /ems-supply/stations/{id}/stock attaches apparatus[] to every controlled row from narcotic_rig_items at that station ({apparatus_name, assigned=expected, control_number, lot, asset_number}, carried only). Station stock table shows purple rig chips under the drug name (ems-station-rigs-<item>, ems-station-rig-<item>-<rig>) e.g. 'Medic 10 · 5 assigned · Control # 12 · Lot # 12345', or 'Not assigned to an apparatus'.
- 2026-06 CONTROLLED SUBSTANCE LOCATION + STATION PAR TEMPLATE (iter123 → 4 passed; iter122 6 passed; browser-verified; Station 10 override restored to default, template cleared). Config narcotic_location (apparatus default | station) + narcotic_station_modes {station_id: apparatus|station|none} ('default' removes); narcotic_mode(cfg, station_id) in truck_check_routes. narcotic_routes: STATION_UNIT='Station Supply' pseudo-apparatus = station safe; _rig_cfg(STATION_UNIT) builds expected from ems_station_stock on_hand minus what rides on that station's rigs (narcotic_rig_items), control#/lot from catalog item, carried only when safe>0; rig_summary returns mode and enables: station unit iff mode==station; rigs iff mode==apparatus, or mode==station AND rig carries drugs; POST /checks 400 'not kept' when disabled; PUT /rig-items rejects STATION_UNIT. GET /ems-supply/stations adds narcotic_mode + narcotic summary per station; GET /stations/{id}/stock adds station.narcotic_mode. UI: TruckChecksSettings 'Where controlled substances are kept' (tc-narcotic-loc-apparatus/-station) + per-station <select> overrides (tc-narcotic-station-mode-<num>); StationSupplyCard footer link 'Controlled substance safe · due/signed' (station-supply-custody-<num>) → new page /personnel/truck-checks/station/:stationId/supply (StationSupplyPage.js) rendering NarcoticPanel for the safe (no Edit items, 'in the safe N · M on apparatus', hidden form when safe empty); ems station stock header 'Station safe count' link. PAR TEMPLATE: ems_supply_items.station_par; GET/PUT /ems-supply/par-template (admin writes); _apply_template fills any station par==0 and adds template_only rows (on_hand 0, out/low) for unstocked items; controlled template items only for mode==station stations; a station's own par (>0) wins. Board toolbar 'Station par template' (ems-par-template, ParTemplateDialog in emsParTemplate.js); stock table shows 'not stocked yet' + 'template' tags (ems-station-template-<id>, ems-station-par-tmpl-<id>); overview items = stocked (on_hand>0) only.
- 2026-06 ISSUE SLIP: WITNESS SIGNATURE PAD (iter122+123 → 10 passed; browser-verified with Ketamine). IssueIn.witness_signature required (400 'witness must sign') whenever a controlled line is on the slip; stored on ems_issues + each controlled ems_supply_log row. IssueDialog custody block now shows two pads side by side: issuer (ems-issue-signature) + witness (ems-issue-witness-signature); item picker labels controlled items '· CONTROLLED'. NOTE: pads only appear for items flagged Controlled in the catalog (user's screenshot used Adenosine 6 mg, category Medication, controlled=false — not a bug; flag it Controlled via item edit if the department treats it so).
- 2026-06 ISSUE DIALOG UX (browser-verified). EMS data-entry dialogs (issue, request, item, adjust, import, par template) no longer close on outside click (onInteractOutside preventDefault) — signature strokes/taps off the card are safe. Issue button disabled reason now shown (ems-issue-blocker: 'Pick a station' / 'Add at least one item' / 'Still needed: issuer signature, witness printed name…'); issuer name prefilled from logged-in user; printed-name fields labelled and red-bordered while empty.
- 2026-06 SLIP SIGNATURES + WITNESS PICKER + SAFE→APPARATUS + RENAME (iter123 → 5 passed; browser-verified; Station 10 override restored, zzUI test item removed). Controlled log rows show issuer/witness signature thumbnails (ems-log-sig-<id>, ems-log-wsig-<id>); custody PDF (/truck-checks/narcotics/pdf) gained a 'CONTROLLED SUBSTANCE ISSUE SLIPS' section (ems_issues controlled=True in range, lines + issuer & witness signatures, SAFE → APPARATUS vs ISSUED FROM BOARD). GET /ems-supply/witnesses → people (active users; on_duty from apparatus_assignments for the date, with apparatus) → WitnessPicker (emsSupplyStations.js; on-duty group first, 'Type a name…' fallback; excludes the issuer) used in IssueDialog + SafeMoveDialog. POST /ems-supply/stations/{id}/safe-to-apparatus {item_id, qty, apparatus_name, control/lot/asset, issuer+witness names & signatures}: requires station mode, rig at station, qty ≤ safe count; upserts narcotic_rig_items (control#/lot default from safe/catalog), writes ems_issues kind=safe_to_rig + ems_supply_log kind=safe_to_rig (change 0). StationSupplyPage: 'In the safe now' list (safe-item-<id>, safe-move-<id>) + SafeMoveDialog (safe-move-*). STATION_UNIT renamed to 'EMS Station Supply' (backend + frontend); card/page/settings labels say 'EMS Station Supply'.
- 2026-06 CONTROLLED USE = CUSTODY HOLDER ONLY + EMS INCIDENT # (iter123 → 6 passed; browser-verified). Station stock 'Used' button removed for controlled rows (ems-station-custody-only-<id>); POST /stations/{id}/use 400s for controlled. New POST /truck-checks/narcotics/use {station_id, apparatus_name, item_id, qty, incident_number, note}: unit must be enabled, latest narcotic_check's oncoming_name must match the caller's name (or by_id) else 403 'Only X, who holds custody…'; 400 when no check yet / blank incident # / qty > on unit; decrements narcotic_rig_items expected (rigs) and ems_station_stock on_hand; logs ems_supply_log kind=custody_use with incident_number, custody_holder, unit_label, control/lot. rig_summary exposes custody_holder. NarcoticPanel 'Used on a call' button (narc-use-toggle) → UseForm (narc-use-item/qty/incident/note/submit, narc-use-blocker shows holder rule). Controlled log shows 'Used on call · EMS # · on unit · custody: X'.
- 2026-06 STATION STOCK HIDES CONTROLLED (iter122+123 → 12 passed; curl-verified Station 10). _apply_template drops controlled rows when narcotic_mode != station (tracked on units); station-only controlled issue slips 400 'pick the apparatus' unless the station keeps a safe (mode=station). Rows stay in ems_station_stock so a later flip to Station safe still computes safe = on_hand − on rigs.
- 2026-06 WASTE AT PATIENT SIDE (iter123 → 6 passed; browser-verified on Medic 10). POST /truck-checks/narcotics/use accepts waste_amount + waste_witness + waste_witness_signature (both required when amount given, 400 otherwise); writes a second ems_supply_log row kind=custody_waste (change 0, waste_amount, witness, witness_signature, use_log_id, same incident_number/custody_holder). UseForm 'Partial dose wasted at patient side' switch (narc-waste-toggle) → amount (narc-waste-amount), WitnessPicker (narc-waste-witness), SignaturePad (narc-waste-signature). Controlled log label 'Wasted on call · Wasted 50 mcg · EMS # …'.
- 2026-06 DEA PPAEMA COMPLIANCE (iter124 4 passed + iter122/123 12 passed; testing agent iteration_94 all frontend flows pass; test artifacts purged). Source: AAA article on the DEA PPAEMA rule (eff. 2026-03-09). New backend routes/cs_compliance_routes.py (prefix /api/controlled): POST/GET receipts (DEA 222: supplier, 222 #, invoice, lot/control/exp; board on_hand += qty; 2 signatures; log kind receipt), POST/GET destructions (DEA 41: location board|safe|rig, method reverse_distributor|witnessed_destruction, reason, 41 #; command staff only; _take_from decrements location; log kind destruction), POST transfers (rig→rig / rig→safe at a station, control#/lot ride along, ems_issues kind=transfer + log kind transfer), GET reconciliation/prepare (snapshot: board + station safes + rigs), POST/GET reconciliations (every line counted, 2 signatures, mismatches → cs_discrepancies cases + alert), GET/POST/PATCH discrepancies (status open|investigating|closed, notes[], loss_or_theft + dea106_number, resolution required to close; close = is_command: admin or rank Fire Chief/Asst. Chief/Deputy Chief), GET dashboard (locations, total, open cases, recon status incl. cadence/next_due/overdue, expiring ≤90d, recent), GET register?start&end&format=json|csv|pdf (ems_supply_log controlled + narcotic_checks flattened; signatures section in PDF), GET history?control_number|lot|item_id&format=json|pdf. narcotic_routes: custody checks auto-open discrepancy cases; hand-off rule narcotic_handoff=both (default) requires off-going name+signature whenever a holder exists (rig_summary exposes handoff_both, custody_holder); _controlled_items now includes on_hand (tester fix). Config: narcotic_handoff both|oncoming, cs_recon_cadence monthly|quarterly|biennial (TruckChecksSettings tc-narcotic-handoff-*, tc-recon-*). Frontend: /personnel/controlled ControlledCompliancePage (tabs overview/recon/cases/reports; cs-* testids), csComplianceDialogs.js (ReceiptDialog, DestructionDialog, TransferDialog, CustodyBlock), NarcoticPanel 'Transfer' button (narc-transfer) + forced both-sign hand-off (narc-handoff-rule, off_name prefilled with holder). Links: truck-checks-cs-compliance-link, ems-cs-compliance.
- 2026-06 ICONS + EXPIRED LOCKOUT + BIENNIAL FORM (iter124 → 5 passed; browser-verified). Icons: every Air Fill action (truck-checks-air-fill, rig Log air fill, seat/spare fill buttons, AirFillDialog title, cylinder last-fill) uses ScbaBottle instead of Wind; every 'Air Fill Log' title/button (AirFillLogPage h1, truck-checks-air-fill-log-link, tc-open-air-fill-log) shows ScbaBottle + FileText. EXPIRED LOCKOUT: ems_supply_routes._not_expired(item, today, verb) → 400 '<drug> (lot X) expired YYYY-MM-DD — you cannot issue/move/transfer/administer it. Record its destruction under DEA Compliance → Destruction (DEA 41).' applied to issue slips (controlled lines), safe→apparatus, /controlled/transfers, /narcotics/use; /narcotics/rig items carry expired:true; pickers label '· EXPIRED'; UseForm blocker explains. Destruction stays allowed. BIENNIAL FORM: config cs_biennial_form (default False) + dea_registration_number; GET /controlled/reconciliations/{id}/biennial.pdf (403 when off) renders a 21 CFR 1304.11-style Controlled Substance Inventory Record (registrant, DEA #, date, opening/close checkboxes, per-location rows record/actual/variance, both signatures); settings tc-biennial-toggle + tc-dea-number; reconciliation history shows 'Biennial inventory form' button (cs-recon-biennial-<id>) when on; dashboard.biennial_form.
- 2026-06 CONTROLLED SUBSTANCE APPARATUS GROUPS (iter124 → 6 passed; browser-verified, brush chip toggled and restored). Config narcotic_rig_groups {medic, suppression, brush, tender, support: bool} default all on (merge on PUT; 400 unknown group). truck_check_routes.narcotic_group(name) via rig_type: medic|ambulance→medic; engine/ladder/quint/truck/rescue/squad→suppression; brush; tender/tanker; everything else (battalion, chief, EMS supervisor, division chief, utility, boat, other)→support. rig_summary (mode apparatus) disables rigs whose group is off (returns group); issue slip to such a rig 400 'does not carry controlled substances'. Settings chips tc-narcotic-group-<g> under 'On the apparatus'.
- 2026-06 MOBILE COMMAND PAGE SCROLL FIX (browser-verified at 390px). Root cause: StartIncidentCard had an intrinsic min width (552px at 390px viewport) so the page overflowed horizontally under an overflow-x-hidden root (which also became an implicit scroll container) — iOS Safari then locked the page in place after leaving a board. Fixes: tactical root overflow-x-clip; home grid grid-cols-[minmax(0,1fr)]; card min-w-0 max-w-full overflow-hidden p-4 sm:p-6, header shrink-0/min-w-0, field grid grid-cols-1 [&>*]:min-w-0; effect on incidentId change clears any stray body/html overflow/position/touchAction/pointerEvents and scrolls to top.
- 2026-06 CONTROLLED SUBSTANCE LOG REPORT IN REPORTS (curl + browser-verified: Year 2026 + Shift B → 7 events; shift=B&signed_by=castillo&witness=meza → 1 row; PDF 200 with filter line). GET /controlled/register gained shift (letter, matched on ems_supply_log.shift / narcotic_checks.shift), signed_by (case-insensitive substring over issued_by / custody_holder / by / check offgoing_name) and witness (over witness / check oncoming_name); JSON adds filters string, CSV adds Shift column + 'Signed / transferred by' / 'Accepted / witnessed by' headers, PDF titled CONTROLLED SUBSTANCE LOG with 'Filters:' line + Shift column. New GET /controlled/register/people → {signers[], witnesses[]} distinct names for the pickers. Frontend: Reports → Report Type 'Controlled Substance Log' (value controlled-log; no Generate button / shared date inputs) renders components/reports/ControlledLogReport.js: period Dates|Year (cl-mode-range/-year, cl-year-select, cl-start/-end), Shift select from shiftList() (cl-shift-select), NamePicker ×2 (cl-signed-by-select/-input, cl-witness-select/-input: pick from names on the log or type part of a name), Pull PDF (cl-pdf-btn, opens blob), CSV (cl-csv-btn), Clear filters, live count (cl-count), preview table (cl-table, cl-row-<id>) with shift badge + signature pen icons.
- 2026-06 PULL PDF FIX (browser-verified: new tab opens on click and receives the PDF). Root cause: window.open() was called after the awaited fetch, so Safari/iOS (and Chrome popup blocking) discarded it. ControlledLogReport + ControlledCompliancePage (register/history/biennial PDFs) now use the shared openPdf helper (TruckCheckHistoryPage.js): tab opened synchronously on tap, blob URL assigned when ready, anchor-download fallback, backend error detail toasted.
- 2026-06 CONTROLLED LOG REPORT GATED BY SETTING (curl + browser-verified; tenant setting left OFF as found). ReportsPage loads /truck-checks/config; 'Controlled Substance Log' option only renders when narcotic_enabled, and a selected controlled-log type falls back to daily once config says off. Backend _checks_on() → 403 'Controlled substance checks are turned off in Apparatus Check settings' on GET /controlled/register and /controlled/register/people.
- 2026-06 CONTROLLED LOG: APPARATUS + DRUG + CONTROL # FILTERS; DEA COMPLIANCE FOLLOWS OFF SWITCH (curl + browser-verified; tenant setting left OFF as found). GET /controlled/register adds apparatus_name (ems_supply_log apparatus_name OR from_apparatus; narcotic_checks apparatus_name) and already-supported item_id / control_number now surface in the Reports UI; filter line names the rig ('Station safe' for the safe), drug and control #. Issue-slip log rows now store apparatus_name + station_number (4 historical rows backfilled from ems_issues). GET /controlled/register/people returns apparatus[] (rigs from narcotic_rig_items/log/checks, safe last), station_unit, drugs[{id,name}], control_numbers[]. ControlledLogReport: Apparatus (cl-apparatus-select), Drug (cl-drug-select), Control # select + free text (cl-control-select/-input). OFF SWITCH: _checks_on() also guards /controlled/dashboard (403); ControlledCompliancePage shows 'Controlled substance tracking is off' notice (cs-compliance-off, cs-off-back) on 403; /ems-supply/board returns narcotic_enabled and EmsSupplyBoardPage hides the DEA compliance link when off (TruckChecksPage link was already gated).
- 2026-06 APPARATUS GROUP TOGGLES (browser-verified: brush switched on → saved → back off; tenant narcotic_enabled left OFF). 'Which apparatus carry controlled substances' chips replaced by small purple switches, one per group (medic/suppression/brush/tender/support) in a 2-col grid: label row tc-narcotic-group-<g>, Switch tc-narcotic-group-<g>-switch (data-[state=checked]:bg-purple-600, h-4 w-7), ON/OFF text at right; same save({ narcotic_rig_groups: { [g]: v } }).
- 2026-06 PER-APPARATUS CONTROLLED-SUBSTANCE TOGGLES (browser-verified 12 switches; iter122+124 regression run; tenant narcotic_enabled left OFF, fire_chief set false to match its prior inherited state). truck_check_routes: NARC_SUPPORT name matching (most specific first) → battalion (also \bbc\b), ems_supervisor, chief_of_ems, fire_chief ('fire chief' or bare 'chief'), assistant_chief, deputy_chief, division_chief; everything else (utility, boat, other) → support. NARC_GROUP_KEYS validates PUT /truck-checks/config narcotic_rig_groups. narcotic_group_on(cfg, name): support apparatus switches inherit the legacy 'support' value until set on their own; used by narcotic_routes rig_summary and ems_supply_routes issue-slip guard. UI: NARC_GROUPS constant in TruckChecksSettings renders 12 purple switches (tc-narcotic-group-<key>-switch): Medic, Engines…, Brush, Tenders, Battalion Chief (BC), EMS Supervisor, Chief of EMS, Fire Chief, Assistant Chief, Deputy Chief, Division Chief, Other support.
- 2026-06 APPARATUS TOGGLE LABELS (browser-verified; narcotic_enabled restored OFF). Labels now exactly: Medic / Ambulance Units · Engines, Ladders, Quints, Rescues · Brush / Booster Trucks · Tenders / Tankers · Battalion Chief (BC) · EMS / Medical Supervisor · Division Chief of EMS · Fire Chief · Assistant Chief · Deputy Chief · Division Chief · Other Support (Utility, WPU, Boat…). Backend name matching: rig_type adds 'supervisor' (checked before 'medic' so 'Medical Supervisor' ≠ medic) and 'booster' (brush group, also SCBA brush); NARC_SUPPORT checks chief_of_ems ('chief of ems', 'ems chief', 'division chief of ems') before division_chief; ems_supervisor also matches 'medical supervisor' / 'med sup'; SCBA support set includes 'supervisor'. iter121 SCBA groups 3 passed.
- 2026-06 MAIN EMS SUPPLY BOARD LIMITED TO BC & ABOVE + ADMIN RANK SWITCHES (curl + browser-verified with QACAPT/QAFF/QAEMSSUP; iter117 updated to the new rule, 7 passed; iter122/123/124 pass under neutral config; user's config restored). User chose: main board only (station EMS Station Supply stays open to crews), allowed ranks view AND manage, switches start all off. Backend ems_supply_routes: board_access(user) = admin OR rank contains 'chief' OR a switched-on rank in cfg.ems_board_ranks {ems_supervisor, captain, lieutenant} (BOARD_RANKS word lists; short tokens matched whole-word); _editor → board_access (403 'The EMS Supply Board is limited to Battalion Chief and above…'); gated: GET /board, /log, /export, /issues, /requests + all item/issue/import/decline writes + cs_compliance routes (import _editor). Station-level kept on old officer rule via officer_edit/_officer: PUT /stations/{id}/stock/{item} and POST safe-to-apparatus; /stations/{id}/stock returns can_edit (officer) + can_issue (board). truck_check_routes DEFAULT_CONFIG.ems_board_ranks all False; PUT /truck-checks/config ems_board_ranks merges, 400 on unknown. auth_routes /auth/register now stamps the admin's tenant_id on new users (was missing). UI: EmsSupplyBoardPage locked state on 403 → only 'Station stock' tab, summary 'Main supply board is limited to Battalion Chief and above — your station stock is below', CSV hidden; StationsPanel uses stock.can_edit for par/count and stock.can_issue for 'Issue to this station'. TruckChecksSettings new red block tc-ems-board-access with switches tc-ems-board-{ems_supervisor|captain|lieutenant}-switch.
- 2026-06 BOARD ACCESS AUDIT + RANK PREVIEW + INDIVIDUAL ALLOW-LIST (curl + browser-verified; QA users left unchanged, ems_board_users restored to []). Backend ems_supply_routes: ems_board_audit collection via _audit(tid,user,action,detail) {name, rank, shift (person's), duty_shift (rotation), date, time}; _audit_open logs 'opened' once per user / 15 min on GET /board; _log() audits every stock change (restock/use/adjust/signout…); explicit audits on item_added/item_updated/item_deleted/import/issue. GET /ems-supply/access-log?rank&shift&action&start&end → {entries (with label), ranks, shifts, actions} (board-access gated). GET /ems-supply/access (admin) → {counts {admins, chiefs, ems_supervisor, captain, lieutenant}, ranks, allowed[], candidates[]} (active users; chiefs/admins excluded from candidates). Config ems_board_users: [user ids] (PUT replaces list); board_access() grants when user id is listed. UI: EmsSupplyBoardPage new 'Access log' tab (ems-view-access) → pages/personnel/emsAccessLog.js AccessLogPanel (ems-access-rank/-shift/-action selects, table with Shift + On-duty badges, changes in red). Settings: components/admin/BoardAccessBlock.js replaces inline block — each rank switch shows 'would let in N people' / 'lets in N people' (tc-ems-board-<k>-count), base count text (tc-ems-board-base-count), Individuals picker (tc-ems-board-add-person → candidates tc-ems-board-candidate-<id>), allowed chips with remove (tc-ems-board-allowed-<id>, tc-ems-board-remove-<id>).
- 2026-06 RENAMES + MONTHLY CONTROLLED LOG EMAIL (curl + browser-verified; cs_monthly_report left disabled; QA Captain removed again). Renames (display only; stored safe id 'EMS Station Supply' unchanged): board h1 'Central EMS Supply & Expiration Board'; Apparatus Checks card + StationSupplyPage title 'Station EMS Supply'. Monthly email: services/cs_monthly.py — group_of(rank): command_staff = battalion/supervisor, chief_officers = other 'chief'; recipients_for(tid,cfg) dedupes users (via Selected / Command staff / Chief officers); send_monthly_report(tid, force, month_end) builds previous-month PDF via cs_compliance._pdf_bytes(_register_entries) and emails with notifications_routes.send_email_with_pdf (SendGrid attachment), records db.cs_monthly_sends {month, sent, failed, recipients[], forced} idempotent per tenant+month unless forced, skips when not enabled or narcotic_enabled off; run_monthly_cs_reports() loops tenants. Config truck_checks.cs_monthly_report {enabled False, command_staff True, chief_officers True, user_ids []} merged by PUT. Endpoints: GET /controlled/monthly-report (admin: options, groups, recipients, candidates, last, narcotic_enabled), POST /controlled/monthly-report/send-now (admin, forced). Cron: .emergent/crons.yml 'cs-monthly-log' "0 13 1 * *" → POST /api/cron/cs-monthly-log (+/run-now), 5/5 crons now used. UI: components/admin/MonthlyLogEmailBlock.js in DEA section (tc-cs-monthly-enabled, tc-cs-monthly-command_staff/-chief_officers switches, tc-cs-monthly-add-person picker + chips tc-cs-monthly-selected-<id>/-remove-<id>, recipients list tc-cs-monthly-recipient-<id> with no-email warning, tc-cs-monthly-send-now, tc-cs-monthly-last). KNOWN: SendGrid key in env returns HTTP 401 → emails fail until SENDGRID_API_KEY is updated (secrets card requested).
- 2026-06 EMAIL PROVIDER → RESEND (user's own account; curl-verified pipeline, awaiting key). services/mailer.py: send_email(to, recipient_name, subject, html, attachments=[{filename, content bytes}]) → POST https://api.resend.com/emails with Bearer RESEND_API_KEY, from "BC Staffing 360 <RESEND_FROM_EMAIL or onboarding@resend.dev>"; assert_safe_email() hygiene gate (no forms/inputs, https-only links, anchor/host match, no credential asks) on every send; wrap_html() department template; config_status(). notifications_routes: SendGrid removed — send_email_notification / send_email_with_pdf / broadcast / test-email use mailer; GET /notifications/config/status now returns "email": {provider, configured, api_key_set, sender_email, using_test_sender}. database.py SENDGRID_* removed; sendgrid package uninstalled. Secrets needed: RESEND_API_KEY (required), RESEND_FROM_EMAIL (verified-domain sender; without it Resend's onboarding@resend.dev test sender is used, which only delivers to the Resend account owner's inbox).
- 2026-06 RESEND KEYS ADDED (RESEND_API_KEY + RESEND_FROM_EMAIL on bcstaffing360.com). Verified: Resend accepts sends with PDF attachment (200, id returned) using the test sender; sends from the configured address return 403 until bcstaffing360.com is verified at resend.com/domains (DNS records). Nothing else to change in code once verified.
- 2026-06 PERSONNEL → USER SYNC FOR CONTACT FIELDS (curl-verified: PUT /personnel/{id} contact_email/contact_phone → users.email (lower-cased) / users.phone_number; battalion_id also mirrored). User → personnel direction already synced email/phone. QA Captain now has a personnel record (QACAPT, sta-10, A) with qa.captain@example.org.
- 2026-06 OPTION B LIVE: RESEND_FROM_EMAIL = onboarding@resend.dev (test sender; delivers only to the Resend account email info@bcstaffing360.com until the domain is verified). Monthly log send-now: Admin User + Aj Castillo SENT (both info@bcstaffing360.com), QA EMS Supervisor no email. Fix: Resend test-mode recipient check is case-sensitive → mailer.send_email lower-cases/strips `to`; users_routes update lower-cases email on save; one stored user email normalized. When bcstaffing360.com is verified: set RESEND_FROM_EMAIL back to the department sender.
- 2026-06 EMAIL COPY OF EVERY IN-APP NOTIFICATION (verified: overtime re-assigned for Aj Castillo 2026-11-28 → 'Resend accepted email … Overtime Approved'). Root cause of "no overtime email": overtime (and all other flows) only created bell notifications + optional Make.com webhook; nothing emailed. user_notifications_routes.create_notification now calls _email_copy(): if mailer configured and users.email set (and user.email_notifications is not False), sends wrap_html'd title/message; adds an "Open" button only when APP_PUBLIC_URL (https) env is set, else a text hint. mailer logs 'Resend accepted email to …' on success. Overtime record 47142009… left in 'assigned' as the user had it.
- 2026-06 ON DUTY OVERLAP FIX (browser-verified at 1024px: calendar right edge 392 < stations left edge 416). Cause: ShiftCalendar card is w-fit (~370px) but the OnDutyPage sidebar was lg:w-80 (320px), so the card spilled under the station cards on iPad. Sidebar is now flex-shrink-0 lg:w-auto (on-duty-calendar-col) and the stations column flex-1 min-w-0 (on-duty-stations-col).
- 2026-06 SYSTEM-WIDE EMAIL WORKFLOW CHECK (tests/email_workflow_check.py; recipient BC Aj Castillo info@bcstaffing360.com). All accepted by Resend: Overtime approved ×1, Shift trade request to partner ×1, Leave on-behalf approved ×3 (Vacation approved + 2× Below Minimum Staffing alerts), Broadcast email ×1, Monthly controlled log PDF ×2, Admin test email ×1. Fix: dispatch_alert() now passes email=False to create_notification when it emails itself (no double email); create_notification gained `email` kwarg. Test data cleaned: leave reversed, trade cancelled. Not exercised individually (same create_notification path): apparatus-check equipment alerts (roster), narcotic discrepancy, deployments, fill-in, payback, approve/deny/reverse, weather.
- 2026-06 SHIFT TRADE: BC-TARGETED APPROVAL EMAILS + SAME-SHIFT BLOCK (curl-verified with QACAPT (A) ⇄ QAFFC (C); test trades reversed). validated_trade: 400 "You are both on X Shift — trades have to be with a member on a different shift"; TradeRequestDialog hides same-shift coworkers; copy updated ("…your Battalion Chief is notified to approve it"). New notify_member_bcs(user, people, …): BCs whose battalion (users.battalion_id or their personnel record) matches the member's battalion_id + admins, falling back to all BCs when no match. accept_trade → notify_member_bcs(requester [+ partner when payback day already set]) "Shift trade needs your approval — …" (replaces notify_approvers to all officers). confirm_payback_date → notify_member_bcs(partner) "Trade payback day set — …". Emails confirmed accepted by Resend for both steps.
- 2026-06 TRADE APPROVAL ROUTING BY RANK (curl-verified: QAFF firefighter trade → only QA Captain (sta-10, A) notified; QACAPT captain trade → BC + admin). notify_trade_approvers(user, person, …): _is_officer_rank (lieutenant/captain/chief/supervisor/'lt') → notify_member_bcs; otherwise station officers = personnel at the member's station with Lt/Capt rank (same shift preferred, else any shift) mapped to users; fallback BCs. Used by accept_trade (requester; partner too when payback set and their approver differs) and confirm_payback_date (partner). UI copy updated in RequestDialogs + ShiftTradePage. QAFF now has a personnel record (sta-10, A, bat-8110).
- 2026-06 SHIFT TRADE APPROVAL ROUTING BY RANK (tests/test_iter130_email_action.py 2 passed). requests_routes: `trade_approver_ids(user, person)` — FF/Engineer/Paramedic → station Lt/Capt (same shift first, any shift at the station, else BC); Lt/Capt/Chief rank → `member_bc_ids` (Battalion Chief by battalion, fallback all BCs). ADMINS ARE NO LONGER NOTIFIED of trade approvals (user request). Used by accept_trade (requester [+ partner if different station/officer class]) and confirm_payback_date. Old tests/test_iter80_trade_ranks.py fail only on the same-shift rule (pre-existing, seeded A⇄A).
- 2026-06 ONE-TAP APPROVE / DENY FROM EMAIL. `email_actions` collection {id, token_hash(sha256), request_id, user_id, tenant_id, expires_at(+14d), used_at, action}. accept_trade mints one token per approver and passes `email_actions=[Approve, Deny]` to create_notification → `_email_copy` renders green/red buttons + note (hygiene gate ok). Public GET /api/requests/email-action/{token}?do=approve|deny (no auth; token-bound) → branded HTML page: approved / denied / Already recorded / Already decided (by X) / expired / not valid (400) / not authorized; re-checks `can_approve_trades` on the stored user and request status == pending; calls shared `_approve` / new `_deny` with note "Approved/Denied from email". Button base URL = APP_PUBLIC_URL (set on publish) else the caller's https Origin header (`public_base(request)`), so preview works without config. Copy updated in TradeRequestDialog + ShiftTradePage.
- 2026-06 APPARATUS CHECKS DATE PICKER (iPad Safari fix). The hidden opacity-0 native `<input type="date">` in truckCheckHeader.js ShiftTabs opened iPadOS's month/year wheel with a blank day grid. Replaced with Popover + shadcn Calendar (mode="single"); trigger `shift-date-display`, popover `shift-date-picker`; local-date ↔ ISO helpers isoToLocal/localToIso; tour mode still snaps to tour day 1 via pick(). Browser-verified day grid renders and selects.
- 2026-06 APPARATUS CHECKS CALENDAR SHIFT CIRCLES. truckCheckHeader.js `shiftModifiers(shifts, tourMode)` → react-day-picker function modifiers shift{A,B,C} using the Daily Worksheet `.shift-day-X !rounded-full` classes (tinted circle, admin colours), plus `laterTourDay` → `.later-tour-day` (index.css: faded, dashed ring) for tour days after day 1 when no checks are due. Legend `shift-date-legend` (tour-mode entry reads "2nd day of the tour"). Browser-verified; user asked for circles instead of dots.
- 2026-06 Apparatus Checks picker: selected day fills with that day's shift colour (`.shift-pick-cal .shift-day-X.shift-pick-selected` in index.css sets background + --tw-ring-color from var(--shift-X)); scoped to the Apparatus Checks calendar so the Daily Worksheet keeps its red selection. Browser-verified.
- 2026-06 Worksheet / On Duty / Day-of-Staffing calendars (shared components/dashboard/ShiftCalendar.js) now use the same shift-coloured selected-day highlight (`shift-pick-cal` + `shift-pick-selected`, fallback !bg-primary for days outside the modifier range). Browser-verified on On Duty.
- 2026-06 APPARATUS CHECKS DEFAULT STATION. Config `default_station`: "mine" (default) | "all" (PUT /api/truck-checks/config, validated). Overview `my_station_id` now resolved by `my_station_id(user)` = user.station_id else linked personnel record's station_id. TruckChecksPage: default = my station when setting is mine (falls back to all when the member has no station), picker choice persists in sessionStorage only (was localStorage, which overrode the default forever). Admin → Apparatus Checks settings: "Open to the member's own station" / "Open to all stations" (tc-default-station-mine/all). Verified QAFF opens on Station 10.
- 2026-06 TEST DATA WIPE (one-time, user request): deleted all ems_supply_log, ems_issues, ems_requests, ems_station_stock, narcotic_rig_items, narcotic_checks, cs_* records, cs_monthly_sends; kept the 62 ems_supply_items (central inventory) with alert flags reset. Controlled substance checks left ON (user had them on in production use).
- 2026-06 CONTROLLED LOG DELETIONS (tests/test_iter131_cs_log_delete.py 2 passed; UI smoke ok). Config `cs_log_deleters: [user_ids]` (admin-appointed; admins always can) — Settings › Apparatus Checks › "Who can delete controlled log entries" (components/admin/CsLogDeletersBlock.js, GET /api/controlled/register/deleters). DELETE /api/controlled/register/{entry_id} {reason≥3 chars} soft-deletes (sets deleted_at/by/reason on ems_supply_log row, or on one item line of a narcotic_check for "checkid:itemid") and writes cs_log_deletions {entry snapshot, by, by_id, rank, role, reason, at}. Register/dashboard queries exclude deleted rows. GET /api/controlled/register/deletions = trail. Appointed non-board users get read access to the register (`_register_access`). Report UI: trash icon per row when `can_delete`, reason dialog (cl-delete-*), "Deletions" panel (cl-deletions).
- 2026-06 Central EMS Supply & Expiration Board header now shows the user's BC shield/heartbeat logo (recoloured red #ef4444, white made transparent) at /app/frontend/public/bc-shield-red.png (`ems-board-logo`), replacing the Pill icon in the H1.
- 2026-06 Red BC shield (/bc-shield-red.png) now also on: Station EMS Supply cards in Apparatus Checks (station-supply-logo-{n}), Station EMS Supply page H1 (station-supply-logo), Controlled Substance Compliance H1 (dea-page-logo). Unused Warehouse imports removed. Browser-verified.
- 2026-06 OVERTIME ICON. User's clock+plus mark → /app/frontend/public/overtime-icon.png (black→alpha mask); components/icons/OvertimeIcon.js renders it via CSS mask-image + currentColor so it recolours like lucide icons. Used in Navbar (Personnel › Overtime, Battalion Chief › Overtime Availability, desktop + mobile) and in both Overtime Availability page H1s (overtime-page-logo, red). Browser-verified.
- 2026-06 COMMAND BOARD ACCESS (tests/test_iter132_command_access.py passed). tactical_settings.command_access: "all" (default — every rank may open/run a board) | "officers" (Lt+). `require_runner` dependency replaces require_role(OFFICERS) across tactical_routes (68), ics_forms_routes (8), geo_routes (2); officers/admins always pass. GET /api/tactical/settings returns `can_run`; PUT command_access is admin-only (BC still edits other board defaults). Admin UI: Settings › "Command Board access" card (components/admin/CommandAccessSettings.js, command-access-all / command-access-officers). TacticalWorksheetPage viewOnly = !settings.can_run (fallback !canEdit while loading); copy updated. Watching a live board stays open to all ranks.
- 2026-06 "Back to …" on Apparatus Assignments: Deputy Chief pages (DepartmentBoardPage "All Battalions", TourProjectionsPage) navigate to /officer/apparatus with router state `{from: {path, label}}`; ApparatusPage shows `apparatus-back-btn` ("Back to All Battalions" / "Back to Tour Projections") only when that state is present — direct visits / nav links show nothing. Browser-verified.
- 2026-06 Day of Staffing layout: replaced lg:grid-cols-12 (3/9 split too narrow for the fixed-width ShiftCalendar on iPad landscape) with the On Duty pattern — flex row, calendar `flex-shrink-0 lg:w-auto` (day-of-staffing-calendar-col) + stations `flex-1 min-w-0`. Verified at 1024px: no overlap.
- 2026-06 Officer Log composer on phones: entry row now wraps (flex-wrap, textarea basis-full order-last on <sm; single row from sm up) so the text field is full width under time + category instead of a 1-char-wide vertical column. Verified at 390px.
- 2026-06 PHONE LAYOUT SWEEP (390px, all /officer + /personnel routes + /profile + /overtime, automated overflow/narrow-field check). Fixed: Deployment Roster/Log header (search w-full sm:w-64, flex-wrap), Deployment History TabsList (h-auto flex-wrap), EMTF/TIFMAS log stats grid (1→sm:3 cols) + header wrap, EMS Supply view switcher (flex-wrap max-w-full), Apparatus Checks header buttons (flex-wrap). All routes now scrollWidth == viewport.
- 2026-06 CHIEF PAGES PHONE SWEEP (390px, all /battalion-chief + /deputy-chief + dashboard/on-duty/reports/command). Fixed header action rows (flex-wrap) on Deployment, Leave/Sick/Vacation/Holiday Management, BC Overtime, Part-Time, Volunteer, Day of Staffing; Leave Calendar + Calendar View legends wrap (shift group border-l only ≥sm); Leave records date-nav row wraps, view-date button min-w 150px on phones; Calendar View month title min-w 9rem on phones. All routes scrollWidth == viewport.
- 2026-06 TOOLS PAGES PHONE SWEEP (390px: /tools/personnel, users, stations, branding, part-time, volunteers, /settings, /battalion-chief/displays, /command/ics). Fixed Personnel Management header action row (flex-wrap) and Leave Year settings Reset/Save row (flex-wrap gap-2). All pass; the full app has now been swept at phone width.
- 2026-06 PHONE TABLE CARDS. New components/ui/record-card.js: `RecordCard` (title/subtitle/badge/lines/status/actions/select) + `PhoneOnly` (<sm) / `DesktopOnly` (sm+) wrappers. Tables now render as stacked cards on phones (desktop/iPad unchanged): Personnel Management (personnel-card-*, select-card-*, edit/password/delete-card-*), Users (user-card-*), Leave/Sick/Vacation/Holiday records (leave-card-*, FMLA + edit/delete-card), BC Overtime Availability (overtime-card-*, ot-station/status-select-card-*), Deployment Roster (roster-card-*, qualification chips), Deployment Log (deployment-log-card-*), Central EMS Supply board (ems-card-*, ems-adjust/log/edit/delete-card-*), Controlled Substance Log report (cl-card-*, cl-delete-card-*). Card testids use a `-card` suffix so table testids stay unique. Browser-verified at 390px (0 visible tables, no overflow) and desktop (tables only).
- 2026-06 MORE PHONE CARDS: Leave Balances (balance-card-*), Part-Time pending (pending-card-*, station-select-card-*, approve/decline-card-btn-*) + assigned (assigned-card-*, reassign/unassign-card-btn-*), Volunteer (volunteer-card-*, station/hours/status-select-card-*), EMTF Rank (emtf-rank-card-*, select-personnel-card-* drives deploy selection) + TIFMAS Rank (tifmas-rank-card-*), Controlled Log Deletions trail (cl-deletion-card-*). Browser-verified at 390px. Remaining tables left as scrollable on purpose: import previews/history, personnel OvertimeAvailability (5 cols fit), station supply.
- 2026-06 PHONE STICKY SEARCH. components/ui/phone-sticky-search.js `PhoneStickySearch` (sm:hidden, sticky top-16, shows "n shown" + clear) appears only once the page's own search box (anchorRef via IntersectionObserver) scrolls off the top; hides again when it's back in view. Wired on Personnel Management (personnel-sticky-search), Users (users-sticky-search), Deployment Roster/Log (roster-/deployment-log-sticky-search), Leave Balances (balances-sticky-search), Central EMS Supply board (ems-sticky-search). Shares the page's existing search state. Browser-verified at 390px; invisible on desktop.
- 2026-06 Landing page "Comprehensive Platform Features" expanded from 7 to 15 cards: + Apparatus Checks, Central EMS Supply & Expiration Board, Controlled Substance Compliance, Shift Trades & Leave Requests, Officer Daily Log, Station Display Boards, "Hey Chief" Voice Assistant, Part-Time & Volunteer Management (pages/LandingPage.js `features`). Browser-verified.
- 2026-11: Enlarged red BC shield on Central EMS Supply board header (h-9 -> h-12).
- 2026-11: Station EMS Supply + DEA Compliance shields enlarged to h-12. All outgoing emails auto-format dates as MM/DD/YYYY (mailer.us_dates, text nodes only). Overtime approval notices include station + shift; members notified (in-app + email) when assigned OT is cancelled/declined/reset/deleted (overtime_routes.notify_overtime).
- 2026-11: Daily Worksheet Remarks › Overtime tab auto-lists assigned OT (name, hrs, shift, station). Holiday/Vacation/Sick title-cased in remarks tabs + staffing grid rows.
- 2026-12: Admin Settings › Riding position names: letters A-D (default), Officer/Engineer/FF1/FF2, Officer/FF1/FF2/Engineer, or custom. Stored codes stay A-D; labels via utils/ridingPositions.posLabel (Apparatus, fill-in dialogs, On Duty, Day of Staffing, Reports + Excel/PDF, station TV board, profile, Chief). API GET/PUT /api/tenants/settings/riding-positions.
- 2026-12: Seat rank matching. utils/seatRules.js + components/apparatus/SeatFlag.js flag Officer seat (A in letters mode) without Lt/Capt+ or can_ride_officer, Engineer seat (D in letters mode) without Engineer+ or can_ride_engineer, Battalion/Chief units without BC rank or can_ride_bc. Paramedic/EMT-only ranks blocked from non-medic apparatus (toast in Apparatus dialog + Day of Staffing drag; backend services/seat_rules.py 400 on assignment create/update + fill-ins). New Personnel switches: Approved to ride engineer / Battalion Chief.

## REMINDERS (user asked to be reminded)
- Email code check (email 2FA) for admins / controlled-log deleters: deferred by user 2026-12, remind at next session.
- Security hardening roadmap (assessment only, nothing built yet): WAF/bot protection, MFA + short sessions + login lockout, dependency scanning, secure-code review, monitoring/alerts, immutable backups + tested restore, external pen test before launch.
- 2026-12: SECURITY item 2 (partial). Idle sign-out: Super Admin › tenant Features dialog › "Automatic sign-out when idle" (off by default; 15/20/30 min). Stored tenants.settings.idle_signout. Frontend components/auth/IdleSignout.js locks the screen over the current page (page stays mounted, unsaved work kept); POST /api/auth/lock revokes token jti (db.revoked_tokens, TTL); POST /api/auth/unlock re-auths same user with password. Reload while locked -> lock screen then same URL. AuthContext api is now a single stable axios instance (token via interceptor). Login lockout: 5 failed tries in 15 min -> 15-min lock (db.login_failures), applies to /auth/login and /auth/unlock.
- NOTE: tenants.settings.logo_url holds a ~2.7MB base64 image, making /api/tenants ~2.7MB (slow; preview proxy truncates). Recommend moving logo to object storage.
- STILL TO DO (security item 2): email code check (2FA) for admins (user asked to be reminded).
- 2026-12: Refresh/reload counts as activity (stays signed in on same page, no lock); only an already-locked screen stays locked after refresh. Fixed: tab going hidden on refresh no longer triggers the idle check.
- 2026-12: EMAIL CODE CHECK (done): services/security.py + routes/security_routes.py. Admin Settings › Security: code at sign-in (admins + appointed CS-log deleters, every sign-in; no email = blocked), code for every controlled-log deletion, Security Activity page toggle, alert emails toggle (lockout, 10+ failed sign-ins/10 min, repeated wrong codes; 30-min cooldown). Super Admin Features dialog: "Allow email code check" master switch. Super admins skip the sign-in code. Medina: page_enabled on, codes/alerts off.
- 2026-12: DRAFT SAVING (done): hooks/useDraft.js (localStorage per user, 7-day expiry, signatures never stored). Wired: truck checks, narcotic custody check/use, safe-to-rig move, CS receipt/destruction/transfer, EMS issue/request, CS reconciliation, Remarks edit, leave/trade dialogs, OT availability. Station log composer already had its own draft. Tactical/command board fields save on blur; app now blurs the active field when the tab is hidden/pagehide so they save before a phone suspends.
- Tests: backend/tests/test_security_email_code.py (11 pass), iteration_95.json.
- 2026-12: Resend domain bcstaffing360.com VERIFIED; sender now info@bcstaffing360.com. Test email to Lauren Simpson (albert.castillo12@outlook.com) accepted by Resend (200).
- 2026-12: OT emails: 'Fire Station 10-B Shift' format; .ics calendar attachment (07:00 dept time start, hours duration, 12h reminder; cancellation sends METHOD:CANCEL same UID). Email footer now 'We never ask for usernames, passwords, or personal identification information by email.'
- 2026-12: Settings › Shift start time (settings.shift_start_time, default 07:00; GET/PUT /api/tenants/settings/shift-start). services/calendar_invite.py builds .ics: OT (timed, cancel removes), approved shift trades (each member gets the shift they work, at covered member's station, 24h), approved leave (all-day per approved day). Quarterly OT recap (services/ot_summary.py) runs inside daily ems-supply-alerts cron on Jan/Apr/Jul/Oct 1 dept time, once per tenant/quarter (db.ot_quarter_summaries); run-now: POST /api/cron/ot-quarter-summary/run-now?tenant_id&today&personnel_id (cron secret).
- 2026-12: Shift start card: Regular (12h AM/PM) vs Military (24h, e.g. 0700 hrs) toggle; settings.time_format '12h'|'24h'.
- 2026-12: Calendar subscribe link (routes/calendar_feed_routes.py): per-user calendar_token; public GET /api/calendar/feed/{token}.ics (approved OT, approved trades member works, approved leave_records; last 60 days + upcoming; REFRESH 1h), GET /api/calendar/subscribe/{token} 302 -> webcal (email button must be https), /my-link, /my-link/reset, /my-link/email, admin POST /send-link/{user_id}. Profile 'My calendar link' card; User Management green calendar button. Sent test links to Lauren + admin (preview URL; re-send after publishing).
- 2026-12: Tenant logo in every email header: routes/public_assets_routes.py serves resized PNG (≤240px, cached in db.tenant_logo_cache by logo hash) at /api/public/tenant-logo/{tid}.png; public https base captured from /api/auth requests (db.platform_settings id=public_base). mailer.wrap_html has <!--TENANT_LOGO--> placeholder filled in send_email (tenant from kwarg or recipient's user/personnel email).
- 2026-12: Per-tenant email branding (Super Admin › Features › Email branding): settings.email_branding {display_name, show_logo}; GET/PUT /api/tenants/{tid}/email-branding. Header shows logo + display name (subtitle = email heading), From name = display name, footer 'Automated message from BC Staffing 360 on behalf of X'. Address stays info@bcstaffing360.com. Medina set to 'Medina County Fire/EMS'.
- 2026-12: Add/Edit Personnel: Station dropdown has 'Admin' (station_id='admin'); shift not required/disabled, backend forces shift ''. List shows an 'Admin' group (Admin Staff badge) first.
- 2026-12: Admin Settings › Automatic Email Notifications toggles (settings.email_toggles: riding_assignment, overtime_changed, leave_outlook; GET/PUT /api/tenants/settings/email-notifications). Apparatus page asks 'Notify these members by email?' before crew saves (?notify=true/false; Escape cancels save). New 'Overtime Changed' email + replacing .ics (same UID, higher SEQUENCE). Fixed overtime_hours_worked drift (create-as-assigned and hour edits now counted). Tested iteration_96.
- 2026-12: Crew removals notify: removed member (incl. volunteers) gets 'Removed from Riding Assignment'; remaining crew get 'Crew Change' naming who was removed. Follows riding_assignment toggle + Send/Don't send prompt (prompt lists removed names).
- 2026-12: Day of Staffing click-to-assign (click person → that station's apparatus highlight → click apparatus → SeatAssignDialog w/ Riding Position Names, notify prompt). Fixed same-station drag onto apparatus (was ignored). Context menu 'Assign to apparatus at Station X'. Tested iteration_97.
- 2026-12: Day of Staffing: member's current apparatus is excluded from click-to-assign targets (shown 'Current apparatus'), context submenu and same-apparatus drops.
- 2026-12: Day of Staffing: drag apparatus member down to 'All Shift Personnel' → removed from apparatus (notify prompt; empty record deleted).
- 2026-12: On-duty time tracking (duty_times per member/day/station): 'On shift HHMM' + clock pop-up on Apparatus Assignments (Day1/Day2 on, optional off, Now/0600, tour-end note, history w/o names, amber when not shift start). Auto off/on for mid-shift fill-in/re-route/return (current duty day), fill-in delete undoes, same-station rig moves add history only. GET/PUT /api/duty-times. Tested iteration_98 + fixes.
- 2026-12: Duty times: per-day 'Not working this day' switch (not_working flag; chip 'Not working today' amber), shortcut link after Day 1 off time to mark Day 2 not working; works either direction.
- 2026-12: Duty-time pop-up 'Benefit time' dropdown (Holiday/Vacation/Sick + auto hours: late arrival + early leave, 24 for not-working) → posts approved leave via on-behalf pipeline (balances, worksheet Remarks tab, calendar). Change = reverse + repost; None = reverse. BC/Admin (can_approve_leave) only.
- 2026-12: Optional UKG TeleStaff (Kronos) payroll connection per tenant (Super Admin › tenant row › Landmark button). settings.payroll_integration {enabled, system, delivery file|sftp|api, codes REG/OT/VAC/SICK/HOL, sftp{}, api{}}; secrets Fernet-encrypted in payroll_secrets (PAYROLL_SECRET_KEY in backend/.env). services/payroll_sync.py builds REG (duty times / default 24h, trades, minus leave; past days only), OT (assigned), leave lines; payroll_outbox diff (add/update/delete); touch() batched 5s after overtime/leave/duty-time changes; nightly catch-up via ems-supply-alerts cron. Routes /api/tenants/{tid}/payroll-integration (+/test,/sync,/pending,/export). Personnel.telestaff_id (Payroll System ID) overrides payroll_number. UKG has no public write API: real SFTP/API details must come from UKG per department. Tested iteration_99.

## Saved for later (user asked to keep in mind, 2026-12) — payroll follow-ups
1. TeleStaff File Layout: match export to the exact column layout from the department's UKG contact.
2. Payroll Period Lock: lock overtime/leave/on-duty times once a pay period is sent; late edits need chief sign-off.
3. Payroll Summary Email: email payroll a one-page total by member and pay code per sent batch.
4. Trade Lines for Payroll: add shift trades as their own payroll lines (who worked for whom).
- 2026-12: Duty-time benefit removal/edit: reverse restores exact deducted hours (rollover cap no longer applied to refunds); daily worksheet station remarks get '— Benefit Time —' POSTED/REMOVED lines; frontend auto-sets No benefit time when times return to a full normal day.
- 2026-12: Leave Management shift folder tabs (components/ui/shift-folder-tabs.jsx: ShiftFolderTabs + ResultsPager 10–100). Used by ShiftGroups (member requests & shift trades, dynamic 3/4 shifts) and Leave records card (+balances follow tab; default on-duty shift). Tested iteration_100 + mobile fixes.
- 2026-12: Folder tabs on Personnel Management (All/A/B/C/[D]/Admin, replaces shift dropdown) and Overtime Availability (All/A/B/C + name search + pager). Per-user remembered results-per-page (localStorage bc360.pageSize.<uid>.<list>). Name search inside leave request tabs and leave records. Tested iteration_101.
- 2026-12: Per-tenant SSO (OIDC: Okta, Microsoft Entra ID, Google Workspace, other) — Super Admin tenant row KeyRound button (SsoSettings.js). tenants.sso {enabled, required, provider, issuer|entra_tenant_id, client_id, email_domains, auto_create}; secret Fernet in sso_secrets. Flow: POST /api/auth/sso/discover (email domain → tenant, same-origin only) → IdP → GET /api/auth/sso/callback (PKCE/state/nonce, JWKS verify) → /sso/complete?c= one-time → POST /api/auth/sso/exchange → app JWT. Match users.email → personnel.contact_email → auto-create firefighter (sso_pending_review, Security Activity event). Required SSO blocks password login (403) except super admin. Lock screen 'Sign back in with SSO'. Tested iteration_102 + mocked IdP.

## REMINDERS requested by user (bring up later)
- SSO Review List: show admins new SSO-created accounts to approve and assign rank, station, role in one place
- Role From Provider: set member role automatically from Okta/Entra groups (Battalion Chiefs, Captains)
- Test Sign-In Button: let Super Admin try a department's SSO setup before requiring it
- SSO for Volunteers: let volunteers use department SSO without a payroll number
- (Also saved earlier) Payroll: exact UKG column layout, payroll-period lock/sign-off, payroll summary email, shift trade payroll lines
- 2026-12: Module Hub (/hub) shown after every sign-in (LoginPage → /hub; '/' and AfterLoginRedirect → /hub; super admin without tenant context still sees landing). Tiles from GET /api/modules {department:{name,logo}, modules[can_open, locked_reason]}. Defaults: BC Staffing 360 Platform (/dashboard), Command (/command/tactical), Apparatus Checks (/personnel/truck-checks) live; Training, Pre-Plans, Document Center coming soon. Super Admin → All Tenants → "Module hub" button (ModuleManager.js): add/edit/reorder/soft-delete custom modules, status live/coming soon, all or selected departments (others see locked). Navbar grid icon returns to hub. Tested iteration_103 (13/13 backend, frontend flows pass).
- Hub backlog: build out Training, Pre-Plans, Document Center modules.
- 2026-12: Document Center (/documents, documents_routes.py): SOGs/policies/etc uploaded to Emergent object storage (20 MB, PDF/Word/Excel/PPT/txt/images), in-app viewer, versions (new version resets sign-offs), optional "Read and understood" sign-off (tenant toggle settings.documents.ack_enabled + per-doc), managers = admin/battalion_chief roles + named personnel (settings.documents.manager_ids), sign-off status list, email notify on post/update. Tested iteration_104.
- 2026-12: Training (/training, training_routes.py): fire (ISO Item 580 targets: company 192, facility 18, officer 12, driver 12, hazmat 6) + EMS CE hours; members log own or admin toggle officers/training staff only (settings.training.entry_mode, staff_ids); officer company training for attendees with "Also enter on my training log"; department ISO table; certifications (Fire/EMS/ICS catalog + custom) with status; cert expiration emails 90/60/30/0 days via cron cert-expirations (13:00 UTC), toggle settings.training.cert_reminders. Tested iteration_104.
- Backlog: Pre-Plans module; training/doc reports export; pdf.js viewer if iOS multi-page PDF issues reported.
- 2026-12: Training Dashboard (default tab on /training; GET /api/training/dashboard, services/training_dashboard.py): KPIs, ISO compliance rings (prorated pace toggle settings.training.pace_enabled), furthest-behind list, monthly fire/EMS trend vs last year, station & shift averages, recent classes + top topics, expiring certs, TCFP structural CE (20 h incl. 2 h structural + 2 h injury report review; records flags tcfp_ce/tcfp_structural/tcfp_injury_review). Officers see department only if settings.training.officers_department_view; members see personal. Tested iteration_105 (16/16).
- 2026-12: Super Admin per-tenant Modules dialog (tenant row grid icon, TenantModules.js; GET/PUT /api/platform/tenants/{id}/modules): module on/off (settings.disabled_modules; enforced via require_module in training/documents APIs → 403; hub tile locked), plus Training defaults (entry mode, cert emails, pace, TCFP, officer dept view) and Document sign-off toggle. Tested iteration_106 (9/9).
- 2026-12: Department setup suite (setup_routes.py, services/roster_import.py):
  - Roster Import Check: POST /api/roster/preview|validate|commit (xlsx/csv, per-cell errors, update by payroll #, add new + user with temp password, warn if payroll used in another tenant). UI RosterImport.js used in Personnel Management Import and setup wizard.
  - Setup Progress Tracker: GET /api/platform/tenants/{id}/setup-status, /api/platform/setup-overview; Super Admin tenants table "Setup" column; users.last_login now recorded on sign-in.
  - New Tenant Wizard: TenantSetupWizard.js (logo & name, stations & shifts, modules, roster, go-live checklist); opens automatically after the onboarding wizard's Done; logo PUT /api/platform/tenants/{id}/logo.
  - Sign-Off Tracker: GET /api/documents/tracker, POST /api/documents/{id}/remind, document due_date, settings overdue_mode (due_date|unsigned) + weekly_reminders; weekly cron doc-signoff-reminders (Mon 13:00 UTC). Tested iteration_107.
- 2026-12: Setup wizard step 2 'Stations & shifts' now has StationEditor.js (super admin add battalions, add/edit/delete stations with apparatus chips & min staffing; delete blocked when members assigned). APIs: GET /api/platform/tenants/{id}/structure, POST .../battalions, POST/PUT/DELETE .../stations. Self-tested via UI.
