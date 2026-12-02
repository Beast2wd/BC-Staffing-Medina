import { AlertTriangle } from 'lucide-react';
import { seatIssue } from '../../utils/seatRules';

// Amber flag when a member sits in a seat their rank / approvals don't cover
export const SeatFlag = ({ person, code, apparatusName, testId }) => {
  const issue = seatIssue(person, code, apparatusName);
  if (!issue) return null;
  return (
    <span title={issue} aria-label={issue} className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500" data-testid={testId}>
      <AlertTriangle className="h-3 w-3" /> Not qualified
    </span>
  );
};
