import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import { checkDouble } from '../lib/duplicates.js';
import { useApp } from '../lib/store.jsx';
import { centsToText, formatPeso, parsePesos, splitAmount } from '../lib/money.js';
import { addMonthsToMonth, formatDate, formatMonth, monthOf } from '../lib/dates.js';
import { FREQUENCIES, budgetStatus, emergencyStatus, fundBalance, generateSchedule, incomeShare, loanStatus, netOwed } from '../lib/finance.js';
import { Button, Field, Form, Money, MoneyInput, Notice, Person, Row, Segmented, Sheet } from './ui.jsx';

export const REASONS = ['Medical', 'Job/Income Loss', 'Urgent Repair', 'Family Emergency', 'Others'];
export const SOURCES = ['Salary', 'Freelance', 'Business', 'Others'];
export const KEPT_IN = ['E-wallet', 'Debit card', 'Bank', 'Cash', 'Others'];

function useFields(initial) {
  const [v, setV] = useState(initial);
  const set = (key) => (x) => setV((old) => ({ ...old, [key]: x?.target ? x.target.value : x }));
  return [v, set, setV];
}
function money(text, label = 'amount', { zero = false, optional = false } = {}) {
  if (optional && !String(text ?? '').trim()) return null;
  const cents = parsePesos(text);
  if (cents === null || (!zero && cents === 0)) throw new Error(`Enter a valid ${label}.`);
  return cents;
}
const Options = ({ items }) => items.map((i) => (Array.isArray(i) ? <option key={i[0]} value={i[0]}>{i[1]}</option> : <option key={i}>{i}</option>));
const Select = ({ items, blank, ...props }) => <select className="field" {...props}>{blank && <option value="">{blank}</option>}<Options items={items} /></select>;
const DateField = ({ label = 'Date', ...props }) => <Field label={label}><input type="date" className="field" required {...props} /></Field>;
const Notes = ({ value, onChange }) => <Field label="Notes (optional)"><input className="field" maxLength={300} value={value ?? ''} onChange={onChange} /></Field>;
const usePeople = () => { const { members, userId } = useApp(); return members.map((m) => [m.user_id, m.user_id === userId ? 'Me' : m.name]); };
const nameOf = (m, userId) => (m.user_id === userId ? 'My' : `${m.name}'s`);

function Percent({ value, onChange }) {
  const { members, userId } = useApp();
  const bp = parsePesos(value);
  return (
    <Field label={`${nameOf(members[0], userId)} share (%)`} hint={bp !== null && bp <= 10000 ? `${nameOf(members[1], userId)} share: ${centsToText(10000 - bp)}%` : 'Use a number from 0 to 100.'}>
      <input className="field" inputMode="decimal" value={value} onChange={(e) => /^\d{0,3}\.?\d{0,2}$/.test(e.target.value) && onChange(e.target.value)} />
    </Field>
  );
}
const percentBp = (text) => { const bp = parsePesos(text); if (bp === null || bp > 10000) throw new Error('Enter a share from 0 to 100%.'); return bp; };

// Shrinks photos before upload. This also removes location data stored in the photo.
async function uploadReceipt(file, householdId) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('This photo cannot be opened. Try a JPG or PNG.'); }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  const path = `${householdId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('receipts').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error('The receipt could not be uploaded. Try again.');
  return path;
}
export const removeReceipt = (path) => path && supabase.storage.from('receipts').remove([path]);

function AfterUse({ fund, amount, restore = 0 }) {
  const { data, today } = useApp();
  const s = emergencyStatus(data, fund, today);
  const available = s.balance + restore;
  if (!amount) return <Notice tone="info">Available: {formatPeso(available)}</Notice>;
  if (amount > available) return <Notice tone="bad">Only {formatPeso(available)} is available in this fund.</Notice>;
  const months = s.covered(available - amount);
  return <Notice>After this, the fund will have {formatPeso(available - amount)}{months !== null && `, enough for ${months} months`}. You would need {formatPeso(Math.max(0, s.target - available + amount))} to reach your target.</Notice>;
}

function ExpenseForm({ expense, bill, index, fundId }) {
  const { data, members, partner, userId, household, today, act, close } = useApp();
  const people = usePeople();
  const both = members.length === 2;
  const oldTx = expense && data.savings_transactions.find((t) => t.expense_id === expense.id);
  const cats = data.categories.filter((c) => !c.archived || c.id === expense?.category_id || c.id === bill?.category_id);
  const defaultBp = bill?.slot1_bp ?? household.default_slot1_bp;
  const splits = expense ? data.expense_splits.filter((s) => s.expense_id === expense.id) : [];
  const slot1 = splits.find((s) => s.user_id === members[0].user_id)?.amount ?? 0;
  const recent = [...data.expenses].sort((a, b) => b.created_at.localeCompare(a.created_at)).find((e) => e.created_by === userId)?.category_id;
  const [v, set, setV] = useFields({
    amount: centsToText(expense?.amount ?? bill?.amount), date: expense?.date ?? today, description: expense?.description ?? bill?.name ?? '',
    category_id: expense?.category_id ?? bill?.category_id ?? (cats.some((c) => c.id === recent) ? recent : cats.find((c) => c.name === 'Groceries')?.id ?? cats[0]?.id),
    type: expense?.type ?? bill?.type ?? (both ? 'shared' : 'personal'),
    source: expense?.fund_id ?? fundId ?? expense?.paid_by ?? userId,
    method: expense?.split_method ?? (defaultBp === 5000 ? 'equal' : 'percent'),
    percent: expense?.split_method === 'percent' ? centsToText(Math.round((slot1 * 10000) / expense.amount)) : centsToText(defaultBp),
    exact: centsToText(expense ? slot1 : null), reason: oldTx?.reason ?? 'Medical', sure: false,
  });
  const [file, setFile] = useState(null);
  const [receipt, setReceipt] = useState(expense?.receipt_path ?? null);
  const funds = data.savings_goals.filter((g) => g.fund_type === 'emergency' && !g.archived && (g.ownership === 'joint' || g.owner_id === userId));
  const fund = funds.find((g) => g.id === v.source);
  const amount = parsePesos(v.amount) ?? 0;
  const paidBy = fund ? fund.owner_id : v.type === 'personal' ? userId : v.source;

  const save = async (sure) => {
    const cents = money(v.amount);
    if (!expense) checkDouble(data, 'expenses', { amount: cents, date: v.date, category_id: v.category_id }, sure);
    let shares = [];
    if (v.type === 'shared') {
      const [one, two] = members;
      if (v.method === 'exact') {
        const first = money(v.exact, 'share', { zero: true });
        if (first > cents) throw new Error('A share cannot be more than the total.');
        shares = [{ user_id: one.user_id, amount: first }, { user_id: two.user_id, amount: cents - first }];
      } else {
        const keep = expense?.split_method === 'percent' && v.method === 'percent' && cents === expense.amount && v.percent === centsToText(Math.round((slot1 * 10000) / expense.amount));
        const bp = v.method === 'equal' ? 5000 : percentBp(v.percent);
        const parts = keep ? Object.fromEntries(splits.map((s) => [s.user_id, s.amount]))
          : splitAmount(cents, [{ user_id: one.user_id, bp }, { user_id: two.user_id, bp: 10000 - bp }], paidBy ?? one.user_id);
        shares = members.map((m) => ({ user_id: m.user_id, amount: parts[m.user_id] }));
      }
    }
    const path = file ? await uploadReceipt(file, household.id) : receipt;
    try {
      await act(supabase.rpc('save_expense', { p: {
        id: expense?.id, amount: cents, date: v.date, description: v.description, category_id: v.category_id, type: v.type, paid_by: paidBy, fund_id: fund?.id ?? null,
        reason: fund ? v.reason : null, split_method: v.type === 'personal' ? 'equal' : v.method, splits: shares, receipt_path: path, recurring_item_id: bill?.id ?? null, recurring_index: index ?? null,
      } }), bill ? 'Bill marked paid' : expense ? 'Expense updated' : 'Expense added');
    } catch (error) { if (file) removeReceipt(path); throw error; }
    if (expense?.receipt_path && expense.receipt_path !== path) removeReceipt(expense.receipt_path);
    close();
  };

  return (
    <Sheet title={bill ? 'Mark bill paid' : expense ? 'Edit expense' : fundId ? 'Pay from emergency fund' : 'Add expense'}>
      <Form onSubmit={save} disabled={fund && !v.sure}>
        <Field label="Amount"><MoneyInput big autoFocus value={v.amount} onChange={set('amount')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><Select value={v.category_id} onChange={set('category_id')} items={cats.map((c) => [c.id, c.name])} /></Field>
          <DateField value={v.date} onChange={set('date')} />
        </div>
        <Field label="Description (optional)"><input className="field" maxLength={120} value={v.description} onChange={set('description')} /></Field>
        {both ? <Segmented label="Expense type" value={v.type} disabled={Boolean(bill)} options={[['shared', 'Shared'], ['personal', 'Personal (mine)']]}
          onChange={(type) => setV((o) => ({ ...o, type, source: type === 'personal' && o.source === partner?.user_id ? userId : o.source }))} />
          : <Notice tone="info">You can add shared expenses after your partner joins.</Notice>}
        <Field label="Paid by"><Select value={v.source} onChange={(e) => setV((o) => ({ ...o, source: e.target.value, sure: false }))}
          items={[...(v.type === 'personal' ? people.filter(([id]) => id === userId) : people), ...funds.map((f) => [f.id, f.ownership === 'joint' ? 'Joint emergency fund' : 'My emergency fund'])]} /></Field>
        {v.type === 'shared' && <>
          <Segmented label="Split" value={v.method} onChange={set('method')} options={[['equal', '50/50'], ['percent', 'Percent'], ['exact', 'Exact']]} />
          {v.method === 'percent' && <Percent value={v.percent} onChange={set('percent')} />}
          {v.method === 'exact' && <Field label={`${nameOf(members[0], userId)} share`} hint={amount >= (parsePesos(v.exact) ?? 0) ? `${nameOf(members[1], userId)} share: ${formatPeso(amount - (parsePesos(v.exact) ?? 0))}` : 'This is more than the total.'}><MoneyInput value={v.exact} onChange={set('exact')} /></Field>}
        </>}
        {fund && <>
          <Field label="Reason for using the fund"><Select value={v.reason} onChange={set('reason')} items={REASONS} /></Field>
          <AfterUse fund={fund} amount={amount} restore={oldTx?.goal_id === fund.id ? oldTx.amount : 0} />
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-brand" checked={v.sure} onChange={(e) => set('sure')(e.target.checked)} /> Yes, use the emergency fund</label>
        </>}
        <Field label="Receipt photo (optional)"><input type="file" accept="image/*" className="field" onChange={(e) => setFile(e.target.files[0] ?? null)} /></Field>
        {receipt && !file && <Button variant="secondary" onClick={() => setReceipt(null)}>Remove current receipt</Button>}
      </Form>
    </Sheet>
  );
}

function IncomeForm({ income, item }) {
  const { data, household, members, userId, today, act, close } = useApp();
  const both = members.length === 2;
  const one = members[0].user_id;
  const joint0 = income?.ownership === 'joint' || item?.type === 'shared';
  const share0 = income?.ownership === 'joint' ? incomeShare(income, one) : 0;
  const percent0 = income?.ownership === 'joint' ? centsToText(Math.round((share0 * 10000) / income.amount)) : centsToText(item?.slot1_bp ?? household.default_slot1_bp);
  const [v, set] = useFields({ ownership: joint0 ? 'joint' : 'individual', percent: percent0, amount: centsToText(income?.amount ?? item?.amount), date: income?.date ?? today, source: income?.source ?? item?.source ?? 'Salary', notes: income?.notes ?? item?.name ?? '' });
  const save = async (sure) => {
    const row = { amount: money(v.amount), date: v.date, source: v.source, notes: v.notes.trim() || null };
    if (v.ownership === 'joint') {
      const bp = percentBp(v.percent);
      const same = income && share0 && income.amount === row.amount && v.percent === percent0; // keep the exact centavos
      Object.assign(row, { ownership: 'joint', owner_id: null, share_user_id: one, share_amount: same ? share0 : splitAmount(row.amount, [{ user_id: one, bp }, { user_id: members[1].user_id, bp: 10000 - bp }], one)[one] });
    } else Object.assign(row, { ownership: 'individual', owner_id: userId, share_user_id: null, share_amount: null });
    if (!income) checkDouble(data, 'incomes', row, sure);
    if (item) await act(supabase.rpc('confirm_recurring_income', { p_id: item.id, p_index: item.next_index, p_amount: row.amount, p_date: row.date }), 'Income received');
    else if (income) await act(supabase.from('incomes').update(row).eq('id', income.id), 'Income updated');
    else await act(supabase.from('incomes').insert({ ...row, household_id: household.id }), 'Income added');
    close();
  };
  return (
    <Sheet title={item ? 'Confirm income received' : income ? 'Edit income' : 'Add income'}>
      <Form onSubmit={save}>
        <Field label="Amount"><MoneyInput big autoFocus value={v.amount} onChange={set('amount')} /></Field>
        {!item && both && <Segmented label="Whose income" value={v.ownership} onChange={set('ownership')} options={[['individual', 'My income'], ['joint', 'Joint income']]} />}
        {!item && v.ownership === 'joint' && <><Percent value={v.percent} onChange={set('percent')} /><p className="text-sm text-muted">Use this for money that belongs to both of you. Each share counts in that person's totals.</p></>}
        <DateField label="Date received" value={v.date} onChange={set('date')} />
        {!item && <><Field label="Source"><Select value={v.source} onChange={set('source')} items={SOURCES} /></Field><Notes value={v.notes} onChange={set('notes')} /></>}
      </Form>
    </Sheet>
  );
}

function RecurringForm({ item, kind = item?.kind ?? 'bill' }) {
  const { data, household, members, userId, today, act, close } = useApp();
  const isBill = kind === 'bill';
  const both = members.length === 2;
  const cats = data.categories.filter((c) => !c.archived || c.id === item?.category_id);
  const [v, set] = useFields({ name: item?.name ?? '', amount: centsToText(item?.amount), type: item?.type ?? (isBill && both ? 'shared' : 'personal'), category_id: item?.category_id ?? cats[0]?.id,
    source: item?.source ?? 'Salary', frequency: item?.frequency ?? 'monthly', anchor_date: item?.anchor_date ?? today, percent: centsToText(item?.slot1_bp ?? household.default_slot1_bp) });
  const save = async (sure) => {
    const row = { name: v.name.trim(), amount: money(v.amount), type: v.type, owner_id: v.type === 'personal' ? userId : null, category_id: isBill ? v.category_id : null,
      source: isBill ? null : v.source, frequency: v.frequency, anchor_date: v.anchor_date, slot1_bp: percentBp(v.percent) };
    if (!item) checkDouble(data, 'recurring_items', { ...row, kind }, sure);
    if (item && (item.frequency !== v.frequency || item.anchor_date !== v.anchor_date)) row.next_index = 0; // new schedule starts from its first date
    if (item) await act(supabase.from('recurring_items').update(row).eq('id', item.id), isBill ? 'Bill updated' : 'Recurring income updated');
    else await act(supabase.from('recurring_items').insert({ ...row, kind, household_id: household.id }), isBill ? 'Bill added' : 'Recurring income added');
    close();
  };
  // Changing the schedule restarts it, so past paid dates must not be reused.
  const locked = item && item.next_index > 0;
  return (
    <Sheet title={`${item ? 'Edit' : 'Add'} ${isBill ? 'recurring bill' : 'recurring income'}`}>
      <Form onSubmit={save}>
        <Field label="Name"><input className="field" required maxLength={80} placeholder={isBill ? 'Internet bill' : 'Monthly salary'} value={v.name} onChange={set('name')} /></Field>
        <Field label="Usual amount" hint="You can change this each time you record it."><MoneyInput value={v.amount} onChange={set('amount')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Repeats"><Select value={v.frequency} disabled={locked} onChange={set('frequency')} items={Object.entries(FREQUENCIES)} /></Field>
          <DateField label="First due date" disabled={locked} value={v.anchor_date} onChange={set('anchor_date')} />
        </div>
        {locked && <p className="text-sm text-muted">To change the dates, delete this item and add a new one. Your past records stay.</p>}
        {isBill ? <>
          <Field label="Category"><Select value={v.category_id} onChange={set('category_id')} items={cats.map((c) => [c.id, c.name])} /></Field>
          {both && <Segmented label="Bill type" value={v.type} onChange={set('type')} options={[['shared', 'Shared'], ['personal', 'Personal (mine)']]} />}
          {v.type === 'shared' && both && <Percent value={v.percent} onChange={set('percent')} />}
        </> : <>
          {both && <Segmented label="Whose income" value={v.type} onChange={set('type')} options={[['personal', 'My income'], ['shared', 'Joint income']]} />}
          {v.type === 'shared' && both && <Percent value={v.percent} onChange={set('percent')} />}
          <Field label="Source"><Select value={v.source} onChange={set('source')} items={SOURCES} /></Field></>}
      </Form>
    </Sheet>
  );
}

function LoanForm({ loan }) {
  const { data, members, today, act, close } = useApp();
  const both = members.length === 2;
  const rows0 = loan ? data.loan_schedule.filter((s) => s.loan_id === loan.id).map((s) => ({ due_date: s.due_date, amount: centsToText(s.amount) })) : null;
  const bp0 = loan?.ownership === 'joint' ? data.loan_shares.find((s) => s.loan_id === loan.id && s.user_id === members[0].user_id)?.bp : 5000;
  const [v, set] = useFields({ ownership: loan?.ownership ?? 'individual', lender: loan?.lender ?? '', purpose: loan?.purpose ?? '', principal: centsToText(loan?.principal), interest_fees: loan ? centsToText(loan.interest_fees) : '',
    start_date: loan?.start_date ?? today, num_payments: String(loan?.num_payments ?? 12), frequency: loan?.frequency ?? 'monthly', first_due_date: loan?.first_due_date ?? today, notes: loan?.notes ?? '', percent: centsToText(bp0 ?? 5000) });
  const [rows, setRows] = useState(rows0);
  const [error, setError] = useState('');
  const change = (key) => (x) => { set(key)(x); setRows(null); }; // a new schedule is needed
  const terms = () => {
    const n = Number(v.num_payments);
    if (!Number.isInteger(n) || n < 1 || n > 600) throw new Error('Enter 1 to 600 payments.');
    const out = { principal: money(v.principal, 'principal'), interest_fees: money(v.interest_fees || '0', 'interest', { zero: true }), num_payments: n, frequency: v.frequency, first_due_date: v.first_due_date };
    if (out.principal + out.interest_fees < n) throw new Error('The loan is too small for this many payments.');
    if (!v.first_due_date) throw new Error('Choose the first due date.');
    return out;
  };
  const generate = () => { try { setRows(generateSchedule(terms()).map((r) => ({ ...r, amount: centsToText(r.amount) }))); setError(''); } catch (e) { setError(e.message); } };
  const edit = (i, key, value) => setRows((old) => old.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  const total = rows?.reduce((t, r) => t + (parsePesos(r.amount) ?? 0), 0) ?? 0;
  const save = async (sure) => {
    const t = terms();
    if (!loan) checkDouble(data, 'loans', { lender: v.lender, principal: t.principal, start_date: v.start_date }, sure);
    const schedule = rows ? rows.map((r) => ({ due_date: r.due_date, amount: money(r.amount, 'payment amount') })) : generateSchedule(t);
    if (schedule.some((s) => !s.due_date)) throw new Error('Every payment needs a due date.');
    const bp = v.ownership === 'joint' ? percentBp(v.percent) : 0;
    await act(supabase.rpc('save_loan', { p: { id: loan?.id, ...t, ownership: v.ownership, lender: v.lender, purpose: v.purpose, start_date: v.start_date, notes: v.notes, schedule,
      shares: v.ownership === 'joint' ? [{ user_id: members[0].user_id, bp }, { user_id: members[1].user_id, bp: 10000 - bp }] : [] } }), loan ? 'Loan updated' : 'Loan added');
    close();
  };
  return (
    <Sheet title={loan ? 'Edit loan' : 'Add loan'}>
      <Form onSubmit={save}>
        {both && <Segmented label="Loan ownership" value={v.ownership} onChange={set('ownership')} options={[['individual', 'My loan'], ['joint', 'Joint loan']]} />}
        {v.ownership === 'joint' && <Percent value={v.percent} onChange={set('percent')} />}
        <Field label="Lender"><input className="field" required maxLength={80} placeholder="Pag-IBIG, cooperative, friend" value={v.lender} onChange={set('lender')} /></Field>
        <Field label="Purpose (optional)"><input className="field" maxLength={120} value={v.purpose} onChange={set('purpose')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount borrowed"><MoneyInput value={v.principal} onChange={change('principal')} /></Field>
          <Field label="Total interest + fees"><MoneyInput value={v.interest_fees} onChange={change('interest_fees')} /></Field>
          <Field label="No. of payments"><input className="field" inputMode="numeric" value={v.num_payments} onChange={change('num_payments')} /></Field>
          <Field label="How often"><Select value={v.frequency} onChange={change('frequency')} items={Object.entries(FREQUENCIES)} /></Field>
          <DateField label="Date borrowed" value={v.start_date} onChange={set('start_date')} />
          <DateField label="First due date" value={v.first_due_date} onChange={change('first_due_date')} />
        </div>
        <Notes value={v.notes} onChange={set('notes')} />
        {error && <Notice tone="bad">{error}</Notice>}
        {!rows ? <Button variant="secondary" onClick={generate}>Preview payment schedule</Button> : (
          <details open={!loan} className="rounded-xl border border-line p-3">
            <summary className="min-h-8 font-semibold">Schedule: {rows.length} payments, {formatPeso(total)}</summary>
            <p className="my-2 text-sm text-muted">Change any date or amount to match your lender.</p>
            <ol className="grid gap-2">{rows.map((r, i) => (
              <li key={i} className="grid grid-cols-2 gap-2">
                <input aria-label={`Payment ${i + 1} date`} type="date" className="field" value={r.due_date} onChange={(e) => edit(i, 'due_date', e.target.value)} />
                <MoneyInput aria-label={`Payment ${i + 1} amount`} value={r.amount} onChange={(x) => edit(i, 'amount', x)} />
              </li>))}</ol>
          </details>
        )}
      </Form>
    </Sheet>
  );
}

function PaymentForm({ loanId, payment }) {
  const { data, userId, today, act, close, open } = useApp();
  const people = usePeople();
  const active = data.loans.filter((l) => l.id === payment?.loan_id || loanStatus(data, l, today).remaining > 0);
  const [v, set, setV] = useFields(() => {
    const id = payment?.loan_id ?? loanId ?? active[0]?.id;
    const loan = data.loans.find((l) => l.id === id);
    return { loan_id: id, amount: centsToText(payment?.amount ?? (loan && loanStatus(data, loan, today).next?.remaining)), date: payment?.date ?? today, paid_by: payment?.paid_by ?? userId, notes: payment?.notes ?? '' };
  });
  const loan = data.loans.find((l) => l.id === v.loan_id);
  if (!loan) return <Sheet title="Loan payment"><p className="mb-4 text-muted">You have no unpaid loans.</p><Button className="w-full" onClick={() => open('loan')}>Add a loan</Button></Sheet>;
  const s = loanStatus(data, loan, today);
  const theirs = loan.ownership === 'individual' && loan.owner_id !== userId;
  const save = async (sure) => {
    if (!payment) checkDouble(data, 'loan_payments', { loan_id: v.loan_id, amount: money(v.amount), date: v.date }, sure);
    await act(supabase.rpc('save_loan_payment', { p: { id: payment?.id, loan_id: v.loan_id, amount: money(v.amount), date: v.date, paid_by: theirs ? userId : v.paid_by, notes: v.notes } }), payment ? 'Payment updated' : 'Payment added');
    close();
  };
  return (
    <Sheet title={payment ? 'Edit payment' : 'Record loan payment'}>
      <Form onSubmit={save}>
        <Field label="Loan"><Select value={v.loan_id} disabled={Boolean(payment)} items={active.map((l) => [l.id, `${l.lender} (${formatPeso(loanStatus(data, l, today).remaining)} left)`])}
          onChange={(e) => { const id = e.target.value; setV((o) => ({ ...o, loan_id: id, amount: centsToText(loanStatus(data, data.loans.find((l) => l.id === id), today).next?.remaining) })); }} /></Field>
        <Field label="Amount" hint={`Remaining balance: ${formatPeso(s.remaining + (payment?.amount ?? 0))}. Extra goes to your next payments.`}><MoneyInput big autoFocus value={v.amount} onChange={set('amount')} /></Field>
        <DateField label="Date paid" value={v.date} onChange={set('date')} />
        {theirs ? <Notice tone="info">This is your partner's loan. What you pay will be added to what they owe you.</Notice> : <Field label="Paid by"><Select value={v.paid_by} onChange={set('paid_by')} items={people} /></Field>}
        <Notes value={v.notes} onChange={set('notes')} />
      </Form>
    </Sheet>
  );
}

function FundForm({ fund, type = fund?.fund_type ?? 'goal', ownership }) {
  const { data, household, members, userId, today, act, close } = useApp();
  const emergency = type === 'emergency';
  const account = type === 'account'; // money you already have in GCash, a debit card or a bank
  const both = members.length === 2;
  const [v, set] = useFields({ name: fund?.name ?? '', purpose: fund?.purpose ?? '', ownership: fund?.ownership ?? ownership ?? (both && !account ? 'joint' : 'individual'), kept_in: fund?.kept_in ?? (account ? 'E-wallet' : 'Bank'), starting_balance: centsToText(fund?.starting_balance),
    target_mode: fund?.target_mode ?? (emergency ? 'months' : 'fixed'), target_amount: centsToText(fund?.target_amount), target_months: String(fund?.target_months ?? 3), essential_estimate: centsToText(fund?.essential_estimate),
    target_date: fund?.target_date ?? '', refill_amount: centsToText(fund?.refill_amount), notes: fund?.notes ?? '' });
  const auto = emergency ? emergencyStatus(data, { id: 'new', starting_balance: 0, target_mode: 'months', target_months: 1, essential_estimate: null, owner_id: v.ownership === 'individual' ? userId : null }, today).auto : null;
  const months = v.target_mode === 'months';
  const save = async (sure) => {
    const target_amount = months ? null : money(v.target_amount, 'target', { optional: !emergency });
    const estimate = emergency ? money(v.essential_estimate, 'monthly cost', { optional: true }) : null;
    if (months && !estimate && auto.expenses + auto.loans === 0) throw new Error('Enter your essential monthly cost. There are not enough records to compute it yet.');
    const row = { name: emergency ? (v.ownership === 'joint' ? 'Joint emergency fund' : 'My emergency fund') : v.name.trim(), purpose: v.purpose.trim() || null, kept_in: v.kept_in, starting_balance: money(v.starting_balance || '0', 'starting balance', { zero: true }),
      target_mode: v.target_mode, target_amount, target_months: months ? Number(v.target_months) : null, essential_estimate: estimate, target_date: v.target_date || null,
      refill_amount: emergency ? money(v.refill_amount, 'refill amount', { optional: true }) : null, notes: v.notes.trim() || null };
    if (!fund && !emergency) checkDouble(data, 'savings_goals', { name: row.name, fund_type: type, owner_id: v.ownership === 'individual' ? userId : null }, sure);
    if (fund) await act(supabase.from('savings_goals').update(row).eq('id', fund.id), account ? 'Account updated' : emergency ? 'Emergency fund updated' : 'Savings goal updated');
    else await act(supabase.from('savings_goals').insert({ ...row, fund_type: type, household_id: household.id, ownership: v.ownership, owner_id: v.ownership === 'individual' ? userId : null }), account ? 'Savings account added' : emergency ? 'Emergency fund added' : 'Savings goal added');
    close();
  };
  return (
    <Sheet title={`${fund ? 'Edit' : 'Add'} ${account ? 'savings account' : emergency ? 'emergency fund' : 'savings goal'}`}>
      <Form onSubmit={save}>
        {account && <div className="grid grid-cols-1 gap-1.5"><span className="text-sm font-medium">Where is the money?</span><Segmented label="Where is the money?" value={v.kept_in} onChange={set('kept_in')} options={(v.kept_in === 'Others' ? KEPT_IN : KEPT_IN.slice(0, 4)).map((k) => [k, k])} /></div>}
        {!emergency && <><Field label={account ? 'Account name' : 'Name'}><input className="field" required maxLength={80} placeholder={account ? ({ 'E-wallet': 'GCash or Maya', 'Debit card': 'BDO debit card', Bank: 'LandBank savings', Cash: 'Cash at home' }[v.kept_in] ?? 'Name') : 'House down payment'} value={v.name} onChange={set('name')} /></Field>
          {!account && <Field label="Purpose (optional)"><input className="field" maxLength={120} value={v.purpose} onChange={set('purpose')} /></Field>}</>}
        {!fund && !ownership && both && <Segmented label="Ownership" value={v.ownership} onChange={set('ownership')} options={account ? [['individual', 'Just mine'], ['joint', 'Joint']] : [['joint', 'Joint'], ['individual', 'Just mine']]} />}
        {account ? <Field label={fund ? 'Starting balance' : 'Balance now'} hint="This is money you already have, so it does not change this month's totals."><MoneyInput big={!fund} value={v.starting_balance} onChange={set('starting_balance')} /></Field> : <div className="grid grid-cols-2 gap-3">
          <Field label="Kept in"><Select value={v.kept_in} onChange={set('kept_in')} items={KEPT_IN} /></Field>
          <Field label="Starting balance"><MoneyInput value={v.starting_balance} onChange={set('starting_balance')} /></Field>
        </div>}
        {emergency && <Segmented label="Target type" value={v.target_mode} onChange={set('target_mode')} options={[['months', 'Months of costs'], ['fixed', 'Fixed amount']]} />}
        {months && <Field label="Months to cover"><Select value={v.target_months} onChange={set('target_months')} items={Array.from({ length: 12 }, (_, i) => [String(i + 1), `${i + 1} month${i ? 's' : ''}`])} /></Field>}
        {emergency && <Field label="Essential monthly cost (optional)" hint={auto.expenses + auto.loans > 0 ? `Leave blank to use ${formatPeso(auto.expenses + auto.loans)} from your records.` : 'Enter an estimate for now: food, rent, bills, transport and loans.'}><MoneyInput value={v.essential_estimate} onChange={set('essential_estimate')} /></Field>}
        {!account && <div className="grid grid-cols-2 gap-3">
          {!months && <Field label={emergency ? 'Target' : 'Target (optional)'}><MoneyInput value={v.target_amount} onChange={set('target_amount')} /></Field>}
          <Field label="Target date (optional)"><input type="date" className="field" value={v.target_date} onChange={set('target_date')} /></Field>
          {emergency && <Field label="Monthly refill (optional)"><MoneyInput value={v.refill_amount} onChange={set('refill_amount')} /></Field>}
        </div>}
        <Notes value={v.notes} onChange={set('notes')} />
        <p className="text-sm text-muted">Do not write account numbers, PINs or passwords here.</p>
      </Form>
    </Sheet>
  );
}

function FundTxForm({ goalId, type = 'goal', kind = 'deposit', tx }) {
  const { data, userId, today, act, close, open } = useApp();
  const people = usePeople();
  const emergency = type === 'emergency';
  const funds = data.savings_goals.filter((g) => (g.fund_type === 'emergency') === emergency && !g.archived && (g.ownership === 'joint' || g.owner_id === userId));
  const [v, set] = useFields({ goal_id: goalId ?? funds[0]?.id, kind: tx?.kind ?? kind, amount: centsToText(tx?.amount ?? (emergency && kind === 'deposit' ? funds.find((f) => f.id === (goalId ?? funds[0]?.id))?.refill_amount : null)), date: tx?.date ?? today, user_id: tx?.user_id ?? userId, reason: tx?.reason ?? 'Medical', notes: tx?.notes ?? '', sure: false });
  const fund = funds.find((f) => f.id === v.goal_id);
  if (!fund) return <Sheet title={emergency ? 'Emergency fund' : 'Savings'}><p className="mb-4 text-muted">{emergency ? 'Create an emergency fund first.' : 'Add a savings account or goal first.'}</p><Button className="w-full" onClick={() => open('fund', { type: emergency ? type : 'account' })}>{emergency ? 'Create emergency fund' : 'Add savings account'}</Button>{!emergency && <Button variant="secondary" className="mt-3 w-full" onClick={() => open('fund', { type: 'goal' })}>Add savings goal</Button>}</Sheet>;
  const using = emergency && v.kind === 'withdrawal';
  const undo = tx ? (tx.kind === 'withdrawal' ? tx.amount : -tx.amount) : 0;
  const save = async (sure) => {
    if (!tx) checkDouble(data, 'savings_transactions', { goal_id: v.goal_id, kind: v.kind, amount: money(v.amount), date: v.date }, sure);
    await act(supabase.rpc('save_fund_transaction', { p: { id: tx?.id, goal_id: v.goal_id, kind: v.kind, amount: money(v.amount), date: v.date, user_id: v.user_id, reason: using ? v.reason : null, notes: v.notes } }), tx ? 'Transaction updated' : { deposit: 'Deposit added', withdrawal: 'Withdrawal recorded', interest: 'Interest added' }[v.kind]);
    close();
  };
  return (
    <Sheet title={tx ? 'Edit transaction' : using ? 'Withdraw emergency cash' : emergency ? 'Emergency fund' : 'Savings'}>
      <Form onSubmit={save} disabled={using && !v.sure}>
        {!goalId && !tx && <Field label={emergency ? 'Fund' : 'Savings'}><Select value={v.goal_id} onChange={set('goal_id')} items={funds.map((f) => [f.id, emergency ? f.name : `${f.name} (${f.kept_in})`])} /></Field>}
        {!(using && !tx) && <Segmented label="Transaction" value={v.kind} onChange={set('kind')} options={[['deposit', 'Deposit'], ...(emergency && !tx ? [] : [['withdrawal', 'Withdraw']]), ['interest', 'Interest']]} />}
        <Field label="Amount" hint={using ? undefined : `Balance: ${formatPeso(fundBalance(data, fund))}`}><MoneyInput big autoFocus value={v.amount} onChange={set('amount')} /></Field>
        <DateField value={v.date} onChange={set('date')} />
        {fund.ownership === 'joint' && v.kind !== 'interest' && <Field label={v.kind === 'deposit' ? 'Who deposited' : 'Who took the money'}><Select value={v.user_id} onChange={set('user_id')} items={people} /></Field>}
        {using && <><Field label="Reason"><Select value={v.reason} onChange={set('reason')} items={REASONS} /></Field>
          <AfterUse fund={fund} amount={parsePesos(v.amount) ?? 0} restore={undo} />
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-brand" checked={v.sure} onChange={(e) => set('sure')(e.target.checked)} /> Yes, use the emergency fund</label></>}
        <Notes value={v.notes} onChange={set('notes')} />
      </Form>
    </Sheet>
  );
}

function UseEmergency({ goalId }) {
  const { open } = useApp();
  return (
    <Sheet title="Use emergency fund">
      <div className="grid grid-cols-1 gap-3">
        <button className="card p-4 text-left hover:bg-sunken" onClick={() => open('expense', { fundId: goalId })}><span className="block font-semibold">Pay an expense</span><span className="text-sm text-muted">Records the expense and takes the same amount from the fund.</span></button>
        <button className="card p-4 text-left hover:bg-sunken" onClick={() => open('fundTx', { goalId, type: 'emergency', kind: 'withdrawal' })}><span className="block font-semibold">Withdraw cash</span><span className="text-sm text-muted">Takes money from the fund without recording an expense.</span></button>
      </div>
    </Sheet>
  );
}

function SettleForm({ settlement }) {
  const { data, household, members, userId, partner, today, act, close } = useApp();
  const people = usePeople();
  const owed = netOwed(data, userId, partner.user_id);
  const [v, set] = useFields({ from: settlement?.from_user ?? (owed >= 0 ? partner.user_id : userId), amount: centsToText(settlement?.amount ?? (owed ? Math.abs(owed) : null)), date: settlement?.date ?? today, notes: settlement?.notes ?? '' });
  const save = async (sure) => {
    const row = { from_user: v.from, to_user: members.find((m) => m.user_id !== v.from).user_id, amount: money(v.amount), date: v.date, notes: v.notes.trim() || null };
    if (!settlement) checkDouble(data, 'settlements', row, sure);
    await act(settlement ? supabase.from('settlements').update(row).eq('id', settlement.id) : supabase.from('settlements').insert({ ...row, household_id: household.id }), settlement ? 'Settlement updated' : 'Settlement added');
    close();
  };
  return (
    <Sheet title={settlement ? 'Edit settlement' : 'Record settlement'}>
      <Form onSubmit={save}>
        <Field label="Who paid"><Select value={v.from} onChange={set('from')} items={people} /></Field>
        <Field label="Amount"><MoneyInput big autoFocus value={v.amount} onChange={set('amount')} /></Field>
        <DateField value={v.date} onChange={set('date')} />
        <Notes value={v.notes} onChange={set('notes')} />
      </Form>
    </Sheet>
  );
}

function BudgetForm({ budget, month }) {
  const { data, household, members, userId, today, act, close } = useApp();
  const both = members.length === 2;
  const [v, set] = useFields({ ownership: budget ? (budget.owner_id ? 'individual' : 'joint') : both ? 'joint' : 'individual', category_id: budget?.category_id ?? '', amount: centsToText(budget?.amount), aside: '' });
  const owner_id = v.ownership === 'joint' ? null : userId;
  // The same category can have one joint budget and one individual budget for each of you.
  const free = data.categories.filter((c) => (budget ? c.id === budget.category_id : !c.archived && !data.budgets.some((b) => b.category_id === c.id && b.owner_id === owner_id)));
  const category_id = free.some((c) => c.id === v.category_id) ? v.category_id : free[0]?.id;
  const [asking, setAsking] = useState(false);
  const save = async () => {
    if (!category_id) throw new Error('Every category already has this type of budget.');
    const amount = money(v.amount);
    if (budget) await act(supabase.from('budgets').update({ amount }).eq('id', budget.id), 'Budget updated');
    else {
      const aside = money(v.aside, 'set-aside amount', { optional: true, zero: true });
      const row = await act(supabase.from('budgets').insert({ household_id: household.id, category_id, amount, owner_id }).select().single(), aside ? null : 'Budget added');
      close();
      if (aside) await act(supabase.from('budget_funds').insert({ household_id: household.id, budget_id: row.id, month: month ?? monthOf(today), amount: aside, date: today, user_id: userId }), `Budget added, ${formatPeso(aside)} set aside`);
    }
    close();
  };
  return (
    <Sheet title={budget ? 'Edit budget' : 'Add budget'}>
      <Form onSubmit={save}>
        {both && !budget && <Segmented label="Whose budget" value={v.ownership} onChange={set('ownership')} options={[['joint', 'Joint budget'], ['individual', 'My budget']]} />}
        <p className="text-sm text-muted">{v.ownership === 'joint' ? 'A joint budget counts your shared expenses in this category.' : 'Your own budget counts only your personal expenses in this category.'}</p>
        <Field label="Category"><Select disabled={Boolean(budget)} value={category_id} onChange={set('category_id')} items={free.map((c) => [c.id, c.name])} /></Field>
        <Field label="Monthly budget"><MoneyInput big autoFocus value={v.amount} onChange={set('amount')} /></Field>
        {!budget && <Field label={`Already set aside for ${formatMonth(month ?? monthOf(today))} (optional)`} hint="Money you already separated for this budget. You can add more later."><MoneyInput value={v.aside} onChange={set('aside')} /></Field>}
      </Form>
      {budget && (asking ? <div className="mt-3 grid gap-3"><Notice tone="bad">Remove this budget and its set-aside records? Your expenses will stay.</Notice><Button variant="danger" onClick={async () => { await act(supabase.from('budgets').delete().eq('id', budget.id), 'Budget removed'); close(); }}>Yes, remove it</Button></div>
        : <Button variant="danger" className="mt-3 w-full" onClick={() => setAsking(true)}>Remove budget</Button>)}
    </Sheet>
  );
}

// Records that money was separated for one budget. It is not spending, so totals do not change.
function BudgetFundForm({ budget, fund, month: startMonth }) {
  const { data, household, userId, today, act, close } = useApp();
  const people = usePeople();
  const b = budget ?? data.budgets.find((x) => x.id === fund.budget_id);
  const now = monthOf(today);
  const first = fund?.month ?? startMonth ?? now;
  const left = budgetStatus(data, b, first).toSetAside;
  const [v, set] = useFields({ month: first, amount: centsToText(fund?.amount ?? (left || null)), date: fund?.date ?? today, user_id: fund?.user_id ?? userId, notes: fund?.notes ?? '' });
  const s = budgetStatus(data, b, v.month);
  const months = [...new Set([first, now, addMonthsToMonth(now, 1), addMonthsToMonth(now, 2)])].sort();
  const save = async (sure) => {
    const row = { month: v.month, amount: money(v.amount), date: v.date, user_id: v.user_id, notes: v.notes.trim() || null };
    if (!fund) checkDouble(data, 'budget_funds', { ...row, budget_id: b.id }, sure);
    await act(fund ? supabase.from('budget_funds').update(row).eq('id', fund.id) : supabase.from('budget_funds').insert({ ...row, household_id: household.id, budget_id: b.id }), fund ? 'Set-aside money updated' : 'Money set aside');
    close();
  };
  return (
    <Sheet title={fund ? 'Edit set-aside money' : `Set aside for ${data.categories.find((c) => c.id === b.category_id)?.name}`}>
      <Form onSubmit={save} submit={fund ? 'Save' : 'Done, record it'}>
        <Field label="Amount" hint={`${formatPeso(s.setAside)} of ${formatPeso(b.amount)} is set aside for ${formatMonth(v.month)}.`}><MoneyInput big autoFocus value={v.amount} onChange={set('amount')} /></Field>
        {fund ? <div className="grid grid-cols-2 gap-3">
          <Field label="For the month of"><Select value={v.month} onChange={set('month')} items={months.map((m) => [m, formatMonth(m)])} /></Field>
          <DateField value={v.date} onChange={set('date')} />
        </div> : <>
          <p className="rounded-xl bg-sunken px-4 py-3 text-sm">For the budget of <strong>{formatMonth(v.month)}</strong>. To use another month, close this and change the month on the Budgets page.</p>
          <DateField label="Date set aside" value={v.date} onChange={set('date')} />
        </>}
        {people.length > 1 && !b.owner_id && <Field label="Set aside by"><Select value={v.user_id} onChange={set('user_id')} items={people} /></Field>}
        <Notes value={v.notes} onChange={set('notes')} />
        <p className="text-sm text-muted">This only records that you separated the money. Add an expense when you spend it.</p>
      </Form>
    </Sheet>
  );
}
function BudgetRecords({ budget, month }) {
  const { data, open, userId } = useApp();
  const details = useDetails();
  const rows = data.budget_funds.filter((f) => f.budget_id === budget.id && f.month === month).sort((x, y) => y.date.localeCompare(x.date) || y.created_at.localeCompare(x.created_at));
  return (
    <Sheet title={`${data.categories.find((c) => c.id === budget.category_id)?.name}: set aside`}>
      <p className="mb-2 text-muted">{formatMonth(month)}</p>
      {rows.length ? <ul>{rows.map((f) => <Row key={f.id} onClick={() => details.SetAside(f)} title={f.notes || 'Money set aside'} sub={<><Person id={f.user_id} /><span>{formatDate(f.date)}</span></>} right={<Money cents={f.amount} />} />)}</ul> : <p className="text-muted">Nothing set aside yet.</p>}
      {(!budget.owner_id || budget.owner_id === userId) && <Button className="mt-4 w-full" onClick={() => open('budgetFund', { budget, month })}>Set aside money</Button>}
    </Sheet>
  );
}

function CategoryForm({ category }) {
  const { household, act, close } = useApp();
  const [v, set] = useFields({ name: category?.name ?? '', essential: category?.essential ?? false, archived: category?.archived ?? false });
  const check = (key, text) => <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-brand" checked={v[key]} onChange={(e) => set(key)(e.target.checked)} />{text}</label>;
  const save = async () => {
    const row = { name: v.name.trim(), essential: v.essential, archived: v.archived };
    await act(category ? supabase.from('categories').update(row).eq('id', category.id) : supabase.from('categories').insert({ ...row, household_id: household.id }), category ? 'Category updated' : 'Category added');
    close();
  };
  return (
    <Sheet title={category ? 'Edit category' : 'Add category'}>
      <Form onSubmit={save}>
        <Field label="Name"><input className="field" required maxLength={40} value={v.name} onChange={set('name')} /></Field>
        {check('essential', 'Essential (counts toward your emergency fund target)')}
        {category && check('archived', 'Archived (hidden from new expenses)')}
      </Form>
    </Sheet>
  );
}

// Shows one record, with who added it, and lets the right person edit or delete it.
function Detail({ title, amount, lines = [], record, edit, remove, receipt, note }) {
  const { open, act, close, notify } = useApp();
  const [image, setImage] = useState(null);
  const [asking, setAsking] = useState(false);
  const showReceipt = async () => {
    const { data, error } = await supabase.storage.from('receipts').createSignedUrl(receipt, 120);
    if (error) notify('The receipt could not be opened.'); else setImage(data.signedUrl);
  };
  return (
    <Sheet title={title}>
      <div className="grid grid-cols-1 gap-4">
        {amount !== undefined && <Money cents={amount} className="text-3xl font-bold" />}
        <dl className="grid gap-2">
          {[...lines, record && ['Added by', <Person id={record.created_by} />]].filter((l) => l && l[1]).map(([k, val]) => <div key={k} className="flex justify-between gap-4 border-b border-line pb-2"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{val}</dd></div>)}
        </dl>
        {receipt && (image ? <img src={image} alt="Receipt" className="rounded-xl" /> : <Button variant="secondary" onClick={showReceipt}>View receipt</Button>)}
        {note && <Notice tone="info">{note}</Notice>}
        {!edit && !remove && !note && <Notice tone="info">Only the owner can change this record.</Notice>}
        {asking ? (
          <Form danger submit="Yes, delete it" onSubmit={async () => { await act(remove.job(), 'Deleted'); remove.after?.(); close(); }}>
            <Notice tone="bad">{remove.warning ?? 'Delete this record? This cannot be undone.'}</Notice>
            <Button variant="secondary" onClick={() => setAsking(false)}>Keep it</Button>
          </Form>
        ) : <div className="flex gap-3">
          {remove && <Button variant="danger" className="flex-1" onClick={() => setAsking(true)}><Trash2 size={18} aria-hidden /> Delete</Button>}
          {edit && <Button className="flex-1" onClick={() => open(...edit)}>Edit</Button>}
        </div>}
      </div>
    </Sheet>
  );
}

export function useDetails() {
  const { data, members, open, userId, person, fundName } = useApp();
  const mine = (o) => (o.ownership ?? o.type) !== 'individual' && (o.ownership ?? o.type) !== 'personal' ? true : o.owner_id === userId;
  return {
    mine,
    Expense(e) {
      const fund = data.savings_goals.find((g) => g.id === e.fund_id);
      const ok = mine(e) && (!fund || mine(fund));
      const reason = data.savings_transactions.find((t) => t.expense_id === e.id)?.reason;
      const cat = data.categories.find((c) => c.id === e.category_id)?.name;
      open('detail', { title: e.description || cat, amount: e.amount, record: e, receipt: e.receipt_path,
        lines: [['Date', formatDate(e.date)], ['Category', cat], ['Type', e.type === 'shared' ? 'Shared' : 'Personal'], ['Paid by', fund ? fundName(fund) : <Person id={e.paid_by} />], ['Reason', reason],
          ...(e.type === 'shared' ? data.expense_splits.filter((s) => s.expense_id === e.id).map((s) => [`${person(s.user_id)?.name}'s share`, <Money cents={s.amount} />]) : [])],
        edit: ok && ['expense', { expense: e }], remove: ok && { job: () => supabase.rpc('delete_expense', { p_id: e.id }), after: () => removeReceipt(e.receipt_path), warning: fund ? 'Delete this expense? The money goes back to the emergency fund.' : undefined } });
    },
    Income(i) {
      const ok = mine(i);
      open('detail', { title: 'Income', amount: i.amount, record: i, lines: [['Belongs to', <Person id={i.owner_id} none="Joint" />], ...(i.ownership === 'joint' ? members.map((m) => [`${m.name}'s share`, <Money cents={incomeShare(i, m.user_id)} />]) : []), ['Date', formatDate(i.date)], ['Source', i.source], ['Notes', i.notes]],
        edit: ok && ['income', { income: i }], remove: ok && { job: () => supabase.from('incomes').delete().eq('id', i.id) } });
    },
    Payment(p) {
      const loan = data.loans.find((l) => l.id === p.loan_id);
      const ok = mine(loan) || p.created_by === userId;
      open('detail', { title: 'Loan payment', amount: p.amount, record: p, lines: [['Loan', loan.lender], ['Date', formatDate(p.date)], ['Paid by', <Person id={p.paid_by} />], ['Notes', p.notes]],
        edit: ok && ['payment', { payment: p }], remove: ok && { job: () => supabase.rpc('delete_loan_payment', { p_id: p.id }) } });
    },
    FundTx(t) {
      const fund = data.savings_goals.find((g) => g.id === t.goal_id);
      const linked = data.expenses.find((e) => e.id === t.expense_id);
      if (linked) return this.Expense(linked);
      const ok = mine(fund) && !fund.archived;
      return open('detail', { title: { deposit: 'Deposit', withdrawal: 'Withdrawal', interest: 'Interest earned' }[t.kind], amount: t.amount, record: t, lines: [['Fund', fundName(fund)], ['Date', formatDate(t.date)], ['Person', <Person id={t.user_id} />], ['Reason', t.reason], ['Notes', t.notes]],
        note: fund.archived ? 'This fund is archived.' : null, edit: ok && ['fundTx', { tx: t, goalId: fund.id, type: fund.fund_type }], remove: ok && { job: () => supabase.rpc('delete_fund_transaction', { p_id: t.id }) } });
    },
    Settlement(s) {
      open('detail', { title: 'Settlement', amount: s.amount, record: s, lines: [['From', <Person id={s.from_user} />], ['To', <Person id={s.to_user} />], ['Date', formatDate(s.date)], ['Notes', s.notes]],
        edit: ['settle', { settlement: s }], remove: { job: () => supabase.from('settlements').delete().eq('id', s.id) } });
    },
    SetAside(f) {
      const budget = data.budgets.find((b) => b.id === f.budget_id);
      const ok = !budget?.owner_id || budget.owner_id === userId;
      open('detail', { title: 'Money set aside', amount: f.amount, record: f, lines: [['Budget', data.categories.find((c) => c.id === budget?.category_id)?.name], ['For', formatMonth(f.month)], ['Date', formatDate(f.date)], ['Set aside by', <Person id={f.user_id} />], ['Notes', f.notes]],
        edit: ok && ['budgetFund', { fund: f }], remove: ok && { job: () => supabase.from('budget_funds').delete().eq('id', f.id) } });
    },
    Any(row) {
      if (row.kind === 'Income') this.Income(row.record);
      else if (row.kind === 'Expense') this.Expense(row.record);
      else if (row.kind === 'Loan payment') this.Payment(row.record);
      else if (row.kind === 'Settlement') this.Settlement(row.record);
      else this.FundTx(row.record);
    },
  };
}

function LogOut() {
  const { session, close } = useApp();
  const out = async () => { await supabase.auth.signOut({ scope: 'local' }); close(); };
  return (
    <Sheet title="Log out?">
      <p className="mb-4 text-muted">You are logged in as <span className="font-medium break-words text-ink">{session?.user?.email}</span>. Your other devices stay logged in.</p>
      <div className="flex gap-3"><Button variant="secondary" className="flex-1" onClick={close}>Stay</Button><Button className="flex-1" onClick={out}>Log out</Button></div>
    </Sheet>
  );
}

function AddMenu() {
  const { open } = useApp();
  const items = [['Expense', 'expense'], ['Income', 'income'], ['Loan payment', 'payment'], ['Savings deposit', 'fundTx', { type: 'goal' }], ['Emergency fund deposit', 'fundTx', { type: 'emergency' }]];
  return <Sheet title="What do you want to add?"><div className="grid gap-2">{items.map(([label, name, props]) => <Button key={label} variant="secondary" className="min-h-14 !justify-start" onClick={() => open(name, props)}>{label}</Button>)}</div></Sheet>;
}

const FORMS = { add: AddMenu, logOut: LogOut, expense: ExpenseForm, income: IncomeForm, recurring: RecurringForm, loan: LoanForm, payment: PaymentForm, fund: FundForm, fundTx: FundTxForm, useEmergency: UseEmergency, settle: SettleForm, budget: BudgetForm, budgetFund: BudgetFundForm, budgetRecords: BudgetRecords, category: CategoryForm, detail: Detail };
export function FormHost() {
  const { form } = useApp();
  if (!form) return null;
  const Active = FORMS[form.name];
  return <Active key={form.key} {...form.props} />;
}
