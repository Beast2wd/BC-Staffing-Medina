import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

// Hazmat "Scene Turned Over": capture the agency receiving the scene before stamping the benchmark.
export const TurnoverDialog = ({ open, onClose, onConfirm }) => {
  const [agency, setAgency] = useState('');
  const ok = agency.trim().length > 0;
  const submit = (e) => { e.preventDefault(); if (ok) { onConfirm(agency.trim()); setAgency(''); } };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md" data-testid="turnover-dialog">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle className="font-heading uppercase tracking-wide">Scene Turned Over</DialogTitle>
            <DialogDescription>Which agency is taking the scene? This is stamped on the benchmark, timeline and printed worksheet.</DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Input autoFocus value={agency} onChange={(e) => setAgency(e.target.value)} placeholder="e.g. TCEQ, County Hazmat, Railroad, Facility owner" data-testid="turnover-agency-input" />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} data-testid="turnover-cancel-btn">Cancel</Button>
            <Button type="submit" disabled={!ok} data-testid="turnover-confirm-btn">Stamp Turnover</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
