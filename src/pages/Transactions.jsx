import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Plus, Search } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { centsToText, formatPeso } from '../lib/money.js';
import { formatDate, monthOf, occurrence } from '../lib/dates.js';
import { FREQUENCIES, dueItems, incomeShare } from '../lib/finance.js';
import { allRecords, downloadCsv } from '../lib/records.js';
import { Button, Card, Empty, Field, Heading, Money, MonthPicker, Page, Person, Row, Segmented, Tile } from '../components/ui.jsx';
import { ActivityRow, DueRow } from '../components/shared.jsx';
import { useDetails } from '../components/forms.jsx';
import { OwnerFilter, ownerMatches } from './Loans.jsx';

export function Expenses() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'bills' ? 'bills' : 'list';
  const { open } = useApp();
  return (
    <Page title="Expenses" action={<Button onClick={() => (tab === 'bills' ? open('recurring', { kind: 'bill' }) : open('expense'))}><Plus size={20} aria-hidden />{tab === 'bills' ? 'Add bill' : 'Add expense'}</Button>}>
      <Segmented label="View" value={tab} onChange={(t) => setParams(t === 'bills' ? { tab: 'bills' } : {}, { replace: true })} options={[['list', 'All expenses'], ['bills', 'Recurring bills']]} />
      {tab === 'bills' ? <Bills /> : <ExpenseList />}
    </Page>
  );
}
function ExpenseList() {
  const { data, members, userId, today, open, person } = useApp();
  const start = { q: '', from: `${monthOf(today)}-01`, to: '', category: '', person: '', type: '' };
  const [f, setF] = useState(start);
  const [shown, setShown] = useState(50);
  const set = (key) => (e) => { setShown(50); setF({ ...f, [key]: e.target.value }); };
  const q = f.q.trim().toLowerCase();
  const rows = allRecords(data).filter((r) => r.kind === 'Expense' && (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) && (!f.category || r.record.category_id === f.category)
    && (!f.person || (f.person === 'fund' ? r.record.fund_id : r.record.paid_by === f.person && !r.record.fund_id)) && (!f.type || r.record.type === f.type) && (!q || `${r.label} ${r.group}`.toLowerCase().includes(q)));
  const share = (r, m) => centsToText(data.expense_splits.find((s) => s.expense_id === r.id && s.user_id === m.user_id)?.amount ?? 0);
  const csv = () => downloadCsv(`finhome-expenses-${today}`, [['Date', 'Category', 'Description', 'Type', 'Paid by', 'Amount (PHP)', ...members.map((m) => `${m.name} share`)],
    ...rows.map((r) => [r.date, r.group, r.record.description, r.record.type, r.record.fund_id ? 'Emergency fund' : person(r.record.paid_by)?.name, centsToText(r.amount), ...members.map((m) => share(r, m))])]);
  return (
    <>
      <Card className="grid grid-cols-1 gap-3">
        <label className="relative block"><span className="sr-only">Search expenses</span><Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden /><input type="search" placeholder="Search expenses" className="field !pl-10" value={f.q} onChange={set('q')} /></label>
        <details><summary className="min-h-8 content-center font-medium text-brand">Filters</summary>
          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3">
            <Field label="From"><input type="date" className="field" value={f.from} onChange={set('from')} /></Field><Field label="To"><input type="date" className="field" value={f.to} onChange={set('to')} /></Field>
            <Field label="Category"><select className="field" value={f.category} onChange={set('category')}><option value="">All</option>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Paid by"><select className="field" value={f.person} onChange={set('person')}><option value="">Anyone</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.user_id === userId ? 'Me' : m.name}</option>)}<option value="fund">Emergency fund</option></select></Field>
            <Field label="Type"><select className="field" value={f.type} onChange={set('type')}><option value="">All</option><option value="shared">Shared</option><option value="personal">Personal</option></select></Field>
            <Button variant="secondary" className="self-end" onClick={() => setF({ ...start, from: '' })}>Show all dates</Button>
          </div></details>
      </Card>
      <Card><Heading action={rows.length > 0 && <Button variant="quiet" className="!px-2" onClick={csv}><Download size={18} aria-hidden />CSV</Button>}>{rows.length} expense{rows.length === 1 ? '' : 's'}, {formatPeso(rows.reduce((t, r) => t + r.amount, 0))}</Heading>
        {rows.length ? <><ul>{rows.slice(0, shown).map((r) => <ActivityRow key={r.id} row={r} />)}</ul>{rows.length > shown && <Button variant="secondary" className="mt-3 w-full" onClick={() => setShown(shown + 50)}>Show more</Button>}</>
          : <Empty title="No expenses found" action={<Button onClick={() => open('expense')}>Add expense</Button>}>Add your first one, or change the filters.</Empty>}</Card>
    </>
  );
}
function RecurringList({ kind }) {
  const { data, open } = useApp();
  const { mine } = useDetails();
  const items = data.recurring_items.filter((i) => i.kind === kind);
  const show = (i) => open('detail', { title: i.name, amount: i.amount, record: i, lines: [['Repeats', FREQUENCIES[i.frequency]], ['Next', formatDate(occurrence(i.anchor_date, i.frequency, i.next_index))], ['Type', i.type === 'shared' ? (kind === 'income' ? 'Joint' : 'Shared') : <Person id={i.owner_id} />], ['Category', data.categories.find((c) => c.id === i.category_id)?.name ?? i.source]],
    edit: mine(i) && ['recurring', { item: i }], remove: mine(i) && { job: () => supabase.from('recurring_items').delete().eq('id', i.id), warning: 'Stop this recurring item? Records you already saved will stay.' } });
  if (!items.length) return <Empty title={kind === 'bill' ? 'No recurring bills yet' : 'No recurring income yet'} action={<Button onClick={() => open('recurring', { kind })}>{kind === 'bill' ? 'Add bill' : 'Add recurring income'}</Button>}>{kind === 'bill' ? 'Add rent, electricity or internet and get reminded before they are due.' : 'Add a salary that comes on a schedule, then confirm it when it arrives.'}</Empty>;
  return <ul>{items.map((i) => <Row key={i.id} title={i.name} onClick={() => show(i)} right={<Money cents={i.amount} />} sub={<>{i.type === 'shared' ? <span>{kind === 'income' ? 'Joint' : 'Shared'}</span> : <Person id={i.owner_id} />}<span>{FREQUENCIES[i.frequency]}</span><span>Next {formatDate(occurrence(i.anchor_date, i.frequency, i.next_index))}</span></>} />)}</ul>;
}
function Bills() {
  const { data, today } = useApp();
  const due = dueItems(data, today, 31).filter((i) => i.type === 'bill');
  return <><Card><Heading>To pay in the next 31 days</Heading>{due.length ? <ul>{due.map((i) => <DueRow key={i.key + i.due_date} item={i} />)}</ul> : <p className="text-muted">Nothing to pay.</p>}</Card><Card><Heading>All recurring bills</Heading><RecurringList kind="bill" /></Card></>;
}

export function Income() {
  const { data, members, userId, today, open } = useApp();
  const [month, setMonth] = useState(monthOf(today));
  const [owner, setOwner] = useState('all');
  const all = allRecords(data).filter((r) => r.kind === 'Income' && monthOf(r.date) === month);
  const rows = all.filter((r) => ownerMatches(r.record, owner, userId));
  const total = (pick) => all.reduce((t, r) => t + pick(r.record), 0);
  const both = members.length === 2;
  const waiting = data.recurring_items.filter((i) => i.kind === 'income' && i.active && (!i.owner_id || i.owner_id === userId) && occurrence(i.anchor_date, i.frequency, i.next_index) <= today);
  return (
    <Page title="Income" action={<Button onClick={() => open('income')}><Plus size={20} aria-hidden />Add income</Button>}>
      <div className="w-fit"><MonthPicker month={month} onChange={setMonth} /></div>
      {waiting.length > 0 && <Card><Heading>Did you receive this?</Heading><ul>{waiting.map((i) => <li key={i.id} className="flex flex-wrap items-center gap-3 border-t border-line py-3 first:border-0"><div className="flex-1"><p className="font-medium">{i.name}</p><p className="text-sm text-muted">Expected {formatDate(occurrence(i.anchor_date, i.frequency, i.next_index))}</p></div><Money cents={i.amount} className="font-semibold" /><Button variant="secondary" onClick={() => open('income', { item: i })}>Confirm</Button></li>)}</ul></Card>}
      <dl className={`grid grid-cols-2 gap-4 ${both ? 'xl:grid-cols-4' : ''}`}>
        {both && <><Tile label="Combined"><Money cents={total((i) => i.amount)} /></Tile><Tile label="Joint income"><Money cents={total((i) => (i.ownership === 'joint' ? i.amount : 0))} /></Tile></>}
        {members.map((m) => <Tile key={m.user_id} label={<Person id={m.user_id} />} sub={both ? 'Own income + joint share' : undefined}><Money cents={total((i) => incomeShare(i, m.user_id))} /></Tile>)}
      </dl>
      {both && <OwnerFilter value={owner} onChange={setOwner} />}
      <Card><Heading>Received</Heading>{rows.length ? <ul>{rows.map((r) => <ActivityRow key={r.id} row={r} />)}</ul> : <Empty title="No income here this month">Add your own income, or joint income that belongs to both of you.</Empty>}</Card>
      <Card><Heading action={<Button variant="quiet" className="!px-2" onClick={() => open('recurring', { kind: 'income' })}>Add</Button>}>Recurring income</Heading><RecurringList kind="income" /></Card>
    </Page>
  );
}
