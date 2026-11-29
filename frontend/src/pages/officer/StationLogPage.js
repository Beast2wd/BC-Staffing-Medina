import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navbar } from '../../components/layout/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useStaffing } from '../../context/StaffingContext';
import { BookOpen, Check, ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Printer, Trash2, Undo2, Wrench, X } from 'lucide-react';
import { AuthImage } from '../../components/AuthImage';
import { formatDisplayDateWithDay } from '../../utils/dateUtils';
import { shiftBadgeClass } from '../../utils/shiftSchedule';

export const CATEGORIES = [
  { key: 'event', label: 'Event', cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-300' },
  { key: 'visitor', label: 'Visitor', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  { key: 'equipment', label: 'Equipment', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  { key: 'apparatus', label: 'Apparatus', cls: 'bg-red-500/15 text-red-600 dark:text-red-300' },
  { key: 'training', label: 'Training', cls: 'bg-violet-500/15 text-violet-600 dark:text-violet-300' },
  { key: 'maintenance', label: 'Maintenance', cls: 'bg-orange-500/15 text-orange-600 dark:text-orange-300' },
  { key: 'other', label: 'Other', cls: 'bg-muted text-muted-foreground' },
];
const catOf = (k) => CATEGORIES.find(c => c.key === k) || CATEGORIES[CATEGORIES.length - 1];
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const CategoryBadge = ({ k }) => <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide ${catOf(k).cls}`}>{catOf(k).label}</span>;

const uid = () => Math.random().toString(36).slice(2, 9);
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const autoGrow = (el) => { if (!el) return; el.style.height = '0px'; el.style.height = `${el.scrollHeight}px`; };

// One row of the running journal — tap the pencil (or the text) to edit in place
const JournalRow = ({ e, canWrite, onSave, onDelete, onResolve }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(e.text);
  const [time, setTime] = useState(e.time);
  const [category, setCategory] = useState(e.category);
  const save = async () => { await onSave(e.id, { text, time, category }); setEditing(false); };
  const cancel = () => { setEditing(false); setText(e.text); setTime(e.time); setCategory(e.category); };
  const openItem = ['equipment', 'apparatus'].includes(e.category) && e.resolved === false;
  return (
    <tr className={`border-b border-border/60 align-top ${openItem ? 'bg-amber-500/5' : 'odd:bg-muted/20'}`} data-testid={`log-entry-${e.id}`}>
      <td className="w-16 px-2 py-2 font-mono text-sm font-semibold whitespace-nowrap">
        {editing ? <Input type="time" value={time} onChange={(ev) => setTime(ev.target.value)} className="h-8 w-24 px-1 text-xs" data-testid={`log-entry-time-${e.id}`} /> : e.time}
      </td>
      <td className="w-28 px-2 py-2">
        {editing ? (
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-8 w-32 text-xs" data-testid={`log-entry-category-${e.id}`}><SelectValue /></SelectTrigger>
            <SelectContent>{CATEGORIES.map(c => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}</SelectContent>
          </Select>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <CategoryBadge k={e.category} />
            {['equipment', 'apparatus'].includes(e.category) && (e.resolved ? <span className="text-[10px] text-emerald-600">Resolved · {e.resolved_by}</span> : <span className="text-[10px] font-semibold text-amber-600">OPEN</span>)}
          </div>
        )}
      </td>
      <td className="px-2 py-2" onClick={() => canWrite && !editing && setEditing(true)}>
        {editing ? <Textarea autoFocus value={text} onChange={(ev) => setText(ev.target.value)} rows={2} className="text-sm" data-testid={`log-entry-text-${e.id}`} />
          : <p className={`whitespace-pre-wrap text-sm leading-snug ${canWrite ? 'cursor-text' : ''}`} data-testid={`log-entry-body-${e.id}`}>{e.text}</p>}
        {e.photos?.length > 0 && <div className="mt-1.5 flex gap-2" data-testid={`log-entry-photos-${e.id}`}>{e.photos.map(pid => <AuthImage key={pid} src={`/truck-checks/photos/${pid}`} className="h-16 w-16 rounded-md border" testId={`log-photo-${pid}`} />)}</div>}
      </td>
      <td className="w-36 px-2 py-2 text-[11px] text-muted-foreground">{e.author}{e.edited_by ? <><br />edited by {e.edited_by}</> : null}</td>
      {canWrite && (
        <td className="w-24 px-1 py-1 whitespace-nowrap text-right">
          {editing ? (<>
            <Button size="icon" variant="ghost" className="h-8 w-8 text-emerald-600" onClick={save} data-testid={`log-entry-save-${e.id}`}><Check className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={cancel} data-testid={`log-entry-cancel-${e.id}`}><X className="h-4 w-4" /></Button>
          </>) : (<>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditing(true)} data-testid={`log-entry-edit-${e.id}`}><Pencil className="h-4 w-4" /></Button>
            {['equipment', 'apparatus'].includes(e.category) && <Button size="icon" variant="ghost" className={`h-8 w-8 ${e.resolved ? 'text-muted-foreground' : 'text-amber-600'}`} title={e.resolved ? 'Reopen' : 'Mark resolved'} onClick={() => onResolve(e.id, !e.resolved)} data-testid={`log-entry-resolve-${e.id}`}>{e.resolved ? <Undo2 className="h-4 w-4" /> : <Wrench className="h-4 w-4" />}</Button>}
            <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500" onClick={() => onDelete(e.id)} data-testid={`log-entry-delete-${e.id}`}><Trash2 className="h-4 w-4" /></Button>
          </>)}
        </td>
      )}
    </tr>
  );
};

// Notepad composer: several lines, Enter = next line, one Add button. Unsaved lines persist per station+day on this device.
const Composer = ({ stationId, date, onAdded, api }) => {
  const storageKey = `officer_log_draft:${stationId}:${date}`;
  const blank = (cat) => ({ id: uid(), time: nowHHMM(), category: cat, text: '' });
  const [defaultCat, setDefaultCat] = useState('event');
  const [lines, setLines] = useState([blank('event')]);
  const [saving, setSaving] = useState(false);
  const refs = useRef({});
  const skipSave = useRef(true);

  useEffect(() => {
    let next = [blank(defaultCat)];
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (saved?.lines?.length) { next = saved.lines; setDefaultCat(saved.defaultCat || 'event'); }
    } catch { /* ignore */ }
    skipSave.current = true; // the save effect still sees the previous lines in this same pass
    setLines(next);
  }, [storageKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (skipSave.current) { skipSave.current = false; return; }
    const dirty = lines.some(l => l.text.trim());
    if (dirty) localStorage.setItem(storageKey, JSON.stringify({ lines, defaultCat })); else localStorage.removeItem(storageKey);
  }, [lines, defaultCat, storageKey]);

  const update = (id, patch) => setLines(ls => ls.map(l => (l.id === id ? { ...l, ...patch } : l)));
  const pickDefault = (cat) => { setDefaultCat(cat); setLines(ls => ls.map(l => (l.text.trim() ? l : { ...l, category: cat }))); };
  const focusLine = (idx) => setTimeout(() => refs.current[idx]?.focus(), 0);
  const insertAfter = (idx) => { setLines(ls => [...ls.slice(0, idx + 1), blank(defaultCat), ...ls.slice(idx + 1)]); focusLine(idx + 1); };
  const remove = (idx) => { setLines(ls => (ls.length === 1 ? [blank(defaultCat)] : ls.filter((_, i) => i !== idx))); focusLine(Math.max(0, idx - 1)); };
  const onKey = (ev, idx) => {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); insertAfter(idx); }
    else if (ev.key === 'Backspace' && !lines[idx].text && lines.length > 1) { ev.preventDefault(); remove(idx); }
  };
  const pending = lines.filter(l => l.text.trim());
  const add = async () => {
    if (!pending.length) { toast.error('Write at least one line first'); return; }
    setSaving(true);
    try {
      await api.post('/station-log/entries/batch', { station_id: stationId, date, entries: pending.map(l => ({ category: l.category, text: l.text, time: l.time || undefined })) });
      localStorage.removeItem(storageKey);
      setLines([blank(defaultCat)]);
      toast.success(`${pending.length} entr${pending.length === 1 ? 'y' : 'ies'} added to the log`);
      onAdded();
    } catch (e) { toast.error(e.response?.data?.detail || 'Could not save the entries'); }
    finally { setSaving(false); }
  };
  const clear = () => { localStorage.removeItem(storageKey); setLines([blank(defaultCat)]); };

  return (
    <Card data-testid="station-log-composer">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="font-heading text-base uppercase tracking-wider mr-2">New entries</CardTitle>
          <span className="text-xs text-muted-foreground">Default:</span>
          {CATEGORIES.map(c => <button key={c.key} type="button" onClick={() => pickDefault(c.key)} className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${defaultCat === c.key ? `${c.cls} border-current` : 'border-border text-muted-foreground'}`} data-testid={`log-cat-${c.key}`}>{c.label}</button>)}
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="divide-y divide-border/60 rounded-md border" data-testid="log-composer-lines">
          {lines.map((l, idx) => (
            <div key={l.id} className="flex flex-wrap items-start gap-2 px-2 py-1.5 sm:flex-nowrap" data-testid={`log-line-${idx}`}>
              <Input type="time" value={l.time} onChange={(ev) => update(l.id, { time: ev.target.value })} className="h-8 w-28 shrink-0 px-1 font-mono text-xs" data-testid={`log-line-time-${idx}`} />
              <Select value={l.category} onValueChange={(v) => update(l.id, { category: v })}>
                <SelectTrigger className={`h-8 w-32 shrink-0 text-xs ${catOf(l.category).cls}`} data-testid={`log-line-category-${idx}`}><SelectValue /></SelectTrigger>
                <SelectContent>{CATEGORIES.map(c => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
              <textarea
                ref={(el) => { refs.current[idx] = el; autoGrow(el); }}
                value={l.text}
                rows={1}
                onChange={(ev) => { update(l.id, { text: ev.target.value }); autoGrow(ev.target); }}
                onKeyDown={(ev) => onKey(ev, idx)}
                placeholder={idx === 0 && lines.length === 1 ? 'Type an entry, press Enter for the next line…' : ''}
                className="order-last min-h-8 w-full min-w-0 flex-1 basis-full resize-none overflow-hidden rounded-md border border-transparent bg-transparent px-2 py-1.5 text-sm leading-snug focus:border-border focus:outline-none sm:order-none sm:basis-0"
                data-testid={`log-line-text-${idx}`}
              />
              <Button size="icon" variant="ghost" className="ml-auto h-8 w-8 shrink-0 text-muted-foreground sm:ml-0" onClick={() => remove(idx)} title="Remove line" data-testid={`log-line-remove-${idx}`}><X className="h-4 w-4" /></Button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">Enter = next line · Shift+Enter = line break · each line keeps the time it was started</p>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => insertAfter(lines.length - 1)} data-testid="log-line-add"><Plus className="mr-1 h-4 w-4" /> Line</Button>
            {pending.length > 0 && <Button variant="outline" size="sm" onClick={clear} data-testid="log-composer-clear">Clear</Button>}
            <Button onClick={add} disabled={saving || !pending.length} data-testid="log-new-save">{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Add {pending.length || ''} {pending.length === 1 ? 'entry' : 'entries'} to log</Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

const PrintDialog = ({ open, onClose, stationId, stationNumber, date, api }) => {
  const [mode, setMode] = useState('day');
  const [start, setStart] = useState(date);
  const [end, setEnd] = useState(date);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null); // { url, name } when the browser blocked a new tab (iPad PWA)
  useEffect(() => { setStart(date); setEnd(date); }, [date]);
  useEffect(() => { if (!open) { setPreview(null); } }, [open]);
  const print = async () => {
    // Open the tab synchronously inside the tap — Safari blocks window.open after an await
    const win = window.open('', '_blank');
    setBusy(true);
    try {
      const params = mode === 'day' ? { station_id: stationId, start: date } : { station_id: stationId, start, end };
      const r = await api.get('/station-log/pdf', { params, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const name = `officer-log-station-${stationNumber || ''}-${mode === 'day' ? date : `${start}_${end}`}.pdf`;
      if (win && !win.closed) { win.location.href = url; onClose(); }
      else setPreview({ url, name });
    } catch (e) {
      if (win) win.close();
      const detail = e.response?.data instanceof Blob ? JSON.parse(await e.response.data.text()).detail : e.response?.data?.detail;
      toast.error(detail || 'Could not build the PDF');
    } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={preview ? 'max-w-3xl' : 'max-w-md'} data-testid="log-print-dialog">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Printer className="h-5 w-5" /> Print officer log</DialogTitle></DialogHeader>
        {preview ? (
          <div className="space-y-3" data-testid="log-print-preview">
            <iframe title="Officer log PDF" src={preview.url} className="h-[65vh] w-full rounded-md border bg-white" />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setPreview(null)}>Back</Button>
              <Button asChild data-testid="log-print-download"><a href={preview.url} download={preview.name} target="_blank" rel="noreferrer"><Printer className="mr-2 h-4 w-4" /> Download / Share</a></Button>
            </div>
          </div>
        ) : (<>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setMode('day')} className={`rounded-lg border p-3 text-left text-sm ${mode === 'day' ? 'border-primary bg-primary/5' : ''}`} data-testid="log-print-day"><span className="block font-medium">This shift day</span><span className="text-xs text-muted-foreground">{formatDisplayDateWithDay(date)}</span></button>
            <button type="button" onClick={() => setMode('range')} className={`rounded-lg border p-3 text-left text-sm ${mode === 'range' ? 'border-primary bg-primary/5' : ''}`} data-testid="log-print-range"><span className="block font-medium">Date range</span><span className="text-xs text-muted-foreground">One page per day with entries</span></button>
          </div>
          {mode === 'range' && (
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} data-testid="log-print-start" />
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} data-testid="log-print-end" />
            </div>
          )}
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={print} disabled={busy} data-testid="log-print-go">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />} Open PDF</Button></div>
        </>)}
      </DialogContent>
    </Dialog>
  );
};

export default function StationLogPage() {
  const { api } = useAuth();
  const { selectedDate, setSelectedDate, goToToday, isToday } = useStaffing();
  const [access, setAccess] = useState(null);
  const [stationId, setStationId] = useState(() => sessionStorage.getItem('station_log_station') || '');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => {
    api.get('/station-log/access').then(r => {
      setAccess(r.data);
      if (!stationId && r.data.stations[0]) setStationId(r.data.stations[0].id);
    }).catch(() => toast.error('Could not load officer log access'));
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (stationId) sessionStorage.setItem('station_log_station', stationId); }, [stationId]);

  const load = useCallback(async () => {
    if (!stationId) return;
    setLoading(true);
    try { setData((await api.get('/station-log/entries', { params: { station_id: stationId, date: selectedDate } })).data); }
    catch (e) { toast.error(e.response?.data?.detail || 'Could not load the log'); }
    finally { setLoading(false); }
  }, [api, stationId, selectedDate]);
  useEffect(() => { load(); }, [load]);

  const station = useMemo(() => access?.stations.find(s => s.id === stationId), [access, stationId]);
  const canWrite = !!data?.can_write;

  const save = async (id, patch) => { try { await api.put(`/station-log/entries/${id}`, patch); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not save'); } };
  const del = async (id) => { if (!window.confirm('Delete this log entry?')) return; try { await api.delete(`/station-log/entries/${id}`); load(); } catch (e) { toast.error(e.response?.data?.detail || 'Could not delete'); } };
  const resolve = async (id, resolved) => { try { await api.post(`/station-log/entries/${id}/resolve`, { resolved }); load(); toast.success(resolved ? 'Marked resolved' : 'Reopened'); } catch (e) { toast.error(e.response?.data?.detail || 'Could not update'); } };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 py-6 space-y-5" data-testid="station-log-page">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-heading text-3xl font-bold uppercase tracking-wider flex items-center gap-2"><BookOpen className="h-7 w-7 text-red-500" /> Daily Officer Log</h1>
            <p className="text-sm text-muted-foreground mt-1" data-testid="station-log-subtitle">
              {formatDisplayDateWithDay(selectedDate)}{data && <> · <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${shiftBadgeClass(data.shift)}`}>{data.shift} Shift</span>{data.tour_length > 1 && ` · Day ${data.tour_day} of ${data.tour_length}`}</>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={stationId} onValueChange={setStationId}>
              <SelectTrigger className="w-48" data-testid="station-log-station"><SelectValue placeholder="Station" /></SelectTrigger>
              <SelectContent>{(access?.stations || []).map(s => <SelectItem key={s.id} value={s.id} data-testid={`station-log-station-${s.station_number}`}>Station {s.station_number}{s.name && s.name.toLowerCase() !== `station ${s.station_number}`.toLowerCase() ? ` · ${s.name}` : ''}</SelectItem>)}</SelectContent>
            </Select>
            <div className="flex items-center rounded-md border">
              <Button variant="ghost" size="icon" onClick={() => setSelectedDate(addDays(selectedDate, -1))} data-testid="station-log-prev-day"><ChevronLeft className="h-4 w-4" /></Button>
              <Input type="date" value={selectedDate} onChange={(e) => e.target.value && setSelectedDate(e.target.value)} className="h-9 w-40 border-0" data-testid="station-log-date" />
              <Button variant="ghost" size="icon" onClick={() => setSelectedDate(addDays(selectedDate, 1))} data-testid="station-log-next-day"><ChevronRight className="h-4 w-4" /></Button>
            </div>
            {!isToday && <Button variant="outline" size="sm" onClick={goToToday} data-testid="station-log-today">Today</Button>}
            <Button variant="outline" size="sm" onClick={() => setPrintOpen(true)} disabled={!stationId} data-testid="station-log-print"><Printer className="mr-2 h-4 w-4" /> PDF</Button>
          </div>
        </div>

        {access && !access.can_view && <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">The officer log is for chiefs, company officers, engineers and members approved to ride officer.</CardContent></Card>}

        {data?.carry_forward && data.open_items.length > 0 && (
          <Card className="border-amber-500/40 bg-amber-500/5" data-testid="station-log-open-items">
            <CardHeader className="pb-2"><CardTitle className="text-sm font-heading uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-2"><Wrench className="h-4 w-4" /> Open equipment items carried forward ({data.open_items.length})</CardTitle></CardHeader>
            <CardContent className="space-y-1.5">
              {data.open_items.map(o => (
                <div key={o.id} className="flex items-start gap-3 text-sm" data-testid={`log-open-item-${o.id}`}>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground pt-0.5">{o.date} {o.time}</span>
                  <span className="flex-1">{o.text} <span className="text-xs text-muted-foreground">— {o.author}</span></span>
                  {canWrite && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => resolve(o.id, true)} data-testid={`log-open-item-resolve-${o.id}`}><Check className="mr-1 h-3 w-3" /> Resolved</Button>}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card data-testid="station-log-journal">
          <CardHeader className="pb-3"><CardTitle className="font-heading text-base uppercase tracking-wider">Station {station?.station_number || ''} — {data ? `${data.entries.length} entr${data.entries.length === 1 ? 'y' : 'ies'}` : ''}</CardTitle></CardHeader>
          <CardContent className="px-2 pb-3">
            {loading && !data && <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin" /></div>}
            {data && data.entries.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground" data-testid="station-log-empty">Nothing logged yet for this shift day.</p>}
            {data && data.entries.length > 0 && (
              <table className="w-full table-fixed border-collapse text-left">
                <thead>
                  <tr className="border-b-2 border-foreground/70 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="w-16 px-2 py-1.5 font-semibold">Time</th><th className="w-28 px-2 py-1.5 font-semibold">Category</th><th className="px-2 py-1.5 font-semibold">Entry</th><th className="w-36 px-2 py-1.5 font-semibold">By</th>{canWrite && <th className="w-24" />}
                  </tr>
                </thead>
                <tbody>{data.entries.map(e => <JournalRow key={e.id} e={e} canWrite={canWrite} onSave={save} onDelete={del} onResolve={resolve} />)}</tbody>
              </table>
            )}
          </CardContent>
        </Card>

        {canWrite && stationId && <Composer stationId={stationId} date={selectedDate} onAdded={load} api={api} />}
      </main>
      <PrintDialog open={printOpen} onClose={() => setPrintOpen(false)} stationId={stationId} stationNumber={station?.station_number} date={selectedDate} api={api} />
    </div>
  );
}
