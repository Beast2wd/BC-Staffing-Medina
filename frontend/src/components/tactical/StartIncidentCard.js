import { useState } from 'react';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Flame, Play } from 'lucide-react';
import { AddressInput } from './AddressInput';
import { useFeatures } from '../../context/FeaturesContext';

const TEMPLATE_FEATURE = { standard: 'tactical_structure', brush: 'tactical_wildland', hazmat: 'tactical_hazmat', mvc: 'tactical_vehicle_rescue' };

const TYPES = ['Structure Fire', 'Commercial Fire', 'Vehicle Fire', 'Brush / Grass Fire', 'MVC / Extrication', 'Hazmat', 'Technical Rescue', 'Medical', 'Alarm Investigation', 'Other'];

// "Tones drop" card: everything optional except the template — the IC can fill details in later.
export const StartIncidentCard = ({ templates, defaultTemplate, onStart, starting }) => {
  const { has } = useFeatures();
  const [form, setForm] = useState({ address: '', latitude: null, longitude: null, incident_type: 'Structure Fire', alarm_level: 1, template: defaultTemplate || 'standard', start_timer: true });
  const set = (k, v) => setForm(f => {
    if (k === 'template') { // picking a type-specific layout makes the incident that type (an MVC layout is never a "Structure Fire")
      const want = { mvc: ['MVC / Extrication', /mvc|mva|extrication|rollover|pin-in|pin in|collision|crash|accident/i], hazmat: ['Hazmat', /hazmat|hazardous|chemical|spill|leak|release/i], brush: ['Brush / Grass Fire', /brush|grass|wildland/i] }[v];
      return { ...f, template: v, incident_type: want && !want[1].test(f.incident_type) ? want[0] : f.incident_type };
    }
    if (k !== 'incident_type') return { ...f, [k]: v };
    const brush = /brush|grass|wildland/i.test(v), hazmat = /hazmat|hazardous|chemical|spill|leak|release/i.test(v), mvc = /mvc|mva|extrication|rollover|pin-in|pin in|collision|crash|accident/i.test(v);
    // Brush/grass, hazmat and MVC boards get their own layouts automatically (still changeable below)
    const auto = brush ? 'brush' : hazmat ? 'hazmat' : mvc ? 'mvc' : null;
    return { ...f, incident_type: v, template: auto || (['brush', 'hazmat', 'mvc'].includes(f.template) ? (defaultTemplate || 'standard') : f.template) };
  });
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-red-500/40 bg-gradient-to-br from-red-950/40 via-card to-card p-4 sm:p-6 space-y-5" data-testid="start-incident-card">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 shrink-0 rounded-full bg-red-600 flex items-center justify-center shadow-lg shadow-red-900/40"><Flame className="h-6 w-6 text-white" /></div>
        <div className="min-w-0">
          <h2 className="font-heading text-2xl uppercase tracking-wide">Start Incident</h2>
          <p className="text-sm text-muted-foreground">Today's rigs and crews load automatically. Details can be added later.</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Address / Location</Label>
          <AddressInput value={form} onChange={(patch) => setForm(f => ({ ...f, ...patch }))} />
        </div>
        <div className="space-y-1.5">
          <Label>Incident type</Label>
          <select value={form.incident_type} onChange={e => set('incident_type', e.target.value)} className="h-12 w-full rounded-md border border-input bg-background px-3 text-base" data-testid="incident-type-select">
            {TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>Alarm level</Label>
          <div className="flex gap-2" data-testid="incident-alarm-picker">
            {[1, 2, 3, 4, 5].map(n => (
              <button key={n} type="button" onClick={() => set('alarm_level', n)} data-testid={`alarm-level-${n}`}
                className={`h-12 flex-1 rounded-md border font-heading text-xl transition-colors ${form.alarm_level === n ? 'bg-red-600 border-red-500 text-white' : 'border-input hover:bg-muted'}`}>{n}</button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Board layout</Label>
          <div className="grid gap-2 sm:grid-cols-3" data-testid="incident-template-picker">
            {Object.entries(templates || {}).filter(([key]) => has(TEMPLATE_FEATURE[key])).map(([key, groups]) => (
              <button key={key} type="button" onClick={() => set('template', key)} data-testid={`template-${key}`}
                className={`rounded-md border p-3 text-left transition-colors ${form.template === key ? 'border-red-500 bg-red-500/10' : 'border-input hover:bg-muted'}`}>
                <p className="font-heading uppercase tracking-wide">{{ minimal: 'Minimal', standard: 'Standard structure fire', brush: 'Brush / grass fire', hazmat: 'Hazmat', mvc: 'MVC / Extrication' }[key] || key}</p>
                <p className="text-xs text-muted-foreground">{groups.join(' · ')}</p>
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center justify-between rounded-md border border-input px-3 py-2.5 sm:col-span-2 cursor-pointer">
          <span className="text-sm">Start the incident timer now <span className="text-muted-foreground">(otherwise press Start on the board)</span></span>
          <Switch checked={form.start_timer} onCheckedChange={v => set('start_timer', v)} data-testid="incident-start-timer-switch" />
        </label>
      </div>
      <Button onClick={() => onStart(form)} disabled={starting} className="w-full h-14 text-lg bg-red-600 hover:bg-red-500 font-heading uppercase tracking-wider" data-testid="start-incident-btn">
        <Play className="h-5 w-5 mr-2" /> {starting ? 'Opening board…' : 'Open Command Board'}
      </Button>
    </div>
  );
};
