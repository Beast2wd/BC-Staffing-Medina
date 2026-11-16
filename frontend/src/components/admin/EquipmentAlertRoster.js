import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { BellRing, Loader2, Mail, MessageSquare, Smartphone, UserPlus, X } from 'lucide-react';

const ROLES = [['battalion_chief', 'Battalion Chiefs'], ['admin', 'Admins / Chief officers'], ['captain', 'All Captains'], ['lieutenant', 'All Lieutenants']];
const ROLE_LABEL = { admin: 'Admin', battalion_chief: 'BC', captain: 'Capt', lieutenant: 'Lt', firefighter: 'FF', volunteer: 'Vol' };

// Admin: who is pre-programmed to receive equipment alerts (failed apparatus checks) and over which channels
export const EquipmentAlertRoster = () => {
  const { api } = useAuth();
  const [data, setData] = useState(null);
  const [outbox, setOutbox] = useState(null);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const load = () => { api.get('/truck-checks/alert-roster').then(r => setData(r.data)).catch(() => {}); api.get('/truck-checks/alert-outbox').then(r => setOutbox(r.data)).catch(() => {}); };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const r = data.roster;
  const save = async (patch) => {
    setSaving(true);
    try { const res = await api.put('/truck-checks/alert-roster', patch); setData({ ...data, roster: res.data.roster, preview: res.data.preview, preview_count: res.data.preview_count }); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } finally { setSaving(false); }
  };
  const named = r.user_ids.map(id => data.people.find(p => p.id === id)).filter(Boolean);
  const matches = q.trim() ? data.people.filter(p => !r.user_ids.includes(p.id) && p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];
  return (
    <div className="rounded-lg border p-3" data-testid="alert-roster">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-medium"><BellRing className="h-4 w-4 text-red-500" /> Equipment alert recipients</span>
        <span className="text-xs text-muted-foreground">Pre-programmed list that is alerted the moment a crew fails an item (photos included).</span>
        {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        <span className="ml-auto rounded-full border px-2.5 py-0.5 text-xs" data-testid="alert-roster-preview">{data.preview_count} {data.preview_count === 1 ? 'person' : 'people'} department-wide{r.station_officers ? ' + that station\u2019s officers' : ''}</span>
      </div>
      <fieldset disabled={saving} className="mt-3 grid gap-3 md:grid-cols-3 disabled:opacity-70">
        <div>
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">By role</div>
          <div className="space-y-1.5">
            {ROLES.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={r.roles.includes(k)} onChange={(e) => save({ roles: e.target.checked ? [...r.roles, k] : r.roles.filter(x => x !== k) })} data-testid={`roster-role-${k}`} /> {l}</label>)}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!r.station_officers} onChange={(e) => save({ station_officers: e.target.checked })} data-testid="roster-station-officers" /> Captain / Lt assigned to that station</label>
          </div>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Named people (e.g. equipment officer)</div>
          <div className="relative">
            <Input placeholder="Type a name to add…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9" data-testid="roster-search" />
            {matches.length > 0 && <ul className="absolute z-20 mt-1 w-full rounded-md border bg-popover shadow-md">{matches.map(p => <li key={p.id}><button type="button" onClick={() => { save({ user_ids: [...r.user_ids, p.id] }); setQ(''); }} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted" data-testid={`roster-add-${p.id}`}><UserPlus className="h-3.5 w-3.5" /> {p.name} <span className="text-xs text-muted-foreground">{ROLE_LABEL[p.role] || p.role}</span></button></li>)}</ul>}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">{named.map(p => <span key={p.id} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" data-testid={`roster-named-${p.id}`}>{p.name}<button type="button" onClick={() => save({ user_ids: r.user_ids.filter(x => x !== p.id) })} aria-label="Remove" data-testid={`roster-remove-${p.id}`}><X className="h-3 w-3" /></button></span>)}{named.length === 0 && <span className="text-xs text-muted-foreground">None yet</span>}</div>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Channels</div>
          <div className="space-y-2">
            {[['inapp', Smartphone, 'In-app notification', 'bell + live popup, works now'], ['email', Mail, 'Email', outbox?.queued?.email ? `${outbox.queued.email} waiting for the email provider` : 'queued until the email provider is connected'], ['sms', MessageSquare, 'Text message (SMS)', outbox?.queued?.sms ? `${outbox.queued.sms} waiting for the SMS provider` : 'queued until the SMS provider is connected']].map(([k, Icon, l, d]) => (
              <div key={k} className="flex items-center gap-2">
                <Switch checked={!!r.channels[k]} onCheckedChange={(v) => save({ channels: { ...r.channels, [k]: v } })} data-testid={`roster-channel-${k}`} />
                <Icon className="h-4 w-4 text-muted-foreground" /><div className="text-sm leading-tight">{l}<div className="text-[11px] text-muted-foreground">{d}</div></div>
              </div>
            ))}
          </div>
        </div>
      </fieldset>
      {data.preview?.length > 0 && <p className="mt-2 text-[11px] text-muted-foreground" data-testid="alert-roster-names">Currently alerted department-wide: {data.preview.join(', ')}</p>}
      <div className="mt-2 flex justify-end"><Button variant="ghost" size="sm" onClick={load}>Refresh</Button></div>
    </div>
  );
};
