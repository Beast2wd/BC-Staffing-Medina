import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { useAuth, RETURN_KEY } from '../context/AuthContext';

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Landing page after Okta / Entra / Google: swap the one-time code for a normal session
export default function SsoCompletePage() {
  const { completeLogin } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const code = new URLSearchParams(window.location.search).get('c');
    axios.post(`${API_URL}/api/auth/sso/exchange`, { code })
      .then(r => {
        const back = localStorage.getItem(RETURN_KEY);
        completeLogin(r.data);
        navigate(back && back !== '/login' ? back : '/', { replace: true });
      })
      .catch(e => setError(e.response?.data?.detail || 'Single sign-on failed'));
  }, [completeLogin, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6" data-testid="sso-complete">
      {error ? (
        <div className="space-y-3 text-center">
          <p className="text-red-500" data-testid="sso-complete-error">{error}</p>
          <a href="/login" className="text-sm underline" data-testid="sso-complete-back">Back to sign in</a>
        </div>
      ) : <p className="text-muted-foreground">Signing you in…</p>}
    </div>
  );
}
