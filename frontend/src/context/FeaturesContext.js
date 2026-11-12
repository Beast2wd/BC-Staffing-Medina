import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from './AuthContext';

const FeaturesContext = createContext({ features: {}, has: () => true, loaded: false, reload: () => {} });

// Route → feature switch; anything not listed is core and always on.
export const ROUTE_FEATURES = {
  '/battalion-chief/apparatus': 'apparatus_assignments',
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
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!user) { setFeatures({}); setLoaded(false); return; }
    try {
      const r = await api.get('/tenants/features');
      setFeatures(r.data.features || {});
    } catch { /* offline or no tenant: treat everything as on */ }
    setLoaded(true);
  }, [user, api]);

  useEffect(() => { reload(); }, [reload]);

  const value = useMemo(() => ({
    features, loaded, reload,
    has: (key) => !key || features[key] !== false,
  }), [features, loaded, reload]);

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
