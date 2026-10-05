import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { Mic, Ear } from 'lucide-react';
import { ChiefDialog } from './ChiefDialog';
import { useWakeWord } from './useWakeWord';

const OFFICER_ROLES = ['admin', 'battalion_chief', 'captain', 'lieutenant'];
const HIDDEN_ON = ['/deputy-chief/day-of-staffing', '/login', '/', '/platform', '/super-admin'];

// Floating Chief button on every page (officers), with optional wake word. Both are per-user Settings.
export const ChiefLauncher = () => {
  const { user, api } = useAuth();
  const { selectedDate, fetchAllData } = useStaffing();
  const location = useLocation();
  const [prefs, setPrefs] = useState(null);
  const [open, setOpen] = useState(false);
  const [autoStart, setAutoStart] = useState(false);

  const eligible = user && !user.is_super_admin_without_tenant && OFFICER_ROLES.includes(user.role);
  useEffect(() => {
    if (!eligible) return undefined;
    api.get('/users/me/preferences').then(r => setPrefs(r.data)).catch(() => {});
    const onChange = (e) => setPrefs(e.detail);
    window.addEventListener('min-staffing-pref-changed', onChange);
    return () => window.removeEventListener('min-staffing-pref-changed', onChange);
  }, [eligible, api]);

  const hidden = !eligible || !prefs || prefs.chief_everywhere === false || HIDDEN_ON.some(p => location.pathname === p) || location.pathname.startsWith('/platform');
  const { active: wakeActive } = useWakeWord(!!prefs?.chief_wake_word && !hidden, open, () => { setAutoStart(true); setOpen(true); });

  if (hidden) return null;
  return (
    <>
      <button type="button" onClick={() => { setAutoStart(false); setOpen(true); }}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-teal-600 hover:bg-teal-500 text-white pl-4 pr-5 py-3 shadow-lg shadow-teal-900/30 transition-transform hover:scale-105 print:hidden"
        title={wakeActive ? 'Chief is listening for “Chief…”' : 'Chief — voice orders'} data-testid="chief-fab">
        {wakeActive ? <Ear className="h-5 w-5 animate-pulse" /> : <Mic className="h-5 w-5" />}
        <span className="font-heading uppercase tracking-wide text-sm">Chief</span>
      </button>
      <ChiefDialog open={open} onOpenChange={setOpen} date={selectedDate} page={location.pathname} onExecuted={fetchAllData} autoStart={autoStart} />
    </>
  );
};
