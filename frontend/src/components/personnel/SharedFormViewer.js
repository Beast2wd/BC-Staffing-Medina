import { useEffect, useMemo, useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { FormViewer } from '../tactical/IcsFormsDialog';

// Shared ICS form editor: live-merge with other editors, lock/unlock by the sharer or an officer.
export const SharedFormViewer = ({ docId, onBack, fullPage = true }) => {
  const { api } = useAuth();
  const [doc, setDoc] = useState(null);
  useEffect(() => { api.get(`/tactical/shared-ics-forms/${docId}`).then(r => setDoc(r.data)).catch(() => toast.error('Shared form not found')); }, [api, docId]);
  const urls = useMemo(() => doc ? { pdf: `/tactical/ics-forms-catalog/${doc.code}/pdf`, values: `/tactical/shared-ics-forms/${docId}`, filled: `/tactical/shared-ics-forms/${docId}/filled.pdf`, attachments: `/tactical/ics-attachments/shared/${docId}` } : null, [doc, docId]);
  const toggleLock = async () => {
    try { const r = await api.post(`/tactical/shared-ics-forms/${docId}/lock`, { locked: !doc.locked }); setDoc(d => ({ ...d, ...r.data })); toast.success(r.data.locked ? `ICS ${doc.code} locked` : `ICS ${doc.code} unlocked`); return r.data; }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not change the lock'); return null; }
  };
  if (!doc) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  return (
    <div className="space-y-2">
      <p className="text-sm text-sky-300" data-testid="shared-viewer-incident"><Users className="mr-1 inline h-4 w-4" />{doc.incident_label} · shared by {doc.created_by}</p>
      <FormViewer form={{ code: doc.code, title: doc.title }} urls={urls} onBack={onBack} api={api} fullPage={fullPage} patch poll
        locked={!!doc.board_locked} lockedReason={doc.board_locked ? 'Command board locked — read only' : null}
        onToggleLock={doc.can_lock ? toggleLock : null} />
    </div>
  );
};
