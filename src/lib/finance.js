// Every money rule lives here, as plain functions of the saved records.
import { splitAmount } from './money.js';
import { addDays, addMonthsToMonth, daysBetween, monthOf, occurrence } from './dates.js';

const sum = (rows, pick = (r) => r.amount) => rows.reduce((total, r) => total + pick(r), 0);
export const FREQUENCIES = { weekly: 'Weekly', semimonthly: 'Twice a month', monthly: 'Monthly' };

const splitsOf = (data, expense) => data.expense_splits.filter((s) => s.expense_id === expense.id);
export const expenseShare = (data, expense, userId) => sum(splitsOf(data, expense).filter((s) => s.user_id === userId));
const sharesOf = (data, loanId) => data.loan_shares.filter((s) => s.loan_id === loanId);
export const loanPaymentShare = (data, payment, userId) =>
  splitAmount(payment.amount, sharesOf(data, payment.loan_id), payment.paid_by)[userId] ?? 0;

// Joint income stores one member's share. The other member gets the rest.
export function incomeShare(income, userId) {
  if (income.ownership !== 'joint') return income.owner_id === userId ? income.amount : 0;
  return income.share_user_id === userId ? income.share_amount : income.amount - income.share_amount;
}

// ---------- Monthly totals ----------
function fundMovement(data, tx, userId) {
  if (!userId) return tx.amount;
  const goal = data.savings_goals.find((g) => g.id === tx.goal_id);
  const expense = tx.expense_id && data.expenses.find((e) => e.id === tx.expense_id);
  // A bill paid by the joint fund is divided the same way as the bill itself.
  if (expense && goal?.ownership === 'joint') return expenseShare(data, expense, userId);
  return tx.user_id === userId ? tx.amount : 0;
}

export function monthTotals(data, month, userId = null) {
  const inMonth = (r) => monthOf(r.date) === month;
  const income = sum(data.incomes.filter(inMonth), (i) => (userId ? incomeShare(i, userId) : i.amount));
  const expenses = sum(data.expenses.filter(inMonth), (e) => (userId ? expenseShare(data, e, userId) : e.amount));
  const loanPayments = sum(data.loan_payments.filter(inMonth), (p) => (userId ? loanPaymentShare(data, p, userId) : p.amount));
  const moves = data.savings_transactions.filter(inMonth);
  const deposits = sum(moves.filter((t) => t.kind === 'deposit'), (t) => fundMovement(data, t, userId));
  const withdrawals = sum(moves.filter((t) => t.kind === 'withdrawal'), (t) => fundMovement(data, t, userId));
  return { income, expenses, loanPayments, deposits, withdrawals, left: income - expenses - loanPayments - deposits + withdrawals };
}

export function categorySpending(data, month, userId = null) {
  const totals = new Map();
  for (const e of data.expenses) {
    if (monthOf(e.date) !== month) continue;
    const amount = userId ? expenseShare(data, e, userId) : e.amount;
    if (amount) totals.set(e.category_id, (totals.get(e.category_id) ?? 0) + amount);
  }
  return [...totals].map(([id, amount]) => ({ id, name: data.categories.find((c) => c.id === id)?.name ?? 'Others', amount }))
    .sort((a, b) => b.amount - a.amount);
}

// ---------- Who owes whom ----------
// Each row says how much `amount` moves the balance. Positive: B owes A. Negative: A owes B.
export function settleBreakdown(data, a, b) {
  const rows = [];
  for (const e of data.expenses) {
    if (e.type !== 'shared' || !e.paid_by) continue; // no payer = the joint emergency fund paid
    const amount = e.paid_by === a ? expenseShare(data, e, b) : -expenseShare(data, e, a);
    rows.push({ id: e.id, kind: 'expense', date: e.date, paid_by: e.paid_by, label: e.description || data.categories.find((c) => c.id === e.category_id)?.name, total: e.amount, amount });
  }
  for (const p of data.loan_payments) {
    const amount = p.paid_by === a ? loanPaymentShare(data, p, b) : -loanPaymentShare(data, p, a);
    rows.push({ id: p.id, kind: 'loan', date: p.date, paid_by: p.paid_by, label: `Loan: ${data.loans.find((l) => l.id === p.loan_id)?.lender}`, total: p.amount, amount });
  }
  for (const s of data.settlements) {
    rows.push({ id: s.id, kind: 'settlement', date: s.date, paid_by: s.from_user, label: 'Settlement', total: s.amount, amount: s.from_user === b ? -s.amount : s.amount });
  }
  return rows.filter((r) => r.amount !== 0).sort((x, y) => y.date.localeCompare(x.date));
}
export const netOwed = (data, a, b) => sum(settleBreakdown(data, a, b));

// ---------- Loans ----------
export function generateSchedule({ principal, interest_fees, num_payments, frequency, first_due_date }) {
  const total = principal + interest_fees;
  const base = Math.floor(total / num_payments);
  const extra = total - base * num_payments; // leftover centavos go on the last payment
  return Array.from({ length: num_payments }, (_, i) => ({
    due_date: occurrence(first_due_date, frequency, i),
    amount: base + (i === num_payments - 1 ? extra : 0),
  }));
}

export function loanStatus(data, loan, today) {
  const schedule = data.loan_schedule.filter((s) => s.loan_id === loan.id).sort((a, b) => a.seq - b.seq);
  const total = sum(schedule);
  const paid = sum(data.loan_payments.filter((p) => p.loan_id === loan.id));
  let pool = paid; // payments cover the oldest installment first
  const rows = schedule.map((s) => {
    const covered = Math.min(pool, s.amount);
    pool -= covered;
    const remaining = s.amount - covered;
    return { ...s, covered, remaining, overdue: remaining > 0 && s.due_date < today };
  });
  return {
    rows, total, paid, remaining: total - paid,
    percent: total ? Math.min(100, Math.floor((paid * 100) / total)) : 0,
    next: rows.find((r) => r.remaining > 0) ?? null,
    overdue: sum(rows.filter((r) => r.overdue), (r) => r.remaining),
  };
}
export function remainingDebt(data, today, userId = null) {
  return sum(data.loans, (loan) => {
    const left = loanStatus(data, loan, today).remaining;
    if (!userId) return left;
    const shares = sharesOf(data, loan.id);
    return splitAmount(left, shares, shares[0]?.user_id)[userId] ?? 0;
  });
}

// ---------- Savings and emergency funds ----------
export const fundTransactions = (data, goalId) => data.savings_transactions.filter((t) => t.goal_id === goalId);
export const fundBalance = (data, goal) =>
  goal.starting_balance + sum(fundTransactions(data, goal.id), (t) => (t.kind === 'withdrawal' ? -t.amount : t.amount));
// 'goal' covers savings goals and savings accounts. The emergency fund is always separate.
export const totalFunds = (data, fundType, ownership) =>
  sum(data.savings_goals.filter((g) => (g.fund_type === 'emergency') === (fundType === 'emergency') && (!ownership || g.ownership === ownership)), (g) => fundBalance(data, g));

export function monthlyNeeded(remaining, targetDate, today) {
  if (!targetDate || remaining <= 0) return null;
  const [ty, tm] = targetDate.split('-').map(Number);
  const [y, m] = today.split('-').map(Number);
  return Math.ceil(remaining / Math.max(1, (ty - y) * 12 + tm - m));
}

export function goalStatus(data, goal, today) {
  const balance = fundBalance(data, goal);
  const target = goal.target_amount;
  const remaining = target ? Math.max(0, target - balance) : 0;
  return {
    balance, target, remaining,
    percent: target ? Math.min(100, Math.floor((balance * 100) / target)) : null,
    complete: Boolean(target) && balance >= target,
    monthly: monthlyNeeded(remaining, goal.target_date, today),
  };
}

export function essentialMonthlyCost(data, today, userId = null) {
  const essential = new Set(data.categories.filter((c) => c.essential).map((c) => c.id));
  const current = monthOf(today);
  const first = data.expenses.reduce((min, e) => (monthOf(e.date) < min ? monthOf(e.date) : min), current);
  const months = [1, 2, 3].map((n) => addMonthsToMonth(current, -n)).filter((m) => m >= first);
  const spent = sum(
    data.expenses.filter((e) => essential.has(e.category_id) && !e.fund_id && months.includes(monthOf(e.date))),
    (e) => (userId ? expenseShare(data, e, userId) : e.amount),
  );
  const loans = sum(data.loans, (loan) => {
    const next = loanStatus(data, loan, today).next;
    if (!next) return 0;
    const monthly = loan.frequency === 'weekly' ? Math.round((next.amount * 52) / 12) : loan.frequency === 'semimonthly' ? next.amount * 2 : next.amount;
    if (!userId) return monthly;
    const shares = sharesOf(data, loan.id);
    return splitAmount(monthly, shares, shares[0]?.user_id)[userId] ?? 0;
  });
  return { months: months.length, expenses: months.length ? Math.round(spent / months.length) : 0, loans };
}

export function emergencyStatus(data, fund, today) {
  const auto = essentialMonthlyCost(data, today, fund.owner_id);
  const monthlyCost = fund.essential_estimate ?? auto.expenses + auto.loans;
  const balance = fundBalance(data, fund);
  const target = fund.target_mode === 'months' ? monthlyCost * fund.target_months : fund.target_amount ?? 0;
  const remaining = Math.max(0, target - balance);
  const covered = (cents) => (monthlyCost ? Math.floor((cents * 10) / monthlyCost) / 10 : null);
  const months = covered(balance);
  let status = 'Good progress';
  if (balance === 0) status = 'Not started';
  else if (target && balance >= target) status = 'Fully funded';
  else if (months === null || balance < monthlyCost) status = 'Building';
  return {
    auto, monthlyCost, balance, target, remaining, months, covered, status,
    percent: target ? Math.min(100, Math.floor((balance * 100) / target)) : 0,
    low: monthlyCost > 0 && balance < monthlyCost,
    monthly: monthlyNeeded(remaining, fund.target_date, today),
  };
}

// ---------- Bills and loan payments that are due ----------
export function dueItems(data, today, horizonDays = 14) {
  const until = addDays(today, horizonDays);
  const items = [];
  const add = (item) => {
    const days = daysBetween(today, item.due_date);
    items.push({ ...item, days, status: days < 0 ? 'Overdue' : days === 0 ? 'Due today' : 'Upcoming' });
  };
  for (const bill of data.recurring_items) {
    if (bill.kind !== 'bill' || !bill.active) continue;
    for (let i = bill.next_index; i < bill.next_index + 120; i += 1) {
      const due_date = occurrence(bill.anchor_date, bill.frequency, i);
      if (due_date > until) break;
      add({ key: `bill:${bill.id}`, type: 'bill', id: bill.id, index: i, first: i === bill.next_index, name: bill.name, due_date, amount: bill.amount, owner_id: bill.owner_id });
    }
  }
  for (const loan of data.loans) {
    for (const row of loanStatus(data, loan, today).rows) {
      if (row.remaining > 0 && row.due_date <= until) {
        add({ key: `loan:${loan.id}:${row.seq}`, type: 'loan', id: loan.id, name: `${loan.lender} loan`, due_date: row.due_date, amount: row.remaining, owner_id: loan.owner_id });
      }
    }
  }
  return items.sort((a, b) => a.due_date.localeCompare(b.due_date));
}

// ---------- Budgets ----------
// A joint budget counts shared expenses. An individual budget counts that person's personal expenses.
export function budgetStatus(data, budget, month) {
  const spent = sum(data.expenses.filter((e) => e.category_id === budget.category_id && monthOf(e.date) === month
    && (budget.owner_id ? e.type === 'personal' && e.owner_id === budget.owner_id : e.type === 'shared')));
  const percent = Math.floor((spent * 100) / budget.amount);
  const setAside = sum(data.budget_funds.filter((f) => f.budget_id === budget.id && f.month === month));
  const toSetAside = Math.max(0, budget.amount - setAside);
  return { setAside, toSetAside, setAsidePercent: Math.min(100, Math.floor((setAside * 100) / budget.amount)), spent, percent, level: percent >= 100 ? 'over' : percent >= 80 ? 'warning' : 'ok' };
}
