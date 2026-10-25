import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Volume2, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useChiefAudio, clearTtsCache } from './useChiefAudio';

// Department say-it-like-this list: "Medic 10" → "Medic ten", "Bexar" → "Bear", "Anhydrous" → "an-HY-drus".
export const ChiefPronunciations = () => {
  const { api } = useAuth();
  const audio = useChiefAudio();
  const [items, setItems] = useState([]);
  const [word, setWord] = useState('');
  const [say, setSay] = useState('');
  useEffect(() => { api.get('/voice-command/pronunciations').then(r => setItems(r.data.items || [])).catch(() => {}); }, [api]);

  const save = async (next, msg) => {
    try { const r = await api.put('/voice-command/pronunciations', { items: next.map(({ word: w, say: s }) => ({ word: w, say: s })) }); setItems(r.data.items); clearTtsCache(); toast.success(msg); }
    catch (e) { toast.error(e?.response?.data?.detail || 'Could not save pronunciations'); }
  };
  const add = () => {
    const w = word.trim(), s = say.trim();
    if (!w || !s) return;
    save([...items.filter(i => i.word.toLowerCase() !== w.toLowerCase()), { word: w, say: s }], `Chief will say “${w}” as “${s}”`);
    setWord(''); setSay('');
  };
  const test = (w) => audio.speak(`Chief. ${w} is on scene. ${w} to staging.`);

  return (
    <div className="border-t pt-4 space-y-3" data-testid="chief-pronunciations">
      <div className="space-y-0.5">
        <Label className="text-base">Custom pronunciations</Label>
        <p className="text-sm text-muted-foreground">Words Chief gets wrong — unit names, streets, chemicals. Type the word as it appears on the board, then spell out how it should sound (“Bexar” → “Bear”, “Huebner” → “Heeb-ner”). Applies department-wide to everything Chief says.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Input value={word} onChange={e => setWord(e.target.value)} placeholder="Word on the board (Bexar)" maxLength={40} data-testid="pron-word-input" />
        <Input value={say} onChange={e => setSay(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="Say it like (Bear)" maxLength={80} data-testid="pron-say-input" />
        <Button onClick={add} disabled={!word.trim() || !say.trim()} className="gap-1" data-testid="pron-add-btn"><Plus className="h-4 w-4" /> Add</Button>
      </div>
      {items.length === 0 ? <p className="text-xs text-muted-foreground" data-testid="pron-empty">No custom words yet. Built in: Chief already says “RIT” and “PAR” as words.</p> : (
        <ul className="divide-y rounded-md border" data-testid="pron-list">
          {items.map(i => (
            <li key={i.id || i.word} className="flex items-center gap-2 px-3 py-2 text-sm" data-testid={`pron-item-${i.word.replace(/\s+/g, '-').toLowerCase()}`}>
              <span className="font-medium">{i.word}</span><span className="text-muted-foreground">→</span><span className="flex-1 truncate">{i.say}</span>
              <Button variant="ghost" size="icon" className="h-8 w-8" title="Hear it" onClick={() => test(i.word)} data-testid={`pron-test-${i.word.replace(/\s+/g, '-').toLowerCase()}`}><Volume2 className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-red-400" title="Remove" onClick={() => save(items.filter(x => x.word !== i.word), `Removed “${i.word}”`)} data-testid={`pron-delete-${i.word.replace(/\s+/g, '-').toLowerCase()}`}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
