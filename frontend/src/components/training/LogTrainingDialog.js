import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Switch } from '../ui/switch';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { PersonPicker } from '../common/PersonPicker';
import { InstructorInput } from './InstructorInput';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';

const today = () => new Date().toLocaleDateString('en-CA');
const F = ({ label, children, className = '' }) => <div className={`space-y-1 ${className}`}><Label className="text-xs">{label}</Label>{children}</div>;

// Log a class: members log their own; officers/training staff log for crews (company training also goes on the officer's record)
export const LogTrainingDialog = ({ open, onClose, cfg, onSaved }) => {
  const { api } = useAuth();
  const [f, setF] = useState({ date: today(), hours: '', category: 'company', topic: '', instructor: '', location: '', notes: '' });
  const [attendees, setAttendees] = useState([]);
  const [includeMe, setIncludeMe] = useState(true);
  const [tcfp, setTcfp] = useState({ tcfp_ce: true, tcfp_structural: false, tcfp_injury_review: false });
  const tcfpOn = cfg.settings?.tcfp_enabled;
  const [busy, setBusy] = useState(false);
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); if (k === 'category') setTcfp(t => ({ ...t, tcfp_ce: cfg.categories[v]?.discipline === 'fire' })); };
  const forOthers = cfg.can_manage;
  const isCompany = f.category === 'company';

  const save = async () => {
    setBusy(true);
    try {
      const ids = forOthers ? attendees : [];
      const r = await api.post('/training/records', { ...f, ...(tcfpOn ? tcfp : { tcfp_ce: cfg.categories[f.category]?.discipline === 'fire' }), hours: Number(f.hours), personnel_ids: ids, include_me: forOthers ? (isCompany ? includeMe : ids.length === 0) : true });
      toast.success(`Training logged for ${r.data.created} member${r.data.created === 1 ? '' : 's'}`);
      setF(x => ({ ...x, topic: '', notes: '' })); setAttendees([]); onSaved(); onClose();
    } catch (e) { toast.error(e?.response?.data?.detail?.[0]?.msg || e?.response?.data?.detail || 'Could not log training'); }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[85dvh] overflow-y-auto" data-testid="log-training-dialog">
        <DialogHeader><DialogTitle className="text-2xl" data-testid="log-training-title">Log training</DialogTitle><DialogDescription className="sr-only">Log a training class</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <F label="Category" className="sm:col-span-2">
            <Select value={f.category} onValueChange={v => set('category', v)}>
              <SelectTrigger data-testid="training-category"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(cfg.categories).map(([k, c]) => <SelectItem key={k} value={k} data-testid={`training-category-${k}`}>{c.label}{c.iso_hours ? ` — ISO ${c.iso_hours} h/yr` : ''}</SelectItem>)}</SelectContent>
            </Select></F>
          <F label="Date"><Input type="date" value={f.date} onChange={e => set('date', e.target.value)} data-testid="training-date" /></F>
          <F label="Hours"><Input type="number" step="0.25" min="0.25" max="24" value={f.hours} onChange={e => set('hours', e.target.value)} data-testid="training-hours" /></F>
          <F label="Class / topic" className="sm:col-span-2"><Input value={f.topic} onChange={e => set('topic', e.target.value)} placeholder="e.g. Hose advancement, SCBA drills, Cardiac CE" data-testid="training-topic" /></F>
          <F label="Instructors" className="sm:col-span-2"><InstructorInput value={f.instructor} onChange={v => set('instructor', v)} /></F>
          <F label="Location"><Input value={f.location} onChange={e => set('location', e.target.value)} data-testid="training-location" /></F>
          <F label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} data-testid="training-notes" /></F>
          {tcfpOn && (
            <div className="sm:col-span-2 space-y-2 rounded-md border p-3" data-testid="training-tcfp">
              <label className="flex items-center gap-3 text-sm cursor-pointer"><Switch checked={tcfp.tcfp_ce} onCheckedChange={v => setTcfp(t => ({ ...t, tcfp_ce: v }))} data-testid="training-tcfp-ce" />Counts toward TCFP continuing education</label>
              {tcfp.tcfp_ce && <div className="flex flex-wrap gap-x-5 gap-y-2 pl-1">
                <label className="flex items-center gap-2 text-sm cursor-pointer"><Checkbox checked={tcfp.tcfp_structural} onCheckedChange={v => setTcfp(t => ({ ...t, tcfp_structural: !!v }))} data-testid="training-tcfp-structural" />Structural fire protection subject</label>
                <label className="flex items-center gap-2 text-sm cursor-pointer"><Checkbox checked={tcfp.tcfp_injury_review} onCheckedChange={v => setTcfp(t => ({ ...t, tcfp_injury_review: !!v }))} data-testid="training-tcfp-injury" />TCFP injury report review</label></div>}
            </div>)}
          {forOthers && <F label={isCompany ? 'Company members who attended' : 'Members (leave empty to log only for yourself)'} className="sm:col-span-2"><PersonPicker value={attendees} onChange={setAttendees} testId="training-attendees" /></F>}
          {forOthers && isCompany && cfg.me && (
            <label className="sm:col-span-2 flex items-start gap-3 rounded-md border border-red-500/30 bg-red-500/5 p-3 cursor-pointer">
              <Switch checked={includeMe} onCheckedChange={setIncludeMe} data-testid="training-include-me" />
              <span><span className="block text-sm font-medium">Also enter on my training log</span><span className="block text-xs text-muted-foreground">The same company training is added to your own record.</span></span>
            </label>)}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} data-testid="training-cancel">Cancel</Button>
          <Button onClick={save} disabled={busy || !f.topic.trim() || !(Number(f.hours) > 0) || (forOthers && !attendees.length && (!cfg.me || (isCompany && !includeMe)))} data-testid="training-save">{busy ? 'Saving…' : 'Save training'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
