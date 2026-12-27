import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { useApp } from '../lib/store.jsx';
import { centsToText, formatPeso } from '../lib/money.js';
import { formatDate, monthOf } from '../lib/dates.js';
import { budgetStatus, categorySpending, emergencyStatus, monthTotals, netOwed, remainingDebt, settleBreakdown, totalFunds } from '../lib/finance.js';
import { allRecords, downloadCsv } from '../lib/records.js';
import { Button, Card, Empty, Field, Heading, Money, MonthPicker, Notice, Page, Person, Progress, Row, Stat } from '../components/ui.jsx';
import { ActivityRow } from '../components/shared.jsx';
import { useDetails } from '../components/forms.jsx';

export function Settle() {
  const { data, userId, partner, open } = useApp();
  const details = useDetails();
  const [shown, setShown] = useState(30);
  if (!partner) return <Page title="Settle Up"><Card><Empty title="Waiting for your partner">Shared costs appear here after your partner joins.</Empty></Card></Page>;
  const rows = settleBreakdown(data, userId, partner.user_id);
  const owed = netOwed(data, userId, partner.user_id);
  const show = (r) => (r.kind === 'expense' ? details.Expense(data.expenses.find((e) => e.id === r.id)) : r.kind === 'loan' ? details.Payment(data.loan_payments.find((p) => p.id === r.id)) : details.Settlement(data.settlements.find((s) => s.id === r.id)));
  return (
    <Page title="Settle Up" action={<Button onClick={() => open('settle')}>Record settlement</Button>}>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card><p className="text-muted">{owed === 0 ? 'You are all settled up' : owed > 0 ? `${partner.name} owes you` : `You owe ${partner.name}`}</p><Money cents={Math.abs(owed)} className="text-4xl font-bold" /><p className="mt-3 text-sm text-muted">This counts shared expenses and loan payments one of you made for the other. Savings and joint emergency fund spending do not change it.</p></Card>
      <Card><Heading>How we got this</Heading>{rows.length ? <><ul>{rows.slice(0, shown).map((r) => <Row key={r.id} onClick={() => show(r)} title={r.label} sub={<><Person id={r.paid_by} /><span>paid {formatPeso(r.total)}</span><span>{formatDate(r.date)}</span></>} right={<Money cents={Math.abs(r.amount)} />} rightSub={r.kind === 'settlement' ? 'settled' : r.amount > 0 ? `${partner.name}'s share` : 'your share'} />)}</ul>{rows.length > shown && <Button variant="secondary" className="w-full" onClick={() => setShown(shown + 50)}>Show more</Button>}</> : <p className="text-muted">No shared costs yet.</p>}</Card>
      </div>
    </Page>
  );
}
export function Budgets() {
  const { data, today, open } = useApp();
  const [month, setMonth] = useState(monthOf(today));
  const rows = data.budgets.map((b) => ({ b, name: data.categories.find((c) => c.id === b.category_id)?.name, ...budgetStatus(data, b, month) })).sort((x, y) => y.percent - x.percent);
  return (
    <Page title="Budgets" action={<Button onClick={() => open('budget')}><Plus size={20} aria-hidden />Add budget</Button>}>
      <div className="w-fit"><MonthPicker month={month} onChange={setMonth} /></div>
      {rows.length ? <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map(({ b, name, spent, percent, level }) => <li key={b.id}><button className="card grid w-full grid-cols-1 gap-3 p-5 text-left hover:bg-sunken" onClick={() => open('budget', { budget: b })}><span className="flex justify-between gap-3 font-semibold"><span>{name}</span><span className={level === 'over' ? 'text-bad' : level === 'warning' ? 'text-warn' : ''}>{percent}%</span></span><Progress label={`${name} budget`} percent={percent} tone={level === 'over' ? 'bg-bad' : level === 'warning' ? 'bg-warn' : 'bg-brand'} /><span className="text-sm text-muted">{formatPeso(spent)} of {formatPeso(b.amount)}. {level === 'over' ? (spent > b.amount ? `Over by ${formatPeso(spent - b.amount)}.` : 'Budget fully used.') : `${formatPeso(b.amount - spent)} left${level === 'warning' ? ', almost used up' : ''}.`}</span></button></li>)}</ul>
        : <Card><Empty title="No budgets yet" action={<Button onClick={() => open('budget')}>Add budget</Button>}>Set a monthly limit for a category. You will see a warning at 80%.</Empty></Card>}
    </Page>
  );
}
export function Reports() {
  const { data, members, today, person } = useApp();
  const [month, setMonth] = useState(monthOf(today));
  const [who, setWho] = useState('');
  const [kind, setKind] = useState('');
  const cols = [['Household', null], ...(members.length === 2 ? members.map((m) => [m.name, m.user_id]) : [])];
  const totals = cols.map(([, id]) => monthTotals(data, month, id));
  const cats = cols.map(([, id]) => categorySpending(data, month, id));
  const inMonth = allRecords(data, who || null).filter((r) => monthOf(r.date) === month);
  const rows = inMonth.filter((r) => !kind || r.group === kind || r.kind === kind);
  const borrowed = data.loans.filter((l) => monthOf(l.start_date) === month).reduce((s, l) => s + l.principal, 0);
  const lines = [['Income', 'income'], ['Expenses', 'expenses'], ['Loan payments', 'loanPayments'], ['Put into funds', 'deposits'], ['Taken from funds', 'withdrawals'], ['Money left', 'left']];
  const funds = data.savings_goals.filter((g) => g.fund_type === 'emergency' && !g.archived);
  const csv = () => downloadCsv(`finhome-${month}`, [['Date', 'Type', 'Category', 'Description', 'Paid by / person', 'Amount (PHP)'], ...rows.map((r) => [r.date, r.kind, r.group, r.label, person(r.person)?.name ?? 'Joint emergency fund', centsToText(r.amount)])]);
  // On phones each label sits above its amounts, so no column is cut off.
  const line = cols.length > 1 ? 'max-sm:grid max-sm:grid-cols-[1.2fr_1fr_1fr] max-sm:gap-x-1.5' : '';
  const labelStyle = 'py-2.5 pr-2 text-left max-sm:col-span-full max-sm:pb-0';
  const th = 'whitespace-nowrap px-1.5 py-2.5 text-right font-medium first:pl-0 sm:first:text-left last:pr-0 max-sm:px-0 max-sm:text-left';
  const Table = ({ caption, body }) => <div className="overflow-x-auto"><table role="table" className="w-full text-[0.9rem] max-sm:text-[0.8rem] max-[23rem]:text-[0.68rem]"><caption className="sr-only">{caption}</caption><thead className="text-sm text-muted"><tr role="row" className={line}><th className={`${th} ${cols.length > 1 ? 'max-sm:sr-only' : ''}`}><span className="sr-only">Item</span></th>{cols.map(([n]) => <th key={n} scope="col" className={th}>{n}</th>)}</tr></thead><tbody>{body}</tbody></table></div>;
  return (
    <Page title="Reports" action={<MonthPicker month={month} onChange={setMonth} />}>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
      <Card><Heading>Summary</Heading><Table caption="Monthly summary" body={lines.map(([label, key]) => <tr role="row" key={key} className={`${line} border-t border-line ${key === 'left' ? 'font-bold' : 'font-normal'}`}><th role="rowheader" scope="row" className={`${labelStyle} [font-weight:inherit] max-sm:text-sm`}>{label}</th>{totals.map((t, i) => <td role="cell" key={i} className={`${th} num [font-weight:inherit]`}>{formatPeso(t[key])}</td>)}</tr>)} /><p className="mt-2 text-sm text-muted">Funds means your savings goals and emergency funds.</p>
        {borrowed > 0 && <div className="mt-3"><Notice tone="info">You also borrowed {formatPeso(borrowed)} this month. Borrowed money is not counted as income.</Notice></div>}</Card>
      <Card><Heading>Spending by category</Heading>{cats[0].length ? <Table caption="Spending by category" body={cats[0].map((c) => <tr role="row" key={c.id} className={`${line} border-t border-line`}><th role="rowheader" scope="row" className={`${labelStyle} font-normal max-sm:text-sm`}>{c.name}</th>{cats.map((list, i) => <td role="cell" key={i} className={`${th} num`}>{formatPeso(list.find((x) => x.id === c.id)?.amount ?? 0)}</td>)}</tr>)} /> : <p className="text-muted">No expenses this month.</p>}</Card>
      </div>
      <Card><Heading>Balances today</Heading><dl className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Stat label="Savings"><Money cents={totalFunds(data, 'goal')} /></Stat><Stat label="Emergency funds" sub={funds.map((f) => `${f.ownership === 'joint' ? 'Joint' : person(f.owner_id)?.name}: ${emergencyStatus(data, f, today).months ?? 0} months`).join(', ')}><Money cents={totalFunds(data, 'emergency')} /></Stat><Stat label="Debt left"><Money cents={remainingDebt(data, today)} /></Stat></dl></Card>
      <Card><Heading action={rows.length > 0 && <Button variant="quiet" className="!px-2" onClick={csv}><Download size={18} aria-hidden />CSV</Button>}>All records</Heading>
        <div className="mb-3 grid grid-cols-2 gap-3"><Field label="Person"><select className="field" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Household</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name} (own share)</option>)}</select></Field>
          <Field label="Show"><select className="field" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Everything</option>{['Income', 'Expense', 'Loan payment', 'Savings', 'Emergency fund', 'Settlement'].map((k) => <option key={k}>{k}</option>)}</select></Field></div>
        {rows.length ? <ul>{rows.map((r) => <ActivityRow key={r.id} row={r} />)}</ul> : <Empty title="No records found" />}</Card>
    </Page>
  );
}
