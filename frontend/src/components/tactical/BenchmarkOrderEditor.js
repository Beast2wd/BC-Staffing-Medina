import { useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { Label } from '../ui/label';
import { BENCH_BY_KIND, orderBench } from './BenchmarksBar';

const KINDS = [['structure', 'Structure'], ['hazmat', 'Hazmat'], ['brush', 'Brush'], ['mvc', 'MVC']];

// Department benchmark order per board type: drag (or arrow) rows; saved with the department defaults.
export const BenchmarkOrderEditor = ({ order, onChange, disabled }) => {
  const [kind, setKind] = useState('structure');
  const [dragKey, setDragKey] = useState(null);
  const list = orderBench(BENCH_BY_KIND[kind], order?.[kind]);
  const keys = list.map(b => b[0]);
  const commit = (next) => onChange({ ...(order || {}), [kind]: next });
  const move = (from, to) => {
    if (to < 0 || to >= keys.length || from === to) return;
    const next = [...keys]; const [k] = next.splice(from, 1); next.splice(to, 0, k); commit(next);
  };
  return (
    <div className="space-y-2" data-testid="benchmark-order-editor">
      <Label>Benchmark order</Label>
      <div className="flex gap-1">
        {KINDS.map(([k, label]) => <button key={k} type="button" onClick={() => setKind(k)} data-testid={`bench-order-kind-${k}`} className={`h-8 rounded-md border px-3 font-heading text-xs uppercase tracking-wide ${kind === k ? 'bg-fuchsia-600 border-fuchsia-500 text-white' : 'border-input hover:bg-muted'}`}>{label}</button>)}
      </div>
      <ol className="divide-y rounded-md border" data-testid={`bench-order-list-${kind}`}>
        {list.map(([key, label], i) => (
          <li key={key} draggable={!disabled} onDragStart={() => setDragKey(key)} onDragOver={e => e.preventDefault()} onDrop={() => { if (dragKey) move(keys.indexOf(dragKey), i); setDragKey(null); }}
            className={`flex items-center gap-2 px-2 py-1.5 text-sm ${dragKey === key ? 'opacity-50' : ''}`} data-testid={`bench-order-item-${key}`}>
            <GripVertical className="h-4 w-4 text-muted-foreground" />
            <span className="w-5 text-xs tabular-nums text-muted-foreground">{i + 1}</span>
            <span className="flex-1">{label}</span>
            <button type="button" disabled={disabled || i === 0} onClick={() => move(i, i - 1)} className="rounded p-1 hover:bg-muted disabled:opacity-30" title="Move up" data-testid={`bench-order-up-${key}`}><ArrowUp className="h-4 w-4" /></button>
            <button type="button" disabled={disabled || i === keys.length - 1} onClick={() => move(i, i + 1)} className="rounded p-1 hover:bg-muted disabled:opacity-30" title="Move down" data-testid={`bench-order-down-${key}`}><ArrowDown className="h-4 w-4" /></button>
          </li>
        ))}
      </ol>
    </div>
  );
};
