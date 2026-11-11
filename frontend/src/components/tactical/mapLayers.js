import * as maplibregl from 'maplibre-gl';

export const BASEMAPS = {
  topo: { label: 'Topo', tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}'], attribution: 'USGS The National Map' },
  imagery: { label: 'Aerial', tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'], attribution: 'USGS The National Map' },
};

export const MARKERS = {
  lookout: { label: 'Lookout', glyph: 'L', color: '#38bdf8' }, escape_route: { label: 'Escape route', glyph: 'E', color: '#4ade80' }, safety_zone: { label: 'Safety zone', glyph: 'S', color: '#22c55e' },
  anchor: { label: 'Anchor point', glyph: 'A', color: '#f59e0b' }, drop_point: { label: 'Drop point', glyph: 'DP', color: '#a78bfa' }, origin: { label: 'Origin', glyph: 'O', color: '#ef4444' },
  spot_fire: { label: 'Spot fire', glyph: '✦', color: '#f97316' }, hazard: { label: 'Hazard', glyph: '!', color: '#facc15' }, water: { label: 'Water source', glyph: 'W', color: '#60a5fa' }, helispot: { label: 'Helispot', glyph: 'H', color: '#e5e7eb' },
};

export const DIVISION_COLORS = ['#f97316', '#38bdf8', '#a78bfa', '#4ade80', '#f472b6', '#facc15', '#2dd4bf', '#fb7185'];

export const styleFor = (key) => ({
  version: 8,
  sources: { base: { type: 'raster', tiles: BASEMAPS[key].tiles.map(t => `cached://${t}`), tileSize: 256, attribution: BASEMAPS[key].attribution, maxzoom: 16 } },
  layers: [{ id: 'base', type: 'raster', source: 'base' }],
});

const WIND_DIRS = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
// "SW 12 G 20 mph" → { from: 225, text }. Wind FROM the SW blows toward the NE; the arrow shows where it is going.
export const parseWind = (txt) => { const m = /^\s*([NSEW]{1,3})\b/i.exec(txt || ''); const from = m ? WIND_DIRS[m[1].toUpperCase()] : null; return from == null ? null : { from, to: (from + 180) % 360, text: txt }; };

// Add (or refresh) the overlay sources/layers on a loaded map
export const ensureOverlays = (map) => {
  const empty = { type: 'FeatureCollection', features: [] };
  if (!map.getSource('perims')) {
    map.addSource('perims', { type: 'geojson', data: empty });
    map.addLayer({ id: 'perims-fill', type: 'fill', source: 'perims', paint: { 'fill-color': '#ef4444', 'fill-opacity': 0.18 } });
    map.addLayer({ id: 'perims-line', type: 'line', source: 'perims', paint: { 'line-color': '#dc2626', 'line-width': 2 } });
  }
  if (!map.getSource('hotspots')) {
    map.addSource('hotspots', { type: 'geojson', data: empty });
    map.addLayer({ id: 'hotspots', type: 'circle', source: 'hotspots', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'frp'], 0, 5, 50, 10, 200, 16], 'circle-color': ['interpolate', ['linear'], ['get', 'frp'], 0, '#fbbf24', 30, '#f97316', 100, '#dc2626'], 'circle-opacity': 0.75, 'circle-stroke-color': '#7f1d1d', 'circle-stroke-width': 1 } });
  }
  if (!map.getSource('trails')) {
    map.addSource('trails', { type: 'geojson', data: empty });
    map.addLayer({ id: 'trails', type: 'line', source: 'trails', paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-opacity': 0.8 } });
  }
};

export const crewEl = (loc, color, isMe) => {
  const el = document.createElement('div');
  el.className = 'bc-crew-dot';
  el.dataset.testid = `map-crew-${loc.user_id}`;
  el.innerHTML = `<span class="dot" style="background:${loc.stale ? '#6b7280' : color};${isMe ? 'box-shadow:0 0 0 3px #fff' : ''}"></span><span class="lbl">${loc.unit?.name || loc.name}</span>`;
  return el;
};

export const markerEl = (m) => {
  const d = MARKERS[m.type] || { glyph: '?', color: '#999' };
  const el = document.createElement('div');
  el.className = 'bc-map-marker';
  el.dataset.testid = `map-marker-${m.id}`;
  el.style.setProperty('--c', d.color);
  el.innerHTML = `<span class="pin">${d.glyph}</span>${m.label ? `<span class="lbl">${m.label}</span>` : ''}`;
  return el;
};

export const popupHtml = (title, rows) => `<div class="bc-popup"><b>${title}</b>${rows.filter(Boolean).map(r => `<div>${r}</div>`).join('')}</div>`;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const headingTo = ([lng1, lat1], [lng2, lat2]) => {
  const toRad = (d) => d * Math.PI / 180, dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const mi = 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const brg = (Math.atan2(Math.sin(dLng) * Math.cos(toRad(lat2)), Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng)) * 180 / Math.PI + 360) % 360;
  return { mi: mi < 10 ? Math.round(mi * 10) / 10 : Math.round(mi), dir: COMPASS[Math.round(brg / 45) % 8] };
};
export { maplibregl };
