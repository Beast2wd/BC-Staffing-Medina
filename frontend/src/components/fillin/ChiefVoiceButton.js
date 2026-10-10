import { useState } from 'react';
import { Button } from '../ui/button';
import { Mic } from 'lucide-react';
import { ChiefDialog } from '../chief/ChiefDialog';

// Day of Staffing header trigger. onEditOrder opens the prefilled drag dialogs for single staffing moves.
export const ChiefVoiceButton = ({ date, onExecuted, onEditOrder }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className="gap-2 border-teal-500/60 text-teal-600 dark:text-teal-400 hover:bg-teal-500/10" data-testid="chief-voice-btn">
        <Mic className="h-4 w-4" /> Hey Chief
      </Button>
      <ChiefDialog open={open} onOpenChange={setOpen} date={date} page="/deputy-chief/day-of-staffing" onExecuted={onExecuted} onEditOrder={onEditOrder} />
    </>
  );
};
