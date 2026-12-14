import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { ModuleTile } from '../components/hub/ModuleTile';
import { Button } from '../components/ui/button';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };

// Module hub shown after every sign-in: pick a product before entering its workspace
export default function ModuleHubPage() {
  const { api, user, tenant, logout, isSuperAdmin } = useAuth();
  const { logoUrl, tenantName } = useBranding();
  const [modules, setModules] = useState(null);
  const [dept, setDept] = useState({});
  const deptLogo = dept.logo ? (dept.logo.startsWith('/') ? `${process.env.REACT_APP_BACKEND_URL}${dept.logo}` : dept.logo) : '';
  const logo = deptLogo || logoUrl;
  const name = dept.name || tenant?.name || tenantName || 'BC Staffing 360';

  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false); setModules(null);
    api.get('/modules').then(r => { setModules(r.data.modules); setDept(r.data.department || {}); }).catch(() => { setFailed(true); setModules([]); });
  }, [api]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0a0a0b] text-white" data-testid="module-hub-page">
      <div className="pointer-events-none absolute -top-40 left-1/4 h-[480px] w-[480px] rounded-full bg-red-700/20 blur-[140px]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.04]" style={{ backgroundImage: 'radial-gradient(#fff 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
      <div className="relative mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <header className="flex items-center justify-between gap-4 hub-tile">
          <div className="flex items-center gap-4 min-w-0">
            {logo && <img src={logo} alt="" className="h-14 w-14 shrink-0 object-contain sm:h-20 sm:w-20" data-testid="hub-tenant-logo" />}
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.25em] text-red-400">Department</p>
              <h1 className="font-heading text-xl font-bold uppercase leading-tight tracking-wider break-words sm:text-4xl" data-testid="hub-tenant-name">{name}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isSuperAdmin && <Button asChild variant="ghost" size="sm" className="text-zinc-300 hover:text-white" data-testid="hub-super-admin-link"><Link to="/super-admin"><ShieldCheck className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Super Admin</span></Link></Button>}
            <Button variant="ghost" size="sm" onClick={logout} className="text-zinc-300 hover:text-white" data-testid="hub-logout-btn"><LogOut className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Sign out</span></Button>
          </div>
        </header>

        <section className="mt-12 sm:mt-16 hub-tile" style={{ animationDelay: '40ms' }}>
          <p className="text-sm text-zinc-400" data-testid="hub-greeting">{greeting()}, {user?.name?.split(' ')[0] || 'there'}</p>
          <h2 className="mt-1 font-heading text-4xl font-bold uppercase tracking-wider sm:text-5xl lg:text-6xl">Choose a module</h2>
        </section>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="hub-module-grid">
          {modules === null
            ? [0, 1, 2, 3, 4, 5].map(i => <div key={i} className="h-[190px] animate-pulse rounded-2xl bg-white/[0.03]" />)
            : modules.map((m, i) => <ModuleTile key={m.id} m={m} index={i} featured={i === 0} />)}
        </div>
        {failed && <div className="mt-6 flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200" data-testid="hub-load-error">Couldn't load modules.<Button size="sm" variant="outline" onClick={load} className="border-red-400/40" data-testid="hub-retry-btn">Try again</Button></div>}
        <p className="mt-12 text-center text-xs uppercase tracking-[0.3em] text-zinc-600">BC Staffing 360 · Fire &amp; EMS Solutions</p>
      </div>
    </div>
  );
}
