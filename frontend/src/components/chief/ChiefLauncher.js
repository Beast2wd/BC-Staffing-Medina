import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { Mic, Ear, EarOff } from 'lucide-react';
import { onChiefSpeaking, setChiefVolume } from './useChiefAudio';
import { ChiefDialog } from './ChiefDialog';
import { useWakeWord } from './useWakeWord';
import { MicPermissionTip } from './MicPermissionTip';
import { toast } from 'sonner';
import { queryMicPermission, resolveMicGranted, micGrantedBefore, micTipDismissed, MIC_GRANTED_EVENT, isSafari, isIOSLike, isStandalone } from './micPermission';

const OFFICER_ROLES = ['admin', 'battalion_chief', 'captain', 'lieutenant'];
const NO_CHIEF = ['/login', '/', '/super-admin', '/command/sketch']; // the sketch window keeps the whole screen for drawing
const FAB_HIDDEN_ON = ['/deputy-chief/day-of-staffing']; // page has its own header button; wake word still works there

// Wake word only starts once the browser already remembers mic access, so a reload never pops the permission prompt.
// Until then the first Chief button tap asks, and the grant arms listening for the rest of the session.
const useMicGranted = () => {
  const [granted, setGranted] = useState(false);
  useEffect(() => {
    let status = null;
    const onGrant = () => setGranted(true);
    queryMicPermission().then((st) => {
      status = st;
      setGranted(resolveMicGranted(st.state));
      if ('onchange' in st) st.onchange = () => setGranted(resolveMicGranted(st.state));
    });
    window.addEventListener(MIC_GRANTED_EVENT, onGrant);
    return () => { window.removeEventListener(MIC_GRANTED_EVENT, onGrant); if (status) status.onchange = null; };
  }, []);
  return granted;
};

// "Hey Chief" on every page (officers): by voice (wake word, on by default) or by pressing the button.
export const ChiefLauncher = () => {
  const { user, api } = useAuth();
  const { selectedDate, fetchAllData } = useStaffing();
  const location = useLocation();
  const [prefs, setPrefs] = useState(null);
  const [open, setOpen] = useState(false);
  const [launch, setLaunch] = useState({ autoStart: false, command: '' });
  const [tipPending, setTipPending] = useState(false);
  const micGranted = useMicGranted();

  const eligible = user && OFFICER_ROLES.includes(user.role);
  useEffect(() => {
    if (!eligible) return undefined;
    api.get('/users/me/preferences').then(r => { setPrefs(r.data); if (r.data.chief_voice_volume) setChiefVolume(r.data.chief_voice_volume); }).catch(() => {});
    const onChange = (e) => setPrefs(e.detail);
    window.addEventListener('min-staffing-pref-changed', onChange);
    return () => window.removeEventListener('min-staffing-pref-changed', onChange);
  }, [eligible, api]);

  // Safari forgets the mic grant between reloads unless the site is set to Allow — show the how-to once per device.
  useEffect(() => {
    const onGrant = async () => {
      if (micTipDismissed() || isStandalone || !(isSafari || isIOSLike)) return;
      const st = await queryMicPermission();
      if (st.state === 'granted' && navigator.permissions?.query) return; // browser already remembers it
      setTipPending(true);
    };
    window.addEventListener(MIC_GRANTED_EVENT, onGrant);
    return () => window.removeEventListener(MIC_GRANTED_EVENT, onGrant);
  }, []);

  // Returning Safari user who hasn't locked the mic to Allow yet: one gentle reminder per session (toast, not a pop-up).
  useEffect(() => {
    if (!eligible || !prefs || !(isSafari || isIOSLike) || isStandalone || micTipDismissed() || !micGrantedBefore()) return;
    if (sessionStorage.getItem('chief_mic_nudged')) return;
    sessionStorage.setItem('chief_mic_nudged', '1');
    toast.message('Still getting the microphone pop-up?', {
      description: 'Set this site to Allow once and “Hey Chief” starts on its own.',
      duration: 15000,
      action: { label: 'Show me how', onClick: () => setTipPending(true) },
    });
  }, [eligible, prefs]);

  const onPage = eligible && prefs && !NO_CHIEF.includes(location.pathname) && !location.pathname.startsWith('/platform');
  const showFab = onPage && prefs.chief_everywhere !== false && !FAB_HIDDEN_ON.includes(location.pathname);
  const wakeEnabled = !!onPage && prefs.chief_wake_word !== false;
  const [chiefTalking, setChiefTalking] = useState(false);
  useEffect(() => onChiefSpeaking(setChiefTalking), []);
  // Wake word releases the mic while Chief talks so iOS plays him at full speaker volume, then re-arms.
  const { active: wakeActive, blocked, supported } = useWakeWord(wakeEnabled && micGranted, open || chiefTalking, ({ command }) => { setLaunch({ autoStart: !command, command }); setOpen(true); });
  // Typed / scripted commands (e.g. a "Say it to Chief" button): window.dispatchEvent(new CustomEvent('chief-command', { detail: 'cancel weather checks' }))
  useEffect(() => {
    const h = (e) => { if (!onPage || !e.detail) return; setLaunch({ autoStart: false, command: String(e.detail) }); setOpen(true); };
    window.addEventListener('chief-command', h); return () => window.removeEventListener('chief-command', h);
  }, [onPage]);

  if (!onPage) return null;
  const title = !wakeEnabled ? 'Chief™ — tap to talk (“Hey Chief” wake word is off in Settings)'
    : !supported ? 'Chief™ — this browser can’t listen for “Hey Chief”; tap to talk'
    : blocked ? 'Microphone blocked — allow the mic to use “Hey Chief”'
    : !micGranted ? 'Tap Chief once to allow the mic — then “Hey Chief” listens on its own'
    : wakeActive ? 'Chief™ is listening for “Hey Chief…” — or tap to talk' : 'Tap once to arm “Hey Chief” listening';
  return (
    <>
      {showFab && (
        <button type="button" onClick={() => { setLaunch({ autoStart: false, command: '' }); setOpen(true); }}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-teal-600 hover:bg-teal-500 text-white pl-4 pr-5 py-3 shadow-lg shadow-teal-900/30 transition-transform hover:scale-105 print:hidden"
          title={title} data-testid="chief-fab" data-wake={wakeActive ? 'listening' : blocked ? 'blocked' : micGranted ? 'idle' : 'needs-mic'}>
          {wakeActive ? <Ear className="h-5 w-5 animate-pulse" /> : blocked ? <EarOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          <span className="font-heading uppercase tracking-wide text-sm">{wakeActive ? 'Hey Chief' : 'Chief'}</span>
        </button>
      )}
      <ChiefDialog open={open} onOpenChange={setOpen} date={selectedDate} page={location.pathname} onExecuted={fetchAllData} autoStart={launch.autoStart} initialCommand={launch.command} />
      <MicPermissionTip open={tipPending && !open} onClose={() => setTipPending(false)} />
    </>
  );
};
