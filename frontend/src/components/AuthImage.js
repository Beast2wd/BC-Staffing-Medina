import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

// Image behind the API auth: fetched as a blob and shown via object URL; click opens full size in a new tab
export const AuthImage = ({ src, alt = '', className = '', testId }) => {
  const { api } = useAuth();
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u;
    api.get(src, { responseType: 'blob' }).then(r => { u = URL.createObjectURL(r.data); setUrl(u); }).catch(() => setUrl('error'));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [api, src]);
  if (url === 'error') return <span className={`inline-flex items-center justify-center bg-muted text-[10px] text-muted-foreground ${className}`}>photo unavailable</span>;
  if (!url) return <span className={`inline-block animate-pulse bg-muted ${className}`} />;
  return <img src={url} alt={alt} className={`cursor-zoom-in object-cover ${className}`} onClick={(e) => { e.stopPropagation(); window.open(url, '_blank'); }} data-testid={testId} />;
};
