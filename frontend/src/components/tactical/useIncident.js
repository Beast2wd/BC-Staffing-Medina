import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useWebSocket } from '../../contexts/WebSocketContext';

// Loads one incident and exposes `act` for every board mutation. Polls so a second iPad stays roughly in sync (Phase 3 → live sockets).
export const useIncident = (incidentId) => {
  const { api } = useAuth();
  const { lastMessage } = useWebSocket();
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
    const t = setInterval(load, 30000); // safety net; live updates arrive over the socket
    return () => clearInterval(t);
  }, [load, incidentId]);
  // Live multi-device sync: any officer's change to this board is pushed to everyone in the tenant
  useEffect(() => { if (lastMessage?.type === 'tactical_update' && lastMessage.incident_id === incidentId) load(); }, [lastMessage, incidentId, load]);

  // act('post'|'patch'|'delete', path-after-/incidents/{id}, body)
  const act = useCallback(async (method, path, body) => {
    if (!incidentId) return null;
    busyRef.current = true; setBusy(true);
    try {
      const r = await api[method](`/tactical/incidents/${incidentId}${path}`, body);
      setIncident(r.data);
      return r.data;
    } catch (e) {
      const offline = !navigator.onLine || !e?.response || e.response.status === 503;
      toast.error(offline ? 'No signal — change not saved' : (e?.response?.data?.detail || 'Board update failed'), offline ? { description: 'The board is read-only until coverage returns. Redo the change then.' } : undefined);
      return null;
    } finally { busyRef.current = false; setBusy(false); }
  }, [api, incidentId]);

  return { incident, loading, busy, act, reload: load };
};
