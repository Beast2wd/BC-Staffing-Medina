import { useEffect, useRef, useState } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { CloudSun, CloudDownload, BellOff } from 'lucide-react';
import { chime } from './tacticalUtils';
import { wxOf } from './BenchmarksBar';

const INTERVAL_MIN = 30;

// Every 30 min without a weather observation, prompt the IC to pull or log one (on by default for brush / hazmat, opt-in elsewhere).
export const WeatherReminder = ({ incident, act }) => {
  const [open, setOpen] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState(0);
  const lastPrompt = useRef(0);
  const wx = wxOf(incident);
  const log = wx.weather_log || [];
  const off = !!wx.weather_reminders_off;
  const lastObs = log.length ? log[log.length - 1].at : null;
  const anchor = lastObs || incident.started_at || incident.created_at;
  useEffect(() => {
    if (incident.status !== 'active' || off) return undefined;
    const check = () => {
      const now = Date.now();
      const due = new Date(anchor).getTime() + INTERVAL_MIN * 60000;
      if (now >= due && now >= snoozedUntil && now - lastPrompt.current > 60000 && !open) { lastPrompt.current = now; setOpen(true); chime(); }
    };
    check();
    const t = setInterval(check, 15000);
    return () => clearInterval(t);
  }, [anchor, snoozedUntil, open, incident.status, off]);
  useEffect(() => { if (off && open) setOpen(false); }, [off, open]);
  const minutes = Math.max(0, Math.round((Date.now() - new Date(anchor).getTime()) / 60000));
  const cancelFuture = () => { setOpen(false); act('post', '/reminders', { kind: 'weather', enabled: false }); };
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent className="sm:max-w-2xl" data-testid="weather-reminder">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 font-heading uppercase tracking-wide"><CloudSun className="h-5 w-5 text-sky-400" /> Weather check</AlertDialogTitle>
          <AlertDialogDescription>
            {lastObs ? `Last weather observation was ${minutes} minutes ago.` : `No weather logged yet — ${minutes} minutes into the incident.`} Base all actions on current and expected fire behavior: pull or log fresh temp, RH and winds and pass them to all personnel.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          <AlertDialogCancel onClick={() => setSnoozedUntil(Date.now() + 10 * 60000)} className="mt-0 w-full sm:mr-auto sm:w-auto" data-testid="weather-reminder-snooze">Snooze 10 min</AlertDialogCancel>
          <AlertDialogAction onClick={cancelFuture} className="w-full bg-zinc-700 hover:bg-zinc-600 sm:w-auto" data-testid="weather-reminder-cancel-future"><BellOff className="h-4 w-4 mr-1.5" /> Cancel future weather checks</AlertDialogAction>
          <AlertDialogAction onClick={() => act('post', `/brush/weather/auto?tz=${-new Date().getTimezoneOffset()}`)} className="w-full bg-sky-700 hover:bg-sky-600 sm:w-auto" data-testid="weather-reminder-pull"><CloudDownload className="h-4 w-4 mr-1.5" /> Pull current weather</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
