import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { Mail } from 'lucide-react';

// Asks "Notify these members by email?" before a riding-assignment save; resolves true/false, or null if dismissed (cancel the save) (no prompt when the department turned these emails off)
export const useNotifyPrompt = () => {
  const { api } = useAuth();
  const [enabled, setEnabled] = useState(true);
  const [open, setOpen] = useState(null);
  const resolver = useRef(null);
  useEffect(() => { api.get('/tenants/settings/email-notifications').then(r => setEnabled(r.data.riding_assignment)).catch(() => {}); }, [api]);

  const ask = (names) => {
    if (!enabled) return Promise.resolve(false);
    return new Promise((resolve) => { resolver.current = resolve; setOpen(names || []); });
  };
  const answer = (v) => { setOpen(null); resolver.current?.(v); resolver.current = null; };

  const dialog = (
    <AlertDialog open={open !== null} onOpenChange={(o) => { if (!o && resolver.current) answer(null); }}>
      <AlertDialogContent data-testid="notify-prompt">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2"><Mail className="h-5 w-5" /> Notify these members by email?</AlertDialogTitle>
          <AlertDialogDescription>
            {open?.length ? `${open.join(', ')} will get a "Riding Assignment Updated" email.` : 'The crew on this apparatus will get a "Riding Assignment Updated" email.'} They see it in the notification bell either way.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => answer(false)} data-testid="notify-prompt-skip">Don't send</AlertDialogCancel>
          <AlertDialogAction onClick={() => answer(true)} data-testid="notify-prompt-send">Send email</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return [ask, dialog];
};
