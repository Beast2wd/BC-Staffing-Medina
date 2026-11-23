import { useEffect, useRef, useState } from 'react';
import { Input } from '../../components/ui/input';
import { toast } from 'sonner';
import { Check, X, Minus, ChevronDown, ChevronUp, ListChecks, Camera, ImagePlus, FolderOpen, Loader2, Trash2, Wind } from 'lucide-react';
import { AuthImage } from '../../components/AuthImage';

export const CADENCES = [{ k: 'shift', l: 'Shift check' }, { k: 'weekly', l: 'Weekly' }, { k: 'monthly', l: 'Monthly' }, { k: 'asneeded', l: 'As-needed (everything)' }];
export const KINDS = [{ k: 'check', l: 'Pass / Fail' }, { k: 'number', l: 'Reading (number)' }, { k: 'quantity', l: 'Quantity with minimum' }, { k: 'expiration', l: 'Expiration date' }, { k: 'scba', l: 'SCBA pack + cylinder (PSI)' }];

export const daysUntil = (iso, from) => iso ? Math.round((new Date(iso + 'T00:00:00') - new Date((from || new Date().toISOString().slice(0, 10)) + 'T00:00:00')) / 86400000) : null;

// Inspection steps that apply to an item: explicit template, or the department default pack/cylinder templates for SCBA
export const stepsFor = (item, rig) => {
  if (!rig?.inspections) return [];
  const byId = Object.fromEntries(rig.inspections.map(t => [t.id, t]));
  const nm = item.name.toLowerCase();
  const spare = item.kind === 'scba' && nm.includes('cylinder') && !nm.includes('pack');
  const ids = [item.inspection_template_id || (item.kind === 'scba' && !spare ? rig.inspection_defaults?.pack : null)];
  if (item.kind === 'scba') ids.push(item.cylinder_template_id || rig.inspection_defaults?.cylinder);
  return ids.filter(id => id && id !== 'none' && byId[id]).flatMap(id => byId[id].steps.map(s => ({ ...s, section: byId[id].name })));
};

// derive the item's pass/fail from its step answers
export const deriveFromSteps = (steps, stepRes) => {
  const answered = steps.filter(s => stepRes[s.id]?.status);
  if (answered.some(s => stepRes[s.id].status === 'fail')) return 'fail';
  if (answered.length === steps.length && steps.length > 0) return 'pass';
  return undefined;
};

export const Tri = ({ value, onChange, id, small }) => (
  <div className="flex overflow-hidden rounded-lg border" data-testid={`tri-${id}`}>
    {[['pass', Check, 'bg-emerald-600 text-white', 'Pass'], ['fail', X, 'bg-red-600 text-white', 'Fail'], ['na', Minus, 'bg-muted-foreground text-background', 'N/A']].map(([v, Icon, on, label]) => (
      <button key={v} type="button" onClick={() => onChange(value === v ? undefined : v)} className={`flex items-center justify-center transition-colors ${small ? 'h-9 w-10' : 'h-10 w-12'} ${value === v ? on : 'bg-background text-muted-foreground hover:bg-muted'}`} aria-label={label} data-testid={`tri-${id}-${v}`}><Icon className={small ? 'h-4 w-4' : 'h-5 w-5'} /></button>
    ))}
  </div>
);

const PsiBands = ({ bands, value, onPick, id }) => (
  <div className="flex overflow-hidden rounded-lg border" data-testid={`psi-${id}`}>
    {bands.map(b => <button key={b} type="button" onClick={() => onPick(value === b ? undefined : b)} className={`h-10 px-3 text-xs font-semibold ${value === b ? (b === '<4000' ? 'bg-red-600 text-white' : b === '4200-4000' ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white') : 'bg-background text-muted-foreground hover:bg-muted'}`} data-testid={`psi-${id}-${b.replace('<', 'lt')}`}>{b} psi</button>)}
  </div>
);

// Step-by-step inspection (pack / cylinder / any equipment) nested under an item
const StepsPanel = ({ item, steps, res, onChange, psiBands, rig }) => {
  const stepRes = res?.steps || {};
  const latest = useRef(res); latest.current = res;
  const setStep = (sid, patch) => {
    const cur = latest.current || {};
    const next = { ...(cur.steps || {}), [sid]: { ...((cur.steps || {})[sid] || {}), ...patch } };
    latest.current = { ...cur, steps: next, status: deriveFromSteps(steps, next) };
    onChange(latest.current);
  };
  const cyl = item.cylinder_id ? rig?.cylinders?.find(c => c.id === item.cylinder_id) : null;
  const hydroDays = cyl?.hydro_due ? daysUntil(cyl.hydro_due, rig?.date) : null;
  let section = null;
  return (
    <div className="w-full divide-y rounded-lg border bg-background/60" data-testid={`steps-${item.id}`}>
      {steps.map(s => {
        const head = s.section !== section ? (section = s.section) : null;
        const r = stepRes[s.id] || {};
        const failed = r.status === 'fail';
        const hydroStep = s.kind === 'date' && cyl && /hydro/i.test(s.text);
        return (
          <div key={s.id}>
            {head && <div className="bg-muted/50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{head}</div>}
            <div className={`flex flex-wrap items-center gap-2 px-3 py-2 ${failed ? 'bg-red-500/5' : ''}`} data-testid={`step-${s.id}`}>
              <div className="min-w-[10rem] flex-1">
                <div className="text-sm">{s.text}</div>
                {s.detail && <div className="text-xs text-muted-foreground">{s.detail}</div>}
                {hydroStep && <div className={`text-xs font-semibold ${hydroDays == null ? 'text-muted-foreground' : hydroDays <= 90 ? 'text-red-600 dark:text-red-400' : 'text-sky-700 dark:text-sky-300'}`} data-testid={`step-hydro-${s.id}`}>
                  {cyl.hydro_due ? <>Next hydro due {cyl.hydro_due} · {hydroDays < 0 ? `overdue ${-hydroDays}d` : `${hydroDays}d`} <button type="button" className="ml-1 underline" onClick={() => setStep(s.id, { date: cyl.hydro_due, status: hydroDays < 0 ? 'fail' : 'pass' })} data-testid={`step-hydro-use-${s.id}`}>use</button></> : 'No hydro date in the SCBA inventory'}
                </div>}
              </div>
              {s.kind === 'psi' && <PsiBands bands={psiBands} value={r.psi_band} id={s.id} onPick={(b) => setStep(s.id, { psi_band: b, status: b === undefined ? undefined : (b === '<4000' ? 'fail' : 'pass') })} />}
              {s.kind === 'date' && <Input type="date" value={r.date || ''} onChange={(e) => setStep(s.id, { date: e.target.value, status: e.target.value ? (daysUntil(e.target.value) < 0 ? 'fail' : 'pass') : undefined })} className="h-9 w-40" data-testid={`step-date-${s.id}`} />}
              {s.kind === 'number' && <Input type="number" inputMode="decimal" value={r.value ?? ''} onChange={(e) => setStep(s.id, { value: e.target.value === '' ? undefined : Number(e.target.value), status: e.target.value === '' ? undefined : (r.status || 'pass') })} className="h-9 w-24" data-testid={`step-num-${s.id}`} />}
              <Tri small value={r.status} onChange={(v) => setStep(s.id, { status: v })} id={`step-${s.id}`} />
              {(failed || s.requires_note) && !(s.kind === 'psi' && r.psi_band) && !(s.kind === 'date' && r.date && failed) && <Input placeholder={failed ? "What's wrong? (required)" : 'Note'} value={r.note ?? ''} onChange={(e) => setStep(s.id, { note: e.target.value })} className={`h-9 w-full sm:w-72 ${failed ? 'border-red-500/50' : ''}`} data-testid={`step-note-${s.id}`} />}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// Snap / attach up to 3 photos of damaged gear on a failed item; they ride along to the Officer Log + alert + PDF
export const FailurePhotos = ({ api, item, res, onChange }) => {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const libRef = useRef(null);
  const ids = res?.photo_ids || [];
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const r = await api.post('/truck-checks/photos', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      onChange({ ...(res || {}), photo_ids: [...ids, r.data.id] });
    } catch (err) { toast.error(err.response?.data?.detail || 'Could not upload the photo'); } finally { setBusy(false); }
  };
  return (
    <div className="flex w-full flex-wrap items-center gap-2" data-testid={`photos-${item.id}`}>
      {ids.map(id => <span key={id} className="relative"><AuthImage src={`/truck-checks/photos/${id}`} className="h-16 w-16 rounded-md border" testId={`photo-thumb-${id}`} /><button type="button" onClick={() => onChange({ ...res, photo_ids: ids.filter(x => x !== id) })} className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 p-0.5 text-white" aria-label="Remove photo" data-testid={`photo-remove-${id}`}><Trash2 className="h-3 w-3" /></button></span>)}
      {ids.length < 3 && <>
        <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} data-testid={`photo-input-${item.id}`} />
        <input ref={libRef} type="file" accept="image/*,.heic,.heif" className="hidden" onChange={pick} data-testid={`photo-library-input-${item.id}`} />
        <span className="inline-flex h-9 items-stretch overflow-hidden rounded-lg border border-dashed border-red-500/60 text-xs font-medium text-red-600 dark:text-red-300" data-testid={`photo-add-${item.id}`}>
          <span className="inline-flex items-center gap-1.5 pl-3 pr-2">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} {ids.length ? 'Add another photo' : 'Add photo of damage'}</span>
          <button type="button" onClick={() => ref.current?.click()} disabled={busy} className="inline-flex items-center gap-1 border-l border-red-500/40 px-2.5 hover:bg-red-500/10" title="Take a photo with the camera" data-testid={`photo-camera-${item.id}`}><Camera className="h-3.5 w-3.5" /> Camera</button>
          <button type="button" onClick={() => libRef.current?.click()} disabled={busy} className="inline-flex items-center gap-1 border-l border-red-500/40 px-2.5 hover:bg-red-500/10" title="Choose from the photo album or a file" data-testid={`photo-library-${item.id}`}><FolderOpen className="h-3.5 w-3.5" /> Album / file</button>
        </span>
      </>}
    </div>
  );
};

// One checklist item while performing a check
export const ItemRow = ({ item, res, onChange, psiBands, rig, api, onFill, forceOpen }) => {
  const set = (patch) => onChange({ ...(res || {}), ...patch });
  const failed = res?.status === 'fail';
  const steps = stepsFor(item, rig);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  const stepsAnswered = steps.filter(s => res?.steps?.[s.id]?.status).length;
  const expDays = item.kind === 'expiration' ? daysUntil(res?.expires_on || item.expires_on, rig?.date) : null;
  const expiring = expDays != null && expDays <= 30;
  return (
    <div className={`px-3 py-2.5 ${failed ? 'bg-red-500/5' : ''}`} data-testid={`item-${item.id}`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[10rem] flex-1">
          <div className={`text-sm font-medium ${expiring ? 'text-red-600 dark:text-red-400' : ''}`}>{item.name}{item.asset_number && <span className="ml-2 font-mono text-[11px] text-muted-foreground">#{item.asset_number}</span>}{item.cylinder_asset && <span className="ml-1 font-mono text-[11px] text-muted-foreground">/ cyl #{item.cylinder_asset}</span>}</div>
          {item.hint && <div className="whitespace-pre-wrap text-xs text-muted-foreground" data-testid={`item-desc-${item.id}`}>{item.hint}</div>}
          {item.kind === 'quantity' && <div className="text-xs text-muted-foreground">On hand {item.quantity ?? '—'} · minimum {item.min_quantity ?? '—'} {item.unit || ''}</div>}
          {item.kind === 'expiration' && item.expires_on && <div className={`text-xs ${expiring ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted-foreground'}`} data-testid={`exp-label-${item.id}`}>{expDays < 0 ? `Expired ${item.expires_on}` : expiring ? `Expires ${item.expires_on} · ${expDays} day${expDays === 1 ? '' : 's'}` : `Expires ${item.expires_on}`}</div>}
          {res?.warning && <div className="text-xs font-medium text-amber-600">{res.warning}</div>}
        </div>
        {item.kind === 'number' && <Input type="number" inputMode="decimal" placeholder={item.unit || 'value'} value={res?.value ?? ''} onChange={(e) => set({ value: e.target.value === '' ? undefined : Number(e.target.value), status: e.target.value === '' ? res?.status : (res?.status || 'pass') })} className="h-10 w-28" data-testid={`num-${item.id}`} />}
        {item.kind === 'quantity' && <Input type="number" inputMode="numeric" placeholder="count" value={res?.value ?? ''} onChange={(e) => { const v = e.target.value === '' ? undefined : Number(e.target.value); set({ value: v, status: v === undefined ? undefined : (item.min_quantity != null && v < item.min_quantity ? 'fail' : 'pass') }); }} className="h-10 w-24" data-testid={`qty-${item.id}`} />}
        {item.kind === 'expiration' && <Input type="date" value={res?.expires_on ?? item.expires_on ?? ''} onChange={(e) => set({ expires_on: e.target.value, status: res?.status || 'pass' })} className={`h-10 w-40 ${expiring ? 'border-red-500/60 text-red-600' : ''}`} data-testid={`exp-${item.id}`} />}
        {item.kind === 'scba' && steps.length === 0 && <PsiBands bands={psiBands} value={res?.psi_band} id={item.id} onPick={(b) => set({ psi_band: b, status: b === undefined ? undefined : (b === '<4000' ? 'fail' : 'pass') })} />}
        {steps.length > 0 ? (
          <button type="button" onClick={() => setOpen(!open)} className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${failed ? 'border-red-500 text-red-600' : res?.status === 'pass' ? 'border-emerald-500 text-emerald-600' : 'text-muted-foreground'}`} data-testid={`inspect-${item.id}`}>
            <ListChecks className="h-4 w-4" /> {res?.status === 'pass' ? 'Passed' : failed ? 'Failed' : 'Inspect'} · {stepsAnswered}/{steps.length} {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        ) : <Tri value={res?.status} onChange={(v) => set({ status: v })} id={item.id} />}
        {failed && steps.length === 0 && !(item.kind === 'scba' && res?.psi_band) && !(item.kind === 'quantity' && res?.value != null) && <Input placeholder="What's wrong? (required — goes to the Officer Log)" value={res?.note ?? ''} onChange={(e) => set({ note: e.target.value })} className="h-10 w-full border-red-500/50 sm:w-80" data-testid={`note-${item.id}`} />}
      </div>
      {open && steps.length > 0 && <div className="mt-2"><StepsPanel item={item} steps={steps} res={res} onChange={onChange} psiBands={psiBands} rig={rig} />
        {(item.cylinder_id || item.kind === 'scba') && onFill && <button type="button" onClick={() => onFill(item.cylinder_id ? [item.cylinder_id] : [])} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-500/50 px-3 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-500/10 dark:text-sky-300" data-testid={`fill-cyl-${item.id}`}><Wind className="h-4 w-4" /> {item.cylinder_id ? 'Log air fill for this cylinder' : 'Log air fill for this pack\'s cylinder'}</button>}
      </div>}
      {failed && api && <div className="mt-2"><FailurePhotos api={api} item={item} res={res} onChange={onChange} /></div>}
    </div>
  );
};

// a failed step without a note (and not auto-noted by psi/date) blocks saving
export const missingStepNotes = (item, res, rig) => stepsFor(item, rig).filter(s => { const r = res?.steps?.[s.id]; return r?.status === 'fail' && !r.note?.trim() && !(s.kind === 'psi' && r.psi_band) && !(s.kind === 'date' && r.date); });
