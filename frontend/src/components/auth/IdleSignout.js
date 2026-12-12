import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { startSso } from './SsoSignIn';
import { getSubdomain } from '../../utils/tenantUtils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Lock, Loader2, LogOut, KeyRound } from 'lucide-react';

const ACTIVITY_KEY = 'bc360-last-activity';
const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart', 'wheel'];

// Watches for inactivity when the department has idle sign-out turned on (Super Admin setting)
export const IdleSignoutGuard = () => {
  const { user, token, locked, lockSession, api } = useAuth();
  const [policy, setPolicy] = useState(null);
  const lastWrite = useRef(0);

  // Leaving the app (call comes in, phone locks): blur the field being typed in so save-on-blur forms
  // (command board worksheets, MVC/hazmat fields) save before the browser can suspend or reload the tab
  useEffect(() => {
    const blur = () => document.activeElement?.blur?.();
    const onHide = () => { if (document.visibilityState === 'hidden') blur(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', blur);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', blur); };
  }, []);

  // A refresh/reload counts as activity: user stays signed in on the same page (an already-locked screen stays locked)
  useEffect(() => {
    if (localStorage.getItem('bc360-locked') !== '1') localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
  }, []);

  useEffect(() => {
    if (!user || locked || !token) return;
    api.get('/auth/session-policy').then(r => setPolicy(r.data)).catch(() => {});
  }, [user?.id, locked, token, api]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user || locked || !policy?.enabled) return undefined;
    const mark = () => {
      const now = Date.now();
      if (now - lastWrite.current > 5000) { lastWrite.current = now; localStorage.setItem(ACTIVITY_KEY, String(now)); }
    };
    if (!localStorage.getItem(ACTIVITY_KEY)) mark();
    EVENTS.forEach(e => window.addEventListener(e, mark, { passive: true }));
    // Activity in any open tab counts; a phone waking after a call re-checks immediately
    const check = () => {
      const last = Number(localStorage.getItem(ACTIVITY_KEY) || Date.now());
      if (Date.now() - last >= policy.minutes * 60000) lockSession();
    };
    const timer = setInterval(check, 15000);
    // Only when the tab comes back into view; going hidden also fires on refresh and must not lock
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { EVENTS.forEach(e => window.removeEventListener(e, mark)); clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [user, locked, policy, lockSession]);

  return locked && user ? <LockScreen minutes={policy?.minutes} /> : null;
};

const LockScreen = ({ minutes }) => {
  const { user, unlockSession, logout } = useAuth();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!password) return;
    setBusy(true); setError('');
    const r = await unlockSession(password);
    setBusy(false);
    if (!r.success) { setError(r.error); setPassword(''); }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-background/95 p-4 backdrop-blur-xl" role="dialog" aria-modal="true" data-testid="idle-lock-screen">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-2xl border bg-card p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <img src="/bc-shield-red.png" alt="" className="h-12 w-12" />
          <div>
            <h2 className="font-heading text-xl font-bold uppercase tracking-wider">Session locked</h2>
            <p className="text-xs text-muted-foreground">{minutes ? `Signed out after ${minutes} minutes idle.` : 'Signed out while idle.'} Your page and unsaved work are kept.</p>
          </div>
        </div>
        <div className="rounded-lg bg-muted/50 p-3 text-sm" data-testid="idle-lock-user">
          <div className="font-semibold">{user.name}</div>
          <div className="text-xs text-muted-foreground">{user.rank} · Payroll {user.payroll_number}</div>
        </div>
        <div className="space-y-2">
          <Input type="password" autoFocus autoComplete="current-password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} data-testid="idle-lock-password" />
          {error && <p className="text-xs text-red-500" data-testid="idle-lock-error">{error}</p>}
        </div>
        <Button type="submit" className="w-full" disabled={busy || !password} data-testid="idle-lock-unlock">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Lock className="mr-2 h-4 w-4" />} Sign back in
        </Button>
        {user.email && (
          <Button type="button" variant="outline" className="w-full" data-testid="idle-lock-sso"
            onClick={() => startSso(user.email, getSubdomain()).catch(() => setError('Single sign-on is not set up for your department'))}>
            <KeyRound className="mr-2 h-4 w-4" /> Sign back in with SSO
          </Button>
        )}
        <button type="button" onClick={logout} className="flex w-full items-center justify-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground" data-testid="idle-lock-switch-user">
          <LogOut className="h-3.5 w-3.5" /> Not {user.name.split(' ')[0]}? Sign in as someone else
        </button>
      </form>
    </div>
  );
};
