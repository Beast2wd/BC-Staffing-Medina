import { useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, Loader2, Search, Wind, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '../ui/input';
import { useAuth } from '../../context/AuthContext';

const hwy = (d) => d.table3?.find(r => /highway/i.test(r.container)) || d.table3?.[0];
const fmtSmall = (d) => {
  if (!d?.small) return '';
  const large = /table 3/i.test(d.large?.isolate || '') && d.table3?.length ? `Large spill: see Table 3 (hwy tank ${hwy(d).isolate}, rail car ${d.table3.find(r => /rail/i.test(r.container))?.isolate || hwy(d).isolate})` : `Large spill: isolate ${d.large?.isolate || '—'}`;
  return `Small spill: isolate ${d.small.isolate} all directions · ${large}`;
};
const fmtProtect = (d) => {
  if (!d?.small) return '';
  const large = d.large?.day?.toLowerCase().includes('table 3') && d.table3?.length
    ? `Large (Table 3, hwy tank, moderate wind): ${hwy(d).day.moderate} day / ${hwy(d).night.moderate} night`
    : `Large: ${d.large?.day || '—'} day / ${d.large?.night || '—'} night`;
  return `Small: ${d.small.day} day / ${d.small.night} night downwind · ${large}`;
};

// Product / UN # field with ERG 2024 lookup: pick a match and the guide, isolation and protective-action distances fill in for the IC.
export const ErgLookup = ({ h, act, closed }) => {
  const { api } = useAuth();
  const saved = h.material?.product || '';
  const [v, setV] = useState(saved);
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = useRef(null);
  useEffect(() => { setV(saved); }, [saved]);
  const onChange = (val) => {
    setV(val); setOpen(true); setHits([]);
    clearTimeout(t.current);
    if (val.trim().length < 2) return;
    t.current = setTimeout(() => api.get('/tactical/erg/search', { params: { q: val } }).then(r => setHits(r.data)).catch(() => setHits([])), 250);
  };
  const pick = async (m) => {
    setOpen(false); setBusy(true);
    try {
      const r = await api.get(`/tactical/erg/${m.un}`);
      const d = r.data, dist = d.distances || {};
      const product = `${m.name} · UN ${m.un}`;
      setV(product);
      await act('patch', '/hazmat/field', { section: 'material', field: 'product', text: product });
      await act('patch', '/hazmat/field', { section: 'material', field: 'un', text: m.un });
      await act('patch', '/hazmat/field', { section: 'material', field: 'guide', text: `ERG Guide ${d.guide} — ${d.guide_title}${d.tih ? ' · TIH / PIH' : ''}` });
      if (dist.small) {
        await act('patch', '/hazmat/field', { section: 'zones', field: 'isolation', text: fmtSmall(dist) });
        await act('patch', '/hazmat/field', { section: 'zones', field: 'protective', text: fmtProtect(dist) });
        toast.success(`ERG Guide ${d.guide} + Table 1 distances filled in for UN ${m.un}`);
      } else {
        toast.success(`ERG Guide ${d.guide} filled in — no green-page distances for UN ${m.un}; use the guide's Public Safety section`);
      }
    } catch { toast.error('ERG lookup failed — fill the fields by hand'); }
    finally { setBusy(false); }
  };
  return (
    <div className="relative sm:col-span-2" data-testid="hz-erg">
      <label className="space-y-0.5 text-xs">
        <span className="font-heading uppercase tracking-wide text-muted-foreground">Product name / UN # <span className="normal-case text-sky-300">— type a UN number or name for ERG lookup</span></span>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={v} disabled={closed} placeholder="e.g. 1005 or anhydrous ammonia" onChange={e => onChange(e.target.value)} onFocus={() => hits.length && setOpen(true)} onBlur={() => { setTimeout(() => setOpen(false), 150); if (v !== saved) act('patch', '/hazmat/field', { section: 'material', field: 'product', text: v }); }} className="h-9 pl-8 text-sm" data-testid="hz-material-product" />
          {busy && <Loader2 className="absolute right-2 top-2.5 h-4 w-4 animate-spin text-sky-300" />}
        </div>
      </label>
      {open && hits.length > 0 && !closed && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-zinc-700 bg-zinc-950 p-1 shadow-xl" data-testid="hz-erg-results">
          {hits.map((m, i) => (
            <li key={`${m.un}-${i}`}>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => pick(m)} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-sky-500/15" data-testid={`hz-erg-pick-${m.un}-${i}`}>
                <span className="w-14 shrink-0 font-heading tabular-nums text-yellow-300">UN {m.un}</span>
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                <span className="shrink-0 rounded bg-zinc-800 px-1.5 text-[10px] uppercase">Guide {m.guide}</span>
                {m.tih && <span className="shrink-0 rounded bg-red-700 px-1.5 text-[10px] uppercase text-white">TIH</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// ERG card under the material block: guide, TIH flag, Table 1 and Table 3 distances for the selected UN number.
export const ErgCard = ({ un }) => {
  const { api } = useAuth();
  const [d, setD] = useState(null);
  useEffect(() => { if (!un) { setD(null); return; } api.get(`/tactical/erg/${un}`).then(r => setD(r.data)).catch(() => setD(null)); }, [api, un]);
  if (!un || !d) return null;
  const dist = d.distances || {};
  return (
    <div className="rounded-md border border-yellow-500/40 bg-yellow-950/20 p-2 text-xs" data-testid="hz-erg-card">
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen className="h-4 w-4 text-yellow-300" />
        <span className="font-heading uppercase tracking-wide text-yellow-200">ERG Guide {d.guide}</span>
        <span className="text-yellow-100">{d.guide_title}</span>
        {d.tih && <span className="rounded bg-red-700 px-1.5 text-[10px] uppercase text-white">Toxic by inhalation</span>}
        {dist.water_reactive && <span className="rounded bg-sky-700 px-1.5 text-[10px] uppercase text-white">Produces TIH gas in water</span>}
        <a href={d.guide_url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-sky-300 hover:underline" data-testid="hz-erg-guide-link"><ExternalLink className="h-3 w-3" /> Open guide {d.guide}</a>
      </div>
      {dist.small ? (
        <table className="mt-1.5 w-full text-[11px] tabular-nums" data-testid="hz-erg-table1">
          <thead><tr className="text-muted-foreground"><th className="text-left font-normal">Table 1</th><th className="font-normal">Isolate</th><th className="font-normal">Protect day</th><th className="font-normal">Protect night</th></tr></thead>
          <tbody>
            <tr><td>Small spill</td><td className="text-center">{dist.small.isolate}</td><td className="text-center">{dist.small.day}</td><td className="text-center">{dist.small.night}</td></tr>
            <tr><td>Large spill</td><td className="text-center">{dist.large?.isolate}</td><td className="text-center">{dist.large?.day}</td><td className="text-center">{dist.large?.night}</td></tr>
          </tbody>
        </table>
      ) : <p className="mt-1 text-muted-foreground">No Table 1 isolation / protective-action distances for this material — follow the guide's Public Safety section.</p>}
      {dist.table3?.length > 0 && (
        <table className="mt-1.5 w-full text-[11px] tabular-nums" data-testid="hz-erg-table3">
          <thead><tr className="text-muted-foreground"><th className="text-left font-normal"><Wind className="mr-1 inline h-3 w-3" />Table 3 — large spill by container</th><th className="font-normal">Isolate</th><th className="font-normal">Day lo / mod / hi wind</th><th className="font-normal">Night lo / mod / hi wind</th></tr></thead>
          <tbody>{dist.table3.map(r => <tr key={r.container}><td>{r.container}</td><td className="text-center">{r.isolate}</td><td className="text-center">{r.day.low} / {r.day.moderate} / {r.day.high}</td><td className="text-center">{r.night.low} / {r.night.moderate} / {r.night.high}</td></tr>)}</tbody>
        </table>
      )}
      <ErgGuide un={un} guide={d.guide} />
    </div>
  );
};

const SECTION_TONE = { 'POTENTIAL HAZARDS': 'text-red-300', 'PUBLIC SAFETY': 'text-amber-300', 'EMERGENCY RESPONSE': 'text-sky-300' };

// Orange-page summary (Potential Hazards / Public Safety / Emergency Response) pulled from ERG 2024, collapsed by default.
export const ErgGuide = ({ un, guide }) => {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [g, setG] = useState(null);
  const [tab, setTab] = useState('POTENTIAL HAZARDS');
  useEffect(() => { setG(null); setOpen(false); }, [un]);
  useEffect(() => { if (open && !g && un) api.get(`/tactical/erg/${un}/guide`).then(r => setG(r.data)).catch(() => setG({ sections: [] })); }, [open, g, un, api]);
  const secs = (g?.sections || []).filter(s => s.section === tab);
  const names = [...new Set((g?.sections || []).map(s => s.section))];
  return (
    <div className="mt-2 border-t border-yellow-500/30 pt-1.5" data-testid="hz-erg-guide">
      <button type="button" onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-2 text-left text-yellow-100 hover:text-yellow-50" data-testid="hz-erg-guide-toggle">
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        <span className="font-heading uppercase tracking-wide">Guide {guide} — orange-page summary</span>
        <span className="text-[10px] text-muted-foreground">hazards · public safety · emergency response</span>
      </button>
      {open && (
        <div className="mt-1.5 space-y-1.5" data-testid="hz-erg-guide-body">
          {!g ? <p className="text-muted-foreground">Loading guide {guide}…</p> : !names.length ? <p className="text-muted-foreground">Guide text unavailable right now — use "Open guide {guide}" above.</p> : (<>
            <div className="flex flex-wrap gap-1" data-testid="hz-erg-guide-tabs">
              {names.map(n => <button key={n} type="button" onClick={() => setTab(n)} className={`rounded-md border px-2 py-0.5 text-[10px] font-heading uppercase tracking-wide ${tab === n ? 'border-yellow-400 bg-yellow-500 text-black' : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`} data-testid={`hz-erg-tab-${n.toLowerCase().replace(/\s+/g, '-')}`}>{n}</button>)}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {secs.map((s, i) => (
                <div key={i} className="rounded-md border border-zinc-800 bg-zinc-900/60 p-2" data-testid="hz-erg-guide-section">
                  <p className={`mb-1 text-[10px] font-heading uppercase tracking-wide ${SECTION_TONE[s.section] || 'text-muted-foreground'}`}>{s.sub || s.section}</p>
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px] leading-snug">{s.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground">Summary of the ERG {g.edition?.replace('ERG ', '') || '2024'} orange page — the full guide governs. CHEMTREC 1-800-424-9300.</p>
          </>)}
        </div>
      )}
    </div>
  );
};
