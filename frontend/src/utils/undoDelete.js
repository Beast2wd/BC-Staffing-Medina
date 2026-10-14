import { toast } from 'sonner';

const pending = new Set();
const API = process.env.REACT_APP_BACKEND_URL;
// If the tab closes before the 10 s are up, fire the pending deletes anyway so the row doesn't come back.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => pending.forEach(p => p.flush()));

// Hide the row now, DELETE `path` after `ms` unless the user taps Undo on the toast.
export const deleteWithUndo = ({ api, path, label, onUndo, onDone, ms = 10000 }) => {
  let settled = false;
  const entry = {};
  const finish = () => { settled = true; pending.delete(entry); clearTimeout(timer); };
  const commit = async () => {
    if (settled) return;
    finish();
    try { await api.delete(path); onDone?.(); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Delete failed — restored'); onUndo(); }
  };
  entry.flush = () => {
    if (settled) return;
    finish();
    const token = localStorage.getItem('token');
    fetch(`${API}/api${path}`, { method: 'DELETE', keepalive: true, headers: token ? { Authorization: `Bearer ${token}` } : {} }).catch(() => {});
  };
  pending.add(entry);
  const timer = setTimeout(commit, ms);
  toast(label, {
    duration: ms,
    description: 'Deleting in 10 seconds',
    action: { label: 'Undo', onClick: () => { if (settled) return; finish(); onUndo(); toast.success('Restored'); } },
  });
};
