import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { Mic, Ear, EarOff } from 'lucide-react';
import { ChiefDialog } from './ChiefDialog';
import { useWakeWord } from './useWakeWord';

const OFFICER_ROLES = ['admin', 'battalion_chief', 'captain', 'lieutenant'];
const NO_CHIEF = ['/login', '/', '/super-admin'];
const FAB_HIDDEN_ON = ['/deputy-chief/day-of-staffing']; // page has its own header button; wake word still works there

// "Hey Chief" on every page (officers): by voice (wake word, on by default) or by pressing the button.
export const ChiefLauncher = () => {
  const { user, api } = useAuth();
  const { selectedDate, fetchAllData } = useStaffing();
  const location = useLocation();
  const [prefs, setPrefs] = useState(null);
  const [open, setOpen] = useState(false);
  const [launch, setLaunch] = useState({ autoStart: false, command: '' });

  const eligible = user && OFFICER_ROLES.includes(user.role);
  useEffect(() => {
    if (!eligible) return undefined;
    api.get('/users/me/preferences').then(r => setPrefs(r.data)).catch(() => {});
    const onChange = (e) => setPrefs(e.detail);
    window.addEventListener('min-staffing-pref-changed', onChange);
    return () => window.removeEventListener('min-staffing-pref-changed', onChange);
  }, [eligible, api]);

  const onPage = eligible && prefs && !NO_CHIEF.includes(location.pathname) && !location.pathname.startsWith('/platform');
  const showFab = onPage && prefs.chief_everywhere !== false && !FAB_HIDDEN_ON.includes(location.pathname);
  const wakeEnabled = !!onPage && prefs.chief_wake_word !== false;
  const { active: wakeActive, blocked, supported } = useWakeWord(wakeEnabled, open, ({ command }) => { setLaunch({ autoStart: !command, command }); setOpen(true); });

  if (!onPage) return null;
  const title = !wakeEnabled ? 'Chief — voice orders (wake word off in Settings)'
    : !supported ? 'Chief — this browser has no wake-word support; tap to talk'
    : blocked ? 'Microphone blocked — allow the mic to use “Hey Chief”'
    : wakeActive ? 'Listening for “Hey Chief…” — or tap to talk' : 'Tap once to arm “Hey Chief” listening';
  return (
    <>
      {showFab && (
        <button type="button" onClick={() => { setLaunch({ autoStart: false, command: '' }); setOpen(true); }}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-teal-600 hover:bg-teal-500 text-white pl-4 pr-5 py-3 shadow-lg shadow-teal-900/30 transition-transform hover:scale-105 print:hidden"
          title={title} data-testid="chief-fab" data-wake={wakeActive ? 'listening' : blocked ? 'blocked' : 'idle'}>
          {wakeActive ? <Ear className="h-5 w-5 animate-pulse" /> : blocked ? <EarOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          <span className="font-heading uppercase tracking-wide text-sm">{wakeActive ? 'Hey Chief' : 'Chief'}</span>
        </button>
      )}
      <ChiefDialog open={open} onOpenChange={setOpen} date={selectedDate} page={location.pathname} onExecuted={fetchAllData} autoStart={launch.autoStart} initialCommand={launch.command} />
    </>
  );
};
