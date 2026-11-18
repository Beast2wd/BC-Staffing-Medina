import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from './AuthContext';

const FeaturesContext = createContext({ features: {}, has: () => true, loaded: false, reload: () => {}, customLeaveTypes: [], leaveLabel: (t) => t });

const BUILTIN_LABELS = { vacation: 'Vacation', holiday: 'Holiday', sick: 'Sick', bereavement: 'Bereavement', military: 'Military', maternity: 'Maternity', training: 'Training', fmla: 'FMLA' };
export const BANK_FEATURE = { vacation: 'leave_vacation', holiday: 'leave_holiday', sick: 'leave_sick' };

// Route → feature switch; anything not listed is core and always on.
export const ROUTE_FEATURES = {
  '/battalion-chief/apparatus': 'apparatus_assignments',
  '/officer/apparatus': 'apparatus_assignments',
  '/officer/station-log': 'station_log',
  '/personnel/truck-checks': 'truck_checks',
  '/personnel/ems-supply': 'ems_supply',
  '/battalion-chief/displays': 'station_display',
  '/personnel/deployment-tracker': 'deployments',
  '/battalion-chief/overtime': 'overtime', '/overtime': 'overtime',
  '/battalion-chief/part-time': 'part_time', '/part-time': 'part_time', '/tools/part-time': 'part_time',
  '/battalion-chief/volunteer': 'volunteers', '/volunteer': 'volunteers', '/tools/volunteers': 'volunteers',
  '/battalion-chief/leave-calendar': 'leave_calendar', '/deputy-chief/calendar-view': 'leave_calendar', '/deputy-chief/tour-projections': 'leave_calendar',
  '/deputy-chief/fill-ins': 'fill_ins',
  '/personnel/shift-trade': 'shift_trades',
  '/personnel/ics-forms': 'ics_forms', '/personnel/my-ics-forms': 'ics_forms', '/personnel/shared-ics-forms': 'ics_forms',
  '/reports': 'reports', '/reports/fmla': 'fmla',
  '/voice-feedback': 'chief_voice',
};

export const featureForPath = (path) => {
  const hit = Object.keys(ROUTE_FEATURES).filter(p => path === p || path.startsWith(p + '/')).sort((a, b) => b.length - a.length)[0];
  return hit ? ROUTE_FEATURES[hit] : null;
};

export const FeaturesProvider = ({ children }) => {
  const { user, api } = useAuth();
  const [features, setFeatures] = useState({});
  const [customLeaveTypes, setCustomLeaveTypes] = useState([]);
  const [adminToggles, setAdminToggles] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!user) { setFeatures({}); setLoaded(false); return; }
    try {
      const r = await api.get('/tenants/features');
      setFeatures(r.data.features || {});
      setCustomLeaveTypes(r.data.custom_leave_types || []);
      setAdminToggles(r.data.admin_toggles || []);
    } catch { /* offline or no tenant: treat everything as on */ }
    setLoaded(true);
  }, [user, api]);

  useEffect(() => { reload(); }, [reload]);

  const value = useMemo(() => ({
    features, loaded, reload, customLeaveTypes, adminToggles,
    has: (key) => !key || features[key] !== false,
    // Display name for any leave type key, including department-defined banks
    leaveLabel: (t) => customLeaveTypes.find(c => c.key === t)?.label || BUILTIN_LABELS[t] || (t ? t.charAt(0).toUpperCase() + t.slice(1) : ''),
    // Benefit banks a member can request: built-ins that are switched on + custom types
    bankOptions: [...['vacation', 'holiday', 'sick'].filter(k => features[BANK_FEATURE[k]] !== false).map(k => ({ value: k, label: BUILTIN_LABELS[k] })), ...customLeaveTypes.map(c => ({ value: c.key, label: c.label, custom: true }))],
  }), [features, loaded, reload, customLeaveTypes, adminToggles]);

  return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>;
};

export const useFeatures = () => useContext(FeaturesContext);

// Drops in next to the routes: sends the user home if they open a page for a switched-off feature.
export const FeatureGuard = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { has, loaded } = useFeatures();
  const key = featureForPath(pathname);
  const warned = useRef(null);
  useEffect(() => {
    if (loaded && key && !has(key) && warned.current !== pathname) {
      warned.current = pathname;
      toast.info('That feature is not enabled for your department');
      navigate('/dashboard', { replace: true });
    }
  }, [pathname, loaded, key, has, navigate]);
  return null;
};

// <Feature k="fmla">…</Feature> renders children only when the department has that switch on.
export const Feature = ({ k, children, fallback = null }) => (useFeatures().has(k) ? children : fallback);
