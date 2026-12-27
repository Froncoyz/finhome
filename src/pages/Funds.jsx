import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { formatPeso } from '../lib/money.js';
import { formatDate, monthOf } from '../lib/dates.js';
import { emergencyStatus, fundTransactions, goalStatus, totalFunds } from '../lib/finance.js';
import { Button, Card, Empty, Heading, Money, Notice, Page, Person, Progress, Row, Segmented, Stat } from '../components/ui.jsx';
import { LowFundAlert } from '../components/shared.jsx';
import { useDetails } from '../components/forms.jsx';
import { Owner, OwnerFilter, ownerMatches } from './Loans.jsx';

function History({ fund }) {
  const { data } = useApp();
  const details = useDetails();
  const rows = fundTransactions(data, fund.id).sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  if (!rows.length) return <p className="text-muted">No transactions yet.</p>;
  return <ul>{rows.map((t) => { const e = data.expenses.find((x) => x.id === t.expense_id); return <Row key={t.id} onClick={() => details.FundTx(t)} title={e ? `Paid: ${e.description || data.categories.find((c) => c.id === e.category_id)?.name}` : { deposit: 'Deposit', withdrawal: 'Withdrawal', interest: 'Interest earned' }[t.kind]}
    sub={<><Person id={t.user_id} /><span>{formatDate(t.date)}</span>{t.reason && <span>{t.reason}</span>}</>} right={<Money cents={t.amount} sign={t.kind === 'withdrawal' ? -1 : 1} />} />; })}</ul>;
}
function Contributions({ fund }) {
  const { data, members } = useApp();
  const rows = fundTransactions(data, fund.id).filter((t) => !t.expense_id);
  const total = (id, kind) => rows.filter((t) => t.user_id === id && t.kind === kind).reduce((s, t) => s + t.amount, 0);
  return <dl className="grid gap-3 sm:grid-cols-2">{members.map((m) => <div key={m.user_id} className="rounded-xl bg-sunken p-3"><dt className="mb-1 font-medium"><Person id={m.user_id} /></dt><dd className="text-sm">Deposited {formatPeso(total(m.user_id, 'deposit'))}</dd><dd className="text-sm text-muted">Withdrew {formatPeso(total(m.user_id, 'withdrawal'))}</dd></div>)}</dl>;
}
function useManage(fund, status, back) {
  const { data, open, act, notify } = useApp();
  const navigate = useNavigate();
  const { mine } = useDetails();
  if (!fund || !mine(fund)) return null;
  const used = fundTransactions(data, fund.id).length > 0;
  return (
    <div className="flex flex-wrap gap-2">
      {!fund.archived && <Button variant="secondary" onClick={() => open('fund', { fund })}>Edit</Button>}
      {(used || fund.archived) ? <Button variant="secondary" onClick={() => act(supabase.from('savings_goals').update({ archived: !fund.archived }).eq('id', fund.id), fund.archived ? 'Restored' : 'Archived').catch((e) => notify(e.message))}>{fund.archived ? 'Restore' : 'Archive'}</Button>
        : <Button variant="danger" onClick={() => open('detail', { title: fund.name, amount: status.balance, record: fund, remove: { job: () => supabase.from('savings_goals').delete().eq('id', fund.id), after: () => navigate(back) } })}>Delete</Button>}
    </div>
  );
}

export function Savings() {
  const { data, today, userId, open } = useApp();
  const [owner, setOwner] = useState('all');
  const [state, setState] = useState('active');
  const rows = data.savings_goals.filter((g) => g.fund_type === 'goal' && ownerMatches(g, owner, userId)).map((g) => ({ g, s: goalStatus(data, g, today) }))
    .filter(({ g, s }) => (g.archived ? 'archived' : s.complete ? 'completed' : 'active') === state);
  return (
    <Page title="Savings" action={<Button onClick={() => open('fund', { type: 'goal' })}><Plus size={20} aria-hidden />New goal</Button>}>
      <Card><dl className="grid grid-cols-2 gap-4 sm:grid-cols-3"><Stat label="Total savings"><Money cents={totalFunds(data, 'goal')} /></Stat><Stat label="Joint"><Money cents={totalFunds(data, 'goal', 'joint')} /></Stat><Stat label="Individual"><Money cents={totalFunds(data, 'goal', 'individual')} /></Stat></dl><p className="mt-3 text-sm text-muted">Your emergency fund is not included here.</p></Card>
      <OwnerFilter value={owner} onChange={setOwner} />
      <Segmented label="Status" value={state} onChange={setState} options={[['active', 'Active'], ['completed', 'Completed'], ['archived', 'Archived']]} />
      {rows.length ? <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map(({ g, s }) => <li key={g.id}><Link to={`/savings/${g.id}`} className="card grid h-full grid-cols-1 gap-3 p-5 hover:bg-sunken"><span className="flex items-start justify-between gap-3"><span className="min-w-0 truncate text-lg font-semibold">{g.name}</span><Owner row={g} /></span><span className="flex flex-wrap items-baseline justify-between gap-2"><Money cents={s.balance} className="text-xl font-bold" />{s.target && <span className="text-sm text-muted">of {formatPeso(s.target)}</span>}</span>{s.target && <Progress label={g.name} percent={s.percent} />}{s.monthly && <span className="text-sm text-muted">Save {formatPeso(s.monthly)} a month to finish by {formatDate(g.target_date)}</span>}</Link></li>)}</ul>
        : <Card><Empty title="No savings goals here">Create one for a trip, a home or anything you are both saving for.</Empty></Card>}
    </Page>
  );
}
export function GoalPage() {
  const { id } = useParams();
  const { data, today, open } = useApp();
  const { mine } = useDetails();
  const goal = data.savings_goals.find((g) => g.id === id && g.fund_type === 'goal');
  const s = goal && goalStatus(data, goal, today);
  const manage = useManage(goal, s, '/savings');
  if (!goal) return <Page title="Savings"><Empty title="This goal was not found" action={<Link className="font-semibold text-brand" to="/savings">Back to savings</Link>} /></Page>;
  const tx = (kind) => open('fundTx', { goalId: id, type: 'goal', kind });
  return (
    <Page title={goal.name} action={manage}>
      <Link to="/savings" className="flex min-h-11 w-fit items-center gap-2 font-medium text-brand"><ArrowLeft size={18} aria-hidden />All savings</Link>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card className="grid grid-cols-1 gap-4"><div className="flex items-start justify-between"><div><p className="text-sm text-muted">Balance, kept in {goal.kept_in}</p><Money cents={s.balance} className="text-3xl font-bold" /></div><Owner row={goal} /></div>
        {s.target && <><Progress label="Progress" percent={s.percent} /><p>{s.complete ? <span className="font-semibold text-good">You reached your target of {formatPeso(s.target)}.</span> : <>{s.percent}% of {formatPeso(s.target)}. {formatPeso(s.remaining)} to go.</>}</p></>}
        {s.monthly && <Notice tone="info">Save {formatPeso(s.monthly)} a month to finish by {formatDate(goal.target_date)}.</Notice>}{(goal.purpose || goal.notes) && <p className="text-muted">{[goal.purpose, goal.notes].filter(Boolean).join('. ')}</p>}
        {mine(goal) && !goal.archived && <div className="flex gap-3"><Button className="flex-1" onClick={() => tx('deposit')}>Deposit</Button><Button variant="secondary" className="flex-1" onClick={() => tx('withdrawal')}>Withdraw</Button></div>}</Card>
      <div className="grid grid-cols-1 gap-4">{goal.ownership === 'joint' && <Card><Heading>Who added what</Heading><Contributions fund={goal} /></Card>}
      <Card><Heading>History</Heading><History fund={goal} /></Card>
      </div></div>
    </Page>
  );
}

function FundView({ fund }) {
  const { data, today, open } = useApp();
  const { mine } = useDetails();
  const s = emergencyStatus(data, fund, today);
  const manage = useManage(fund, s, '/emergency');
  const lastUse = fundTransactions(data, fund.id).filter((t) => t.kind === 'withdrawal').sort((a, b) => b.date.localeCompare(a.date))[0];
  const months = lastUse && s.remaining > 0 && fund.refill_amount ? Math.ceil(s.remaining / fund.refill_amount) : null;
  return (
    <>
      <LowFundAlert status={s} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card className="grid grid-cols-1 gap-4"><div className="flex items-start justify-between gap-3"><div><p className="text-sm text-muted">Balance, kept in {fund.kept_in}</p><Money cents={s.balance} className="text-3xl font-bold" /></div><span className={`rounded-lg px-2.5 py-1 text-sm font-semibold ${s.status === 'Fully funded' ? 'bg-two-soft text-two' : s.low ? 'bg-warn-soft text-warn' : 'bg-sunken'}`}>{s.status}</span></div>
        <Progress label="Emergency fund progress" percent={s.percent} />
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Stat label="Months covered">{s.months ?? 'Not known yet'}</Stat><Stat label="Target" sub={fund.target_mode === 'months' ? `${fund.target_months} months of essentials` : 'Fixed amount'}><Money cents={s.target} /></Stat><Stat label="Still needed" sub={`${s.percent}% complete`}><Money cents={s.remaining} /></Stat><Stat label="Essential cost a month" sub={fund.essential_estimate ? 'Your estimate' : `Average of ${s.auto.months} month${s.auto.months === 1 ? '' : 's'} + loans`}><Money cents={s.monthlyCost} /></Stat></dl>
        {s.monthly && <Notice tone="info">Deposit {formatPeso(s.monthly)} a month to reach your target by {formatDate(fund.target_date)}.</Notice>}
        {lastUse && s.remaining > 0 && <Notice tone="info">You last used this fund on {formatDate(lastUse.date)}. {months ? `At ${formatPeso(fund.refill_amount)} a month, it reaches the target in ${months} month${months === 1 ? '' : 's'}.` : `Add ${formatPeso(s.remaining)} to fill it up again.`}</Notice>}
        {mine(fund) ? <div className="flex flex-wrap gap-3"><Button className="flex-1" onClick={() => open('fundTx', { goalId: fund.id, type: 'emergency' })}>Deposit</Button><Button variant="secondary" className="flex-1" disabled={s.balance <= 0} onClick={() => open('useEmergency', { goalId: fund.id })}>Use this fund</Button></div> : <Notice tone="info">Only the owner can change this fund.</Notice>}
        {manage}{fund.notes && <p className="text-muted">{fund.notes}</p>}</Card>
      <div className="grid grid-cols-1 gap-4">{fund.ownership === 'joint' && <Card><Heading>Who added what</Heading><Contributions fund={fund} /></Card>}
      <Card><Heading>Usage history</Heading><History fund={fund} /></Card>
      </div></div>
    </>
  );
}
export function Emergency() {
  const { data, partner, userId, open } = useApp();
  const [tab, setTab] = useState(partner ? 'joint' : 'mine');
  const funds = data.savings_goals.filter((g) => g.fund_type === 'emergency');
  const match = (g) => (tab === 'joint' ? g.ownership === 'joint' : g.owner_id === (tab === 'mine' ? userId : partner?.user_id));
  const fund = funds.find((g) => match(g) && !g.archived);
  const old = funds.filter((g) => match(g) && g.archived);
  return (
    <Page title="Emergency Fund">
      {partner && <Segmented label="Fund" value={tab} onChange={setTab} options={[['joint', 'Joint'], ['mine', 'Mine'], ['partner', partner.name]]} />}
      {fund ? <FundView key={fund.id} fund={fund} /> : <Card><Empty title={tab === 'partner' ? `${partner.name} has no personal emergency fund` : 'No emergency fund yet'} action={tab !== 'partner' && <Button onClick={() => open('fund', { type: 'emergency', ownership: tab === 'joint' ? 'joint' : 'individual' })}>Create emergency fund</Button>}>{tab !== 'partner' && 'Money for medical needs, job loss or urgent repairs. A common first target is 3 months of essential costs.'}</Empty></Card>}
      {old.map((g) => <Card key={g.id}><Heading>Archived fund, created {monthOf(String(g.created_at))}</Heading><History fund={g} /></Card>)}
    </Page>
  );
}
