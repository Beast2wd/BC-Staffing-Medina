import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useBranding } from '../../context/BrandingContext';
import { useFeatures, featureForPath } from '../../context/FeaturesContext';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuPortal,
} from '../ui/dropdown-menu';
import { Pill, 
  ChevronDown, 
  LogOut, 
  Sun, 
  Moon, 
  ClipboardList,
  ClipboardCheck,
  Users,
  Settings,
  FileText,
  Truck,
  BookOpen,
  Calendar,
  Clock,
  Plane,
  AlertCircle,
  Hand,
  Key,
  UserPlus,
  Flame,
  Ambulance,
  ChevronRight,
  History,
  Shield,
  Palette,
  TrendingUp,
  Mic, ArrowRightLeft, Building2, CalendarRange, UserCircle, Tv, ShieldAlert, LayoutGrid } from 'lucide-react';
import { OvertimeIcon } from '../icons/OvertimeIcon';
import { ChangePasswordModal } from '../auth/ChangePasswordModal';
import { NotificationBell } from './NotificationBell';

// Default logo fallback
const DEFAULT_LOGO = "https://customer-assets-jai6qajn.emergentagent.net/job_medina-fire-staffing/artifacts/agzarcqg_IMG_0147.webp";

// NavLink component defined outside to prevent re-renders
const NavLink = ({ to, children, active, disabled, primaryColor }) => (
  <Link
    to={disabled ? '#' : to}
    className={`px-1.5 xl:px-3 py-2 font-heading text-xs xl:text-sm uppercase tracking-wider transition-colors whitespace-nowrap ${
      active 
        ? 'border-b-2' 
        : disabled
          ? 'text-muted-foreground/50 cursor-not-allowed'
          : 'text-foreground/80 hover:opacity-80'
    }`}
    style={active ? { color: primaryColor || '#dc2626', borderColor: primaryColor || '#dc2626' } : {}}
    onClick={(e) => disabled && e.preventDefault()}
    data-testid={`nav-link-${to.replace('/', '') || 'home'}`}
  >
    {children}
  </Link>
);

export const Navbar = () => {
  const { user, logout, isAdmin, isFirefighter, isVolunteer, isPartTime, isEngineer, isViewOnly, isSuperAdmin, tenant, api } = useAuth();
  const { has } = useFeatures();
  const on = (path) => has(featureForPath(path));
  const [userStation, setUserStation] = useState(null);
  const [officerAccess, setOfficerAccess] = useState(false);
  const [securityPage, setSecurityPage] = useState(false);
  useEffect(() => {
    if (!isAdmin || !user) return;
    api.get('/security/settings').then(r => setSecurityPage(!!r.data.page_enabled)).catch(() => {});
  }, [isAdmin, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) { setOfficerAccess(false); return; }
    api.get('/station-log/access').then(res => setOfficerAccess(!!res.data.can_view)).catch(() => setOfficerAccess(false));
  }, [api, user]);
  const showOfficer = officerAccess && (on('/officer/apparatus') || on('/officer/station-log'));

  useEffect(() => {
    if (!user?.station_id) { setUserStation(null); return; }
    api.get('/stations').then(res => {
      setUserStation(res.data.find(s => s.id === user.station_id) || null);
    }).catch(() => setUserStation(null));
  }, [api, user?.station_id]);

  const assignmentLabel = [
    userStation ? `Station ${userStation.station_number}` : null,
    user?.shift ? `${user.shift} Shift` : null
  ].filter(Boolean).join(' · ');
  const { theme, toggleTheme } = useTheme();
  const { logoUrl: brandingLogo, tenantName, primaryColor } = useBranding();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);

  // Use tenant logo if available, otherwise branding logo, otherwise default
  const logoUrl = tenant?.settings?.logo_url || brandingLogo || DEFAULT_LOGO;
  const displayTenantName = tenant?.name || tenantName || 'BC Staffing';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const isActive = (path) => location.pathname === path;

  // Check if user can view/access full menu (not view-only users like firefighters, volunteers, part-time, engineers)
  const canAccessFullMenu = !isViewOnly;

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/60">
      <div className="mx-auto flex h-16 w-full max-w-[1800px] items-center justify-between gap-2 px-3 xl:px-4">
        {/* Logo */}
        <Link to="/dashboard" className="flex items-center gap-3 shrink-0" data-testid="navbar-logo">
          <img src={logoUrl} alt="Logo" className="h-12 w-auto" />
          <div className="hidden sm:block lg:hidden xl:block">
            <h1 className="font-heading text-xl uppercase tracking-wider font-bold text-foreground">
              BC Staffing
            </h1>
            <p className="text-xs text-muted-foreground">{displayTenantName !== 'BC Staffing' ? displayTenantName : 'Fire & EMS Solutions'}</p>
          </div>
        </Link>
        <Link to="/hub" title="All modules" className="hidden lg:flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" data-testid="nav-module-hub"><LayoutGrid className="h-5 w-5" /></Link>

        {/* Desktop Navigation */}
        <nav className="hidden lg:flex items-center gap-0 xl:gap-2 flex-nowrap">
          {/* Daily Worksheet - Available to all users (view-only for firefighters, volunteers, part-time, engineers) */}
          <NavLink to="/dashboard" active={isActive('/dashboard')} primaryColor={primaryColor}>
            <span className="xl:hidden">Worksheet</span><span className="hidden xl:inline">Daily Worksheet</span> {isViewOnly && <span className="text-xs ml-1">(View)</span>}
          </NavLink>

          {/* On Duty - Available to ALL users */}
          <NavLink to="/on-duty" active={isActive('/on-duty')} primaryColor={primaryColor}>
            On Duty
          </NavLink>

          {/* Command — tactical worksheet (every rank can watch live; Lt+ run it) */}
          <Link to="/command/tactical" data-testid="nav-link-command"
            className={`px-1.5 xl:px-3 py-2 font-heading text-xs xl:text-sm uppercase tracking-wider whitespace-nowrap flex items-center gap-1 transition-colors ${isActive('/command') ? 'border-b-2 border-red-500 text-red-500' : 'text-red-400/90 hover:text-red-300'}`}>
            <Flame className="h-4 w-4" /> Command
          </Link>

          {/* OFFICER Dropdown — chiefs, Lt/Capt, engineers, approved acting officers */}
          {showOfficer && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="font-heading text-xs xl:text-sm uppercase tracking-wider gap-1 px-1.5 xl:px-4" data-testid="officer-dropdown">
                  Officer <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                {on('/officer/apparatus') && (
                <DropdownMenuItem asChild>
                  <Link to="/officer/apparatus" className="flex items-center gap-2" data-testid="nav-apparatus">
                    <Truck className="h-4 w-4" /> Apparatus Assignments
                  </Link>
                </DropdownMenuItem>
                )}
                {on('/officer/station-log') && (
                <DropdownMenuItem asChild>
                  <Link to="/officer/station-log" className="flex items-center gap-2" data-testid="nav-station-log">
                    <BookOpen className="h-4 w-4" /> Daily Officer Log
                  </Link>
                </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Battalion Chief Dropdown */}
          {canAccessFullMenu && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="ghost" 
                  className="font-heading text-xs xl:text-sm uppercase tracking-wider gap-1 px-1.5 xl:px-4"
                  data-testid="battalion-chief-dropdown"
                >
                  Battalion Chief <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuItem asChild>
                  <Link to="/battalion-chief/leave" className="flex items-center gap-2" data-testid="nav-leave-management">
                    <Calendar className="h-4 w-4" /> Leave Management
                  </Link>
                </DropdownMenuItem>
                {/* Deployments Submenu - moved from Personnel */}
                {on('/personnel/deployment-tracker') && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="flex items-center gap-2">
                    <Plane className="h-4 w-4" /> Deployments
                  </DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent className="w-48">
                      {on('/personnel/deployment-tracker/roster') && (
                      <DropdownMenuItem asChild>
                        <Link to="/personnel/deployment-tracker/roster" className="flex items-center gap-2" data-testid="nav-deploy-roster">
                          <Users className="h-4 w-4" /> TIFMAS & EMTF Roster
                        </Link>
                      </DropdownMenuItem>
                      )}
                      {on('/personnel/deployment-tracker/tifmas-rank') && (
                      <DropdownMenuItem asChild>
                        <Link to="/personnel/deployment-tracker/tifmas-rank" className="flex items-center gap-2" data-testid="nav-tifmas-rank">
                          <Flame className="h-4 w-4 text-orange-500" /> TIFMAS
                        </Link>
                      </DropdownMenuItem>
                      )}
                      {on('/personnel/deployment-tracker/emtf-rank') && (
                      <DropdownMenuItem asChild>
                        <Link to="/personnel/deployment-tracker/emtf-rank" className="flex items-center gap-2" data-testid="nav-emtf-rank">
                          <Ambulance className="h-4 w-4 text-blue-500" /> EMTF
                        </Link>
                      </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      {on('/personnel/deployment-tracker/tifmas-log') && (
                      <DropdownMenuItem asChild>
                        <Link to="/personnel/deployment-tracker/tifmas-log" className="flex items-center gap-2" data-testid="nav-tifmas-log">
                          <Flame className="h-4 w-4 text-orange-500" /> TIFMAS Deployment Log
                        </Link>
                      </DropdownMenuItem>
                      )}
                      {on('/personnel/deployment-tracker/emtf-log') && (
                      <DropdownMenuItem asChild>
                        <Link to="/personnel/deployment-tracker/emtf-log" className="flex items-center gap-2" data-testid="nav-emtf-log">
                          <Ambulance className="h-4 w-4 text-blue-500" /> EMTF Deployment Log
                        </Link>
                      </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      {on('/personnel/deployment-tracker/history') && (
                      <DropdownMenuItem asChild>
                        <Link to="/personnel/deployment-tracker/history" className="flex items-center gap-2" data-testid="nav-deploy-history">
                          <History className="h-4 w-4" /> Deployment History
                        </Link>
                      </DropdownMenuItem>
                      )}
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>
                )}
                <DropdownMenuSeparator />
                {on('/battalion-chief/overtime') && (
                <DropdownMenuItem asChild>
                  <Link to="/battalion-chief/overtime" className="flex items-center gap-2" data-testid="nav-overtime">
                    <OvertimeIcon className="h-4 w-4" /> Overtime Availability
                  </Link>
                </DropdownMenuItem>
                )}
                {on('/battalion-chief/part-time') && (
                <DropdownMenuItem asChild>
                  <Link to="/battalion-chief/part-time" className="flex items-center gap-2" data-testid="nav-part-time-bc">
                    <Clock className="h-4 w-4" /> Part-Time Availability
                  </Link>
                </DropdownMenuItem>
                )}
                {on('/battalion-chief/volunteer') && (
                <DropdownMenuItem asChild>
                  <Link to="/battalion-chief/volunteer" className="flex items-center gap-2" data-testid="nav-volunteer">
                    <Hand className="h-4 w-4" /> Volunteer Scheduled
                  </Link>
                </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {on('/battalion-chief/leave-calendar') && (
                <DropdownMenuItem asChild>
                  <Link to="/battalion-chief/leave-calendar" className="flex items-center gap-2" data-testid="nav-leave-calendar">
                    <Calendar className="h-4 w-4" /> Leave Calendar
                  </Link>
                </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/battalion-chief/leave-balances" className="flex items-center gap-2" data-testid="nav-leave-balances">
                    <TrendingUp className="h-4 w-4" /> Leave Balances
                  </Link>
                </DropdownMenuItem>
                {on('/battalion-chief/displays') && (
                <DropdownMenuItem asChild>
                  <Link to="/battalion-chief/displays" className="flex items-center gap-2" data-testid="nav-displays">
                    <Tv className="h-4 w-4" /> Station Display Boards
                  </Link>
                </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Deputy Chief Dropdown */}
          {canAccessFullMenu && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="ghost" 
                  className="font-heading text-xs xl:text-sm uppercase tracking-wider gap-1 px-1.5 xl:px-4"
                  data-testid="deputy-chief-dropdown"
                >
                  Deputy Chief <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuItem asChild>
                  <Link to="/deputy-chief/day-of-staffing" className="flex items-center gap-2" data-testid="nav-day-of-staffing">
                    <ClipboardList className="h-4 w-4" /> Day of Staffing
                  </Link>
                </DropdownMenuItem>
                {on('/deputy-chief/fill-ins') && (
                <DropdownMenuItem asChild>
                  <Link to="/deputy-chief/fill-ins" className="flex items-center gap-2" data-testid="nav-fill-ins">
                    <ArrowRightLeft className="h-4 w-4" /> Fill-Ins / Details
                  </Link>
                </DropdownMenuItem>
                )}
                {on('/deputy-chief/calendar-view') && (
                <DropdownMenuItem asChild>
                  <Link to="/deputy-chief/calendar-view" className="flex items-center gap-2" data-testid="nav-calendar-view">
                    <Calendar className="h-4 w-4" /> Calendar View
                  </Link>
                </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/deputy-chief/all-battalions" className="flex items-center gap-2" data-testid="nav-all-battalions">
                    <Building2 className="h-4 w-4" /> All Battalions
                  </Link>
                </DropdownMenuItem>
                {on('/deputy-chief/tour-projections') && (
                <DropdownMenuItem asChild>
                  <Link to="/deputy-chief/tour-projections" className="flex items-center gap-2" data-testid="nav-tour-projections">
                    <CalendarRange className="h-4 w-4" /> Tour Projections
                  </Link>
                </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Personnel Dropdown - Available to ALL users */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button 
                variant="ghost" 
                className="font-heading text-xs xl:text-sm uppercase tracking-wider gap-1 px-1.5 xl:px-4"
                data-testid="personnel-dropdown"
              >
                Personnel <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {on('/personnel/truck-checks') && (
                <DropdownMenuItem asChild>
                  <Link to="/personnel/truck-checks" className="flex items-center gap-2" data-testid="nav-truck-checks">
                    <ClipboardCheck className="h-4 w-4" /> Apparatus Checks
                  </Link>
                </DropdownMenuItem>
              )}
              {on('/personnel/ems-supply') && (
                <DropdownMenuItem asChild>
                  <Link to="/personnel/ems-supply" className="flex items-center gap-2" data-testid="nav-ems-supply">
                    <Pill className="h-4 w-4" /> EMS Supply Board
                  </Link>
                </DropdownMenuItem>
              )}
              {!isVolunteer && on('/overtime') && (
                <DropdownMenuItem asChild>
                  <Link to="/overtime" className="flex items-center gap-2" data-testid="nav-overtime-personnel">
                    <OvertimeIcon className="h-4 w-4" /> Overtime
                  </Link>
                </DropdownMenuItem>
              )}
              {on('/part-time') && (
              <DropdownMenuItem asChild>
                <Link to="/part-time" className="flex items-center gap-2" data-testid="nav-part-time-personnel">
                  <Clock className="h-4 w-4" /> Part-Time
                </Link>
              </DropdownMenuItem>
              )}
              {on('/volunteer') && (
              <DropdownMenuItem asChild>
                <Link to="/volunteer" className="flex items-center gap-2" data-testid="nav-volunteer-personnel">
                  <Hand className="h-4 w-4" /> Volunteer
                </Link>
              </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link to="/personnel/leave-request" className="flex items-center gap-2" data-testid="nav-leave-request">
                  <CalendarRange className="h-4 w-4" /> Leave Request
                </Link>
              </DropdownMenuItem>
              {on('/personnel/shift-trade') && (
              <DropdownMenuItem asChild>
                <Link to="/personnel/shift-trade" className="flex items-center gap-2" data-testid="nav-shift-trade">
                  <ArrowRightLeft className="h-4 w-4" /> Shift Trade
                </Link>
              </DropdownMenuItem>
              )}
              {on('/personnel/ics-forms') && (
              <DropdownMenuItem asChild>
                <Link to="/personnel/ics-forms" className="flex items-center gap-2" data-testid="nav-ics-forms">
                  <FileText className="h-4 w-4" /> ICS Forms
                </Link>
              </DropdownMenuItem>
              )}
              {on('/personnel/my-ics-forms') && (
              <DropdownMenuItem asChild>
                <Link to="/personnel/my-ics-forms" className="flex items-center gap-2" data-testid="nav-my-ics-forms">
                  <FileText className="h-4 w-4" /> My ICS Forms
                </Link>
              </DropdownMenuItem>
              )}
              {on('/personnel/shared-ics-forms') && (
              <DropdownMenuItem asChild>
                <Link to="/personnel/shared-ics-forms" className="flex items-center gap-2" data-testid="nav-shared-ics-forms">
                  <FileText className="h-4 w-4" /> Shared ICS Forms
                </Link>
              </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {canAccessFullMenu && on('/reports') && (
            <NavLink to="/reports" active={isActive('/reports')} primaryColor={primaryColor}>
              Reports
            </NavLink>
          )}

          {/* Tools Dropdown (Admin Only) - After Reports */}
          {isAdmin && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="ghost" 
                  className="font-heading text-xs xl:text-sm uppercase tracking-wider gap-1 px-1.5 xl:px-4"
                  data-testid="tools-dropdown"
                >
                  Tools <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuItem asChild>
                  <Link to="/tools/personnel" className="flex items-center gap-2" data-testid="nav-personnel-mgmt">
                    <Users className="h-4 w-4" /> Personnel Management
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/tools/stations" className="flex items-center gap-2" data-testid="nav-station-mgmt">
                    <Settings className="h-4 w-4" /> Station Management
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/tools/users" className="flex items-center gap-2" data-testid="nav-user-mgmt">
                    <Users className="h-4 w-4" /> User Management
                  </Link>
                </DropdownMenuItem>
                {on('/tools/part-time') && (
                <DropdownMenuItem asChild>
                  <Link to="/tools/part-time" className="flex items-center gap-2" data-testid="nav-part-time-mgmt">
                    <Clock className="h-4 w-4" /> Part-Time Management
                  </Link>
                </DropdownMenuItem>
                )}
                {on('/tools/volunteers') && (
                <DropdownMenuItem asChild>
                  <Link to="/tools/volunteers" className="flex items-center gap-2" data-testid="nav-volunteer-mgmt">
                    <UserPlus className="h-4 w-4" /> Volunteer Management
                  </Link>
                </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {securityPage && (
                <DropdownMenuItem asChild>
                  <Link to="/tools/security" className="flex items-center gap-2" data-testid="nav-security-activity">
                    <ShieldAlert className="h-4 w-4" /> Security Activity
                  </Link>
                </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/tools/branding" className="flex items-center gap-2" data-testid="nav-branding">
                    <Palette className="h-4 w-4" /> Branding Settings
                  </Link>
                </DropdownMenuItem>
                {on('/voice-feedback') && (
                <DropdownMenuItem asChild>
                  <Link to="/voice-feedback" className="flex items-center gap-2" data-testid="nav-voice-feedback">
                    <Mic className="h-4 w-4" /> Voice Feedback
                  </Link>
                </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </nav>

        {/* Right side actions */}
        <div className="flex items-center gap-2">
          {/* Theme Toggle */}
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            className="rounded-full"
            data-testid="theme-toggle"
          >
            {theme === 'dark' ? (
              <Sun className="h-5 w-5 text-yellow-500" />
            ) : (
              <Moon className="h-5 w-5 text-blue-500" />
            )}
          </Button>

          {/* Notification Bell */}
          <NotificationBell />

          {/* User Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-2" data-testid="user-menu">
                <div className="h-8 w-8 rounded-full bg-red-500 flex items-center justify-center text-white font-bold">
                  {user?.name?.charAt(0) || 'U'}
                </div>
                <span className="hidden md:inline lg:hidden 2xl:inline text-sm">{user?.name}</span>
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem asChild>
                <Link to="/profile" className="block w-full cursor-pointer px-2 py-1.5 focus:bg-accent" data-testid="user-menu-profile" title="Open my profile">
                  <div className="w-full text-left">
                  <span className="block text-sm font-medium">{user?.name}</span>
                  <span className="block text-xs text-muted-foreground" data-testid="user-menu-rank">{user?.rank}</span>
                  {assignmentLabel && (
                    <span className="block text-xs text-muted-foreground" data-testid="user-menu-assignment">{assignmentLabel}</span>
                  )}
                  <span className="mt-1 block text-[11px] uppercase tracking-wide text-primary">View my profile →</span>
                  </div>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {isSuperAdmin && (
                <>
                  <DropdownMenuItem asChild>
                    <Link to="/super-admin" className="flex items-center gap-2 text-purple-600" data-testid="nav-super-admin">
                      <Shield className="h-4 w-4" /> Super Admin Dashboard
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              {canAccessFullMenu && (
                <DropdownMenuItem asChild>
                  <Link to="/change-log" className="flex items-center gap-2" data-testid="change-log-menu">
                    <History className="h-4 w-4" /> Change Log
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link to="/settings" className="flex items-center gap-2" data-testid="settings-menu">
                  <Settings className="h-4 w-4" /> Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setShowChangePassword(true)} data-testid="change-password-menu">
                <Key className="h-4 w-4 mr-2" /> Change Password
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleLogout} className="text-red-500" data-testid="logout-button">
                <LogOut className="h-4 w-4 mr-2" /> Logout
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Change Password Modal */}
          <ChangePasswordModal 
            isOpen={showChangePassword} 
            onClose={() => setShowChangePassword(false)} 
            isRequired={false}
          />

          {/* Mobile Menu Button */}
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            data-testid="mobile-menu-button"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </Button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-border bg-card p-4 animate-slide-in max-h-[80vh] overflow-y-auto">
          <nav className="flex flex-col gap-1">
            {/* Main Navigation */}
            <Link to="/hub" className="px-4 py-2 hover:bg-muted rounded-md" data-testid="mobile-nav-module-hub" onClick={() => setMobileMenuOpen(false)}>
              <LayoutGrid className="h-4 w-4 inline mr-2" /> All Modules
            </Link>
            {/* Daily Worksheet - Available to all users (view-only for view-only roles) */}
            <Link to="/dashboard" className="px-4 py-2 hover:bg-muted rounded-md" data-testid="mobile-nav-dashboard" onClick={() => setMobileMenuOpen(false)}>
              <ClipboardList className="h-4 w-4 inline mr-2" /> Daily Worksheet {isViewOnly && <span className="text-xs text-muted-foreground">(View Only)</span>}
            </Link>
            <Link to="/on-duty" className="px-4 py-2 hover:bg-muted rounded-md" data-testid="mobile-nav-onduty" onClick={() => setMobileMenuOpen(false)}>
              <Users className="h-4 w-4 inline mr-2" /> On Duty
            </Link>
            <Link to="/command/tactical" className="px-4 py-2 hover:bg-muted rounded-md text-red-400 font-semibold" data-testid="mobile-nav-command" onClick={() => setMobileMenuOpen(false)}>
              <Flame className="h-4 w-4 inline mr-2" /> Command — Tactical Worksheet
            </Link>
            
            {/* Officer Section */}
            {showOfficer && (
              <>
                <div className="px-4 py-2 text-xs font-bold uppercase text-muted-foreground mt-2 border-t pt-3">Officer</div>
                {on('/officer/apparatus') && (
                <Link to="/officer/apparatus" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-apparatus" onClick={() => setMobileMenuOpen(false)}>
                  <Truck className="h-4 w-4 inline mr-2" /> Apparatus Assignments
                </Link>
                )}
                {on('/officer/station-log') && (
                <Link to="/officer/station-log" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-station-log" onClick={() => setMobileMenuOpen(false)}>
                  <BookOpen className="h-4 w-4 inline mr-2" /> Daily Officer Log
                </Link>
                )}
              </>
            )}

            {/* Battalion Chief Section */}
            {canAccessFullMenu && (
              <>
                <div className="px-4 py-2 text-xs font-bold uppercase text-muted-foreground mt-2 border-t pt-3">Battalion Chief</div>
                <Link to="/battalion-chief/leave" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-leave-management" onClick={() => setMobileMenuOpen(false)}>
                  <Calendar className="h-4 w-4 inline mr-2" /> Leave Management
                </Link>
                {/* Deployments sub-section under BC */}
                <div className="pl-4 py-1 text-xs text-muted-foreground">Deployments</div>
                {on('/personnel/deployment-tracker/roster') && (
                <Link to="/personnel/deployment-tracker/roster" className="px-4 py-2 hover:bg-muted rounded-md pl-8" onClick={() => setMobileMenuOpen(false)}>
                  <Users className="h-4 w-4 inline mr-2" /> TIFMAS & EMTF Roster
                </Link>
                )}
                {on('/personnel/deployment-tracker/tifmas-rank') && (
                <Link to="/personnel/deployment-tracker/tifmas-rank" className="px-4 py-2 hover:bg-muted rounded-md pl-8" onClick={() => setMobileMenuOpen(false)}>
                  <Flame className="h-4 w-4 inline mr-2 text-orange-500" /> TIFMAS
                </Link>
                )}
                {on('/personnel/deployment-tracker/emtf-rank') && (
                <Link to="/personnel/deployment-tracker/emtf-rank" className="px-4 py-2 hover:bg-muted rounded-md pl-8" onClick={() => setMobileMenuOpen(false)}>
                  <Ambulance className="h-4 w-4 inline mr-2 text-blue-500" /> EMTF
                </Link>
                )}
                {on('/personnel/deployment-tracker/tifmas-log') && (
                <Link to="/personnel/deployment-tracker/tifmas-log" className="px-4 py-2 hover:bg-muted rounded-md pl-8" onClick={() => setMobileMenuOpen(false)}>
                  <Flame className="h-4 w-4 inline mr-2 text-orange-500" /> TIFMAS Deployment Log
                </Link>
                )}
                {on('/personnel/deployment-tracker/emtf-log') && (
                <Link to="/personnel/deployment-tracker/emtf-log" className="px-4 py-2 hover:bg-muted rounded-md pl-8" onClick={() => setMobileMenuOpen(false)}>
                  <Ambulance className="h-4 w-4 inline mr-2 text-blue-500" /> EMTF Deployment Log
                </Link>
                )}
                {on('/personnel/deployment-tracker/history') && (
                <Link to="/personnel/deployment-tracker/history" className="px-4 py-2 hover:bg-muted rounded-md pl-8" onClick={() => setMobileMenuOpen(false)}>
                  <History className="h-4 w-4 inline mr-2" /> Deployment History
                </Link>
                )}
                {on('/battalion-chief/overtime') && (
                <Link to="/battalion-chief/overtime" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <OvertimeIcon className="h-4 w-4 mr-2" /> Overtime Availability
                </Link>
                )}
                {on('/battalion-chief/part-time') && (
                <Link to="/battalion-chief/part-time" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <UserPlus className="h-4 w-4 inline mr-2" /> Part-Time Availability
                </Link>
                )}
                {on('/battalion-chief/volunteer') && (
                <Link to="/battalion-chief/volunteer" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Hand className="h-4 w-4 inline mr-2" /> Volunteer Scheduled
                </Link>
                )}
                {on('/battalion-chief/leave-calendar') && (
                <Link to="/battalion-chief/leave-calendar" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Calendar className="h-4 w-4 inline mr-2" /> Leave Calendar
                </Link>
                )}
                <Link to="/battalion-chief/leave-balances" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <TrendingUp className="h-4 w-4 inline mr-2" /> Leave Balances
                </Link>
                {on('/battalion-chief/displays') && (
                <Link to="/battalion-chief/displays" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-displays" onClick={() => setMobileMenuOpen(false)}>
                  <Tv className="h-4 w-4 inline mr-2" /> Station Display Boards
                </Link>
                )}
              </>
            )}
            
            {/* Deputy Chief Section */}
            {canAccessFullMenu && (
              <>
                <div className="px-4 py-2 text-xs font-bold uppercase text-muted-foreground mt-2 border-t pt-3">Deputy Chief</div>
                <Link to="/deputy-chief/day-of-staffing" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <ClipboardList className="h-4 w-4 inline mr-2" /> Day of Staffing
                </Link>
                {on('/deputy-chief/fill-ins') && (
                <Link to="/deputy-chief/fill-ins" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-fill-ins" onClick={() => setMobileMenuOpen(false)}>
                  <ArrowRightLeft className="h-4 w-4 inline mr-2" /> Fill-Ins / Details
                </Link>
                )}
                {on('/deputy-chief/calendar-view') && (
                <Link to="/deputy-chief/calendar-view" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Calendar className="h-4 w-4 inline mr-2" /> Calendar View
                </Link>
                )}
                <Link to="/deputy-chief/all-battalions" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Building2 className="h-4 w-4 inline mr-2" /> All Battalions
                </Link>
                {on('/deputy-chief/tour-projections') && (
                <Link to="/deputy-chief/tour-projections" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <CalendarRange className="h-4 w-4 inline mr-2" /> Tour Projections
                </Link>
                )}
              </>
            )}
            
            {/* Personnel Section */}
            <div className="px-4 py-2 text-xs font-bold uppercase text-muted-foreground mt-2 border-t pt-3">Personnel</div>
            {!isVolunteer && on('/overtime') && (
              <Link to="/overtime" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-overtime" onClick={() => setMobileMenuOpen(false)}>
                <OvertimeIcon className="h-4 w-4 mr-2" /> Overtime
              </Link>
            )}
            {on('/part-time') && (
            <Link to="/part-time" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-part-time" onClick={() => setMobileMenuOpen(false)}>
              <Clock className="h-4 w-4 inline mr-2" /> Part-Time
            </Link>
            )}
            {on('/volunteer') && (
            <Link to="/volunteer" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-volunteer" onClick={() => setMobileMenuOpen(false)}>
              <Hand className="h-4 w-4 inline mr-2" /> Volunteer
            </Link>
            )}

            <Link to="/personnel/leave-request" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-leave-request" onClick={() => setMobileMenuOpen(false)}>
              <CalendarRange className="h-4 w-4 inline mr-2" /> Leave Request
            </Link>
            {on('/personnel/shift-trade') && (
            <Link to="/personnel/shift-trade" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-shift-trade" onClick={() => setMobileMenuOpen(false)}>
              <ArrowRightLeft className="h-4 w-4 inline mr-2" /> Shift Trade
            </Link>
            )}
            {on('/personnel/ics-forms') && (
            <Link to="/personnel/ics-forms" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-ics-forms" onClick={() => setMobileMenuOpen(false)}>
              <FileText className="h-4 w-4 inline mr-2" /> ICS Forms
            </Link>
            )}
            {on('/personnel/my-ics-forms') && (
            <Link to="/personnel/my-ics-forms" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-my-ics-forms" onClick={() => setMobileMenuOpen(false)}>
              <FileText className="h-4 w-4 inline mr-2" /> My ICS Forms
            </Link>
            )}
            {on('/personnel/shared-ics-forms') && (
            <Link to="/personnel/shared-ics-forms" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-shared-ics-forms" onClick={() => setMobileMenuOpen(false)}>
              <FileText className="h-4 w-4 inline mr-2" /> Shared ICS Forms
            </Link>
            )}
            
            {/* Reports */}
            {canAccessFullMenu && (
              <>
                <div className="px-4 py-2 text-xs font-bold uppercase text-muted-foreground mt-2 border-t pt-3">Reports & Logs</div>
                {on('/reports') && (
                <Link to="/reports" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <FileText className="h-4 w-4 inline mr-2" /> Reports
                </Link>
                )}
                <Link to="/change-log" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <History className="h-4 w-4 inline mr-2" /> Change Log
                </Link>
              </>
            )}
            
            {on('/personnel/truck-checks') && (
              <Link to="/personnel/truck-checks" className="px-4 py-2 hover:bg-muted rounded-md" data-testid="mobile-nav-truck-checks" onClick={() => setMobileMenuOpen(false)}>
                <ClipboardCheck className="h-4 w-4 inline mr-2" /> Apparatus Checks
              </Link>
            )}
            {on('/personnel/ems-supply') && (
              <Link to="/personnel/ems-supply" className="px-4 py-2 hover:bg-muted rounded-md" data-testid="mobile-nav-ems-supply" onClick={() => setMobileMenuOpen(false)}>
                <Pill className="h-4 w-4 inline mr-2" /> EMS Supply Board
              </Link>
            )}

            {/* Tools (Admin Only) */}
            {isAdmin && (
              <>
                <div className="px-4 py-2 text-xs font-bold uppercase text-muted-foreground mt-2 border-t pt-3">Tools (Admin)</div>
                <Link to="/tools/personnel" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Users className="h-4 w-4 inline mr-2" /> Personnel Management
                </Link>
                <Link to="/tools/stations" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Truck className="h-4 w-4 inline mr-2" /> Station Management
                </Link>
                <Link to="/tools/users" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Users className="h-4 w-4 inline mr-2" /> User Management
                </Link>
                {on('/tools/part-time') && (
                <Link to="/tools/part-time" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <UserPlus className="h-4 w-4 inline mr-2" /> Part-Time Management
                </Link>
                )}
                {on('/tools/volunteers') && (
                <Link to="/tools/volunteers" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Hand className="h-4 w-4 inline mr-2" /> Volunteer Management
                </Link>
                )}
                {securityPage && (
                <Link to="/tools/security" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)} data-testid="mobile-nav-security-activity">
                  <ShieldAlert className="h-4 w-4 inline mr-2" /> Security Activity
                </Link>
                )}
                <Link to="/tools/branding" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Palette className="h-4 w-4 inline mr-2" /> Branding Settings
                </Link>
                {on('/voice-feedback') && (
                <Link to="/voice-feedback" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
                  <Mic className="h-4 w-4 inline mr-2" /> Voice Feedback
                </Link>
                )}
              </>
            )}
            
            {/* Settings */}
            <div className="px-4 py-2 text-xs font-bold uppercase text-muted-foreground mt-2 border-t pt-3">Account</div>
            <Link to="/profile" className="px-4 py-2 hover:bg-muted rounded-md pl-6" data-testid="mobile-nav-profile" onClick={() => setMobileMenuOpen(false)}>
              <UserCircle className="h-4 w-4 inline mr-2" /> My Profile
            </Link>
            <Link to="/settings" className="px-4 py-2 hover:bg-muted rounded-md pl-6" onClick={() => setMobileMenuOpen(false)}>
              <Settings className="h-4 w-4 inline mr-2" /> Settings
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
};
