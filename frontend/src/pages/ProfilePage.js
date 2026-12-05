import { useEffect, useState } from 'react';
import { Navbar } from '../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { useAuth } from '../context/AuthContext';
import { toast } from 'sonner';
import { Palmtree, Truck, Award, CalendarClock, Clock, FileDown, CalendarPlus, ArrowRightLeft, Scale } from 'lucide-react';
import { PaybackCard } from '../components/requests/Payback';
import { ProfileHeader } from '../components/profile/ProfileHeader';
import { BenefitTime } from '../components/profile/BenefitTime';
import { AssignmentCard, ServiceCard, UpcomingCard, OvertimeCard } from '../components/profile/ProfileCards';
import { LeaveRequestDialog, TradeRequestDialog } from '../components/profile/RequestDialogs';
import { MyRequests } from '../components/profile/MyRequests';
import { CalendarLinkCard } from '../components/profile/CalendarLinkCard';
import { useFeatures } from '../context/FeaturesContext';

const Section = ({ icon: Icon, title, children, testid, action }) => (
  <Card data-testid={testid}><CardHeader className="pb-3"><CardTitle className="flex flex-wrap items-center justify-between gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><span className="flex items-center gap-2"><Icon className="h-5 w-5 text-primary" />{title}</span>{action}</CardTitle></CardHeader><CardContent>{children}</CardContent></Card>
);

export const ProfilePage = () => {
  const { api } = useAuth();
  const { has } = useFeatures();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [editTrade, setEditTrade] = useState(null);
  const [editLeave, setEditLeave] = useState(null);
  const openEditLeave = (r) => { setEditLeave(r); setDialog('leave'); };
  const openEdit = (r) => { setEditTrade(r); setDialog('trade'); };
  const today = new Date().toLocaleDateString('en-CA');
  const load = () => api.get('/profile/me', { params: { today } }).then(r => setProfile(r.data)).catch(e => setError(e.response?.data?.detail || 'Could not load your profile'));
  useEffect(() => { load(); }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveContact = async (f) => {
    try { await api.patch('/profile/me/contact', f); toast.success('Contact info updated'); await load(); return true; } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); return false; }
  };
  const downloadPdf = async () => {
    try {
      const r = await api.get('/profile/me/summary.pdf', { params: { today }, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `profile_${(profile?.user.name || 'member').replace(/\s+/g, '_')}.pdf`, target: '_blank' });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { toast.error('Could not build the PDF'); }
  };
  const linked = !!profile?.has_personnel_record;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container mx-auto max-w-6xl space-y-5 px-4 py-6" data-testid="profile-page">
        {error && <p className="text-sm text-red-400" data-testid="profile-error">{error}</p>}
        {!profile && !error && <p className="text-sm text-muted-foreground">Loading your profile…</p>}
        {profile && (
          <>
            <ProfileHeader profile={profile} onSaveContact={saveContact} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={downloadPdf} data-testid="profile-download-pdf"><FileDown className="mr-2 h-4 w-4" /> Download PDF summary</Button>
              {linked && <Button onClick={() => { setEditLeave(null); setDialog('leave'); }} data-testid="profile-request-leave"><CalendarPlus className="mr-2 h-4 w-4" /> Request time off</Button>}
              {linked && has('shift_trades') && <Button variant="secondary" onClick={() => { setEditTrade(null); setDialog('trade'); }} data-testid="profile-request-trade"><ArrowRightLeft className="mr-2 h-4 w-4" /> Request shift trade</Button>}
            </div>
            <MyRequests profile={profile} api={api} reload={load} onEdit={openEdit} onEditLeave={openEditLeave} />
            <Section icon={Palmtree} title="Benefit time" testid="profile-section-benefit" action={linked && <Button size="sm" variant="outline" onClick={() => { setEditLeave(null); setDialog('leave'); }} data-testid="benefit-request-leave"><CalendarPlus className="mr-1 h-4 w-4" /> Request time off</Button>}><BenefitTime balances={profile.balances} /></Section>
            <div className="grid gap-5 lg:grid-cols-2">
              <Section icon={Truck} title="Assignment" testid="profile-section-assignment"><AssignmentCard assignment={profile.assignment} /></Section>
              <Section icon={Award} title="Service" testid="profile-section-service"><ServiceCard service={profile.service} /></Section>
              <Section icon={CalendarClock} title="Upcoming" testid="profile-section-upcoming" action={linked && has('shift_trades') && <Button size="sm" variant="outline" onClick={() => { setEditTrade(null); setDialog('trade'); }} data-testid="upcoming-request-trade"><ArrowRightLeft className="mr-1 h-4 w-4" /> Trade a shift</Button>}><UpcomingCard upcoming={profile.upcoming} onReopenTrade={openEdit} /></Section>
              <Section icon={Clock} title="Overtime" testid="profile-section-overtime"><OvertimeCard overtime={profile.overtime} /></Section>
              <Section icon={CalendarPlus} title="My calendar link" testid="profile-section-calendar"><CalendarLinkCard /></Section>
              {profile.payback && <Section icon={Scale} title="Trade payback" testid="profile-section-payback"><PaybackCard payback={profile.payback} /></Section>}
            </div>
            <LeaveRequestDialog open={dialog === 'leave'} initial={editLeave} onClose={() => { setDialog(null); setEditLeave(null); }} api={api} onDone={load} balances={profile.balances} myShift={profile.assignment?.shift} />
            <TradeRequestDialog open={dialog === 'trade'} onClose={() => { setDialog(null); setEditTrade(null); }} api={api} onDone={load} myShift={profile.assignment?.shift} initial={editTrade} />
          </>
        )}
      </main>
    </div>
  );
};
