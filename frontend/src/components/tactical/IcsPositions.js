import { useState } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Check, Plus, X, Pencil } from 'lucide-react';
import { fmtClock, unitLabel } from './tacticalUtils';

export const ICS_POSITIONS = [
  ['operations', 'Operations'],
  ['safety', 'Safety Officer'],
  ['accountability', 'Accountability'],
  ['pio', 'PIO / Liaison'],
];

// Typed-name entry for a position ("Other…")
const NameEntry = ({ label, initial, onSave, onCancel }) => {
  const [name, setName] = useState(initial || '');
  const submit = (e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); };
  return (
    <form onSubmit={submit} className="flex items-center gap-1" data-testid="position-name-form">
      <Input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={`${label} — name or unit`} className="h-8 w-44 text-sm" data-testid="position-name-input" />
      <Button type="submit" size="icon" className="h-8 w-8" data-testid="position-name-save"><Check className="h-4 w-4" /></Button>
      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={onCancel} data-testid="position-name-cancel"><X className="h-4 w-4" /></Button>
    </form>
  );
};

export const PositionSlot = ({ posKey, label, value, units, disabled, act, basePath = '/positions' }) => {
  const [typing, setTyping] = useState(false);
  const filled = !!value;
  const set = (body) => act('post', `${basePath}/${posKey}`, body);
  if (typing) return <NameEntry label={label} initial={value?.unit_id ? '' : value?.name} onSave={async (name) => { await set({ name }); setTyping(false); }} onCancel={() => setTyping(false)} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button type="button" data-testid={`position-${posKey}`} data-filled={filled ? '1' : '0'}
          className={`flex items-center gap-2 rounded-md border px-2 py-1 text-left text-sm transition-colors disabled:opacity-70 ${filled ? 'border-sky-500/60 bg-sky-500/10' : 'border-dashed border-zinc-600 text-muted-foreground hover:border-zinc-400'}`}>
          <span className="font-heading text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
          {filled
            ? <><span className="font-heading uppercase tracking-wide text-foreground" data-testid={`position-${posKey}-name`}>{value.name}</span><span className="text-xs text-muted-foreground tabular-nums">· {fmtClock(value.since)}</span></>
            : <span className="inline-flex items-center gap-1 text-xs"><Plus className="h-3.5 w-3.5" /> Assign</span>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto" data-testid={`position-${posKey}-menu`}>
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {units.map(u => (
          <DropdownMenuItem key={u.id} onSelect={() => set({ unit_id: u.id })} data-testid={`position-${posKey}-unit-${u.id}`}>
            {value?.unit_id === u.id && <Check className="h-3.5 w-3.5 mr-2 text-sky-400" />}{unitLabel(u)}
            {u.crew?.[0]?.name && <span className="ml-2 text-xs text-muted-foreground">{u.crew[0].name}</span>}
          </DropdownMenuItem>
        ))}
        {!units.length && <DropdownMenuItem disabled>No units on the board yet</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setTyping(true)} data-testid={`position-${posKey}-other`}><Pencil className="h-3.5 w-3.5 mr-2" /> Other — type a name</DropdownMenuItem>
        {filled && <DropdownMenuItem onSelect={() => set({})} className="text-red-300" data-testid={`position-${posKey}-clear`}><X className="h-3.5 w-3.5 mr-2" /> Clear {label}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// ICS expansion slots beside the IC: pick a unit from the board or type a name; each change is stamped in the timeline.
export const IcsPositions = ({ incident, act, disabled }) => {
  const units = (incident.units || []).filter(u => u.status !== 'released');
  const positions = incident.ics_positions || {};
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-testid="ics-positions">
      {ICS_POSITIONS.map(([key, label]) => <PositionSlot key={key} posKey={key} label={label} value={positions[key]} units={units} disabled={disabled} act={act} />)}
    </div>
  );
};
