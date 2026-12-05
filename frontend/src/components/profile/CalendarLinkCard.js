import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { CalendarPlus, Copy, Mail, RotateCw } from 'lucide-react';
import { toast } from 'sonner';

// Member's private subscribe link: approved overtime, trades and leave stay synced in their phone/laptop calendar
export const CalendarLinkCard = () => {
  const { api } = useAuth();
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/calendar/my-link').then(r => setLink(r.data)).catch(() => {}); }, [api]);

  const copy = async () => { try { await navigator.clipboard.writeText(link.https_url); toast.success('Calendar link copied'); } catch { toast.error('Copy failed: press and hold the link to copy'); } };
  const email = async () => {
    setBusy(true);
    try { const r = await api.post('/calendar/my-link/email'); toast.success(`Calendar link emailed to ${r.data.sent_to}`); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not email the link'); } finally { setBusy(false); }
  };
  const reset = async () => {
    if (!window.confirm('Reset your calendar link? Calendars using the old link stop updating, and you will need to add the new one.')) return;
    const r = await api.post('/calendar/my-link/reset'); setLink(r.data); toast.success('New calendar link created');
  };

  if (!link) return null;
  return (
    <div className="space-y-3" data-testid="calendar-link-card">
      <p className="text-sm text-muted-foreground">Add this private link to your phone or laptop calendar once. Approved overtime, shift trades and leave then appear and update on their own (calendars refresh every few hours). You still get an email for every approval.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" asChild data-testid="calendar-link-subscribe"><a href={link.webcal_url}><CalendarPlus className="mr-1 h-4 w-4" /> Add to my calendar</a></Button>
        <Button size="sm" variant="outline" onClick={copy} data-testid="calendar-link-copy"><Copy className="mr-1 h-4 w-4" /> Copy link</Button>
        <Button size="sm" variant="outline" onClick={email} disabled={busy} data-testid="calendar-link-email"><Mail className="mr-1 h-4 w-4" /> Email me the link</Button>
        <Button size="sm" variant="ghost" onClick={reset} data-testid="calendar-link-reset"><RotateCw className="mr-1 h-4 w-4" /> Reset link</Button>
      </div>
      <p className="break-all rounded bg-muted/50 p-2 font-mono text-[11px] text-muted-foreground" data-testid="calendar-link-url">{link.https_url}</p>
      <p className="text-[11px] text-muted-foreground">Google Calendar / Android: on a computer open Google Calendar › Other calendars › + › From URL and paste the link. Outlook: Add calendar › Subscribe from web.</p>
    </div>
  );
};
