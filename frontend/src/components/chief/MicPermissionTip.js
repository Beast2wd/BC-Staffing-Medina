import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Button } from '../ui/button';
import { Mic, Smartphone, Home } from 'lucide-react';
import { isIOSLike, dismissMicTip } from './micPermission';

// One-time helper: how to make the browser remember mic access so "Hey Chief" stops asking on every reload.
export const MicPermissionTip = ({ open, onClose }) => (
  <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
    <DialogContent className="max-w-md" data-testid="mic-permission-tip">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Mic className="h-5 w-5 text-teal-600" /> Stop the microphone pop-up</DialogTitle>
        <DialogDescription>Safari asks for the mic on every reload unless you set it to Allow once. After that, “Hey Chief” starts listening on its own.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-sm">
        {isIOSLike ? (
          <>
            <div className="flex gap-3"><Smartphone className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div><p className="font-medium">In Safari (this site)</p><p className="text-muted-foreground">Tap <span className="font-semibold">aA</span> in the address bar → <span className="font-semibold">Website Settings</span> → <span className="font-semibold">Microphone</span> → <span className="font-semibold">Allow</span>.</p></div></div>
            <div className="flex gap-3"><Smartphone className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div><p className="font-medium">Or for all sites</p><p className="text-muted-foreground">Settings → Safari (or Settings → Apps → Safari) → <span className="font-semibold">Microphone</span> → <span className="font-semibold">Allow</span>.</p></div></div>
            <div className="flex gap-3"><Home className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div><p className="font-medium">Best: add to Home Screen</p><p className="text-muted-foreground">Share → <span className="font-semibold">Add to Home Screen</span>. Opening BC Staffing 360 from that icon keeps the mic permission between launches.</p></div></div>
          </>
        ) : (
          <div className="flex gap-3"><Smartphone className="h-5 w-5 shrink-0 text-muted-foreground" />
            <div><p className="font-medium">Safari on Mac</p><p className="text-muted-foreground">Safari menu → <span className="font-semibold">Settings for This Website…</span> → <span className="font-semibold">Microphone</span> → <span className="font-semibold">Allow</span>.</p></div></div>
        )}
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="ghost" onClick={() => { dismissMicTip(); onClose(); }} data-testid="mic-tip-dont-show">Don't show again</Button>
        <Button onClick={onClose} className="bg-teal-600 hover:bg-teal-500" data-testid="mic-tip-got-it">Got it</Button>
      </div>
    </DialogContent>
  </Dialog>
);
