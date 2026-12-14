import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';
import { useAuth } from '../../context/AuthContext';

let cache = null;
export const usePersonnel = () => {
  const { api } = useAuth();
  const [list, setList] = useState(cache || []);
  useEffect(() => {
    if (cache) return;
    api.get('/personnel').then(r => { const d = Array.isArray(r.data) ? r.data : r.data.personnel || []; cache = d.filter(p => p.is_active !== false).sort((a, b) => a.name.localeCompare(b.name)); setList(cache); }).catch(() => {});
  }, [api]);
  return list;
};

// Search members by name, payroll #, rank, station or shift and tick them
export const PersonPicker = ({ value, onChange, testId = 'person-picker', height = 'max-h-56' }) => {
  const people = usePersonnel();
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? people.filter(p => [p.name, p.payroll_number, p.rank, p.shift && `${p.shift} shift`, p.station_id].some(x => (x || '').toString().toLowerCase().includes(s))) : people;
  }, [people, q]);
  const toggle = (id) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  const chosen = people.filter(p => value.includes(p.id));
  return (
    <div className="space-y-2" data-testid={testId}>
      {chosen.length > 0 && <div className="flex flex-wrap gap-1.5">{chosen.map(p => (
        <span key={p.id} className="flex items-center gap-1 rounded-full bg-red-600/15 px-2 py-0.5 text-xs text-red-300">{p.name}
          <button type="button" onClick={() => toggle(p.id)} aria-label={`Remove ${p.name}`} data-testid={`${testId}-remove-${p.id}`}><X className="h-3 w-3" /></button></span>))}</div>}
      <div className="relative"><Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, payroll #, rank, shift…" className="h-9 pl-8" data-testid={`${testId}-search`} /></div>
      <div className={`${height} overflow-y-auto rounded-md border divide-y`}>
        {shown.map(p => (
          <label key={p.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted/50">
            <Checkbox checked={value.includes(p.id)} onCheckedChange={() => toggle(p.id)} data-testid={`${testId}-option-${p.id}`} />
            <span className="flex-1 truncate">{p.name}</span>
            <span className="text-xs text-muted-foreground">{[p.rank, p.payroll_number && `#${p.payroll_number}`, p.shift && `${p.shift}`].filter(Boolean).join(' · ')}</span>
          </label>))}
        {!shown.length && <p className="px-3 py-4 text-center text-xs text-muted-foreground">No members match</p>}
      </div>
    </div>
  );
};
