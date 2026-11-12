import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Palmtree } from 'lucide-react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../context/AuthContext';
import { BenefitTime } from '../../components/profile/BenefitTime';
import { LeaveRequestDialog, LEAVE_TYPE_FEATURE } from '../../components/profile/RequestDialogs';
import { useFeatures } from '../../context/FeaturesContext';
import { MyRequests } from '../../components/profile/MyRequests';
import { ShiftLegend } from '../../components/requests/ShiftDayPicker';
import { fmtDate } from '../../components/requests/RequestBits';

// Personnel › Leave Request: balances, shift-colored request picker and the member's pending/decided requests.
export default function LeaveRequestPage() {
  const { api } = useAuth();
  const { has } = useFeatures();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [editLeave, setEditLeave] = useState(null);
  const openEditLeave = (r) => { setEditLeave(r); setDialog(r.leave_type); };
  const today = new Date().toLocaleDateString('en-CA');
  const load = useCallback(() => api.get('/profile/me', { params: { today } }).then(r => setProfile(r.data)).catch(e => setError(e.response?.data?.detail || 'Could not load your benefit time')), [api, today]);
  useEffect(() => { load(); }, [load]);
  const linked = !!profile?.has_personnel_record;
  const shift = profile?.assignment?.shift;
  const station = profile?.assignment?.station;
  const upcomingLeave = profile?.upcoming?.leave || [];
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6" data-testid="leave-request-page">
        <div className="space-y-4">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold">Leave Request</h1>
            <p className="text-muted-foreground mt-1" data-testid="leave-request-subtitle">Benefit Request Time Off.{station || shift ? ` You are assigned to ${station ? `Fire Station ${station.station_number || station.name}` : 'your station'}${shift ? `, ${shift} Shift` : ''}.` : ''}</p>
          </div>
          {linked && <div className="grid gap-3 sm:grid-cols-2">
            <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3" data-testid="benefit-leave-section">
              <h2 className="mb-2 font-heading text-base uppercase tracking-wide text-emerald-300 md:text-lg">Benefit Leave</h2>
              <p className="mb-2 text-xs text-muted-foreground">Uses your vacation, holiday or sick balance.</p>
              <div className="flex flex-wrap gap-2">
                {['vacation', 'holiday', 'sick'].map(t => <Button key={t} variant={t === 'vacation' ? 'default' : 'outline'} className="capitalize" onClick={() => { setEditLeave(null); setDialog(t); }} data-testid={`leave-request-${t}-btn`}><CalendarPlus className="mr-2 h-4 w-4" /> Request {t}</Button>)}
              </div>
            </section>
            <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3" data-testid="special-leave-section">
              <h2 className="mb-2 font-heading text-base uppercase tracking-wide text-amber-300 md:text-lg">Special Leave</h2>
              <p className="mb-2 text-xs text-muted-foreground">Bereavement, military, maternity and training — not counted toward max off per shift.</p>
              <div className="flex flex-wrap gap-2">
                {['bereavement', 'military', 'maternity', 'training'].filter(t => has(LEAVE_TYPE_FEATURE[t])).filter(t => t !== 'military' || profile?.service?.is_military).map(t => <Button key={t} variant="outline" className="capitalize" onClick={() => { setEditLeave(null); setDialog(t); }} data-testid={`leave-request-${t}-btn`}><CalendarPlus className="mr-2 h-4 w-4" /> Request {t}</Button>)}
              </div>
            </section>
          </div>}
        </div>
        {error && <p className="text-sm text-red-400" data-testid="leave-request-error">{error}</p>}
        {profile && !linked && <p className="text-sm text-amber-400" data-testid="leave-request-unlinked">Your login is not linked to a personnel record, so time off can't be requested from this account.</p>}
        {profile && <Card data-testid="leave-request-balances"><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><Palmtree className="h-5 w-5 text-emerald-400" /> Benefit time</CardTitle></CardHeader><CardContent><BenefitTime balances={profile.balances} /></CardContent></Card>}
        {profile && <MyRequests profile={profile} api={api} reload={load} onEditLeave={openEditLeave} />}
        <Card data-testid="leave-request-upcoming">
          <CardHeader className="pb-3"><CardTitle className="flex items-center justify-between gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><span>Upcoming time off</span><ShiftLegend testId="leave-request-legend" /></CardTitle></CardHeader>
          <CardContent>
            {!upcomingLeave.length && <p className="text-sm text-muted-foreground" data-testid="leave-request-none">No approved or pending time off coming up.</p>}
            <ul className="divide-y divide-border/60 text-sm">
              {upcomingLeave.map(l => <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2" data-testid={`leave-upcoming-${l.id}`}><span>{fmtDate(l.start_date)}{l.end_date !== l.start_date ? ` → ${fmtDate(l.end_date)}` : ''}</span><span className="text-muted-foreground capitalize">{l.leave_type} · {l.hours} hrs{l.status === 'pending' ? ' · pending' : ''}</span></li>)}
            </ul>
          </CardContent>
        </Card>
        <LeaveRequestDialog open={!!dialog} initialType={dialog || 'vacation'} initial={editLeave} onClose={() => { setDialog(null); setEditLeave(null); }} api={api} onDone={load} balances={profile?.balances} myShift={shift} />
      </main>
    </div>
  );
}
