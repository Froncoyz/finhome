// Turns every kind of record into one list, for recent activity and reports.
import { expenseShare, loanPaymentShare } from './finance.js';

export function allRecords(data, userId = null) {
  const cat = (id) => data.categories.find((c) => c.id === id)?.name ?? '';
  const rows = [
    ...data.incomes.filter((i) => !userId || i.owner_id === userId).map((r) => ({ r, kind: 'Income', group: r.source, label: r.notes || r.source, person: r.owner_id, amount: r.amount, sign: 1 })),
    ...data.expenses.map((r) => ({ r, kind: 'Expense', group: cat(r.category_id), label: r.description || cat(r.category_id), person: r.paid_by, amount: userId ? expenseShare(data, r, userId) : r.amount, sign: -1 })),
    ...data.loan_payments.map((r) => ({ r, kind: 'Loan payment', group: 'Loan', label: data.loans.find((l) => l.id === r.loan_id)?.lender, person: r.paid_by, amount: userId ? loanPaymentShare(data, r, userId) : r.amount, sign: -1 })),
    ...data.savings_transactions.filter((r) => !r.expense_id && (!userId || r.user_id === userId)).map((r) => {
      const goal = data.savings_goals.find((g) => g.id === r.goal_id);
      const place = goal?.fund_type === 'emergency' ? 'Emergency fund' : 'Savings';
      return { r, kind: `${place} ${r.kind}`, group: place, label: goal?.name, person: r.user_id, amount: r.amount, sign: r.kind === 'deposit' ? -1 : r.kind === 'withdrawal' ? 1 : 0 };
    }),
    ...data.settlements.filter((r) => !userId || [r.from_user, r.to_user].includes(userId)).map((r) => ({ r, kind: 'Settlement', group: 'Settlement', label: 'Settled up', person: r.from_user, amount: r.amount, sign: 0 })),
  ];
  return rows.filter((x) => x.amount > 0).map(({ r, ...x }) => ({ ...x, id: r.id, date: r.date, created_at: r.created_at, record: r }))
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
}

export function toCsv(rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+@\t\r]|^-(?!\d)/.test(s)) s = `'${s}`; // stops spreadsheets from running text as a formula
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
export function downloadCsv(name, rows) {
  const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
