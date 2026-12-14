import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider, useAuth, RETURN_KEY } from "./context/AuthContext";
import { IdleSignoutGuard } from "./components/auth/IdleSignout";
import SecurityActivityPage from "./pages/tools/SecurityActivityPage";
import { StaffingProvider } from "./context/StaffingContext";
import { ThemeProvider } from "./context/ThemeContext";
import { BrandingProvider } from "./context/BrandingContext";
import { TimezoneProvider } from "./context/TimezoneContext";
import { WebSocketProvider } from "./contexts/WebSocketContext";
import { MinStaffingAlertListener } from "./components/layout/MinStaffingAlertListener";
import { ChiefLauncher } from "./components/chief/ChiefLauncher";
import { FeaturesProvider, Feature, FeatureGuard } from "./context/FeaturesContext";
import { SettingsProvider } from "./contexts/SettingsContext";
import { ChangePasswordModal } from "./components/auth/ChangePasswordModal";
import ImpersonationBanner from "./components/layout/ImpersonationBanner";
import { getSubdomain } from "./utils/tenantUtils";

// Pages
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { ClientLoginPage } from "./pages/ClientLoginPage";
import { MedinaCountyLoginPage } from "./pages/MedinaCountyLoginPage";
import { PlatformSettingsPage } from "./pages/PlatformSettingsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ApparatusPage } from "./pages/battalion-chief/ApparatusPage";
import StationLogPage from "./pages/officer/StationLogPage";
import TruckChecksPage from "./pages/personnel/TruckChecksPage";
import TruckCheckRigPage from "./pages/personnel/TruckCheckRigPage";
import TruckCheckHistoryPage from "./pages/personnel/TruckCheckHistoryPage";
import AirFillLogPage from "./pages/personnel/AirFillLogPage";
import TestLogPage from "./pages/personnel/TestLogPage";
import StationSupplyPage from "./pages/personnel/StationSupplyPage";
import ControlledCompliancePage from "./pages/personnel/ControlledCompliancePage";
import NarcoticLogPage from "./pages/personnel/NarcoticLogPage";
import EmsSupplyBoardPage from "./pages/personnel/EmsSupplyBoardPage";
import TruckCheckShiftReportPage from "./pages/personnel/TruckCheckShiftReportPage";
import { StationDisplaysPage } from "./pages/battalion-chief/StationDisplaysPage";
import StationDisplayPage from "./pages/StationDisplayPage";
import { LeaveHubPage } from "./pages/battalion-chief/LeaveHubPage";
import { OvertimePage } from "./pages/battalion-chief/OvertimePage";
import { FillInsPage } from "./pages/battalion-chief/FillInsPage";
import { VolunteerPage } from "./pages/battalion-chief/VolunteerPage";
import { PartTimeBCPage } from "./pages/battalion-chief/PartTimeBCPage";
import { DeploymentPage } from "./pages/battalion-chief/DeploymentPage";
import SsoCompletePage from "./pages/SsoCompletePage";
import ModuleHubPage from "./pages/ModuleHubPage";
import TrainingPage from "./pages/TrainingPage";
import DocumentCenterPage from "./pages/DocumentCenterPage";
import { DayOfStaffingPage } from "./pages/deputy-chief/DayOfStaffingPage";
import TacticalWorksheetPage from "./pages/command/TacticalWorksheetPage";
import IcsFormsPage from "./pages/command/IcsFormsPage";
import SketchWindowPage from "./pages/command/SketchWindowPage";
import PersonalIcsFormsPage from "./pages/personnel/PersonalIcsFormsPage";
import SharedIcsFormsPage from "./pages/personnel/SharedIcsFormsPage";
import ShiftTradePage from "./pages/personnel/ShiftTradePage";
import LeaveRequestPage from "./pages/personnel/LeaveRequestPage";
import { CalendarViewPage } from "./pages/deputy-chief/CalendarViewPage";
import { DepartmentBoardPage } from "./pages/deputy-chief/DepartmentBoardPage";
import { TourProjectionsPage } from "./pages/deputy-chief/TourProjectionsPage";
import { PersonnelManagementPage } from "./pages/tools/PersonnelManagementPage";
import { UserManagementPage } from "./pages/tools/UserManagementPage";
import { StationManagementPage } from "./pages/tools/StationManagementPage";
import { VolunteerManagementPage } from "./pages/tools/VolunteerManagementPage";
import { PartTimeManagementPage } from "./pages/tools/PartTimeManagementPage";
import { BrandingSettingsPage } from "./pages/tools/BrandingSettingsPage";
import { ReportsPage } from "./pages/ReportsPage";
import { FmlaReportPage } from "./pages/FmlaReportPage";
import { OvertimeAvailabilityPage } from "./pages/OvertimeAvailabilityPage";
import { VolunteerAvailabilityPage } from "./pages/VolunteerAvailabilityPage";
import { PartTimeAvailabilityPage } from "./pages/PartTimeAvailabilityPage";
import { OnDutyPage } from "./pages/OnDutyPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ChangeLogPage } from "./pages/ChangeLogPage";
import NotificationsPage from "./pages/NotificationsPage";
import SuperAdminDashboard from "./pages/admin/SuperAdminDashboard";

// Deployment Tracker Pages
import { DeploymentRosterPage } from "./pages/deployment-tracker/DeploymentRosterPage";
import { DeploymentLogPage } from "./pages/deployment-tracker/DeploymentLogPage";
import { TIFMASRankPage } from "./pages/deployment-tracker/TIFMASRankPage";
import { EMTFRankPage } from "./pages/deployment-tracker/EMTFRankPage";
import { DeploymentHistoryPage } from "./pages/deployment-tracker/DeploymentHistoryPage";
import { TIFMASDeploymentLog } from "./pages/deployment-tracker/TIFMASDeploymentLog";
import { EMTFDeploymentLog } from "./pages/deployment-tracker/EMTFDeploymentLog";

// Leave Calendar
import { LeaveCalendarPage } from "./pages/battalion-chief/LeaveCalendarPage";
import LeaveBalanceDashboard from "./pages/battalion-chief/LeaveBalanceDashboard";

// Voice Feedback
import { VoiceFeedbackDashboard } from "./pages/VoiceFeedbackDashboard";

// Already signed in on /login: honour a deep link (e.g. a scanned Division QR) saved by ProtectedRoute, else the dashboard
const AfterLoginRedirect = () => {
  const saved = localStorage.getItem(RETURN_KEY);
  if (saved) localStorage.removeItem(RETURN_KEY);
  const from = useLocation().state?.from || saved;
  return <Navigate to={from && from.startsWith('/') && !from.startsWith('/login') ? from : '/hub'} replace />;
};

// Protected Route Component
const ProtectedRoute = ({ children, adminOnly = false }) => {
  const { user, loading, lockedOnLoad } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-red-500"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  // Reopened while idle-locked: wait behind the lock screen, then load this same page
  if (lockedOnLoad) return <div className="min-h-screen bg-background" />;

  if (adminOnly && user.role !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

// App Content with Routing
const AppContent = () => {
  const { user, loading, mustChangePassword } = useAuth();
  
  // Check if there's a tenant context (subdomain or impersonation)
  const hasTenantContext = () => {
    const subdomain = getSubdomain();
    const impersonationInfo = localStorage.getItem('impersonation_info');
    return subdomain !== null || impersonationInfo !== null;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-red-500"></div>
      </div>
    );
  }

  // Determine where Super Admin should go:
  // - If they have a tenant context (subdomain set or impersonating), allow dashboard access
  // - If no tenant context, show landing page for tenant selection
  const shouldSuperAdminSeeLanding = user?.is_super_admin && !hasTenantContext();

  return (
    <FeaturesProvider>
    <StaffingProvider>
      <WebSocketProvider>
        <Feature k="min_staffing_alerts"><MinStaffingAlertListener /></Feature>
        {user && !mustChangePassword && <Feature k="chief_voice"><ChiefLauncher /></Feature>}
        {/* Impersonation Banner - shows when super admin is viewing/impersonating a tenant */}
        <ImpersonationBanner />
        <IdleSignoutGuard />
        {user && <FeatureGuard />}
        
        {/* Force password change modal - blocks all navigation until password is changed */}
        {user && mustChangePassword && (
          <ChangePasswordModal 
            isOpen={true} 
            onClose={() => {}} 
            isRequired={true} 
          />
        )}
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={
            !user ? <LandingPage /> :
            shouldSuperAdminSeeLanding ? <LandingPage /> :
            <Navigate to="/hub" replace />
          } />
          <Route path="/sso/complete" element={<SsoCompletePage />} />
          <Route path="/login" element={
            !user ? <LoginPage /> :
            shouldSuperAdminSeeLanding ? <Navigate to="/" replace /> :
            <AfterLoginRedirect />
          } />
          
          {/* Client Portal Login - for tenant users */}
          <Route path="/client-login" element={
            !user ? <ClientLoginPage /> :
            <Navigate to="/hub" replace />
          } />
          
          {/* Medina County Staff Login - dedicated tenant login */}
          <Route path="/medina-county-login" element={
            !user ? <MedinaCountyLoginPage /> :
            <Navigate to="/hub" replace />
          } />
          
          {/* Platform Settings - Super Admin only */}
          <Route path="/platform-settings" element={
            <PlatformSettingsPage />
          } />
          
          {/* Protected Routes */}
          <Route path="/hub" element={
            <ProtectedRoute><ModuleHubPage /></ProtectedRoute>
          } />
          <Route path="/training" element={
            <ProtectedRoute><TrainingPage /></ProtectedRoute>
          } />
          <Route path="/documents" element={
            <ProtectedRoute><DocumentCenterPage /></ProtectedRoute>
          } />
          <Route path="/dashboard" element={
            <ProtectedRoute><DashboardPage /></ProtectedRoute>
          } />
          
          {/* On Duty - View only for all users */}
          <Route path="/on-duty" element={
            <ProtectedRoute><OnDutyPage /></ProtectedRoute>
          } />
          
          {/* Officer Routes */}
          <Route path="/officer/apparatus" element={
            <ProtectedRoute><ApparatusPage /></ProtectedRoute>
          } />
          <Route path="/officer/station-log" element={
            <ProtectedRoute><StationLogPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks" element={
            <ProtectedRoute><TruckChecksPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks/report" element={
            <ProtectedRoute><TruckCheckShiftReportPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks/history" element={
            <ProtectedRoute><TruckCheckHistoryPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks/air-fills" element={
            <ProtectedRoute><AirFillLogPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks/test-log" element={
            <ProtectedRoute><TestLogPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks/narcotics" element={
            <ProtectedRoute><NarcoticLogPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks/station/:stationId/supply" element={
            <ProtectedRoute><StationSupplyPage /></ProtectedRoute>
          } />
          <Route path="/personnel/controlled" element={
            <ProtectedRoute><ControlledCompliancePage /></ProtectedRoute>
          } />
          <Route path="/personnel/ems-supply" element={
            <ProtectedRoute><EmsSupplyBoardPage /></ProtectedRoute>
          } />
          <Route path="/personnel/truck-checks/:stationId/:apparatusName" element={
            <ProtectedRoute><TruckCheckRigPage /></ProtectedRoute>
          } />
          <Route path="/battalion-chief/apparatus" element={<Navigate to="/officer/apparatus" replace />} />
          <Route path="/battalion-chief/displays" element={
            <ProtectedRoute><StationDisplaysPage /></ProtectedRoute>
          } />
          <Route path="/display/:station" element={<StationDisplayPage />} />
          <Route path="/battalion-chief/fill-ins" element={<Navigate to="/deputy-chief/fill-ins" replace />} />
          <Route path="/battalion-chief/leave" element={
            <ProtectedRoute><LeaveHubPage /></ProtectedRoute>
          } />
          <Route path="/battalion-chief/sick" element={<Navigate to="/battalion-chief/leave?tab=sick" replace />} />
          <Route path="/battalion-chief/vacation" element={<Navigate to="/battalion-chief/leave?tab=vacation" replace />} />
          <Route path="/battalion-chief/holiday" element={<Navigate to="/battalion-chief/leave?tab=holiday" replace />} />
          <Route path="/battalion-chief/deployment" element={
            <ProtectedRoute><DeploymentPage /></ProtectedRoute>
          } />
          <Route path="/battalion-chief/overtime" element={
            <ProtectedRoute><OvertimePage /></ProtectedRoute>
          } />
          <Route path="/battalion-chief/part-time" element={
            <ProtectedRoute><PartTimeBCPage /></ProtectedRoute>
          } />
          <Route path="/battalion-chief/volunteer" element={
            <ProtectedRoute><VolunteerPage /></ProtectedRoute>
          } />
          <Route path="/battalion-chief/leave-calendar" element={
            <ProtectedRoute><LeaveCalendarPage /></ProtectedRoute>
          } />
          <Route path="/battalion-chief/leave-balances" element={
            <ProtectedRoute><LeaveBalanceDashboard /></ProtectedRoute>
          } />
          
          {/* Deputy Chief Routes */}
          <Route path="/deputy-chief/day-of-staffing" element={
            <ProtectedRoute><DayOfStaffingPage /></ProtectedRoute>
          } />
          <Route path="/personnel/leave-request" element={
            <ProtectedRoute><LeaveRequestPage /></ProtectedRoute>
          } />
          <Route path="/personnel/shift-trade" element={
            <ProtectedRoute><ShiftTradePage /></ProtectedRoute>
          } />
          <Route path="/personnel/ics-forms" element={
            <ProtectedRoute><PersonalIcsFormsPage mode="all" /></ProtectedRoute>
          } />
          <Route path="/personnel/my-ics-forms" element={
            <ProtectedRoute><PersonalIcsFormsPage mode="mine" /></ProtectedRoute>
          } />
          <Route path="/personnel/shared-ics-forms" element={
            <ProtectedRoute><SharedIcsFormsPage /></ProtectedRoute>
          } />
          <Route path="/command/ics" element={
            <ProtectedRoute><IcsFormsPage /></ProtectedRoute>
          } />
          <Route path="/command/sketch" element={
            <ProtectedRoute><SketchWindowPage /></ProtectedRoute>
          } />
          <Route path="/command/tactical" element={
            <ProtectedRoute><TacticalWorksheetPage /></ProtectedRoute>
          } />
          <Route path="/deputy-chief/fill-ins" element={
            <ProtectedRoute><FillInsPage /></ProtectedRoute>
          } />
          <Route path="/deputy-chief/calendar-view" element={
            <ProtectedRoute><CalendarViewPage /></ProtectedRoute>
          } />
          <Route path="/deputy-chief/all-battalions" element={
            <ProtectedRoute><DepartmentBoardPage /></ProtectedRoute>
          } />
          <Route path="/deputy-chief/tour-projections" element={
            <ProtectedRoute><TourProjectionsPage /></ProtectedRoute>
          } />
          
          {/* Tools Routes (Admin Only) */}
          <Route path="/tools/personnel" element={
            <ProtectedRoute adminOnly><PersonnelManagementPage /></ProtectedRoute>
          } />
          <Route path="/tools/stations" element={
            <ProtectedRoute adminOnly><StationManagementPage /></ProtectedRoute>
          } />
          <Route path="/tools/users" element={
            <ProtectedRoute adminOnly><UserManagementPage /></ProtectedRoute>
          } />
          <Route path="/tools/part-time" element={
            <ProtectedRoute adminOnly><PartTimeManagementPage /></ProtectedRoute>
          } />
          <Route path="/tools/volunteers" element={
            <ProtectedRoute adminOnly><VolunteerManagementPage /></ProtectedRoute>
          } />
          <Route path="/tools/security" element={
            <ProtectedRoute adminOnly><SecurityActivityPage /></ProtectedRoute>
          } />
          <Route path="/tools/branding" element={
            <ProtectedRoute adminOnly><BrandingSettingsPage /></ProtectedRoute>
          } />
          
          {/* Reports */}
          <Route path="/reports" element={
            <ProtectedRoute><ReportsPage /></ProtectedRoute>
          } />
          <Route path="/reports/fmla" element={
            <ProtectedRoute><FmlaReportPage /></ProtectedRoute>
          } />
          
          {/* Deployment Tracker Routes */}
          <Route path="/personnel/deployment-tracker/roster" element={
            <ProtectedRoute><DeploymentRosterPage /></ProtectedRoute>
          } />
          <Route path="/personnel/deployment-tracker/log" element={
            <ProtectedRoute><DeploymentLogPage /></ProtectedRoute>
          } />
          <Route path="/personnel/deployment-tracker/tifmas-rank" element={
            <ProtectedRoute><TIFMASRankPage /></ProtectedRoute>
          } />
          <Route path="/personnel/deployment-tracker/emtf-rank" element={
            <ProtectedRoute><EMTFRankPage /></ProtectedRoute>
          } />
          <Route path="/personnel/deployment-tracker/history" element={
            <ProtectedRoute><DeploymentHistoryPage /></ProtectedRoute>
          } />
          <Route path="/personnel/deployment-tracker/tifmas-log" element={
            <ProtectedRoute><TIFMASDeploymentLog /></ProtectedRoute>
          } />
          <Route path="/personnel/deployment-tracker/emtf-log" element={
            <ProtectedRoute><EMTFDeploymentLog /></ProtectedRoute>
          } />
          
          {/* Overtime Availability - Available to ALL users including firefighters */}
          <Route path="/overtime" element={
            <ProtectedRoute><OvertimeAvailabilityPage /></ProtectedRoute>
          } />
          
          {/* Part-Time Availability - Available to ALL users */}
          <Route path="/part-time" element={
            <ProtectedRoute><PartTimeAvailabilityPage /></ProtectedRoute>
          } />
          
          {/* Volunteer Availability - Available to Volunteer Firefighters */}
          <Route path="/volunteer" element={
            <ProtectedRoute><VolunteerAvailabilityPage /></ProtectedRoute>
          } />
          
          <Route path="/profile" element={
            <ProtectedRoute><ProfilePage /></ProtectedRoute>
          } />

          {/* Settings Page - Available to all users */}
          <Route path="/settings" element={
            <ProtectedRoute><SettingsPage /></ProtectedRoute>
          } />
          
          {/* Change Log Page - Available to BC+ */}
          <Route path="/change-log" element={
            <ProtectedRoute><ChangeLogPage /></ProtectedRoute>
          } />
          
          {/* Notifications Page - Available to all users */}
          <Route path="/notifications" element={
            <ProtectedRoute><NotificationsPage /></ProtectedRoute>
          } />
          
          {/* Super Admin Dashboard - Super Admin only */}
          <Route path="/super-admin" element={
            <ProtectedRoute><SuperAdminDashboard /></ProtectedRoute>
          } />
          
          {/* Voice Feedback Dashboard - Admin roles only */}
          <Route path="/voice-feedback" element={
            <ProtectedRoute><VoiceFeedbackDashboard /></ProtectedRoute>
          } />
          
          {/* Default Redirect */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </WebSocketProvider>
    </StaffingProvider>
    </FeaturesProvider>
  );
};

function App() {
  return (
    <ThemeProvider>
      <SettingsProvider>
        <BrandingProvider>
          <AuthProvider>
            <TimezoneProvider>
              <BrowserRouter>
                <AppContent />
                <Toaster position="top-center" richColors expand={true} />
              </BrowserRouter>
            </TimezoneProvider>
          </AuthProvider>
        </BrandingProvider>
      </SettingsProvider>
    </ThemeProvider>
  );
}

export default App;
