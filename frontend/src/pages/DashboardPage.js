import { useEffect, useCallback } from 'react';
import { Navbar } from '../components/layout/Navbar';
import { ShiftCalendar } from '../components/dashboard/ShiftCalendar';
import { BattalionSelector } from '../components/dashboard/BattalionSelector';
import { StaffingGrid } from '../components/dashboard/StaffingGrid';
import { RemarksPanel } from '../components/dashboard/RemarksPanel';
import { WeatherWidget } from '../components/dashboard/WeatherWidget';
import { Feature } from '../context/FeaturesContext';
import { useStaffing } from '../context/StaffingContext';
import { useAuth } from '../context/AuthContext';
import { useStaffingUpdates } from '../contexts/WebSocketContext';
import { Button } from '../components/ui/button';
import { RefreshCw, CalendarCheck, Wifi, WifiOff, BookOpen } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { formatDisplayDateWithDay } from '../utils/dateUtils';

export const DashboardPage = () => {
  const { fetchAllData, loading, currentShift, currentShiftDay, selectedDate, goToToday, isToday } = useStaffing();
  const { user, isViewOnly, canEdit } = useAuth();

  // Hide remarks for view-only users (firefighters, volunteers, part-time, engineers)
  const canViewRemarks = !isViewOnly;

  // Handle real-time updates
  const handleRealtimeUpdate = useCallback((data) => {
    // Refresh data when we receive an update
    fetchAllData();
  }, [fetchAllData]);

  // Subscribe to staffing updates for the current date
  const { isConnected } = useStaffingUpdates(selectedDate, handleRealtimeUpdate);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const handleRefresh = async () => {
    toast.info('Refreshing data...');
    await fetchAllData();
    toast.success('Data refreshed');
  };

  return (
    <div className="min-h-screen bg-background" data-testid="dashboard-page">
      <Navbar />
      
      <main className="container mx-auto px-4 py-6">
        {/* Header Section */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
          <div>
            <h1 className="font-heading text-3xl md:text-4xl uppercase tracking-wider font-bold">
              Daily Work Sheet
            </h1>
            <div className="flex items-center gap-3 mt-1">
              <p className="text-muted-foreground">
                {formatDisplayDateWithDay(selectedDate)} - {currentShift} Shift (Day {currentShiftDay})
              </p>
              {/* Real-time connection indicator */}
              <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs ${
                isConnected 
                  ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                  : 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
              }`}>
                {isConnected ? (
                  <>
                    <Wifi className="h-3 w-3" />
                    <span>Live</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3 w-3" />
                    <span>Connecting...</span>
                  </>
                )}
              </div>
            </div>
          </div>
          
          <div className="flex flex-wrap items-center gap-4">
            <BattalionSelector />
            
            <div className="flex gap-2">
              <Button 
                variant="outline" 
                onClick={handleRefresh}
                disabled={loading}
                data-testid="refresh-btn"
              >
                <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
                Refresh Sheet
              </Button>
              <Button
                variant={isToday ? 'outline' : 'default'}
                onClick={goToToday}
                disabled={isToday}
                title={isToday ? 'Already viewing today' : 'Return to today\'s date and shift'}
                data-testid="today-btn"
              >
                <CalendarCheck className="h-4 w-4 mr-2" />
                Today
              </Button>
            </div>
          </div>
        </div>

        {/* Personnel Info */}
        <div className="mb-4 flex items-center gap-4 text-sm">
          <span className="text-muted-foreground">Personnel on duty PR#:</span>
          <span className="font-semibold">{user?.payroll_number || '---'}</span>
        </div>

        {/* Weather Widget */}
        <Feature k="weather_widget">
          <div className="mb-6">
            <WeatherWidget />
          </div>
        </Feature>

        {/* Main Grid Layout */}
        <div className="flex flex-col lg:flex-row gap-6">
          {/* Calendar - Left Side */}
          <div className="lg:w-96 flex-shrink-0">
            <ShiftCalendar />
          </div>

          {/* Staffing Grid - Center */}
          <div className="flex-1 min-w-0">
            <StaffingGrid />
          </div>
        </div>

        {/* Remarks Section - Hidden for Firefighters and Volunteers */}
        {canViewRemarks && (
          <div className="mt-6">
            <RemarksPanel />
          </div>
        )}
        <Feature k="station_log">
          <div className="mt-4 flex justify-end">
            <Link to="/officer/station-log" className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted" data-testid="dashboard-station-log-link">
              <BookOpen className="h-4 w-4 text-red-500" /> Open officer log for {formatDisplayDateWithDay(selectedDate)}
            </Link>
          </div>
        </Feature>
      </main>
    </div>
  );
};
