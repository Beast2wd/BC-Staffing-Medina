import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Flame } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PocketGuidePhone } from './IrpgPhone';

export const NIOSH_GUIDE = { key: 'niosh', title: 'NIOSH Pocket Guide', sub: 'NIOSH · 2005-149', api: '/tactical/niosh/guide.pdf', icon: null, accent: 'yellow',
  jumps: [['Chemicals', 31], ['Respirators', 20], ['Symptoms', 26], ['First Aid', 28], ['PPE codes', 18]], description: 'NIOSH Pocket Guide to Chemical Hazards, page by page. Swipe or use the arrows.' };

// Voice / typed targets: "page 89" → page; otherwise ask the NIOSH matcher ("chlorine gas", "UN1017", "anhydrous ammonia") and fall back to a text search.
const makeResolveNiosh = (api) => async (target) => {
  const t = (target || '').trim();
  if (!t) return null;
  const n = t.match(/^(?:page\s*)?(\d{1,3})$/); if (n) return { page: parseInt(n[1], 10) };
  const un = t.match(/^(?:un\s*)?(\d{4})$/i);
  try {
    const r = await api.get('/tactical/niosh', { params: un ? { un: un[1] } : { q: t } });
    if (r.data?.entry?.page) return { page: r.data.entry.page };
  } catch { /* fall through to text search */ }
  return { search: t };
};

const val = (v) => (v && v !== '?' ? v : null);
const Stat = ({ label, value, hot, testid }) => (
  <div className={`rounded-md border px-2 py-1 ${hot ? 'border-red-500/70 bg-red-950/40' : 'border-yellow-500/40 bg-yellow-950/20'}`} data-testid={testid}>
    <p className="text-[10px] font-heading uppercase tracking-wide text-yellow-300/80">{label}</p>
    <p className="text-sm font-semibold text-yellow-50 leading-tight">{value || '—'}</p>
  </div>
);

// Flammable range + key NIOSH numbers for the identified product; "NIOSH Pocket Guide" opens the guide on that chemical's page.
export const NioshStrip = ({ h }) => {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [voiceTarget, setVoiceTarget] = useState('');
  useEffect(() => {
    const h = (e) => { setVoiceTarget(e.detail?.target || ''); setOpen(true); };
    window.addEventListener('tactical-niosh', h); return () => window.removeEventListener('tactical-niosh', h);
  }, []);
  const [fallback, setFallback] = useState(null);
  const product = h.material?.product || '';
  const un = h.material?.un || '';
  const raw = h.niosh || fallback;
  const entry = raw && !raw.missing ? raw : null;
  const inGuide = !!entry && !entry.source; // NIOSH page available (PubChem fallback has no page)
  useEffect(() => {
    if (h.niosh || (!un && !product)) { setFallback(null); return; }
    api.get('/tactical/niosh', { params: { un: un || undefined, q: product || undefined } }).then(r => setFallback(r.data.entry)).catch(() => setFallback(null));
  }, [api, h.niosh, un, product]);
  const resolveNiosh = useMemo(() => makeResolveNiosh(api), [api]);
  const phone = <PocketGuidePhone open={open} onOpenChange={(o) => { setOpen(o); if (!o) setVoiceTarget(''); }} guide={NIOSH_GUIDE} resolve={resolveNiosh} badge={inGuide ? { label: entry.name, page: entry.page } : null} target={voiceTarget || (inGuide ? entry.page : (product || un).replace(/\s*·.*$/, ''))} />;
  if (!product && !un) return open ? phone : null;
  const lel = entry && val(entry.lel), uel = entry && val(entry.uel);
  const flam = lel && lel !== 'NA';
  const vapor = entry ? [val(entry.vp) && `VP ${entry.vp}`, val(entry.rgasd) && `RGasD ${entry.rgasd}`, val(entry.sp_gr) && `Sp.Gr ${entry.sp_gr}`].filter(Boolean).join(' · ') : '';
  return (
    <div className="rounded-lg border border-yellow-500/50 bg-yellow-500/5 p-2 space-y-2" data-testid="hz-niosh-strip">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-heading uppercase tracking-wide text-yellow-300"><Flame className="h-3.5 w-3.5" /> {inGuide ? `NIOSH — ${entry.name}` : entry ? `${entry.source} — ${entry.name} (not in the NIOSH guide)` : raw ? 'Not in the NIOSH guide' : 'Looking up…'}</p>
        <button type="button" onClick={() => setOpen(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-yellow-500/60 bg-black/40 px-3 text-xs font-heading uppercase tracking-wide text-yellow-200 hover:bg-yellow-500/10" data-testid="hz-niosh-open"><BookOpen className="h-3.5 w-3.5" /> NIOSH Pocket Guide{inGuide ? ` · p.${entry.page}` : ''}</button>
      </div>
      {!entry && raw && (
        <p className="text-[11px] text-yellow-100/80" data-testid="hz-niosh-missing">The NIOSH Pocket Guide covers 677 workplace chemicals and has no entry for this product, and PubChem has no fire data for it. Use the ERG guide and the shipper's SDS for flammable range and exposure limits. The guide button still opens the NIOSH book to search.</p>
      )}
      {entry && (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" data-testid="hz-niosh-stats">
          <Stat label="LEL" value={lel === 'NA' ? 'NA (not flammable)' : lel} hot={flam} testid="hz-niosh-lel" />
          <Stat label="UEL" value={uel === 'NA' ? 'NA' : uel} hot={flam} testid="hz-niosh-uel" />
          <Stat label="Flash point" value={val(entry.flp)} testid="hz-niosh-flp" />
          <Stat label="IDLH" value={val(entry.idlh)} hot={!!val(entry.idlh) && entry.idlh !== 'N.D.'} testid="hz-niosh-idlh" />
          <div className="col-span-2 sm:col-span-4 text-[11px] text-yellow-100/80" data-testid="hz-niosh-vapor">{vapor || 'No vapor data'}{entry.fire_class ? ` · ${entry.fire_class}` : ''}{entry.bp ? ` · BP ${entry.bp}` : ''}{entry.autoignition ? ` · Autoignition ${entry.autoignition}` : ''}{entry.source ? ` · Source: ${entry.source} (verify with the SDS)` : ''}</div>
        </div>
      )}
      {phone}
    </div>
  );
};
