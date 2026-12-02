import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { getBrowserTimezone, getDateInTimezone } from '../utils/timezoneUtils';
import { setRidingPositions } from '../utils/ridingPositions';
import { getActiveSchedule, setActiveSchedule, shiftForDate, tourInfo, isPayday, shiftList, shiftColor } from '../utils/shiftSchedule';

const TimezoneContext = createContext(null);

export const TimezoneProvider = ({ children }) => {
  const { api, token } = useAuth();
  const isAuthenticated = !!token; // AuthContext exposes no isAuthenticated flag
  const [timezone, setTimezone] = useState('America/Chicago'); // Default
  const [useBrowserTimezone, setUseBrowserTimezone] = useState(false);
  const [shiftReferenceDate, setShiftReferenceDate] = useState('2026-03-24');
  const [shiftReferenceShift, setShiftReferenceShift] = useState('C');
  const [shiftSchedule, setShiftSchedule] = useState(getActiveSchedule());
  const [loading, setLoading] = useState(true);

  // Determine the effective timezone to use
  const effectiveTimezone = useBrowserTimezone ? getBrowserTimezone() : timezone;

  // Fetch timezone settings from tenant
  const fetchTimezoneSettings = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }

    try {
      const response = await api.get('/tenants/settings/timezone');
      const data = response.data;
      
      setTimezone(data.timezone || 'America/Chicago');
      setUseBrowserTimezone(data.use_browser_timezone || false);
      setShiftReferenceDate(data.shift_reference_date || '2026-03-24');
      setShiftReferenceShift(data.shift_reference_shift || 'C');
      setRidingPositions(data.riding_positions);
      if (data.shift_schedule?.patterns?.length) { setActiveSchedule(data.shift_schedule); setShiftSchedule(data.shift_schedule); }
    } catch (error) {
      console.error('Failed to fetch timezone settings:', error);
      // Use defaults on error
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, token]); // api is re-created every render in AuthContext; keying on it would refetch forever

  useEffect(() => {
    fetchTimezoneSettings();
  }, [fetchTimezoneSettings]);

  // Update timezone settings
  const updateTimezoneSettings = async (settings) => {
    try {
      await api.put('/tenants/settings/timezone', settings);
      
      if (settings.timezone !== undefined) setTimezone(settings.timezone);
      if (settings.use_browser_timezone !== undefined) setUseBrowserTimezone(settings.use_browser_timezone);
      if (settings.shift_reference_date !== undefined) setShiftReferenceDate(settings.shift_reference_date);
      if (settings.shift_reference_shift !== undefined) setShiftReferenceShift(settings.shift_reference_shift);
      
      return { success: true };
    } catch (error) {
      console.error('Failed to update timezone settings:', error);
      return { success: false, error: error.message };
    }
  };

  // Get today's date in the effective timezone
  const getTodayDate = useCallback(() => {
    return getDateInTimezone(effectiveTimezone);
  }, [effectiveTimezone]);

  // Shift rotation (tenant-configured: 48/96, 24/48, 24/72, Kelly, custom …)
  const getShiftForDate = useCallback((dateStr) => shiftForDate(dateStr, shiftSchedule), [shiftSchedule]);
  const getTourInfo = useCallback((dateStr) => tourInfo(dateStr, shiftSchedule), [shiftSchedule]);
  const getShiftDay = useCallback((dateStr) => tourInfo(dateStr, shiftSchedule).day, [shiftSchedule]);
  const getIsPayday = useCallback((dateStr) => isPayday(dateStr, shiftSchedule), [shiftSchedule]);
  const shifts = useMemo(() => shiftList(shiftSchedule), [shiftSchedule]);
  const getShiftColor = useCallback((shift) => shiftColor(shift, shiftSchedule), [shiftSchedule]);

  return (
    <TimezoneContext.Provider value={{
      timezone,
      useBrowserTimezone,
      effectiveTimezone,
      shiftReferenceDate,
      shiftReferenceShift,
      shiftSchedule,
      shifts,
      loading,
      getTodayDate,
      getShiftForDate,
      getShiftDay,
      getTourInfo,
      isPayday: getIsPayday,
      shiftColor: getShiftColor,
      updateTimezoneSettings,
      refreshSettings: fetchTimezoneSettings
    }}>
      {children}
    </TimezoneContext.Provider>
  );
};

export const useTimezone = () => {
  const context = useContext(TimezoneContext);
  if (!context) {
    throw new Error('useTimezone must be used within a TimezoneProvider');
  }
  return context;
};
