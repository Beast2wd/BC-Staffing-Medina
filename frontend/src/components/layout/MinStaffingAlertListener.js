import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useWebSocket } from '../../contexts/WebSocketContext';
import { toast } from 'sonner';
import { AlertTriangle } from 'lucide-react';

// Shows an immediate red alert when a station drops below minimum (BC/Admin only, unless they turned it off).
export const MinStaffingAlertListener = () => {
  const { api, user } = useAuth();
  const { addEventListener, isConnected } = useWebSocket();
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState(false);
  const [prefs, setPrefs] = useState(null);
  const seen = useRef(new Set()); // suppress duplicate deliveries of the same alert
  const canReceive = user && ['admin', 'battalion_chief'].includes(user.role);

  useEffect(() => {
    if (!canReceive) { setEnabled(false); return; }
    api.get('/users/me/preferences').then(r => { setPrefs(r.data); setEnabled(r.data.min_staffing_alerts !== false); }).catch(() => setEnabled(true));
    const onPref = (e) => { setPrefs(e.detail || null); setEnabled(e.detail?.min_staffing_alerts !== false); };
    window.addEventListener('min-staffing-pref-changed', onPref);
    return () => window.removeEventListener('min-staffing-pref-changed', onPref);
  }, [api, canReceive, user?.id]);

  useEffect(() => {
    if (!isConnected || !enabled) return;
    return addEventListener('min_staffing_alert', (msg) => {
      const d = msg.data || {};
      if (prefs?.min_staffing_alert_scope === 'battalion' && prefs?.my_battalion_id && d.battalion_id && d.battalion_id !== prefs.my_battalion_id) return;
      const key = `${d.station_id}|${d.date}|${d.projected}`;
      if (seen.current.has(key)) return;
      seen.current.add(key); setTimeout(() => seen.current.delete(key), 15000);
      toast.error(`${d.station} below minimum: ${d.projected} of ${d.minimum} on ${d.date}`, {
        description: d.trigger ? `Triggered by ${d.trigger}` : undefined,
        icon: <AlertTriangle className="h-4 w-4" />,
        duration: 12000,
        action: { label: 'Open', onClick: () => navigate('/battalion-chief/apparatus') },
      });
    });
  }, [isConnected, enabled, prefs, addEventListener, navigate]);

  return null;
};
