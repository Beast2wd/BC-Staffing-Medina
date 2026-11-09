import { addProtocol } from 'maplibre-gl';
import { BASEMAPS } from './mapLayers';

// Offline basemap tiles: a `cached://` protocol serves USGS tiles from Cache Storage first, network second (and stores what it fetches).
const CACHE = 'bc360-map-tiles-v1';
const META_KEY = (id) => `bc360-offline-area-${id}`;
export const PROTOCOL = 'cached';
export const cachedTiles = (key) => BASEMAPS[key].tiles.map(t => `${PROTOCOL}://${t}`);

let installed = false;
export const installTileProtocol = () => {
  if (installed) return;
  installed = true;
  addProtocol(PROTOCOL, async (params, abort) => {
    const url = params.url.replace(`${PROTOCOL}://`, '');
    const cache = await caches.open(CACHE).catch(() => null);
    const hit = cache && await cache.match(url);
    if (hit) return { data: await hit.arrayBuffer() };
    const res = await fetch(url, { signal: abort?.signal });
    if (!res.ok) throw new Error(`Tile ${res.status}`);
    if (cache) cache.put(url, res.clone()).catch(() => {});  // opportunistic: anything viewed online is available offline later
    return { data: await res.arrayBuffer() };
  });
};

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };

// Every tile URL covering a square of ±radiusKm around center for the given zooms and basemaps
export const tileUrls = (center, radiusKm, zooms, keys) => {
  const [lng, lat] = center;
  const dLat = radiusKm / 111, dLng = radiusKm / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  const urls = [];
  zooms.forEach(z => {
    const x0 = lon2x(lng - dLng, z), x1 = lon2x(lng + dLng, z), y0 = lat2y(lat + dLat, z), y1 = lat2y(lat - dLat, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) keys.forEach(k => urls.push(BASEMAPS[k].tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y)));
  });
  return urls;
};
export const estimateMB = (count) => (count * 0.022).toFixed(0);  // USGS tiles average ~20–25 KB

export const downloadArea = async ({ center, radiusKm, zooms, keys, onProgress, signal }) => {
  const urls = tileUrls(center, radiusKm, zooms, keys);
  const cache = await caches.open(CACHE);
  await navigator.storage?.persist?.().catch(() => {});
  let done = 0, failed = 0, i = 0;
  const worker = async () => {
    while (i < urls.length) {
      if (signal?.aborted) return;
      const url = urls[i++];
      try {
        if (!(await cache.match(url))) { const r = await fetch(url, { signal }); if (r.ok) await cache.put(url, r); else failed++; }
      } catch { if (signal?.aborted) return; failed++; }
      done++; onProgress?.({ done, total: urls.length, failed });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { total: urls.length, failed };
};

export const readMeta = (incidentId) => { try { return JSON.parse(localStorage.getItem(META_KEY(incidentId)) || 'null'); } catch { return null; } };
export const writeMeta = (incidentId, meta) => localStorage.setItem(META_KEY(incidentId), JSON.stringify(meta));
export const clearMeta = (incidentId) => localStorage.removeItem(META_KEY(incidentId));
export const cacheStats = async () => {
  const cache = await caches.open(CACHE).catch(() => null);
  const keys = cache ? await cache.keys() : [];
  const est = await navigator.storage?.estimate?.().catch(() => null);
  return { tiles: keys.length, usageMB: est ? (est.usage / 1048576).toFixed(0) : null, quotaMB: est ? (est.quota / 1048576).toFixed(0) : null };
};
export const clearTileCache = async () => { await caches.delete(CACHE); };
