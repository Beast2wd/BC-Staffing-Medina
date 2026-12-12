import { useEffect, useState } from 'react';
import axios from 'axios';
import { KeyRound } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { getSubdomain } from '../../utils/tenantUtils';

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Sends the browser to the department's Okta / Entra / Google sign-in
export const startSso = async (email, subdomain) => {
  const r = await axios.post(`${API_URL}/api/auth/sso/discover`, { email, subdomain });
  window.location.assign(r.data.url);
};

// "Sign in with SSO" block on the login page (and lock screen). Hidden when no department uses SSO.
export const SsoSignIn = ({ compact = false, onStatus }) => {
  const subdomain = getSubdomain();
  const [status, setStatus] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => new URLSearchParams(window.location.search).get('sso_error') || '');

  useEffect(() => {
    axios.get(`${API_URL}/api/auth/sso/status`, { params: { subdomain } }).then(r => { setStatus(r.data); onStatus?.(r.data); }).catch(() => {});
  }, [subdomain]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!status?.enabled) return error ? <p className="text-sm text-red-400" data-testid="sso-error">{error}</p> : null;
  const go = async (e) => {
    e?.preventDefault();
    setBusy(true); setError('');
    try { await startSso(email.trim(), subdomain); } catch (err) { setError(err.response?.data?.detail || 'Could not start single sign-on'); setBusy(false); }
  };
  return (
    <form onSubmit={go} className={`space-y-3 ${compact ? '' : 'rounded-lg border border-zinc-700 bg-zinc-900/40 p-4'}`} data-testid="sso-signin">
      {!compact && <p className="text-sm font-semibold text-zinc-200">{status.required ? 'Your department signs in with single sign-on' : 'Or sign in with your department account'}</p>}
      {!subdomain && (
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Work email (e.g. name@county.org)" autoComplete="email"
          className="bg-zinc-900 border-zinc-700 text-white" data-testid="sso-email" />
      )}
      <Button type="submit" variant="outline" className="w-full" disabled={busy || (!subdomain && !email.includes('@'))} data-testid="sso-button">
        <KeyRound className="h-4 w-4 mr-2" />{busy ? 'Opening sign-in…' : `Sign in with ${status.provider || 'SSO'}`}
      </Button>
      {error && <p className="text-sm text-red-400" data-testid="sso-error">{error}</p>}
    </form>
  );
};
