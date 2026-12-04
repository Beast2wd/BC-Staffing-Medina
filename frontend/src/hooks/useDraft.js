import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';

const PREFIX = 'bc360-draft:';
const MAX_AGE = 7 * 24 * 3600 * 1000;
const SIG_KEYS = ['sig', 'wsig', 'on_sig', 'off_sig', 'signature', 'witness_signature', 'offgoing_sig', 'oncoming_sig'];

const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const strip = (v) => (plain(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !SIG_KEYS.includes(k))) : v);
const blank = (v) => v == null || v === '' || v === false
  || (Array.isArray(v) && v.every(blank))
  || (plain(v) && Object.values(v).every(blank));

// Old drafts (> 7 days) are dropped once per load
try {
  Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).forEach(k => {
    const d = JSON.parse(localStorage.getItem(k) || 'null');
    if (!d || Date.now() - d.at > MAX_AGE) localStorage.removeItem(k);
  });
} catch { /* storage unavailable */ }

/**
 * Keeps unsaved form entries in this browser so a reload, idle lock or closed tab never loses them.
 * key: unique per form + record (null disables). Signatures are never stored (re-sign after a reload).
 * A draft identical to how the form started is not kept. Call the returned clear() after a successful save.
 */
export const useDraft = (key, value, setValue, { silent = false } = {}) => {
  const { user } = useAuth();
  const full = key && user?.id ? `${PREFIX}${user.id}:${key}` : null;
  const readyFor = useRef(null);
  const initial = useRef(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    readyFor.current = null;
    if (!full) return;
    initial.current = JSON.stringify(strip(latest.current));
    try {
      const d = JSON.parse(localStorage.getItem(full) || 'null');
      if (d && Date.now() - d.at < MAX_AGE && !blank(d.v) && JSON.stringify(d.v) !== initial.current) {
        setValue(prev => (plain(prev) && plain(d.v) ? { ...prev, ...d.v } : d.v));
        if (!silent) toast.info('Unsaved entries restored', { id: full, description: 'Picked up where you left off.' });
      }
    } catch { /* bad draft */ }
    readyFor.current = full;
  }, [full]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!full || readyFor.current !== full) return undefined;
    const t = setTimeout(() => {
      try {
        const v = strip(value);
        if (blank(v) || JSON.stringify(v) === initial.current) localStorage.removeItem(full);
        else localStorage.setItem(full, JSON.stringify({ v, at: Date.now() }));
      } catch { /* quota */ }
    }, 300);
    return () => clearTimeout(t);
  }, [full, value]);

  return useCallback(() => { if (full) localStorage.removeItem(full); }, [full]);
};
