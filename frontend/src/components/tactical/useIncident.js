import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';

// Loads one incident and exposes `act` for every board mutation. Polls so a second iPad stays roughly in sync (Phase 3 → live sockets).
export const useIncident = (incidentId) => {
  const { api } = useAuth();
  const [incident, setIncident] = useState(null);
  const [loading, setLoading] = useState(!!incidentId);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    if (!incidentId) return;
    try { const r = await api.get(`/tactical/incidents/${incidentId}`); if (!busyRef.current) setIncident(r.data); }
    catch (e) { if (e?.response?.status === 404) toast.error('Incident not found'); }
    finally { setLoading(false); }
  }, [api, incidentId]);

  useEffect(() => { setIncident(null); setLoading(!!incidentId); load(); }, [load, incidentId]);
  useEffect(() => {
    if (!incidentId) return undefined;
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load, incidentId]);

  // act('post'|'patch'|'delete', path-after-/incidents/{id}, body)
  const act = useCallback(async (method, path, body) => {
    if (!incidentId) return null;
    busyRef.current = true; setBusy(true);
    try {
      const r = await api[method](`/tactical/incidents/${incidentId}${path}`, body);
      setIncident(r.data);
      return r.data;
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Board update failed');
      return null;
    } finally { busyRef.current = false; setBusy(false); }
  }, [api, incidentId]);

  return { incident, loading, busy, act, reload: load };
};
