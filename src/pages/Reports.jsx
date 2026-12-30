import { useState } from 'react';
import { CircleCheck, Download, Pencil, Plus } from 'lucide-react';
import { useApp } from '../lib/store.jsx';
import { centsToText, formatPeso } from '../lib/money.js';
import { formatDate, formatMonth, monthOf } from '../lib/dates.js';
import { budgetStatus, categorySpending, monthTotals, netOwed, settleBreakdown } from '../lib/finance.js';
import { allRecords, downloadCsv } from '../lib/records.js';
import { Button, Card, Empty, Field, Heading, Money, MonthPicker, Notice, Page, Person, Progress, Row, Tile } from '../components/ui.jsx';
import { ActivityRow } from '../components/shared.jsx';
import { useDetails } from '../components/forms.jsx';
import { Owner, OwnerFilter, ownerMatches } from './Loans.jsx';

export function Settle() {
  const { data, userId, partner, open } = useApp();
  const details = useDetails();
  const [shown, setShown] = useState(30);
  if (!partner) return <Page title="Settle Up"><Card><Empty title="Waiting for your partner">Shared costs appear here after your partner joins.</Empty></Card></Page>;
  const rows = settleBreakdown(data, userId, partner.user_id);
  const owed = netOwed(data, userId, partner.user_id);
  const covered = (sign) => rows.filter((r) => r.kind !== 'settlement' && Math.sign(r.amount) === sign).reduce((t, r) => t + Math.abs(r.amount), 0);
  const show = (r) => (r.kind === 'expense' ? details.Expense(data.expenses.find((e) => e.id === r.id)) : r.kind === 'loan' ? details.Payment(data.loan_payments.find((p) => p.id === r.id)) : details.Settlement(data.settlements.find((s) => s.id === r.id)));
  return (
    <Page title="Settle Up" action={<Button onClick={() => open('settle')}>Record settlement</Button>}>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label={owed === 0 ? 'You are all settled up' : owed > 0 ? `${partner.name} owes you` : `You owe ${partner.name}`} className="!bg-hero text-white [&_dt]:text-white/80"><Money cents={Math.abs(owed)} /></Tile>
        <Tile label={`${partner.name}'s share that you paid`}><Money cents={covered(1)} /></Tile>
        <Tile label={`Your share that ${partner.name} paid`}><Money cents={covered(-1)} /></Tile>
        <Tile label="Settlements between you"><Money cents={rows.filter((r) => r.kind === 'settlement').reduce((t, r) => t + r.total, 0)} /></Tile>
      </dl>
      <Card><Heading>How we got this</Heading>{rows.length ? <><ul>{rows.slice(0, shown).map((r) => <Row key={r.id} onClick={() => show(r)} title={r.label} sub={<><Person id={r.paid_by} /><span>paid {formatPeso(r.total)}</span><span>{formatDate(r.date)}</span></>} right={<Money cents={Math.abs(r.amount)} />} rightSub={r.kind === 'settlement' ? 'settled' : r.amount > 0 ? `${partner.name}'s share` : 'your share'} />)}</ul>{rows.length > shown && <Button variant="secondary" className="w-full" onClick={() => setShown(shown + 50)}>Show more</Button>}</> : <p className="text-muted">No shared costs yet.</p>}
        <p className="mt-3 border-t border-line pt-3 text-sm text-muted">This counts shared expenses and loan payments one of you made for the other. Savings and joint emergency fund spending do not change it.</p></Card>
    </Page>
  );
}
export function Budgets() {
  const { data, today, userId, partner, open } = useApp();
  const [owner, setOwner] = useState('all');
  const [month, setMonth] = useState(monthOf(today));
  const mine = (b) => !b.owner_id || b.owner_id === userId;
  const rows = data.budgets.filter((b) => ownerMatches({ ownership: b.owner_id ? 'individual' : 'joint', owner_id: b.owner_id }, owner, userId)).map((b) => ({ b, name: data.categories.find((c) => c.id === b.category_id)?.name, ...budgetStatus(data, b, month) })).sort((x, y) => y.percent - x.percent);
  const total = (pick) => rows.reduce((t, r) => t + pick(r), 0);
  // Money set aside for other months, so a record never seems to be missing
  const elsewhere = (b) => { const sums = {}; for (const f of data.budget_funds) if (f.budget_id === b.id && f.month > month) sums[f.month] = (sums[f.month] ?? 0) + f.amount; return Object.entries(sums).sort(); };
  const statusOf = (r) => (r.level === 'over' ? [r.spent > r.b.amount ? 'Over budget' : 'Fully spent', 'bg-bad-soft text-bad'] : r.level === 'warning' ? ['Almost used up', 'bg-warn-soft text-warn'] : r.toSetAside === 0 ? ['Fully set aside', 'bg-two-soft text-two'] : r.setAside > 0 ? ['Partly set aside', 'bg-one-soft text-one'] : ['Not set aside yet', 'bg-sunken text-muted']);
  return (
    <Page title="Budgets" action={<Button onClick={() => open('budget', { month })}><Plus size={20} aria-hidden />Add budget</Button>}>
      <div className="w-fit"><MonthPicker month={month} onChange={setMonth} /></div>
      {partner && <OwnerFilter value={owner} onChange={setOwner} />}
      {rows.length ? <>
        <dl className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <Tile label="Total budget"><Money cents={total((r) => r.b.amount)} /></Tile>
          <Tile label="Set aside"><Money cents={total((r) => r.setAside)} /></Tile>
          <Tile label="Still to set aside"><Money cents={total((r) => r.toSetAside)} /></Tile>
          <Tile label="Spent"><Money cents={total((r) => r.spent)} /></Tile>
        </dl>
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map((r) => { const { b, name, spent, percent, level, setAside, toSetAside, setAsidePercent } = r; const [status, tone] = statusOf(r); return (
          <li key={b.id} className="card flex flex-col gap-4 p-5">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate text-lg font-semibold">{name}</h2><p className="text-sm text-muted">{formatPeso(b.amount)} a month</p><div className="mt-2 flex flex-wrap items-center gap-2"><p className={`w-fit rounded-md px-2 py-0.5 text-sm font-medium ${tone}`}>{status}</p><Owner row={{ ownership: b.owner_id ? 'individual' : 'joint', owner_id: b.owner_id }} /></div></div>
              {mine(b) && <button type="button" aria-label={`Edit ${name} budget`} onClick={() => open('budget', { budget: b })} className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-sunken"><Pencil size={18} /></button>}</div>
            <div className="grid gap-1.5"><p className="flex justify-between gap-3 text-sm"><span>Set aside</span>{toSetAside === 0 ? <span className="flex items-center gap-1 font-semibold text-good"><CircleCheck size={16} aria-hidden />Done</span> : <span className="num">{setAsidePercent}%</span>}</p><Progress label={`${name} set aside`} percent={setAsidePercent} tone="bg-accent" /><p className="text-sm text-muted">{formatPeso(setAside)}{toSetAside > 0 && `, ${formatPeso(toSetAside)} to go`}</p>
              {elsewhere(b).map(([m, amount]) => <button key={m} type="button" onClick={() => setMonth(m)} className="min-h-9 text-left text-sm font-medium text-brand underline">{formatPeso(amount)} is set aside for {formatMonth(m)}</button>)}</div>
            <div className="grid gap-1.5"><p className="flex justify-between gap-3 text-sm"><span>Spent <span className="text-muted">({b.owner_id ? 'personal' : 'shared'} expenses)</span></span><span className={`num ${level === 'over' ? 'font-semibold text-bad' : level === 'warning' ? 'font-semibold text-warn' : ''}`}>{percent}%</span></p><Progress label={`${name} spent`} percent={percent} tone={level === 'over' ? 'bg-bad' : level === 'warning' ? 'bg-warn' : 'bg-brand'} /><p className="text-sm text-muted">{formatPeso(spent)}. {level === 'over' ? (spent > b.amount ? `Over by ${formatPeso(spent - b.amount)}` : 'Budget fully used') : `${formatPeso(b.amount - spent)} left${level === 'warning' ? ', almost used up' : ''}`}</p></div>
            <div className={`mt-auto grid gap-2 ${mine(b) ? 'grid-cols-2' : ''}`}>{mine(b) && <Button className="!px-2" onClick={() => open('budgetFund', { budget: b, month })}>Set aside</Button>}<Button variant="secondary" className="!px-2" onClick={() => open('budgetRecords', { budget: b, month })}>Records ({data.budget_funds.filter((f) => f.budget_id === b.id && f.month === month).length})</Button></div>
          </li>); })}</ul>
      </> : <Card><Empty title={data.budgets.length ? 'No budgets here' : 'No budgets yet'} action={<Button onClick={() => open('budget', { month })}>Add budget</Button>}>Set a monthly limit for a category, then record the money you set aside for it.</Empty></Card>}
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
  const csv = () => downloadCsv(`finhome-${month}`, [['Date', 'Type', 'Category', 'Description', 'Paid by / person', 'Amount (PHP)'], ...rows.map((r) => [r.date, r.kind, r.group, r.label, person(r.person)?.name ?? (r.kind === 'Income' ? 'Joint' : 'Joint emergency fund'), centsToText(r.amount)])]);
  // On phones each label sits above its amounts, so no column is cut off.
  const line = cols.length > 1 ? 'max-sm:grid max-sm:grid-cols-[1.2fr_1fr_1fr] max-sm:gap-x-1.5' : '';
  const labelStyle = 'py-2.5 pr-2 text-left max-sm:col-span-full max-sm:pb-0';
  const th = 'whitespace-nowrap px-1.5 py-2.5 text-right font-medium first:pl-0 sm:first:text-left last:pr-0 max-sm:px-0 max-sm:text-left';
  const Table = ({ caption, body }) => <div className="overflow-x-auto"><table role="table" className="w-full text-[0.9rem] max-sm:text-[0.8rem] max-[23rem]:text-[0.68rem]"><caption className="sr-only">{caption}</caption><thead className="text-sm text-muted"><tr role="row" className={line}><th className={`${th} ${cols.length > 1 ? 'max-sm:sr-only' : ''}`}><span className="sr-only">Item</span></th>{cols.map(([n]) => <th key={n} scope="col" className={th}>{n}</th>)}</tr></thead><tbody>{body}</tbody></table></div>;
  return (
    <Page title="Reports" action={<MonthPicker month={month} onChange={setMonth} />}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
      <Card><Heading>Summary</Heading><Table caption="Monthly summary" body={lines.map(([label, key]) => <tr role="row" key={key} className={`${line} border-t border-line ${key === 'left' ? 'font-bold' : 'font-normal'}`}><th role="rowheader" scope="row" className={`${labelStyle} [font-weight:inherit] max-sm:text-sm`}>{label}</th>{totals.map((t, i) => <td role="cell" key={i} className={`${th} num [font-weight:inherit]`}>{formatPeso(t[key])}</td>)}</tr>)} /><p className="mt-2 text-sm text-muted">Funds means your savings goals and emergency funds.</p>
        {borrowed > 0 && <div className="mt-3"><Notice tone="info">You also borrowed {formatPeso(borrowed)} this month. Borrowed money is not counted as income.</Notice></div>}</Card>
      <Card><Heading>Spending by category</Heading>{cats[0].length ? <Table caption="Spending by category" body={cats[0].map((c) => <tr role="row" key={c.id} className={`${line} border-t border-line`}><th role="rowheader" scope="row" className={`${labelStyle} font-normal max-sm:text-sm`}>{c.name}</th>{cats.map((list, i) => <td role="cell" key={i} className={`${th} num`}>{formatPeso(list.find((x) => x.id === c.id)?.amount ?? 0)}</td>)}</tr>)} /> : <p className="text-muted">No expenses this month.</p>}</Card>
      </div>
      <Card><Heading action={rows.length > 0 && <Button variant="quiet" className="!px-2" onClick={csv}><Download size={18} aria-hidden />CSV</Button>}>All records</Heading>
        <div className="mb-3 grid grid-cols-2 gap-3"><Field label="Person"><select className="field" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Household</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name} (own share)</option>)}</select></Field>
          <Field label="Show"><select className="field" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Everything</option>{['Income', 'Expense', 'Loan payment', 'Savings', 'Emergency fund', 'Settlement'].map((k) => <option key={k}>{k}</option>)}</select></Field></div>
        {rows.length ? <ul>{rows.map((r) => <ActivityRow key={r.id} row={r} />)}</ul> : <Empty title="No records found" />}</Card>
    </Page>
  );
}
