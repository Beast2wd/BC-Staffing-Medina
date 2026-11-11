import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Flame, Layers, LocateFixed, MapPin, Navigation, Satellite, Trash2, Wind, X } from 'lucide-react';
import { Button } from '../ui/button';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useWebSocket } from '../../contexts/WebSocketContext';
import { fmtClock } from './tacticalUtils';
import { useLocationShare } from './useLocationShare';
import { BASEMAPS, DIVISION_COLORS, MARKERS, crewEl, ensureOverlays, headingTo, maplibregl, markerEl, parseWind, popupHtml, styleFor } from './mapLayers';
import { installTileProtocol } from './tileCache';
import { OfflineTiles } from './OfflineTiles';

const Tog = ({ on, onClick, children, testid, title }) => (
  <button type="button" onClick={onClick} title={title} data-testid={testid} data-on={on ? '1' : '0'} className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition-colors ${on ? 'border-orange-400 bg-orange-500/20 text-orange-100' : 'border-zinc-700 text-muted-foreground hover:border-zinc-500'}`}>{children}</button>
);

// Live wildland map: USGS topo/aerial, NIFC perimeters, FIRMS heat, LCES markers, crew GPS dots with trails (Phase 1 + 2).
export const WildlandMap = ({ incident, act, viewOnly }) => {
  const { api, user } = useAuth();
  const { lastMessage } = useWebSocket();
  const box = useRef(null); const map = useRef(null);
  const crewMarkers = useRef({}); const lcesMarkers = useRef({});
  const [ready, setReady] = useState(false);
  const [base, setBase] = useState('topo');
  const [show, setShow] = useState({ perims: true, hotspots: true, trails: true });
  const [placing, setPlacing] = useState(null);
  const [ridingAs, setRidingAs] = useState('auto');
  const [locs, setLocs] = useState([]);
  const [feeds, setFeeds] = useState({ perims: null, hotspots: null });
  const active = incident.status === 'active';
  const share = useLocationShare(incident.id, active);
  const center = useMemo(() => incident.latitude && incident.longitude ? [incident.longitude, incident.latitude] : null, [incident.latitude, incident.longitude]);
  const wind = parseWind((incident.brush?.weather_log || []).slice(-1)[0]?.wind);
  const groupColor = useMemo(() => Object.fromEntries((incident.groups || []).map((g, i) => [g.id, DIVISION_COLORS[i % DIVISION_COLORS.length]])), [incident.groups]);

  // --- map boot ---
  useEffect(() => {
    if (!box.current || map.current) return;
    installTileProtocol();
    const m = new maplibregl.Map({ container: box.current, style: styleFor('topo'), center: center || [-98.5, 39.8], zoom: center ? 13 : 4, attributionControl: { compact: true } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }));
    m.on('load', () => { ensureOverlays(m); setReady(true); });
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const swapBase = (key) => { setBase(key); const m = map.current; if (!m) return; m.setStyle(styleFor(key)); m.once('style.load', () => { ensureOverlays(m); m.getSource('perims')?.setData(feeds.perims || { type: 'FeatureCollection', features: [] }); m.getSource('hotspots')?.setData(feeds.hotspots || { type: 'FeatureCollection', features: [] }); setTrails(locs); applyVisibility(m, show); }); };
  const applyVisibility = (m, s) => { [['perims-fill', s.perims], ['perims-line', s.perims], ['hotspots', s.hotspots], ['trails', s.trails]].forEach(([id, on]) => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')); };
  useEffect(() => { if (ready && map.current) applyVisibility(map.current, show); }, [show, ready]);

  // --- public feeds around the incident ---
  const loadFeeds = useCallback(async () => {
    if (!center) return;
    const params = { lat: center[1], lng: center[0], km: 120 };
    const [p, h] = await Promise.allSettled([api.get('/tactical/geo/perimeters', { params }), api.get('/tactical/geo/hotspots', { params })]);
    setFeeds({ perims: p.status === 'fulfilled' ? p.value.data : null, hotspots: h.status === 'fulfilled' ? h.value.data : null });
  }, [api, center]);
  useEffect(() => { loadFeeds(); const t = setInterval(loadFeeds, 600000); return () => clearInterval(t); }, [loadFeeds]);
  useEffect(() => { const m = map.current; if (!ready || !m) return; m.getSource('perims')?.setData(feeds.perims || { type: 'FeatureCollection', features: [] }); m.getSource('hotspots')?.setData(feeds.hotspots?.features ? feeds.hotspots : { type: 'FeatureCollection', features: [] }); }, [feeds, ready]);

  // --- crew positions: initial + live ---
  useEffect(() => { api.get(`/tactical/incidents/${incident.id}/locations`).then(r => setLocs(r.data)).catch(() => {}); const t = setInterval(() => api.get(`/tactical/incidents/${incident.id}/locations`).then(r => setLocs(r.data)).catch(() => {}), 30000); return () => clearInterval(t); }, [api, incident.id]);
  useEffect(() => {
    if (!lastMessage || lastMessage.incident_id !== incident.id) return;
    if (lastMessage.type === 'tactical_location') setLocs(ls => [...ls.filter(l => l.user_id !== lastMessage.location.user_id), lastMessage.location]);
    if (lastMessage.type === 'tactical_location_stop') setLocs(ls => ls.map(l => l.user_id === lastMessage.user_id ? { ...l, sharing: false } : l));
  }, [lastMessage, incident.id]);
  const setTrails = (ls) => { map.current?.getSource('trails')?.setData({ type: 'FeatureCollection', features: ls.filter(l => l.trail?.length > 1 && l.sharing !== false).map(l => ({ type: 'Feature', properties: { color: groupColor[l.unit?.group_id] || '#f97316' }, geometry: { type: 'LineString', coordinates: l.trail.map(p => [p.lng, p.lat]) } })) }); };
  useEffect(() => {
    const m = map.current; if (!ready || !m) return;
    const seen = new Set();
    for (const l of locs) {
      if (l.sharing === false || !l.last) continue;
      seen.add(l.user_id);
      const color = groupColor[l.unit?.group_id] || '#f97316';
      const el = crewEl(l, color, l.user_id === user?.id);
      const html = popupHtml(l.unit?.name ? `${l.unit.name} · ${l.name}` : l.name, [`Last ping ${fmtClock(l.last.at)}${l.stale ? ' · <span style="color:#f87171">stale</span>' : ''}`, l.last.accuracy && `±${Math.round(l.last.accuracy)} m`, l.last.speed > 0.5 && `${(l.last.speed * 2.237).toFixed(0)} mph`]);
      if (crewMarkers.current[l.user_id]) { crewMarkers.current[l.user_id].setLngLat([l.last.lng, l.last.lat]).getElement().replaceWith(el); crewMarkers.current[l.user_id].remove(); }
      crewMarkers.current[l.user_id] = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([l.last.lng, l.last.lat]).setPopup(new maplibregl.Popup({ offset: 12 }).setHTML(html)).addTo(m);
    }
    Object.keys(crewMarkers.current).forEach(k => { if (!seen.has(k)) { crewMarkers.current[k].remove(); delete crewMarkers.current[k]; } });
    setTrails(locs);
  }, [locs, ready, groupColor, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- LCES markers ---
  useEffect(() => {
    const m = map.current; if (!ready || !m) return;
    const list = incident.map_markers || [];
    Object.keys(lcesMarkers.current).forEach(k => { if (!list.find(x => x.id === k)) { lcesMarkers.current[k].remove(); delete lcesMarkers.current[k]; } });
    list.forEach(mk => {
      if (lcesMarkers.current[mk.id]) return;
      const popup = new maplibregl.Popup({ offset: 14 }).setHTML(popupHtml(`${MARKERS[mk.type]?.label || mk.type}${mk.label ? ` — ${mk.label}` : ''}`, [`${fmtClock(mk.at)} · ${mk.by}`, !viewOnly && active && `<button class="bc-popup-del" data-id="${mk.id}" data-testid="map-marker-delete-${mk.id}">Remove</button>`]));
      popup.on('open', () => { popup.getElement()?.querySelector('.bc-popup-del')?.addEventListener('click', () => { popup.remove(); act('delete', `/markers/${mk.id}`); }); });
      lcesMarkers.current[mk.id] = new maplibregl.Marker({ element: markerEl(mk), anchor: 'bottom' }).setLngLat([mk.lng, mk.lat]).setPopup(popup).addTo(m);
    });
  }, [incident.map_markers, ready, viewOnly, active, act]);
  useEffect(() => {
    const m = map.current; if (!ready || !m) return;
    const onClick = async (e) => { if (!placing) return; const label = window.prompt(`${MARKERS[placing].label} — label (optional)`, '') ; if (label === null) return; await act('post', '/markers', { type: placing, lat: e.lngLat.lat, lng: e.lngLat.lng, label }); setPlacing(null); };
    m.on('click', onClick); m.getCanvas().style.cursor = placing ? 'crosshair' : '';
    return () => m.off('click', onClick);
  }, [placing, ready, act]);

  const recenter = () => { const m = map.current; if (!m) return; if (center) m.flyTo({ center, zoom: 13 }); else if (locs.length) m.flyTo({ center: [locs[0].last.lng, locs[0].last.lat], zoom: 13 }); else toast.message('Set the incident address to center the map'); };
  const fitAll = () => { const m = map.current; const pts = locs.filter(l => l.sharing !== false).map(l => [l.last.lng, l.last.lat]); if (!m || !pts.length) return; const b = pts.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0])); if (center) b.extend(center); m.fitBounds(b, { padding: 60, maxZoom: 15 }); };
  const live = locs.filter(l => l.sharing !== false && !l.stale).length, stale = locs.filter(l => l.sharing !== false && l.stale).length;

  const heatFeats = feeds.hotspots?.features || [];
  const nearestHeat = center && heatFeats.length ? heatFeats.map(f => headingTo(center, f.geometry.coordinates)).sort((a, b) => a.mi - b.mi)[0] : null;
  const fitHeat = () => {
    const m = map.current; if (!m || !heatFeats.length) return;
    setShow(s => ({ ...s, hotspots: true }));
    const b = new maplibregl.LngLatBounds(); if (center) b.extend(center); heatFeats.forEach(f => b.extend(f.geometry.coordinates));
    m.fitBounds(b, { padding: 60, maxZoom: 13, duration: 800 });
  };
  useEffect(() => {
    const m = map.current; if (!ready || !m) return;
    const onClick = (e) => {
      const f = e.features?.[0]; if (!f) return;
      const p = f.properties, [lng, lat] = f.geometry.coordinates;
      const d = center ? headingTo(center, [lng, lat]) : null;
      const hhmm = String(p.time || '').padStart(4, '0');
      new maplibregl.Popup({ closeButton: false, maxWidth: '240px' }).setLngLat([lng, lat])
        .setHTML(`<div style="font:12px/1.4 system-ui;color:#111"><b>Satellite heat detection</b><br/>${p.satellite || 'VIIRS'} · ${p.date || ''} ${hhmm.slice(0, 2)}:${hhmm.slice(2)} UTC<br/>Fire power ${Number(p.frp || 0).toFixed(1)} MW · confidence ${p.confidence || '—'}${d ? `<br/>${d.mi} mi ${d.dir} of the incident` : ''}</div>`)
        .addTo(m);
    };
    const enter = () => { m.getCanvas().style.cursor = 'pointer'; }, leave = () => { m.getCanvas().style.cursor = ''; };
    m.on('click', 'hotspots', onClick); m.on('mouseenter', 'hotspots', enter); m.on('mouseleave', 'hotspots', leave);
    return () => { m.off('click', 'hotspots', onClick); m.off('mouseenter', 'hotspots', enter); m.off('mouseleave', 'hotspots', leave); };
  }, [ready, center]);

  return (
    <div className="space-y-2" data-testid="wildland-map">
      <div className="flex flex-wrap items-center gap-1.5">
        <Tog on={base === 'topo'} onClick={() => swapBase('topo')} testid="map-base-topo" title="USGS topographic"><Layers className="h-3.5 w-3.5" /> {BASEMAPS.topo.label}</Tog>
        <Tog on={base === 'imagery'} onClick={() => swapBase('imagery')} testid="map-base-imagery" title="USGS aerial imagery"><Satellite className="h-3.5 w-3.5" /> {BASEMAPS.imagery.label}</Tog>
        <span className="mx-1 h-5 w-px bg-zinc-700" />
        <Tog on={show.perims} onClick={() => setShow(s => ({ ...s, perims: !s.perims }))} testid="map-layer-perims" title="NIFC current fire perimeters"><Flame className="h-3.5 w-3.5" /> Perimeters{feeds.perims ? ` (${feeds.perims.features.length})` : ''}</Tog>
        <Tog on={show.hotspots} onClick={() => setShow(s => ({ ...s, hotspots: !s.hotspots }))} testid="map-layer-hotspots" title="NASA FIRMS VIIRS heat detections within 75 mi, last 24 h">🛰 Heat{feeds.hotspots?.available === false ? ' (key needed)' : feeds.hotspots ? ` (${feeds.hotspots.features.length}${nearestHeat ? ` · nearest ${nearestHeat.mi} mi ${nearestHeat.dir}` : ''})` : ''}</Tog>
        {feeds.hotspots?.features?.length > 0 && <Tog onClick={fitHeat} testid="map-fit-heat" title="Zoom out so every heat detection is on screen"><Flame className="h-3.5 w-3.5" /> Zoom to heat</Tog>}
        <Tog on={show.trails} onClick={() => setShow(s => ({ ...s, trails: !s.trails }))} testid="map-layer-trails"><Navigation className="h-3.5 w-3.5" /> Trails</Tog>
        <span className="mx-1 h-5 w-px bg-zinc-700" />
        <Tog onClick={recenter} testid="map-recenter" title="Center on the incident"><Crosshair className="h-3.5 w-3.5" /> Incident</Tog>
        <Tog onClick={fitAll} testid="map-fit-crews" title="Fit every crew on screen"><LocateFixed className="h-3.5 w-3.5" /> Crews</Tog>
        <OfflineTiles incidentId={incident.id} center={center} />
        <span className="ml-auto flex items-center gap-2">
          {wind && <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/50 bg-sky-950/40 px-2 py-1 text-xs text-sky-200" data-testid="map-wind" title="Arrow shows where the wind is blowing to"><Wind className="h-3.5 w-3.5" /><span style={{ display: 'inline-block', transform: `rotate(${wind.to}deg)` }}>↑</span> {wind.text}</span>}
          {active && (
            <select value={ridingAs} onChange={(e) => { setRidingAs(e.target.value); share.setUnit(e.target.value === 'auto' ? undefined : e.target.value === 'me' ? '' : e.target.value); }} title="What my dot is labelled" data-testid="map-riding-as"
              className="h-8 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-foreground">
              <option value="auto">Riding as: today's rig</option>
              {(incident.units || []).filter(u => u.status !== 'released').map(u => <option key={u.id} value={u.id}>{u.agency ? `${u.agency} ` : ''}{u.name}</option>)}
              <option value="me">Just my name</option>
            </select>
          )}
          {active && (share.sharing
            ? <Button size="sm" onClick={share.stop} className="h-8 bg-emerald-700 hover:bg-emerald-600" data-testid="map-share-stop" data-status={share.status}><span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-white" /> Sharing{share.status === 'queued' ? ` · ${share.queued} queued` : share.status === 'locating' ? ' · locating…' : ''} <X className="ml-2 h-3.5 w-3.5" /></Button>
            : <Button size="sm" variant="outline" onClick={share.start} className="h-8 border-emerald-500/60 text-emerald-300 hover:bg-emerald-500/10" data-testid="map-share-start"><MapPin className="h-3.5 w-3.5 mr-1" /> Share my location</Button>)}
        </span>
      </div>
      {!viewOnly && active && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="map-marker-tools">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">LCES · tap a type, then tap the map</span>
          {Object.entries(MARKERS).map(([k, d]) => <Tog key={k} on={placing === k} onClick={() => setPlacing(placing === k ? null : k)} testid={`map-place-${k}`}><span className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-black" style={{ background: d.color }}>{d.glyph}</span> {d.label}</Tog>)}
          {placing && <Tog on onClick={() => setPlacing(null)} testid="map-place-cancel"><X className="h-3.5 w-3.5" /> Cancel</Tog>}
        </div>
      )}
      <div className="relative">
        <div ref={box} className="h-[460px] w-full overflow-hidden rounded-xl border border-zinc-700" data-testid="map-canvas" />
        <div className="pointer-events-none absolute left-2 top-2 flex flex-col gap-1 text-[11px]">
          <span className="rounded bg-black/70 px-2 py-1 text-white" data-testid="map-crew-count">{live} live · {stale} stale · {(incident.map_markers || []).length} markers</span>
          {!center && <span className="rounded bg-amber-900/80 px-2 py-1 text-amber-100">No incident coordinates — set the address to center the map</span>}
          {feeds.perims?.source && <span className="rounded bg-black/60 px-2 py-0.5 text-zinc-300">{feeds.perims.source}{feeds.hotspots?.source ? ` · ${feeds.hotspots.source}` : ''}</span>}
        </div>
        {(incident.map_markers || []).length > 0 && (
          <div className="absolute bottom-6 left-2 max-h-40 space-y-0.5 overflow-y-auto rounded bg-black/70 p-1.5 text-[11px]" data-testid="map-marker-list">
            {(incident.map_markers || []).map(mk => (
              <div key={mk.id} className="flex items-center gap-1.5 text-white">
                <button type="button" onClick={() => map.current?.flyTo({ center: [mk.lng, mk.lat], zoom: 15 })} className="inline-flex items-center gap-1.5 hover:underline" data-testid={`map-marker-go-${mk.id}`}><span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold text-black" style={{ background: MARKERS[mk.type]?.color }}>{MARKERS[mk.type]?.glyph}</span>{MARKERS[mk.type]?.label}{mk.label ? ` — ${mk.label}` : ''}</button>
                {!viewOnly && active && <button type="button" onClick={() => act('delete', `/markers/${mk.id}`)} className="text-zinc-400 hover:text-red-400" data-testid={`map-marker-remove-${mk.id}`}><Trash2 className="h-3 w-3" /></button>}
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">Sharing works while this page is open on the phone (screen stays awake). Pings queue without signal and send when coverage returns. Dots turn gray after 2 minutes without a ping. Heat = satellite detections within 75 mi of the incident (24 h) — zoom out or tap “Zoom to heat” to see them.</p>
    </div>
  );
};
