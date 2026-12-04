import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import { getSubdomain } from '../utils/tenantUtils';

const AuthContext = createContext(null);

const API_URL = process.env.REACT_APP_BACKEND_URL;
const LOCK_KEY = 'bc360-locked';
export const RETURN_KEY = 'bc360-return-path';
const tokenUserId = (t) => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).user_id; } catch { return null; } };

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [tenant, setTenant] = useState(null);
  const [tenantLoading, setTenantLoading] = useState(true);

  // Idle sign-out: the page stays mounted under a lock screen so no work is lost
  const [locked, setLocked] = useState(() => localStorage.getItem(LOCK_KEY) === '1');
  const [lockedOnLoad, setLockedOnLoad] = useState(false);
  const tokenRef = useRef(token);
  const unlockedTokenRef = useRef(null);
  tokenRef.current = token;

  // One stable client: unlocking swaps the token without re-running every page's data effects
  const api = useMemo(() => {
    const inst = axios.create({ baseURL: `${API_URL}/api` });
    inst.interceptors.request.use((cfg) => {
      if (tokenRef.current) cfg.headers.Authorization = `Bearer ${tokenRef.current}`;
      return cfg;
    });
    return inst;
  }, []);

  // Detect tenant from subdomain on mount
  useEffect(() => {
    const detectTenant = async () => {
      const subdomain = getSubdomain();
      
      if (subdomain) {
        try {
          const response = await axios.get(`${API_URL}/api/auth/tenant-by-subdomain/${subdomain}`);
          setTenant(response.data);
        } catch (error) {
          console.error('Failed to detect tenant from subdomain:', error);
          setTenant(null);
        }
      }
      setTenantLoading(false);
    };
    
    detectTenant();
  }, []);

  // Store a finished sign-in (password, or password + email code)
  const completeLogin = (data) => {
    const { access_token, user: userData, must_change_password } = data;
    localStorage.setItem('token', access_token);
    localStorage.removeItem(LOCK_KEY);
    localStorage.setItem('bc360-last-activity', String(Date.now()));
    tokenRef.current = access_token;
    setLocked(false);
    setToken(access_token);
    setUser(userData);
    setMustChangePassword(must_change_password || false);
    return { success: true, mustChangePassword: must_change_password, user: userData };
  };

  const login = async (payrollNumber, password) => {
    try {
      // Include subdomain if in subdomain context
      const subdomain = getSubdomain();
      
      const response = await axios.post(`${API_URL}/api/auth/login`, {
        payroll_number: payrollNumber,
        password: password,
        subdomain: subdomain // Will be null if not in subdomain context
      });
      
      if (response.data.code_required) return { success: false, codeRequired: true, challenge: response.data };
      return completeLogin(response.data);
    } catch (error) {
      return { 
        success: false, 
        error: error.response?.data?.detail || 'Login failed' 
      };
    }
  };

  const changePassword = async (currentPassword, newPassword) => {
    try {
      await api.post('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword
      });
      setMustChangePassword(false);
      if (user) {
        setUser({ ...user, must_change_password: false });
      }
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error.response?.data?.detail || 'Failed to change password'
      };
    }
  };

  const logout = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('bc360-user');
    localStorage.removeItem(LOCK_KEY);
    setLocked(false);
    setLockedOnLoad(false);
    setToken(null);
    setUser(null);
    setMustChangePassword(false);
  }, []);

  const lockSession = useCallback(async () => {
    localStorage.setItem(LOCK_KEY, '1');
    localStorage.setItem(RETURN_KEY, window.location.pathname + window.location.search);
    setLocked(true);
    try { await api.post('/auth/lock'); } catch { /* offline: the lock screen still blocks the page */ }
  }, [api]);

  const unlockSession = useCallback(async (password) => {
    try {
      const r = await api.post('/auth/unlock', { password });
      localStorage.setItem('token', r.data.access_token);
      localStorage.removeItem(LOCK_KEY);
      localStorage.removeItem(RETURN_KEY);
      localStorage.setItem('bc360-last-activity', String(Date.now()));
      tokenRef.current = r.data.access_token;
      unlockedTokenRef.current = r.data.access_token;
      setToken(r.data.access_token);
      setLocked(false);
      setLockedOnLoad(false);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.response?.data?.detail || 'Could not sign back in' };
    }
  }, [api]);

  // Keep every open tab in step: lock in one, lock in all; unlock in one, unlock in all
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === LOCK_KEY && e.newValue === '1') setLocked(true);
      if (e.key === 'token' && e.newValue && localStorage.getItem(LOCK_KEY) !== '1') {
        const sameUser = tokenUserId(e.newValue) && tokenUserId(e.newValue) === tokenUserId(tokenRef.current);
        tokenRef.current = e.newValue;
        if (sameUser) unlockedTokenRef.current = e.newValue;
        setToken(e.newValue); setLocked(false); setLockedOnLoad(false);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const checkAuth = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    // Same user just unlocked: keep the user object as-is so open pages don't reload
    if (token === unlockedTokenRef.current && user) { setLoading(false); return; }

    try {
      const response = await axios.get(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setUser(response.data);
      localStorage.setItem('bc360-user', JSON.stringify(response.data));
      setMustChangePassword(response.data.must_change_password || false);
    } catch (error) {
      // Only a rejected token logs you out; no network (offline on the fireground) keeps the last known session
      const cachedUser = (() => { try { return JSON.parse(localStorage.getItem('bc360-user') || 'null'); } catch { return null; } })();
      // Reopened while idle-locked: same user signs back in on the lock screen, then lands on the same page
      if (error?.response?.status === 401 && localStorage.getItem(LOCK_KEY) === '1' && cachedUser) { setUser(cachedUser); setLocked(true); setLockedOnLoad(true); }
      else if (error?.response?.status === 401 || error?.response?.status === 403) logout();
      else { try { const cached = JSON.parse(localStorage.getItem('bc360-user') || 'null'); if (cached) setUser(cached); } catch { /* ignore */ } }
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, logout]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const isAdmin = user?.role === 'admin';
  const isBattalionChief = user?.role === 'battalion_chief';
  const isCaptain = user?.role === 'captain';
  const isLieutenant = user?.role === 'lieutenant';
  const isEngineer = user?.role === 'engineer' || user?.rank?.toLowerCase().includes('engineer') || user?.rank?.toLowerCase().includes('driver');
  const isFirefighter = user?.role === 'firefighter' || (user?.rank?.toLowerCase() === 'firefighter' && !user?.role);
  const isPartTime = user?.role === 'part_time' || user?.rank?.toLowerCase().includes('part-time') || user?.rank?.toLowerCase().includes('part time');
  const isVolunteer = user?.role === 'volunteer' || user?.rank?.toLowerCase().includes('volunteer');
  const isSuperAdmin = user?.is_super_admin === true;
  
  const canEdit = isAdmin || isBattalionChief || isCaptain || isLieutenant;
  // View-only users can see worksheet but not remarks and cannot edit
  const isViewOnly = (isFirefighter || isVolunteer || isPartTime || isEngineer) && !canEdit;

  return (
    <AuthContext.Provider value={{
      user,
      token,
      loading,
      login,
      completeLogin,
      logout,
      locked,
      lockedOnLoad,
      lockSession,
      unlockSession,
      changePassword,
      api,
      isAdmin,
      isBattalionChief,
      isCaptain,
      isLieutenant,
      isEngineer,
      isFirefighter,
      isPartTime,
      isVolunteer,
      isSuperAdmin,
      canEdit,
      isViewOnly,
      mustChangePassword,
      tenant,
      tenantLoading
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
