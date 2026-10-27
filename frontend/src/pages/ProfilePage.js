import { useEffect, useState } from 'react';
import { Navbar } from '../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { useAuth } from '../context/AuthContext';
import { toast } from 'sonner';
import { Palmtree, Truck, Award, CalendarClock, Clock } from 'lucide-react';
import { ProfileHeader } from '../components/profile/ProfileHeader';
import { BenefitTime } from '../components/profile/BenefitTime';
import { AssignmentCard, ServiceCard, UpcomingCard, OvertimeCard } from '../components/profile/ProfileCards';

const Section = ({ icon: Icon, title, children, testid }) => (
  <Card data-testid={testid}><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 font-heading text-base uppercase tracking-wide md:text-lg"><Icon className="h-5 w-5 text-primary" />{title}</CardTitle></CardHeader><CardContent>{children}</CardContent></Card>
);

export const ProfilePage = () => {
  const { api } = useAuth();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api.get('/profile/me', { params: { today: new Date().toLocaleDateString('en-CA') } }).then(r => setProfile(r.data)).catch(e => setError(e.response?.data?.detail || 'Could not load your profile'));
  useEffect(() => { load(); }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveContact = async (f) => {
    try { await api.patch('/profile/me/contact', f); toast.success('Contact info updated'); await load(); return true; } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); return false; }
  };
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container mx-auto max-w-6xl space-y-5 px-4 py-6" data-testid="profile-page">
        {error && <p className="text-sm text-red-400" data-testid="profile-error">{error}</p>}
        {!profile && !error && <p className="text-sm text-muted-foreground">Loading your profile…</p>}
        {profile && (
          <>
            <ProfileHeader profile={profile} onSaveContact={saveContact} />
            <Section icon={Palmtree} title="Benefit time" testid="profile-section-benefit"><BenefitTime balances={profile.balances} /></Section>
            <div className="grid gap-5 lg:grid-cols-2">
              <Section icon={Truck} title="Assignment" testid="profile-section-assignment"><AssignmentCard assignment={profile.assignment} /></Section>
              <Section icon={Award} title="Service" testid="profile-section-service"><ServiceCard service={profile.service} /></Section>
              <Section icon={CalendarClock} title="Upcoming" testid="profile-section-upcoming"><UpcomingCard upcoming={profile.upcoming} /></Section>
              <Section icon={Clock} title="Overtime" testid="profile-section-overtime"><OvertimeCard overtime={profile.overtime} /></Section>
            </div>
          </>
        )}
      </main>
    </div>
  );
};
