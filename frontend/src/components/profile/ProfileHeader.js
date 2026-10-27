import { useState } from 'react';
import { Phone, Mail, Pencil, Check, X } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

// Name / rank header with member-editable phone + email.
export const ProfileHeader = ({ profile, onSaveContact }) => {
  const { user, assignment } = profile;
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ phone: user.phone || '', email: user.email || '' });
  const save = async () => { if (await onSaveContact(f)) setEdit(false); };
  const sub = [user.rank, assignment.station ? `Station ${assignment.station.station_number}` : null, assignment.shift ? `${assignment.shift} Shift` : null, assignment.battalion ? (assignment.battalion.name || `Battalion ${assignment.battalion.battalion_number}`) : null].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center" data-testid="profile-header">
      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-red-600 font-heading text-3xl text-white">{user.name?.charAt(0) || 'U'}</div>
      <div className="min-w-0 flex-1">
        <h1 className="font-heading text-2xl uppercase tracking-wide sm:text-3xl" data-testid="profile-name">{user.name}</h1>
        <p className="text-sm text-muted-foreground" data-testid="profile-sub">{sub} · #{user.payroll_number}</p>
        {!edit ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1" data-testid="profile-phone"><Phone className="h-3.5 w-3.5 text-muted-foreground" />{user.phone || <span className="text-muted-foreground">no phone</span>}</span>
            <span className="inline-flex items-center gap-1" data-testid="profile-email"><Mail className="h-3.5 w-3.5 text-muted-foreground" />{user.email || <span className="text-muted-foreground">no email</span>}</span>
            <button type="button" onClick={() => { setF({ phone: user.phone || '', email: user.email || '' }); setEdit(true); }} className="inline-flex items-center gap-1 text-xs uppercase tracking-wide text-primary hover:underline" data-testid="profile-edit-contact"><Pencil className="h-3 w-3" /> Edit contact</button>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="Phone" className="h-9 w-44" inputMode="tel" data-testid="profile-phone-input" />
            <Input value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="Email" className="h-9 w-64" inputMode="email" data-testid="profile-email-input" />
            <Button size="sm" onClick={save} data-testid="profile-save-contact"><Check className="mr-1 h-4 w-4" /> Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(false)} data-testid="profile-cancel-contact"><X className="h-4 w-4" /></Button>
          </div>
        )}
      </div>
    </div>
  );
};
