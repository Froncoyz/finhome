import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { friendly, supabase } from '../lib/supabase.js';
import { useApp } from '../lib/store.jsx';
import { formatPeso } from '../lib/money.js';
import { formatDate, formatMonth, todayManila } from '../lib/dates.js';
import { Button, Card, Empty, Field, Money, Notice, Page } from '../components/ui.jsx';
import { useDetails } from '../components/forms.jsx';

const THINGS = { expenses: 'an expense', incomes: 'an income', loans: 'a loan', loan_payments: 'a loan payment', savings_goals: 'a savings or emergency fund', savings_transactions: 'a savings transaction',
  settlements: 'a settlement', budgets: 'a budget', budget_funds: 'money set aside', recurring_items: 'a recurring item', categories: 'a category', households: 'the household settings' };
const FILTERS = { expenses: 'Expenses', incomes: 'Income', loans: 'Loans', loan_payments: 'Loan payments', savings_goals: 'Savings and funds', savings_transactions: 'Savings transactions', settlements: 'Settlements', budgets: 'Budgets', budget_funds: 'Money set aside', recurring_items: 'Recurring items', categories: 'Categories', households: 'Household settings' };
const FIELDS = { category_id: 'Category', paid_by: 'Paid by', owner_id: 'Owner', fund_id: 'Emergency fund', user_id: 'Person', from_user: 'From', to_user: 'To', kept_in: 'Kept in', slot1_bp: 'Split', default_slot1_bp: 'Default split', receipt_path: 'Receipt', split_method: 'Split', interest_fees: 'Interest and fees', num_payments: 'Number of payments', anchor_date: 'First due date', kind: 'Type' };
const CENTS = ['amount', 'principal', 'interest_fees', 'starting_balance', 'target_amount', 'essential_estimate', 'refill_amount'];
const ACTIONS = { added: [Plus, 'bg-two-soft text-two'], edited: [Pencil, 'bg-one-soft text-one'], deleted: [Trash2, 'bg-bad-soft text-bad'] };
const PAGE = 50;
const timeOf = (iso) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

export default function Audit() {
  const { data, members, userId, person, today } = useApp();
  const details = useDetails();
  const navigate = useNavigate();
  const [f, setF] = useState({ actor: '', action: '', entity: '' });
  const [size, setSize] = useState(PAGE);
  const [state, setState] = useState({ rows: null, error: '' });
  useEffect(() => {
    let current = true;
    let q = supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).order('id');
    if (f.actor) q = q.eq('actor_id', f.actor);
    if (f.action) q = q.eq('action', f.action);
    if (f.entity) q = q.eq('entity', f.entity);
    q.range(0, size).then(({ data: rows, error }) => { if (current) setState(error ? { rows: [], error: friendly(error) } : { rows, error: '' }); });
    return () => { current = false; };
  }, [f, size, data]);

  const set = (key) => (e) => { setSize(PAGE); setF({ ...f, [key]: e.target.value }); };
  const show = (field, value) => {
    if (value === null || value === undefined || value === '') return 'none';
    if (CENTS.includes(field)) return formatPeso(value);
    if (field === 'category_id') return data.categories.find((c) => c.id === value)?.name ?? 'removed category';
    if (field === 'fund_id') return data.savings_goals.find((g) => g.id === value)?.name ?? 'removed fund';
    if (['paid_by', 'owner_id', 'user_id', 'from_user', 'to_user'].includes(field)) return person(value)?.name ?? 'someone';
    if (field.endsWith('slot1_bp')) return `${value / 100}%`;
    if (field === 'receipt_path') return 'photo';
    if (field === 'month') return formatMonth(value);
    if (field.endsWith('date')) return formatDate(value);
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    return String(value);
  };
  const opener = (r) => {
    const find = (table) => data[table].find((x) => x.id === r.record_id);
    const jobs = { expenses: 'Expense', incomes: 'Income', loan_payments: 'Payment', savings_transactions: 'FundTx', settlements: 'Settlement', budget_funds: 'SetAside' };
    if (jobs[r.entity] && find(r.entity)) return () => details[jobs[r.entity]](find(r.entity));
    if (r.entity === 'loans' && find('loans')) return () => navigate(`/loans/${r.record_id}`);
    if (r.entity === 'savings_goals' && find('savings_goals')) return () => navigate(find('savings_goals').fund_type === 'emergency' ? '/emergency' : `/savings/${r.record_id}`);
    return null;
  };
  const days = [];
  for (const r of (state.rows ?? []).slice(0, size)) {
    const day = todayManila(new Date(r.created_at));
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1).rows.push(r);
  }
  return (
    <Page title="Audit Logs">
      <p className="text-muted">Everything added, edited or deleted in your household. Entries cannot be changed.</p>
      <Card className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Person"><select className="field" value={f.actor} onChange={set('actor')}><option value="">Everyone</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.user_id === userId ? 'Me' : m.name}</option>)}</select></Field>
        <Field label="Action"><select className="field" value={f.action} onChange={set('action')}><option value="">All actions</option><option value="added">Added</option><option value="edited">Edited</option><option value="deleted">Deleted</option></select></Field>
        <Field label="Section"><select className="field" value={f.entity} onChange={set('entity')}><option value="">All sections</option>{Object.entries(FILTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      </Card>
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      {state.rows === null ? <p role="status" className="text-muted">Loading…</p> : !days.length && !state.error ? <Card><Empty title="No entries found">Try different filters.</Empty></Card> : days.map(({ day, rows }) => (
        <Card key={day}><h2 className="mb-1 font-semibold">{day === today ? 'Today' : formatDate(day)}</h2>
          <ul>{rows.map((r) => {
            const [Icon, tone] = ACTIONS[r.action];
            const go = opener(r);
            const joined = r.entity === 'household_members';
            const Tag = go ? 'button' : 'div';
            return (
              <li key={r.id} className="border-t border-line first:border-0">
                <Tag {...(go ? { type: 'button', onClick: go } : {})} className={`flex items-start gap-3 py-3 text-left ${go ? '-mx-2 w-[calc(100%+1rem)] rounded-xl px-2 hover:bg-sunken' : 'w-full'}`}>
                  <span className={`grid size-9 shrink-0 place-items-center rounded-full ${tone}`}><Icon size={17} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block"><span className="font-semibold">{r.actor_id === userId ? 'You' : person(r.actor_id)?.name ?? 'Someone'}</span> {joined ? 'joined the household' : `${r.action} ${THINGS[r.entity] ?? 'a record'}`}</span>
                    {!joined && r.entity !== 'households' && r.label && <span className="block truncate font-medium">{r.label}</span>}
                    {r.changes.map((c) => <span key={c.field} className="block text-sm break-words text-muted">{FIELDS[c.field] ?? c.field[0].toUpperCase() + c.field.slice(1).replaceAll('_', ' ')}: {show(c.field, c.from)} → <span className="text-ink">{show(c.field, c.to)}</span></span>)}
                    <time dateTime={r.created_at} className="block text-sm text-muted">{timeOf(r.created_at)}</time>
                  </span>
                  {r.amount !== null && <Money cents={r.amount} className="font-semibold" />}
                </Tag>
              </li>
            );
          })}</ul>
        </Card>
      ))}
      {state.rows?.length > size && <Button variant="secondary" onClick={() => setSize(size + PAGE)}>Show more</Button>}
    </Page>
  );
}
