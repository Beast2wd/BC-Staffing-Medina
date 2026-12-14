import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Lock } from 'lucide-react';
import { moduleIcon } from './moduleIcons';

// One product tile on the module hub; locked tiles are visible but can't be opened
export const ModuleTile = ({ m, index, featured }) => {
  const navigate = useNavigate();
  const Icon = moduleIcon(m.icon);
  const open = () => {
    if (!m.can_open) return;
    if (m.link.startsWith('https://')) window.open(m.link, '_blank', 'noopener,noreferrer');
    else navigate(m.link);
  };
  return (
    <button type="button" onClick={open} disabled={!m.can_open} aria-disabled={!m.can_open}
      style={{ animationDelay: `${80 + index * 70}ms` }}
      className={`hub-tile group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-6 text-left transition-[transform,border-color,background-color] duration-300 ${featured ? 'sm:col-span-2 min-h-[220px]' : 'min-h-[190px]'} ${m.can_open ? 'border-white/10 bg-white/[0.04] hover:-translate-y-1 hover:border-red-500/60 hover:bg-white/[0.07] cursor-pointer' : 'border-white/5 bg-white/[0.02] cursor-not-allowed'}`}
      data-testid={`hub-module-${m.key}`}>
      <div className="flex items-start justify-between">
        <span className={`flex h-14 w-14 items-center justify-center rounded-xl ${m.can_open ? 'bg-red-600/15 text-red-400 group-hover:bg-red-600 group-hover:text-white' : 'bg-white/5 text-zinc-500'} transition-colors duration-300`}>
          <Icon className="h-7 w-7" />
        </span>
        {m.can_open
          ? <ArrowUpRight className="h-5 w-5 text-zinc-500 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-red-400" />
          : <span className="flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 text-[11px] uppercase tracking-wider text-zinc-400" data-testid={`hub-module-${m.key}-locked`}><Lock className="h-3 w-3" />{m.locked_reason}</span>}
      </div>
      <div className="mt-6">
        <h3 className={`font-heading text-2xl uppercase tracking-wider font-bold ${m.can_open ? 'text-white' : 'text-zinc-500'}`}>{m.name}</h3>
        {m.description && <p className={`mt-1 text-sm ${m.can_open ? 'text-zinc-400' : 'text-zinc-600'}`}>{m.description}</p>}
      </div>
    </button>
  );
};
