import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { formatPeso } from '../lib/money.js';
import { formatDate } from '../lib/dates.js';
import { FREQUENCIES, loanStatus, remainingDebt } from '../lib/finance.js';
import { allRecords } from '../lib/records.js';
import { Button, Card, Empty, Heading, Money, Page, Person, Progress, Segmented, Stat } from '../components/ui.jsx';
import { ActivityRow } from '../components/shared.jsx';
import { useDetails } from '../components/forms.jsx';

export const Owner = ({ row }) => (row.ownership === 'joint' ? <span className="rounded-md bg-sunken px-2 py-0.5 text-sm">Joint</span> : <Person id={row.owner_id} />);
export function OwnerFilter({ value, onChange }) {
  const { partner } = useApp();
  return <Segmented label="Owner" value={value} onChange={onChange} options={[['all', 'All'], ['mine', 'Mine'], ...(partner ? [['partner', partner.name], ['joint', 'Joint']] : [])]} />;
}
export const ownerMatches = (row, filter, userId) => filter === 'all' || (filter === 'joint' ? row.ownership === 'joint' : row.ownership === 'individual' && (row.owner_id === userId) === (filter === 'mine'));

export function Loans() {
  const { data, today, userId, open } = useApp();
  const [owner, setOwner] = useState('all');
  const [state, setState] = useState('active');
  const rows = data.loans.map((l) => ({ l, s: loanStatus(data, l, today) })).filter(({ l, s }) => ownerMatches(l, owner, userId) && (s.remaining > 0) === (state === 'active'));
  return (
    <Page title="Loans" action={<Button onClick={() => open('loan')}><Plus size={20} aria-hidden />Add loan</Button>}>
      <Card><dl className="grid grid-cols-2 gap-4"><Stat label="Household debt left"><Money cents={remainingDebt(data, today)} /></Stat><Stat label="Your share"><Money cents={remainingDebt(data, today, userId)} /></Stat></dl></Card>
      <OwnerFilter value={owner} onChange={setOwner} />
      <Segmented label="Status" value={state} onChange={setState} options={[['active', 'Active'], ['paid', 'Paid off']]} />
      {rows.length ? <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map(({ l, s }) => (
        <li key={l.id}><Link to={`/loans/${l.id}`} className="card grid h-full grid-cols-1 gap-3 p-5 hover:bg-sunken">
          <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block truncate text-lg font-semibold">{l.lender}</span><span className="text-sm text-muted">{l.purpose}</span></span><Owner row={l} /></span>
          <span className="flex flex-wrap items-baseline justify-between gap-2"><Money cents={s.remaining} className="text-xl font-bold" /><span className="text-sm text-muted">left of {formatPeso(s.total)}</span></span>
          <Progress label={`${l.lender} paid`} percent={s.percent} />
          <span className="text-sm">{s.overdue > 0 ? <span className="font-semibold text-bad">{formatPeso(s.overdue)} overdue</span> : s.next ? <span className="text-muted">Next: {formatPeso(s.next.remaining)} on {formatDate(s.next.due_date)}</span> : <span className="font-semibold text-good">Paid off</span>}</span>
        </Link></li>))}</ul> : <Card><Empty title={state === 'active' ? 'No active loans here' : 'No paid-off loans here yet'}>{state === 'active' && 'Add a loan to see its payment schedule and due dates.'}</Empty></Card>}
    </Page>
  );
}

export function LoanPage() {
  const { id } = useParams();
  const { data, today, open, person } = useApp();
  const navigate = useNavigate();
  const { mine } = useDetails();
  const loan = data.loans.find((l) => l.id === id);
  if (!loan) return <Page title="Loan"><Empty title="This loan was not found" action={<Link className="font-semibold text-brand" to="/loans">Back to loans</Link>} /></Page>;
  const s = loanStatus(data, loan, today);
  const payments = allRecords(data).filter((r) => r.kind === 'Loan payment' && r.record.loan_id === id);
  const manage = () => open('detail', { title: loan.lender, record: loan, lines: [['Purpose', loan.purpose], ['Amount borrowed', formatPeso(loan.principal)], ['Interest + fees', formatPeso(loan.interest_fees)], ['Date borrowed', formatDate(loan.start_date)], ['Payments', `${loan.num_payments}, ${FREQUENCIES[loan.frequency].toLowerCase()}`],
    ...(loan.ownership === 'joint' ? data.loan_shares.filter((x) => x.loan_id === id).map((x) => [`${person(x.user_id)?.name}'s share`, `${x.bp / 100}%`]) : []), ['Notes', loan.notes]],
    edit: mine(loan) && ['loan', { loan }], remove: mine(loan) && { job: () => supabase.from('loans').delete().eq('id', id), after: () => navigate('/loans'), warning: 'Delete this loan and all its payments? Your monthly totals will change. This cannot be undone.' } });
  return (
    <Page title={loan.lender} action={s.remaining > 0 && <Button onClick={() => open('payment', { loanId: id })}>Record payment</Button>}>
      <Link to="/loans" className="flex min-h-11 w-fit items-center gap-2 font-medium text-brand"><ArrowLeft size={18} aria-hidden />All loans</Link>
      <Card className="grid grid-cols-1 gap-4"><div className="flex items-start justify-between"><div><p className="text-sm text-muted">Remaining balance</p><Money cents={s.remaining} className="text-3xl font-bold" /></div><Owner row={loan} /></div>
        <Progress label="Paid" percent={s.percent} />
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Stat label="Paid" sub={`${s.percent}%`}><Money cents={s.paid} /></Stat><Stat label="Total to pay"><Money cents={s.total} /></Stat><Stat label="Next due" sub={s.next && formatPeso(s.next.remaining)}>{s.next ? formatDate(s.next.due_date) : 'None'}</Stat><Stat label="Overdue"><Money cents={s.overdue} className={s.overdue ? 'text-bad' : ''} /></Stat></dl>
        <Button variant="secondary" onClick={manage}>Loan details</Button></Card>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card><Heading>Payment schedule</Heading><ol className="max-h-96 overflow-y-auto">{s.rows.map((r) => <li key={r.seq} className="flex min-h-12 items-center justify-between gap-3 border-t border-line first:border-0"><span>{formatDate(r.due_date)}</span><span className="text-right"><Money cents={r.amount} className="block font-medium" /><span className={`text-sm ${r.overdue ? 'text-bad' : r.remaining ? 'text-muted' : 'text-good'}`}>{r.remaining === 0 ? 'Paid' : r.overdue ? `${formatPeso(r.remaining)} overdue` : r.covered ? `${formatPeso(r.remaining)} left` : 'Not yet paid'}</span></span></li>)}</ol></Card>
        <Card><Heading>Payment history</Heading>{payments.length ? <ul>{payments.map((r) => <ActivityRow key={r.id} row={r} />)}</ul> : <p className="text-muted">No payments yet.</p>}</Card>
      </div>
    </Page>
  );
}
