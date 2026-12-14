import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Navbar } from '../components/layout/Navbar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { GraduationCap, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LogTrainingDialog } from '../components/training/LogTrainingDialog';
import { IsoProgress } from '../components/training/IsoProgress';
import { RecordsList } from '../components/training/RecordsList';
import { CertsPanel } from '../components/training/CertsPanel';
import { DepartmentTable } from '../components/training/DepartmentTable';
import { TrainingSettings } from '../components/training/TrainingSettings';
import { TrainingDashboard } from '../components/training/dashboard/TrainingDashboard';
import { toast } from 'sonner';

const thisYear = new Date().getFullYear();
const YEARS = [thisYear, thisYear - 1, thisYear - 2, thisYear - 3];

const useMemberData = (api, personnelId, year, tick) => {
  const [d, setD] = useState({ records: [], certs: [], summary: null });
  useEffect(() => {
    if (!personnelId) return;
    Promise.all([api.get('/training/records', { params: { personnel_id: personnelId, year } }), api.get('/training/certifications', { params: { personnel_id: personnelId } }), api.get('/training/iso-summary', { params: { year } })])
      .then(([r, c, s]) => setD({ records: r.data, certs: c.data, summary: s.data.members.find(m => m.personnel_id === personnelId) })).catch(() => {});
  }, [api, personnelId, year, tick]);
  return d;
};

const MemberView = ({ cfg, data, onDelete, onChanged, showCerts = true, personnelId }) => (
  <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
    <div className="rounded-xl border bg-card p-5"><h3 className="mb-4 font-heading text-lg uppercase tracking-wider">ISO progress</h3><IsoProgress member={data.summary} categories={cfg.categories} /></div>
    <div className="space-y-6">
      <div><h3 className="mb-3 font-heading text-lg uppercase tracking-wider">Training log</h3>
        <RecordsList records={data.records} categories={cfg.categories} canDelete={r => cfg.can_manage || r.logged_by_id === cfg.user_id} onDelete={onDelete} /></div>
      {showCerts && <div><h3 className="mb-3 font-heading text-lg uppercase tracking-wider">Certifications</h3><CertsPanel certs={data.certs} cfg={cfg} onChanged={onChanged} forPersonnelId={personnelId} /></div>}
    </div>
  </div>
);

// Training module: fire (ISO) and EMS hours, classes and certifications
export default function TrainingPage() {
  const { api, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'dashboard';
  const [cfg, setCfg] = useState(null);
  const [blocked, setBlocked] = useState('');
  const [year, setYear] = useState(thisYear);
  const [tick, setTick] = useState(0);
  const [logOpen, setLogOpen] = useState(false);
  const [dept, setDept] = useState([]);
  const [allCerts, setAllCerts] = useState([]);
  const [picked, setPicked] = useState(null);
  const refresh = () => setTick(t => t + 1);

  const loadCfg = useCallback(() => api.get('/training/config').then(r => setCfg({ ...r.data, cert_reminders: r.data.settings.cert_reminders, user_id: user?.id }))
    .catch(e => setBlocked(e?.response?.data?.detail || 'Training could not be loaded')), [api, user]);
  useEffect(() => { loadCfg(); }, [loadCfg]);
  useEffect(() => {
    if (!cfg?.can_manage) return;
    api.get('/training/iso-summary', { params: { year } }).then(r => setDept(r.data.members)).catch(() => {});
    api.get('/training/certifications').then(r => setAllCerts(r.data)).catch(() => {});
  }, [api, cfg, year, tick]);
  const mine = useMemberData(api, cfg?.me?.id, year, tick);
  const other = useMemberData(api, picked?.personnel_id, year, tick);

  const del = async (r) => {
    if (!window.confirm(`Remove "${r.topic}" (${r.hours} h)${r.personnel_name ? ` for ${r.personnel_name}` : ''}?`)) return;
    try { await api.delete(`/training/records/${r.id}`); toast.success('Entry removed'); refresh(); } catch (e) { toast.error(e?.response?.data?.detail || 'Could not remove'); }
  };
  if (!cfg) return <div className="min-h-screen bg-background"><Navbar />{blocked && <p className="mx-auto max-w-md py-16 text-center text-sm text-muted-foreground" data-testid="module-off-note">{blocked}<br /><Link to="/hub" className="mt-3 inline-block text-red-400 hover:underline" data-testid="module-off-back">Back to modules</Link></p>}</div>;

  return (
    <div className="min-h-screen bg-background" data-testid="training-page">
      <Navbar />
      <main className="container mx-auto px-4 py-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-600/15 text-red-400"><GraduationCap className="h-6 w-6" /></span>
            <div><h1 className="font-heading text-3xl font-bold uppercase tracking-wider sm:text-4xl">Training</h1><p className="text-sm text-muted-foreground">Fire (ISO) and EMS hours, classes and certifications</p></div></div>
          <div className="flex items-center gap-2">
            <Select value={String(year)} onValueChange={v => setYear(+v)}><SelectTrigger className="w-28" data-testid="training-year"><SelectValue /></SelectTrigger>
              <SelectContent>{YEARS.map(y => <SelectItem key={y} value={String(y)} data-testid={`training-year-${y}`}>{y}</SelectItem>)}</SelectContent></Select>
            {cfg.can_self_log && (cfg.me || cfg.can_manage) && <Button onClick={() => setLogOpen(true)} data-testid="log-training-btn"><Plus className="mr-1.5 h-4 w-4" />Log training</Button>}
          </div>
        </div>
        {!cfg.can_self_log && <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200" data-testid="training-officers-only-note">Your department has officers and training staff log training. Ask your officer to add a class you attended.</p>}
        <Tabs value={tab} onValueChange={v => setParams({ tab: v })}>
          <TabsList className="mb-6 flex-wrap h-auto">
            <TabsTrigger value="dashboard" data-testid="training-tab-dashboard">Dashboard</TabsTrigger>
            <TabsTrigger value="mine" data-testid="training-tab-mine">My training</TabsTrigger>
            <TabsTrigger value="certs" data-testid="training-tab-certs">Certifications</TabsTrigger>
            {cfg.can_manage && <TabsTrigger value="dept" data-testid="training-tab-dept">Department</TabsTrigger>}
            {cfg.is_admin && <TabsTrigger value="settings" data-testid="training-tab-settings">Settings</TabsTrigger>}
          </TabsList>
          <TabsContent value="dashboard"><TrainingDashboard year={year} tick={tick} /></TabsContent>
          <TabsContent value="mine">{cfg.me ? <MemberView cfg={cfg} data={mine} onDelete={del} onChanged={refresh} showCerts={false} /> : <p className="text-sm text-muted-foreground" data-testid="training-no-personnel">Your login isn't linked to a personnel record, so there's no personal training log. Use the Department tab.</p>}</TabsContent>
          <TabsContent value="certs"><CertsPanel certs={cfg.can_manage ? allCerts : mine.certs} cfg={cfg} showName={cfg.can_manage} onChanged={refresh} /></TabsContent>
          {cfg.can_manage && <TabsContent value="dept"><DepartmentTable members={dept} categories={cfg.categories} onPick={setPicked} /></TabsContent>}
          {cfg.is_admin && <TabsContent value="settings"><TrainingSettings settings={cfg.settings} onSaved={loadCfg} /></TabsContent>}
        </Tabs>
      </main>
      <LogTrainingDialog open={logOpen} onClose={() => setLogOpen(false)} cfg={cfg} onSaved={refresh} />
      <Dialog open={!!picked} onOpenChange={o => !o && setPicked(null)}>
        <DialogContent className="max-w-5xl max-h-[85dvh] overflow-y-auto" data-testid="member-training-dialog">
          <DialogHeader><DialogTitle>{picked?.name} · {year}</DialogTitle></DialogHeader>
          {picked && <MemberView cfg={cfg} data={other} onDelete={del} onChanged={refresh} personnelId={picked.personnel_id} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
