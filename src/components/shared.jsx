import { Check, CircleAlert, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { formatDate } from '../lib/dates.js';
import { formatPeso } from '../lib/money.js';
import { Button, Money, Notice, Person, Row } from './ui.jsx';
import { useDetails } from './forms.jsx';

export function useViewOptions() {
  const { partner } = useApp();
  return [['all', 'Household'], ['me', 'Me'], ...(partner ? [['partner', partner.name]] : [])];
}
export const viewId = (view, app) => (view === 'me' ? app.userId : view === 'partner' ? app.partner?.user_id : null);

export function ActivityRow({ row }) {
  const details = useDetails();
  return <Row title={row.label} onClick={() => details.Any(row)} right={<Money cents={row.amount} sign={row.sign} className={row.sign === 1 ? 'text-good' : ''} />}
    sub={<><Person id={row.person} none={row.kind === 'Income' ? 'Joint' : 'Joint fund'} /><span>{formatDate(row.date)}</span>{row.group !== row.label && <span>{row.group}</span>}</>} />;
}
export function DueRow({ item }) {
  const { data, open, today, notify, act } = useApp();
  const [skip, setSkip] = useState(false);
  const { mine } = useDetails();
  const bill = item.type === 'bill' && data.recurring_items.find((b) => b.id === item.id);
  const can = item.type === 'loan' || (mine(bill) && item.first);
  const doSkip = () => act(supabase.rpc('skip_recurring', { p_id: item.id, p_index: item.index }), 'Skipped').catch((e) => notify(e.message));
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-3 first:border-0">
      <div className="min-w-0 flex-1"><p className="truncate font-medium">{item.name}</p>
        <p className={`flex items-center gap-1 text-sm ${item.days < 0 ? 'font-semibold text-bad' : item.days === 0 ? 'font-semibold text-warn' : 'text-muted'}`}>{item.days <= 0 && <CircleAlert size={15} className="shrink-0" aria-hidden />}{item.days < 0 ? `Overdue since ${formatDate(item.due_date)}` : item.days === 0 ? 'Due today' : `Due ${formatDate(item.due_date)}`}</p></div>
      <Money cents={item.amount} className="font-semibold" />
      {can && <div className="flex w-full justify-end gap-1 sm:w-auto">
        {item.type === 'bill' && (skip ? <Button variant="danger" className="!px-3" onClick={doSkip}>Confirm skip</Button> : <Button variant="quiet" className="!px-3" onClick={() => setSkip(true)}>Skip</Button>)}
        <Button variant="secondary" className="!px-3" onClick={() => (item.type === 'loan' ? open('payment', { loanId: item.id }) : open('expense', { bill, index: item.index, today }))}><Check size={18} aria-hidden />Pay<span className="sr-only"> {item.name}</span></Button>
      </div>}
    </li>
  );
}
export function LowFundAlert({ status, link }) {
  if (!status.low) return null;
  return <Notice><span className="flex gap-2"><ShieldAlert size={18} className="shrink-0" aria-hidden /><span>Your emergency fund covers less than 1 month. Add {formatPeso(status.monthlyCost - status.balance)} to reach the first month.{link && <> <Link className="underline" to="/emergency">Open fund</Link></>}</span></span></Notice>;
}
