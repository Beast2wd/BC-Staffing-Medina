import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Flame, Wind, Thermometer, Megaphone, UserMinus, Truck, Tv, RefreshCw } from 'lucide-react';
import { posLabel, setRidingPositions } from '../utils/ridingPositions';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const POLL_MS = 20000;
const tokenKey = (n) => `bc360-display-${n}`;

// Station TV: dark, oversized, no auth — claimed once with the station's access code, then polls /display/board.
export default function StationDisplayPage() {
  const { station } = useParams();
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey(station)) || '');
  const [board, setBoard] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(new Date());
  const timer = useRef();

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const r = await axios.get(`${API}/display/board`, { params: { token } });
      setRidingPositions(r.data.riding_positions); setBoard(r.data); setError('');
    } catch (e) {
      if (e.response?.status === 401) { localStorage.removeItem(tokenKey(station)); setToken(''); setBoard(null); }
      setError(e.response?.data?.detail || 'No connection — showing the last update');
    }
  }, [token, station]);

  useEffect(() => { load(); timer.current = setInterval(load, POLL_MS); return () => clearInterval(timer.current); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { document.title = `Station ${station} — Display`; }, [station]);

  if (!token) return <ClaimScreen station={station} onClaimed={(t) => { localStorage.setItem(tokenKey(station), t); setToken(t); }} />;
  if (!board) return <div className="display-root flex items-center justify-center text-3xl text-slate-400" data-testid="display-loading">{error || 'Loading station board…'}</div>;

  const incident = board.incidents?.[0];
  return (
    <div className="display-root" data-testid="station-display">
      {incident && <IncidentBanner inc={incident} count={board.incidents.length} />}
      <header className="flex items-end justify-between px-10 pt-8 pb-4">
        <div>
          <p className="text-red-400 font-semibold tracking-[0.3em] uppercase text-lg" data-testid="display-department">{board.department}</p>
          <h1 className="font-heading text-7xl leading-none mt-1" data-testid="display-station">Station {board.station.number}</h1>
        </div>
        <div className="text-right">
          <p className="font-heading text-7xl tabular-nums leading-none" data-testid="display-clock">{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>
          <p className="text-2xl text-slate-300 mt-2">{now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })} · <span className="text-white font-semibold" data-testid="display-shift">{board.shift} Shift</span> · Day {board.tour_day}</p>
        </div>
      </header>

      <main className="grid grid-cols-[2fr_1fr] gap-8 px-10 pb-10 flex-1 min-h-0">
        <section className="space-y-5 min-h-0" data-testid="display-apparatus">
          {board.apparatus.map(a => <ApparatusCard key={a.name} a={a} />)}
          {board.unseated.length > 0 && (
            <div className="rounded-2xl border border-slate-700/70 bg-slate-900/60 px-6 py-4 text-2xl text-slate-300" data-testid="display-unseated">
              <span className="text-slate-500 uppercase text-base tracking-widest mr-3">Not yet seated</span>
              {board.unseated.map(p => `${p.rank} ${p.name}`.trim()).join(' · ')}
            </div>
          )}
        </section>
        <aside className="space-y-6 min-h-0">
          <WeatherCard w={board.weather} />
          <Panel icon={Megaphone} title="Announcements" testid="display-announcements" accent="text-amber-400">
            {board.announcements.length === 0 ? <p className="text-slate-500 text-xl">Nothing posted</p>
              : board.announcements.map(x => <p key={x.id} className="text-2xl leading-snug border-l-4 border-amber-400/70 pl-4 py-1">{x.text}<span className="block text-base text-slate-500 mt-1">— {x.by}</span></p>)}
          </Panel>
          <Panel icon={UserMinus} title="Off today" testid="display-off-today" accent="text-sky-400">
            {board.off_today.length === 0 ? <p className="text-slate-500 text-xl">Full crew</p>
              : board.off_today.map((p, i) => <p key={i} className="text-2xl">{p.rank} {p.name} <span className="text-slate-400 text-xl">· {p.reason}{p.covering ? ` · ${p.covering} covering` : ''}</span></p>)}
          </Panel>
        </aside>
      </main>
      <footer className="flex items-center justify-between px-10 pb-4 text-slate-500 text-base">
        <span className="flex items-center gap-2"><Tv className="h-4 w-4" /> BC Staffing 360 · station display</span>
        <span className="flex items-center gap-2" data-testid="display-updated">{error ? <span className="text-amber-400">{error}</span> : <><RefreshCw className="h-4 w-4" /> updated {new Date(board.generated_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</>}</span>
      </footer>
    </div>
  );
}

const ApparatusCard = ({ a }) => (
  <div className="rounded-2xl border border-slate-700/70 bg-slate-900/70 px-7 py-5" data-testid={`display-rig-${a.name.replace(/\s+/g, '-')}`}>
    <div className="flex items-center justify-between">
      <h2 className="font-heading text-4xl flex items-center gap-3"><Truck className="h-8 w-8 text-red-400" />{a.name}</h2>
      {a.open_seats.length > 0 && <span className="rounded-full bg-amber-500 text-black font-bold text-lg px-4 py-1 uppercase tracking-wider animate-pulse" data-testid="display-open-seat-flag">{a.open_seats.length} seat{a.open_seats.length > 1 ? 's' : ''} to fill</span>}
    </div>
    <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-2">
      {a.riders.length === 0 && a.open_seats.length === 0 && <p className="text-2xl text-slate-500 col-span-2">No riding assignment yet</p>}
      {a.riders.map(r => (
        <p key={r.id} className="text-3xl flex items-baseline gap-3"><span className="font-heading text-red-400 min-w-[2rem]">{posLabel(r.position) || '·'}</span><span>{r.rank} <span className="font-semibold">{r.name}</span></span></p>
      ))}
      {a.open_seats.map(s => (
        <p key={s.personnel_id} className="text-3xl flex items-baseline gap-3 text-amber-300"><span className="font-heading min-w-[2rem]">{posLabel(s.position) || '·'}</span><span className="line-through decoration-2 opacity-70">{s.name}</span><span className="text-xl">{s.reason}</span></p>
      ))}
    </div>
  </div>
);

const Panel = ({ icon: Icon, title, children, testid, accent }) => (
  <div className="rounded-2xl border border-slate-700/70 bg-slate-900/70 px-6 py-5 space-y-3" data-testid={testid}>
    <h3 className={`flex items-center gap-2 uppercase tracking-[0.25em] text-base font-semibold ${accent}`}><Icon className="h-5 w-5" />{title}</h3>
    {children}
  </div>
);

const WeatherCard = ({ w }) => {
  if (!w) return null;
  return (
    <div className="rounded-2xl border border-slate-700/70 bg-slate-900/70 px-6 py-5 flex items-center gap-6" data-testid="display-weather">
      {w.icon && <img src={w.icon.startsWith('//') ? `https:${w.icon}` : w.icon} alt="" className="h-20 w-20" />}
      <div className="flex-1">
        <p className="font-heading text-6xl leading-none flex items-center gap-2"><Thermometer className="h-8 w-8 text-red-400" />{w.temp}°</p>
        <p className="text-xl text-slate-300 mt-1">{w.condition}</p>
      </div>
      <div className="text-right">
        <p className="text-3xl flex items-center justify-end gap-2"><Wind className="h-7 w-7 text-sky-400" />{w.wind_dir} {w.wind_mph} mph</p>
        <p className="text-lg text-slate-400">Humidity {w.humidity}%</p>
        {w.alerts?.length > 0 && <p className="text-lg text-amber-400 mt-1">{w.alerts[0]}</p>}
      </div>
    </div>
  );
};

const IncidentBanner = ({ inc, count }) => (
  <div className="display-incident px-10 py-4 flex items-center gap-6" data-testid="display-incident-banner">
    <Flame className="h-12 w-12 shrink-0" />
    <div className="flex-1 min-w-0">
      <p className="uppercase tracking-[0.3em] text-lg font-semibold opacity-90">Working incident{count > 1 ? `s (${count})` : ''} · {inc.type}{inc.alarm > 1 ? ` · ${inc.alarm}${['', 'st', 'nd', 'rd'][inc.alarm] || 'th'} alarm` : ''}</p>
      <p className="font-heading text-4xl truncate">{inc.address}</p>
    </div>
    <div className="text-right text-xl shrink-0">
      {inc.ic && <p>IC: <b>{inc.ic}</b></p>}
      <p className="opacity-90">{inc.our_units.length ? `Our units: ${inc.our_units.join(', ')}` : `${inc.units.length} unit${inc.units.length === 1 ? '' : 's'} assigned`}</p>
    </div>
  </div>
);

const ClaimScreen = ({ station, onClaimed }) => {
  const [code, setCode] = useState(`${station}-`);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await axios.post(`${API}/display/claim`, { code, station });
      onClaimed(r.data.token);
    } catch (ex) { setErr(ex.response?.data?.detail || 'Could not connect'); }
    finally { setBusy(false); }
  };
  return (
    <div className="display-root flex items-center justify-center" data-testid="display-claim">
      <form onSubmit={submit} className="rounded-3xl border border-slate-700 bg-slate-900/80 p-12 w-[42rem] text-center space-y-6">
        <Tv className="h-16 w-16 mx-auto text-red-400" />
        <h1 className="font-heading text-5xl">Station {station} display</h1>
        <p className="text-2xl text-slate-400">Enter the access code from your Battalion Chief. This TV stays signed in until the code is revoked.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoFocus className="w-full rounded-xl bg-black/50 border border-slate-600 px-6 py-5 text-center font-heading text-5xl tracking-[0.3em] text-white outline-none focus:border-red-400" placeholder={`${station}-XXXX`} data-testid="display-code-input" />
        {err && <p className="text-xl text-red-400" data-testid="display-claim-error">{err}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-3xl py-5 transition-colors disabled:opacity-50" data-testid="display-claim-submit">{busy ? 'Connecting…' : 'Connect this TV'}</button>
      </form>
    </div>
  );
};
