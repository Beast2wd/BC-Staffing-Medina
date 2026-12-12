import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Navbar } from '../../components/layout/Navbar';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/tabs';
import { LeaveManagementPage } from './LeaveManagementPage';
import { LeaveRequestsPanel } from '../../components/requests/LeaveRequestsPanel';
import { ShiftTradeTab } from '../../components/requests/ShiftTradeTab';
import { SpecialLeaveManagement } from '../../components/requests/SpecialLeaveManagement';
import { useAuth } from '../../context/AuthContext';

const TABS = [['sick', 'Sick'], ['vacation', 'Vacation'], ['holiday', 'Holiday'], ['other', 'Special Leave'], ['trade', 'Shift Trade']];
const OTHER = ['bereavement', 'military', 'maternity', 'training'];

// Leave Management hub: Sick (default) · Vacation · Holiday · Shift Trade in one page.
export const LeaveHubPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'sick';
  const { api } = useAuth();
  const [counts, setCounts] = useState({});
  const [refresh, setRefresh] = useState(0);
  const [viewDate, setViewDate] = useState(() => new Date());
  useEffect(() => {
    api.get('/requests', { params: { status: 'pending,pending_coworker' } }).then(r => {
      const c = {};
      r.data.requests.forEach(x => { const k = x.type === 'trade' ? 'trade' : OTHER.includes(x.leave_type) ? 'other' : x.leave_type; c[k] = (c[k] || 0) + 1; });
      setCounts(c);
    }).catch(() => {});
  }, [api, tab, refresh]);
  return (
    <div className="min-h-screen bg-background" data-testid="leave-hub-page">
      <Navbar />
      <main className="container mx-auto px-4 py-6">
        <div className="mb-6 text-center">
          <h1 className="font-heading text-3xl uppercase tracking-wider font-bold sm:text-4xl">Leave Management</h1>
          <Tabs value={tab} onValueChange={(v) => setParams({ tab: v })} className="mt-4">
            <TabsList className="mx-auto grid h-auto w-full max-w-4xl grid-cols-2 sm:grid-cols-5" data-testid="leave-tabs">
              {TABS.map(([k, l]) => <TabsTrigger key={k} value={k} className="font-heading uppercase tracking-wide py-2" data-testid={`leave-tab-${k}`}>{l}{counts[k] ? <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-[10px] text-black" data-testid={`leave-tab-count-${k}`}>{counts[k]}</span> : null}</TabsTrigger>)}
            </TabsList>
            {TABS.map(([k]) => (
              <TabsContent key={k} value={k} className="mt-6 text-left">
                {k === 'trade' ? <ShiftTradeTab /> : k === 'other' ? (tab === k && <><LeaveRequestsPanel key={`other-${refresh}`} leaveType="other" onChanged={() => setRefresh(x => x + 1)} /><SpecialLeaveManagement key={`slm-${refresh}`} onChanged={() => setRefresh(x => x + 1)} /></>) : tab === k && <LeaveManagementPage key={`${k}-${refresh}`} leaveType={k} embedded viewDate={viewDate} onViewDateChange={setViewDate} topPanel={<LeaveRequestsPanel leaveType={k} onChanged={() => setRefresh(x => x + 1)} />} />}
              </TabsContent>
            ))}
          </Tabs>
        </div>
      </main>
    </div>
  );
};
