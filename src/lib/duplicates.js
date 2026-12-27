// Finds a record that looks the same as the one being saved.
import { formatPeso } from './money.js';
import { formatDate, formatMonth } from './dates.js';

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const RULES = {
  expenses: { keys: ['amount', 'date', 'category_id'], text: (r) => `an expense of ${formatPeso(r.amount)} in this category on ${formatDate(r.date)}` },
  incomes: { keys: ['amount', 'date', 'source', 'owner_id'], text: (r) => `an income of ${formatPeso(r.amount)} on ${formatDate(r.date)}` },
  loans: { keys: ['lender', 'principal', 'start_date'], text: (r) => `a loan of ${formatPeso(r.principal)} from ${r.lender}` },
  loan_payments: { keys: ['loan_id', 'amount', 'date'], text: (r) => `a payment of ${formatPeso(r.amount)} for this loan on ${formatDate(r.date)}` },
  savings_transactions: { keys: ['goal_id', 'kind', 'amount', 'date'], text: (r) => `a ${r.kind} of ${formatPeso(r.amount)} here on ${formatDate(r.date)}` },
  savings_goals: { keys: ['name', 'fund_type', 'owner_id'], text: (r) => `savings named ${r.name}` },
  settlements: { keys: ['from_user', 'amount', 'date'], text: (r) => `a settlement of ${formatPeso(r.amount)} on ${formatDate(r.date)}` },
  recurring_items: { keys: ['name', 'kind', 'owner_id'], text: (r) => `${r.name} as a recurring item` },
  budget_funds: { keys: ['budget_id', 'month', 'amount', 'date'], text: (r) => `${formatPeso(r.amount)} set aside for ${formatMonth(r.month)} on ${formatDate(r.date)}` },
};
export function findDouble(data, table, row) {
  const found = data[table].find((x) => !x.archived && RULES[table].keys.every((k) => same(x[k], row[k])));
  return found ? RULES[table].text(found) : null;
}
// Stops the save and lets the form ask "save anyway?"
export function checkDouble(data, table, row, sure) {
  const text = !sure && findDouble(data, table, row);
  if (text) throw Object.assign(new Error(`You already recorded ${text}. Save it again only if this is a different one.`), { double: true });
}
