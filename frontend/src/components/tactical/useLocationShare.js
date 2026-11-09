import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';

const MIN_INTERVAL_MS = 15000;   // never more often than every 15 s
const MIN_MOVE_M = 20;           // or until we've moved ~20 m (still: one ping per 60 s as a heartbeat)
const HEARTBEAT_MS = 60000;
const QUEUE_KEY = (id) => `bc360-geo-queue-${id}`;

const distM = (a, b) => {
  const R = 6371000, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

// Share this phone's GPS with the board while the page is open: throttled pings, screen wake-lock, offline queue replayed when signal returns.
export const useLocationShare = (incidentId, active) => {
  const { api } = useAuth();
  const [sharing, setSharing] = useState(false);
  const [status, setStatus] = useState('off');  // off | locating | live | queued | denied
  const [queued, setQueued] = useState(0);
  const watchRef = useRef(null);
  const lastSent = useRef(null);
  const wakeRef = useRef(null);
  const flushing = useRef(false);
  const unitRef = useRef(undefined);  // undefined = let the roster decide; '' = name only; else a unit id
  const withUnit = (p) => (unitRef.current === undefined ? p : { ...p, unit_id: unitRef.current });

  const flush = useCallback(async () => {
    if (flushing.current) return;
    const q = JSON.parse(localStorage.getItem(QUEUE_KEY(incidentId)) || '[]');
    if (!q.length) { setQueued(0); return; }
    flushing.current = true;
    const rest = [...q];
    try {
      while (rest.length) { await api.post(`/tactical/incidents/${incidentId}/locations`, rest[0]); rest.shift(); }
      setStatus('live');
    } catch { setStatus('queued'); }
    finally { localStorage.setItem(QUEUE_KEY(incidentId), JSON.stringify(rest)); setQueued(rest.length); flushing.current = false; }
  }, [api, incidentId]);

  const send = useCallback(async (ping) => {
    try { await api.post(`/tactical/incidents/${incidentId}/locations`, withUnit(ping)); setStatus('live'); if (localStorage.getItem(QUEUE_KEY(incidentId))) flush(); }
    catch (e) {
      if (e?.response?.status === 400) { toast.message('Location sharing stopped', { description: e.response.data?.detail }); return 'stop'; }
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY(incidentId)) || '[]'); q.push(ping);
      localStorage.setItem(QUEUE_KEY(incidentId), JSON.stringify(q.slice(-400))); setQueued(q.length); setStatus('queued');
    }
    return 'ok';
  }, [api, incidentId, flush]);

  const stop = useCallback(async (tell = true) => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null; lastSent.current = null;
    try { await wakeRef.current?.release(); } catch { /* ignore */ }
    wakeRef.current = null;
    setSharing(false); setStatus('off');
    if (tell) api.delete(`/tactical/incidents/${incidentId}/locations/me`).catch(() => {});
  }, [api, incidentId]);

  const start = useCallback(() => {
    if (!navigator.geolocation) { toast.error('This device has no GPS access in the browser'); return; }
    setSharing(true); setStatus('locating');
    navigator.wakeLock?.request('screen').then(l => { wakeRef.current = l; }).catch(() => {});
    watchRef.current = navigator.geolocation.watchPosition(async (pos) => {
      const now = Date.now();
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, heading: pos.coords.heading, speed: pos.coords.speed, at: new Date(pos.timestamp).toISOString() };
      const prev = lastSent.current;
      if (prev && now - prev.t < MIN_INTERVAL_MS) return;
      if (prev && distM(prev, p) < MIN_MOVE_M && now - prev.t < HEARTBEAT_MS) return;
      lastSent.current = { ...p, t: now };
      if (await send(p) === 'stop') stop(false);
    }, (err) => { setStatus(err.code === 1 ? 'denied' : 'queued'); if (err.code === 1) { toast.error('Location permission denied', { description: deniedHelp(), duration: 20000 }); stop(false); } },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }, [send, stop]);

  function deniedHelp() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!ios) return 'Allow location for this site in your browser settings, then try again.';
    const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    if (standalone) return 'iPhone/iPad: Settings → Privacy & Security → Location Services → ON, then find this app in the list and set it to "While Using the App". Reopen the app and tap Share again.';
    return 'iPhone/iPad: Settings → Privacy & Security → Location Services → ON, and set "Safari Websites" to "While Using the App" (not Never). Then in Safari tap AA → Website Settings → Location → Allow, reload and tap Share again. Private Browsing tabs always deny location.';
  }

  useEffect(() => { if (!active && sharing) stop(true); }, [active, sharing, stop]);
  useEffect(() => { const on = () => sharing && flush(); window.addEventListener('online', on); return () => window.removeEventListener('online', on); }, [sharing, flush]);
  useEffect(() => { const re = () => { if (sharing && document.visibilityState === 'visible' && !wakeRef.current) navigator.wakeLock?.request('screen').then(l => { wakeRef.current = l; }).catch(() => {}); }; document.addEventListener('visibilitychange', re); return () => document.removeEventListener('visibilitychange', re); }, [sharing]);
  useEffect(() => () => { if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current); wakeRef.current?.release?.(); }, []);

  // "Riding as" — relabel my dot now and for every following ping
  const setUnit = useCallback((unitId) => {
    unitRef.current = unitId;
    const p = lastSent.current;
    if (sharing && p) send({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, heading: p.heading, speed: p.speed, at: p.at });
  }, [sharing, send]);

  return { sharing, status, queued, start, stop: () => stop(true), setUnit };
};
