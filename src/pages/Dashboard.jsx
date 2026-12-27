import { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/store.jsx';
import { formatPeso } from '../lib/money.js';
import { formatMonth, monthOf } from '../lib/dates.js';
import { categorySpending, dueItems, emergencyStatus, goalStatus, monthTotals, netOwed, remainingDebt, totalFunds } from '../lib/finance.js';
import { Notifications } from '../components/Notifications.jsx';
import { Button, Card, Heading, Money, MonthPicker, Page, Person, Progress, Segmented, Stat, Weave } from '../components/ui.jsx';
import { DueRow, useViewOptions, viewId } from '../components/shared.jsx';

const Trend = lazy(() => import('../components/Trend.jsx'));

export default function Dashboard() {
  const app = useApp();
  const { data, today, userId, partner, open, household, fundName } = app;
  const [month, setMonth] = useState(monthOf(today));
  const [view, setView] = useState('all');
  const options = useViewOptions();
  const id = viewId(view, app);
  const t = monthTotals(data, month, id);
  const due = dueItems(data, today).filter((i) => !id || !i.owner_id || i.owner_id === id);
  const funds = data.savings_goals.filter((g) => g.fund_type === 'emergency' && !g.archived);
  const joint = funds.find((g) => g.ownership === 'joint');
  const fund = id ? funds.find((g) => g.owner_id === id) ?? joint : joint ?? funds.find((g) => g.owner_id === userId) ?? funds[0];
  const fs = fund && emergencyStatus(data, fund, today);
  const owed = partner ? netOwed(data, userId, partner.user_id) : 0;
  const goals = data.savings_goals.filter((g) => g.fund_type === 'goal' && !g.archived && (!id || g.ownership === 'joint' || g.owner_id === id));
  const spending = categorySpending(data, month, id);
  const saved = t.deposits - t.withdrawals;
  const who = view === 'all' ? household.name : view === 'me' ? 'You' : partner?.name;

  // Every row is a 3-column grid on wide screens, and cards in a row share the same height.
  return (
    <Page title="Home" action={<div className="flex items-center gap-2"><MonthPicker month={month} onChange={setMonth} /><Notifications /></div>}>
      <Segmented label="Whose money" options={options} value={view} onChange={setView} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-3">
      <section className="overflow-hidden rounded-3xl bg-hero text-white xl:col-span-2">
        <Weave className="block" />
        <div className="grid gap-5 p-5 sm:p-6">
          <div><h2 className="text-white/80">Money left in {formatMonth(month)}, {who}</h2><p className={`num mt-1 leading-none font-bold tracking-tight whitespace-nowrap ${formatPeso(t.left).length > 11 ? 'text-[clamp(1.5rem,8.4vw,3.25rem)]' : 'text-[clamp(2.25rem,11vw,3.5rem)]'}`}>{formatPeso(t.left)}</p>{t.left < 0 && <p className="mt-2 font-medium">More money went out than came in.</p>}</div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/20 pt-4 sm:grid-cols-4">
            {[['Income', t.income], ['Expenses', t.expenses], ['Loan payments', t.loanPayments], [saved < 0 ? 'Taken from savings' : 'Moved to savings', Math.abs(saved)]].map(([k, val]) => <div key={k}><dt className="text-sm text-white/80">{k}</dt><dd className="num font-semibold">{formatPeso(val)}</dd></div>)}
          </dl>
        </div>
      </section>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-1">
        {partner && <Link to="/settle" className="card flex flex-col justify-center p-5 hover:bg-sunken"><h2 className="text-sm text-muted">Who owes whom</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-lg font-semibold">{owed === 0 ? 'You are all settled up' : <><Person id={owed > 0 ? partner.user_id : userId} /><span>{owed > 0 ? 'owes you' : `owe ${partner.name}`}</span><Money cents={Math.abs(owed)} /></>}</p></Link>}
        <Link to="/emergency" className="card grid content-center gap-2 p-5 hover:bg-sunken"><h2 className="flex justify-between text-sm text-muted"><span>{fund ? fundName(fund) : 'Emergency fund'}</span>{fs && <span>{fs.status}</span>}</h2>
          {fs ? <><p className="flex flex-wrap items-baseline justify-between gap-x-3"><Money cents={fs.balance} className="text-lg font-semibold" /><span className="text-sm text-muted">of {formatPeso(fs.target)}</span></p><Progress label="Emergency fund" percent={fs.percent} /><p className="text-sm text-muted">{fs.percent}% complete{fs.months !== null && `, covers ${fs.months} months`}</p></> : <p className="font-semibold text-brand">Start an emergency fund</p>}</Link>
      </div>
      <Card className="xl:col-span-2"><Heading action={<Link className="text-sm font-semibold text-brand" to="/expenses?tab=bills">Manage bills</Link>}>Due in the next 14 days</Heading>
        {due.length ? <ul>{due.slice(0, 8).map((i) => <DueRow key={i.key + i.due_date} item={i} />)}</ul> : <p className="text-muted">Nothing is due.</p>}</Card>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-1">
        <Card><dl className="grid grid-cols-2 gap-4"><Stat label="Total savings" sub={`Joint ${formatPeso(totalFunds(data, 'goal', 'joint'))}`}><Money cents={totalFunds(data, 'goal')} /></Stat>
          <Stat label={id ? 'Share of debt left' : 'Total debt left'}><Money cents={remainingDebt(data, today, id)} /></Stat></dl></Card>
        <Card><Heading action={<Link className="text-sm font-semibold text-brand" to="/savings">See all</Link>}>Savings goals</Heading>
          {goals.length ? <ul className="grid grid-cols-1 gap-3">{goals.slice(0, 3).map((g) => { const s = goalStatus(data, g, today); return <li key={g.id} className="grid grid-cols-1 gap-1.5"><p className="flex justify-between gap-3"><span className="truncate">{g.name}</span><span className="num font-medium">{s.percent === null ? formatPeso(s.balance) : `${s.percent}%`}</span></p>{s.percent !== null && <Progress label={g.name} percent={s.percent} />}</li>; })}</ul> : <Button variant="quiet" className="!px-0" onClick={() => open('fund', { type: 'goal' })}>Create a savings goal</Button>}</Card>
      </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card><Heading>Spending by category</Heading>
          {spending.length ? <ul className="grid grid-cols-1 gap-3">{spending.slice(0, 7).map((c) => <li key={c.id} className="grid grid-cols-1 gap-1.5"><p className="flex justify-between gap-3 text-sm"><span>{c.name}</span><Money cents={c.amount} className="font-medium" /></p><Progress label={c.name} percent={(c.amount * 100) / spending[0].amount} /></li>)}</ul> : <p className="text-muted">No expenses in {formatMonth(month)}.</p>}</Card>
        <Card><Heading>Last 6 months</Heading><Suspense fallback={<div className="h-56" />}><Trend month={month} userId={id} /></Suspense></Card>
      </div>
    </Page>
  );
}
