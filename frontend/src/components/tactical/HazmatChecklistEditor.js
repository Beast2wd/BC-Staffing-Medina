import { useState } from 'react';
import { Textarea } from '../ui/textarea';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { RotateCcw } from 'lucide-react';
import { HAZMAT_POSITIONS } from './HazmatChecklist';

// Department wording for the Hazmat Group position checklists — one item per line; blank = built-in wording.
export const HazmatChecklistEditor = ({ value, defaults, onChange, disabled }) => {
  const [key, setKey] = useState('hmgs');
  const label = HAZMAT_POSITIONS.find(([k]) => k === key)?.[1];
  const custom = value?.[key];
  const text = (custom && custom.length ? custom : defaults?.[key] || []).join('\n');
  return (
    <div className="space-y-2" data-testid="hz-checklist-editor">
      <Label className="text-sm">Hazmat Group position checklists</Label>
      <p className="text-xs text-muted-foreground">Plain-language items in the order your team works them. One item per line; leave a position blank to use the built-in wording.</p>
      <div className="flex flex-wrap gap-1">
        {HAZMAT_POSITIONS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setKey(k)} className={`rounded-full border px-2.5 py-1 text-[11px] font-heading uppercase tracking-wide ${k === key ? 'border-yellow-400 bg-yellow-500/15 text-yellow-200' : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`} data-testid={`hz-editor-tab-${k}`}>
            {l}{value?.[k]?.length ? ' •' : ''}
          </button>
        ))}
      </div>
      <Textarea rows={9} value={text} disabled={disabled} onChange={(e) => onChange({ ...(value || {}), [key]: e.target.value.split('\n') })} className="text-sm" placeholder={`${label} — one item per line`} data-testid="hz-editor-text" />
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground">{custom?.length ? 'Department wording' : 'Built-in wording'} · {label}</span>
        {custom?.length > 0 && !disabled && <Button size="sm" variant="ghost" onClick={() => onChange({ ...(value || {}), [key]: [] })} className="h-7 text-xs" data-testid="hz-editor-reset"><RotateCcw className="h-3.5 w-3.5 mr-1" /> Use built-in</Button>}
      </div>
    </div>
  );
};
