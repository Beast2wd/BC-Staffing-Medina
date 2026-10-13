import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Lock, Unlock, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

// Lock a completed worksheet with a password the IC picks; unlock with that password (tenant admin may force-unlock).
export const LockDialog = ({ open, onOpenChange, incident, act }) => {
  const { user } = useAuth();
  const locked = !!incident.locked;
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = !locked && pw2.length > 0 && pw !== pw2;
  const run = async (body, path) => {
    setBusy(true);
    const ok = await act('post', path, body);
    setBusy(false);
    if (ok) { onOpenChange(false); setPw(''); setPw2(''); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm" data-testid="lock-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading uppercase tracking-wide flex items-center gap-2">{locked ? <Unlock className="h-5 w-5 text-amber-400" /> : <Lock className="h-5 w-5 text-amber-400" />} {locked ? 'Unlock worksheet' : 'Lock worksheet'}</DialogTitle>
          <DialogDescription>
            {locked ? `Locked ${incident.lock?.by ? 'by ' + incident.lock.by : ''}. Enter the IC's lock password to unlock and allow changes or reopening.`
              : 'Pick any password. Once locked, nothing on this worksheet can change and it cannot be reopened without it. There is no recovery — only a department admin can force-unlock.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Input type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder={locked ? 'Lock password' : 'Choose a lock password'} autoFocus data-testid="lock-password" onKeyDown={e => e.key === 'Enter' && locked && pw && run({ password: pw }, '/unlock')} />
          {!locked && <Input type="password" value={pw2} onChange={e => setPw2(e.target.value)} placeholder="Repeat password" data-testid="lock-password-confirm" onKeyDown={e => e.key === 'Enter' && pw.length >= 4 && pw === pw2 && run({ password: pw }, '/lock')} />}
          {mismatch && <p className="text-xs text-red-400" data-testid="lock-mismatch">Passwords don't match</p>}
        </div>
        <div className="flex items-center justify-between gap-2">
          {locked && user?.role === 'admin' ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => run({ force: true }, '/unlock')} className="text-amber-400" data-testid="lock-force-unlock-btn"><ShieldAlert className="h-4 w-4 mr-1" /> Admin force-unlock</Button>
          ) : <span />}
          {locked
            ? <Button disabled={busy || !pw} onClick={() => run({ password: pw }, '/unlock')} className="bg-amber-600 hover:bg-amber-500" data-testid="unlock-submit-btn"><Unlock className="h-4 w-4 mr-2" /> Unlock</Button>
            : <Button disabled={busy || pw.length < 4 || pw !== pw2} onClick={() => run({ password: pw }, '/lock')} className="bg-amber-600 hover:bg-amber-500" data-testid="lock-submit-btn"><Lock className="h-4 w-4 mr-2" /> Lock worksheet</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
};
