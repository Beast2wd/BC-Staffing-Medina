import { useState } from 'react';
import axios from 'axios';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Loader2, MailCheck, RotateCw } from 'lucide-react';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Second sign-in step: 6-digit code emailed to admins / controlled-log deleters
export const EmailCodeStep = ({ challenge, onVerified, onCancel }) => {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState(challenge);

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await axios.post(`${API}/auth/verify-code`, { code_id: info.code_id, code });
      await onVerified(r.data);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not verify the code');
      setCode('');
    } finally { setBusy(false); }
  };

  const resend = async () => {
    try {
      const r = await axios.post(`${API}/auth/resend-code`, { code_id: info.code_id });
      setInfo({ ...info, ...r.data });
      toast.success(r.data.reused ? `A code was just sent to ${r.data.email_hint}; check your email` : `New code sent to ${r.data.email_hint}`);
    } catch (err) { toast.error(err.response?.data?.detail || 'Could not resend'); }
  };

  return (
    <form onSubmit={verify} className="space-y-4" data-testid="email-code-step">
      <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-3">
        <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
        <p className="text-sm">We emailed a 6-digit security code to <b data-testid="email-code-hint">{info.email_hint}</b>. Enter it to finish signing in.</p>
      </div>
      <Input inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} placeholder="000000" value={code}
        onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className="text-center text-2xl tracking-[0.5em]" data-testid="email-code-input" />
      <Button type="submit" className="w-full" disabled={busy || code.length !== 6} data-testid="email-code-verify">
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Verify and sign in
      </Button>
      <div className="flex justify-between text-xs">
        <button type="button" onClick={resend} className="flex items-center gap-1 text-muted-foreground hover:text-foreground" data-testid="email-code-resend"><RotateCw className="h-3 w-3" /> Send a new code</button>
        <button type="button" onClick={onCancel} className="text-muted-foreground hover:text-foreground" data-testid="email-code-cancel">Back</button>
      </div>
    </form>
  );
};
