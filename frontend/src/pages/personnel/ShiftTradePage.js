import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Scale, Pencil } from 'lucide-react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { useAuth } from '../../context/AuthContext';
import { TradeRequestDialog } from '../../components/profile/RequestDialogs';
import { MyRequests } from '../../components/profile/MyRequests';
import { PaybackCard } from '../../components/requests/Payback';
import { fmtDate } from '../../components/requests/RequestBits';

// Personnel › Shift Trade: every rank can request a trade here, answer incoming requests and see approved trades.
export default function ShiftTradePage() {
  const { api } = useAuth();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const [editTrade, setEditTrade] = useState(null);
  const openEdit = (r) => { setEditTrade(r); setOpen(true); };
  const today = new Date().toLocaleDateString('en-CA');
  const load = useCallback(() => api.get('/profile/me', { params: { today } }).then(r => setProfile(r.data)).catch(e => setError(e.response?.data?.detail || 'Could not load your trades')), [api, today]);
  useEffect(() => { load(); }, [load]);
  const linked = !!profile?.has_personnel_record;
  const trades = profile?.upcoming?.trades || [];
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6" data-testid="shift-trade-page">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-heading text-3xl uppercase tracking-wider font-bold">Shift Trade</h1>
            <p className="text-muted-foreground mt-1">Ask a coworker on another shift to trade. They accept first, then your station officer — or your Battalion Chief if you are a Lieutenant or Captain — is notified to approve it, right from the email or in Leave Management.</p>
          </div>
          {linked && <Button onClick={() => { setEditTrade(null); setOpen(true); }} data-testid="shift-trade-request-btn"><ArrowRightLeft className="mr-2 h-4 w-4" /> Request shift trade</Button>}
        </div>
        {error && <p className="text-sm text-red-400" data-testid="shift-trade-error">{error}</p>}
        {profile && !linked && <p className="text-sm text-amber-400" data-testid="shift-trade-unlinked">Your login is not linked to a personnel record, so trades can't be requested from this account.</p>}
        {profile && <MyRequests profile={profile} api={api} reload={load} onEdit={openEdit} />}
        <Card data-testid="shift-trade-upcoming">
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><ArrowRightLeft className="h-5 w-5 text-sky-400" /> Approved trades</CardTitle></CardHeader>
          <CardContent>
            {!trades.length && <p className="text-sm text-muted-foreground" data-testid="shift-trade-none">No upcoming approved trades.</p>}
            <ul className="divide-y divide-border/60 text-sm">
              {trades.map(t => <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`shift-trade-item-${t.id}`}><span>{t.date ? fmtDate(t.date) : <span className="text-violet-300">Payback day TBD</span>}</span><span className="flex items-center gap-3 text-muted-foreground">{t.i_work ? `You work for ${t.other}` : `${t.other} works for you`}{t.approved_by ? ` · approved by ${t.approved_by}` : ''}{t.edit && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => openEdit(t.edit)} data-testid={`reopen-trade-${t.edit.id}`}><Pencil className="mr-1 h-3 w-3" /> Reopen</Button>}</span></li>)}
            </ul>
          </CardContent>
        </Card>
        {profile?.payback && <Card data-testid="shift-trade-payback"><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><Scale className="h-5 w-5 text-primary" /> Trade payback</CardTitle></CardHeader><CardContent><PaybackCard payback={profile.payback} /></CardContent></Card>}
        <TradeRequestDialog open={open} onClose={() => { setOpen(false); setEditTrade(null); }} api={api} onDone={load} myShift={profile?.assignment?.shift} initial={editTrade} />
      </main>
    </div>
  );
}
