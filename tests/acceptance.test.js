// The acceptance tests, run through the real database functions and the real money rules.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadAs, openDb } from './db.js';
import { A, B, C, P } from './fixtures.js';
import { emergencyStatus, fundBalance, generateSchedule, monthTotals, netOwed, totalFunds } from '../src/lib/finance.js';

const M = '2026-12'; const D = '2026-12-10'; const TODAY = '2026-12-27';
let t; let hh; let cat; let fund; let goal; let emergencyExpense;
const left = async () => {
  const d = await loadAs(t.as, A);
  return { all: monthTotals(d, M).left, a: monthTotals(d, M, A).left, b: monthTotals(d, M, B).left, bOwesA: netOwed(d, A, B) };
};
const shared = (amount, a, b, paid_by, category, extra = {}) => ({
  amount, date: D, type: 'shared', category_id: cat[category], paid_by, splits: [{ user_id: A, amount: a }, { user_id: B, amount: b }], ...extra });

beforeAll(async () => {
  t = await openDb();
  await t.signUp(A, 'Ana'); await t.signUp(B, 'Ben'); await t.signUp(C, 'Carl');
  hh = await t.rpc(A, 'create_household', 'Home');
  const invite = (await t.as(A, 'select * from public.create_invite()')).rows[0];
  await t.rpc(B, 'join_household', invite.code.toLowerCase());
  await expect(t.rpc(C, 'join_household', invite.code)).rejects.toThrow('invalid or expired');
  cat = Object.fromEntries((await t.as(A, 'select id, name from public.categories')).rows.map((c) => [c.name, c.id]));
}, 60000);

describe('acceptance', () => {
  it('Test 1: monthly totals', async () => {
    for (const [u, amount] of [[A, P(20000)], [B, P(15000)]]) {
      await t.as(u, `insert into public.incomes (household_id, owner_id, amount, date, source) values ($1,$2,$3,$4,'Salary')`, [hh, u, amount, D]);
    }
    await t.rpc(A, 'save_expense', shared(P(3000), P(1500), P(1500), A, 'Groceries'));
    await t.rpc(B, 'save_expense', shared(P(2000), P(1200), P(800), B, 'Electricity'));
    const loan = { ownership: 'joint', lender: 'Coop', principal: P(12000), interest_fees: P(1200), start_date: '2026-11-15', num_payments: 12,
      frequency: 'monthly', first_due_date: '2026-12-15', shares: [{ user_id: A, bp: 5000 }, { user_id: B, bp: 5000 }] };
    const loan_id = await t.rpc(A, 'save_loan', { ...loan, schedule: generateSchedule(loan) });
    await t.rpc(A, 'save_loan_payment', { loan_id, amount: P(4000), date: D, paid_by: A });
    await expect(t.rpc(A, 'save_loan_payment', { loan_id, amount: P(9201), date: D, paid_by: A })).rejects.toThrow('more than the remaining');
    expect(await left()).toEqual({ all: P(26000), a: P(15300), b: P(10700), bOwesA: P(2300) });
  });

  it('Test 2: settlement', async () => {
    await t.as(B, `insert into public.settlements (household_id, from_user, to_user, amount, date) values ($1,$2,$3,$4,$5)`, [hh, B, A, P(2300), D]);
    expect(await left()).toEqual({ all: P(26000), a: P(15300), b: P(10700), bOwesA: 0 });
  });

  it('Test 3: savings', async () => {
    goal = (await t.as(A, `insert into public.savings_goals (household_id, ownership, name) values ($1,'joint','Trip') returning id`, [hh])).rows[0].id;
    const tx = (u, kind, amount) => t.rpc(u, 'save_fund_transaction', { goal_id: goal, kind, amount, date: D, user_id: u });
    await tx(A, 'deposit', P(5000)); await tx(B, 'deposit', P(3000));
    expect(totalFunds(await loadAs(t.as, A), 'goal')).toBe(P(8000));
    expect(await left()).toEqual({ all: P(18000), a: P(10300), b: P(7700), bOwesA: 0 });
    await tx(A, 'withdrawal', P(1000));
    expect(totalFunds(await loadAs(t.as, A), 'goal')).toBe(P(7000));
    expect(await left()).toEqual({ all: P(19000), a: P(11300), b: P(7700), bOwesA: 0 });
  });

  it('Test 4: emergency fund', async () => {
    fund = (await t.as(A, `insert into public.savings_goals (household_id, fund_type, ownership, name, starting_balance, target_mode, target_months, essential_estimate)
      values ($1,'emergency','joint','Emergency',$2,'months',3,$3) returning id`, [hh, P(10000), P(15000)])).rows[0].id;
    const status = async () => { const d = await loadAs(t.as, B); return emergencyStatus(d, d.savings_goals.find((g) => g.id === fund), TODAY); };
    expect((await status()).target).toBe(P(45000));
    expect((await left()).all).toBe(P(19000));
    await t.rpc(B, 'save_fund_transaction', { goal_id: fund, kind: 'deposit', amount: P(2000), date: D, user_id: B });
    expect(await status()).toMatchObject({ balance: P(12000), months: 0.8, status: 'Building', low: true });
    expect(await left()).toEqual({ all: P(17000), a: P(11300), b: P(5700), bOwesA: 0 });
    emergencyExpense = await t.rpc(A, 'save_expense', shared(P(6000), P(3000), P(3000), null, 'Health', { fund_id: fund, reason: 'Medical' }));
    expect(await status()).toMatchObject({ balance: P(6000), months: 0.4 });
    expect(await left()).toEqual({ all: P(17000), a: P(11300), b: P(5700), bOwesA: 0 });
    expect(totalFunds(await loadAs(t.as, A), 'goal')).toBe(P(7000));
    await expect(t.rpc(A, 'save_fund_transaction', { goal_id: fund, kind: 'withdrawal', amount: P(7000), date: D, reason: 'Medical' })).rejects.toThrow('Not enough money');
    await expect(t.rpc(A, 'save_expense', shared(P(7000), P(3500), P(3500), null, 'Health', { fund_id: fund, reason: 'Medical' }))).rejects.toThrow('Not enough money');
    expect((await status()).balance).toBe(P(6000)); // the failed expense left nothing behind
  });

  it('editing and deleting a linked expense updates the fund', async () => {
    const balance = async () => { const d = await loadAs(t.as, A); return fundBalance(d, d.savings_goals.find((g) => g.id === fund)); };
    await t.rpc(A, 'save_expense', { id: emergencyExpense, ...shared(P(8000), P(4000), P(4000), null, 'Health', { fund_id: fund, reason: 'Medical' }) });
    expect(await balance()).toBe(P(4000));
    await t.rpc(A, 'delete_expense', emergencyExpense);
    expect(await balance()).toBe(P(12000));
  });
});

describe('recurring bills', () => {
  it('can be paid once per due date, and reopen when the expense is deleted', async () => {
    const id = (await t.as(A, `insert into public.recurring_items (household_id, kind, name, amount, type, category_id, frequency, anchor_date)
      values ($1,'bill','Internet',150000,'shared',$2,'monthly','2026-12-31') returning id`, [hh, cat['Internet/Load']])).rows[0].id;
    const pay = () => t.rpc(B, 'save_expense', shared(P(1500), P(750), P(750), B, 'Internet/Load', { recurring_item_id: id, recurring_index: 0 }));
    const expense = await pay();
    await expect(pay()).rejects.toThrow('already marked paid');
    const next = async () => (await t.as(A, 'select next_index from public.recurring_items where id = $1', [id])).rows[0].next_index;
    expect(await next()).toBe(1);
    await t.rpc(A, 'delete_expense', expense);
    expect(await next()).toBe(0);
  });
});

describe('security', () => {
  it('an outsider sees nothing and can add nothing', async () => {
    for (const [name, rows] of Object.entries(await loadAs(t.as, C))) expect(rows, name).toHaveLength(0);
    expect((await t.as(C, 'select * from public.households')).rows).toHaveLength(0);
    expect((await t.as(C, 'select * from public.profiles')).rows).toHaveLength(1);
    await expect(t.as(C, `insert into public.categories (household_id, name) values ($1,'Hack')`, [hh])).rejects.toThrow(/row-level security/);
    await expect(t.rpc(C, 'delete_expense', A)).rejects.toThrow('household first');
    await t.db.query(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${hh}/r.jpg`]);
    expect((await t.as(C, 'select * from storage.objects')).rows).toHaveLength(0);
    expect((await t.as(B, 'select * from storage.objects')).rows).toHaveLength(1);
  });

  it('visitors who are not logged in are blocked', async () => {
    await expect(t.as(null, 'select * from public.expenses', [], 'anon')).rejects.toThrow(/permission denied/);
    await expect(t.as(null, `select public.create_household('x')`, [], 'anon')).rejects.toThrow(/permission denied/);
  });

  it('partners can see but not change each other\'s individual records', async () => {
    const income = (await t.as(B, 'select id from public.incomes where owner_id = $1', [A])).rows[0].id;
    expect((await t.as(B, 'update public.incomes set amount = 1 where id = $1', [income])).affectedRows).toBe(0);
    expect((await t.as(B, 'delete from public.incomes where id = $1', [income])).affectedRows).toBe(0);
    const personal = await t.rpc(A, 'save_expense', { amount: 5000, date: D, type: 'personal', category_id: cat.Others });
    await expect(t.rpc(B, 'delete_expense', personal)).rejects.toThrow('Only the owner');
    await t.rpc(A, 'delete_expense', personal);
    const own = (await t.as(A, `insert into public.savings_goals (household_id, ownership, owner_id, name) values ($1,'individual',$2,'Mine') returning id`, [hh, A])).rows[0].id;
    await expect(t.rpc(B, 'save_fund_transaction', { goal_id: own, kind: 'deposit', amount: 100, date: D })).rejects.toThrow('Only the owner');
    await expect(t.as(A, `insert into public.savings_transactions (household_id, goal_id, kind, amount, date, user_id) values ($1,$2,'deposit',100,$3,$4)`, [hh, own, D, A])).rejects.toThrow(/permission denied/);
    const loan = { ownership: 'individual', lender: 'Ana loan', principal: P(100), interest_fees: 0, start_date: D, num_payments: 1, frequency: 'monthly', first_due_date: D };
    const loan_id = await t.rpc(A, 'save_loan', { ...loan, schedule: generateSchedule(loan) });
    expect((await t.as(B, 'delete from public.loans where id = $1', [loan_id])).affectedRows).toBe(0);
    await expect(t.rpc(B, 'save_loan_payment', { loan_id, amount: P(50), date: D, paid_by: A })).rejects.toThrow('only record your own');
    const before = (await left()).bOwesA;
    const payment = await t.rpc(B, 'save_loan_payment', { loan_id, amount: P(50), date: D, paid_by: B });
    expect((await left()).bOwesA).toBe(before - P(50)); // A owes B the full amount
    await t.rpc(B, 'delete_loan_payment', payment);
  });

  it('limits', async () => {
    await expect(t.as(A, 'select * from public.create_invite()')).rejects.toThrow('already has two members');
    await expect(t.as(B, `insert into public.savings_goals (household_id, fund_type, ownership, name) values ($1,'emergency','joint','Second')`, [hh])).rejects.toThrow(/one_joint_emergency_fund/);
    await expect(t.rpc(A, 'save_expense', shared(P(100), P(60), P(30), A, 'Others'))).rejects.toThrow('add up exactly');
    expect((await t.as(A, `update public.notification_preferences set advance_days = 7 where user_id = $1`, [B])).affectedRows).toBe(0);
    await expect(t.as(A, `insert into public.notification_log (user_id, item_key, due_date, reminder_type) values ($1,'x',$2,'due')`, [A, D])).rejects.toThrow(/permission denied/);
    await expect(t.as(A, `update public.savings_goals set archived = true where id = $1`, [goal])).rejects.toThrow('remaining balance');
  });
});
