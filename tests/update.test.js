// Upgrades a database that already has records, exactly as an existing user would.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadAs, openDb } from './db.js';
import { A, B, C, P } from './fixtures.js';
import { budgetStatus, totalFunds } from '../src/lib/finance.js';

const D = '2026-12-10';
describe('update-1.sql', () => {
  it('keeps old records and adds the new features', async () => {
    const t = await openDb({ upTo: '003_z' });
    for (const [id, name] of [[A, 'Ana'], [B, 'Ben'], [C, 'Carl']]) await t.signUp(id, name);
    const hh = await t.rpc(A, 'create_household', 'Home');
    const invite = (await t.as(A, 'select * from public.create_invite()')).rows[0];
    await t.rpc(B, 'join_household', invite.code);
    const cat = Object.fromEntries((await t.as(A, 'select id, name from public.categories')).rows.map((c) => [c.name, c.id]));
    const exp = { amount: P(100), date: D, type: 'shared', category_id: cat.Water, paid_by: A, splits: [{ user_id: A, amount: P(50) }, { user_id: B, amount: P(50) }] };
    const id = await t.rpc(A, 'save_expense', exp);
    const before = await loadAs(t.as, A).catch(() => null) ?? (await t.as(A, 'select * from public.expenses')).rows;

    const sql = readFileSync('supabase/update-1.sql', 'utf8');
    await t.db.exec(sql);
    await expect(t.db.exec(sql)).rejects.toThrow('already installed');
    await t.db.exec('rollback');
    const sql2 = readFileSync('supabase/update-2.sql', 'utf8');
    await t.db.exec(sql2);
    await expect(t.db.exec(sql2)).rejects.toThrow('already installed');
    await t.db.exec('rollback');
    const after = await loadAs(t.as, A);
    expect(after.expenses).toEqual(before.expenses ?? before);
    expect(after.categories).toHaveLength(10);

    const log = async (u = A) => (await t.as(u, 'select * from public.audit_logs order by created_at desc, id')).rows;
    expect(await log()).toMatchObject([{ action: 'added', entity: 'expenses', label: 'Water', amount: P(100), actor_id: A }]);

    // Edits show who changed what
    await t.rpc(B, 'save_expense', { ...exp, id, amount: P(120), splits: [{ user_id: A, amount: P(60) }, { user_id: B, amount: P(60) }] });
    expect((await log())[0]).toMatchObject({ action: 'edited', actor_id: B, changes: [{ field: 'amount', from: P(100), to: P(120) }] });
    // A change to the shares alone is logged too
    await t.rpc(B, 'save_expense', { ...exp, id, amount: P(120), splits: [{ user_id: A, amount: P(20) }, { user_id: B, amount: P(100) }] });
    expect(await log()).toHaveLength(3);
    await t.rpc(A, 'delete_expense', id);
    expect((await log())[0]).toMatchObject({ action: 'deleted', actor_id: A, label: 'Water', amount: P(120) });

    // Nobody can change the log, and outsiders cannot read it
    await expect(t.as(A, 'delete from public.audit_logs')).rejects.toThrow(/permission denied/);
    await expect(t.as(A, `update public.audit_logs set label = 'x'`)).rejects.toThrow(/permission denied/);
    await expect(t.as(A, `insert into public.audit_logs (household_id, actor_id, action, entity) values ($1,$2,'added','x')`, [hh, A])).rejects.toThrow(/permission denied/);
    expect(await log(C)).toHaveLength(0);

    // Category order
    const ids = [cat.Water, ...Object.values(cat).filter((x) => x !== cat.Water)];
    const count = (await log()).length;
    await t.rpc(B, 'reorder_categories', ids);
    expect((await t.as(A, 'select id from public.categories order by sort_order')).rows.map((r) => r.id)).toEqual(ids);
    expect(await log()).toHaveLength(count); // moving categories does not fill the log
    await expect(t.rpc(C, 'reorder_categories', ids)).rejects.toThrow('household first');

    // Savings account counts as savings; money set aside is only a label
    const gcash = (await t.as(A, `insert into public.savings_goals (household_id, fund_type, ownership, owner_id, name, kept_in, starting_balance) values ($1,'account','individual',$2,'GCash','E-wallet',$3) returning id`, [hh, A, P(500)])).rows[0].id;
    await t.rpc(A, 'save_fund_transaction', { goal_id: gcash, kind: 'deposit', amount: P(250), date: D });
    const budget = (await t.as(A, 'insert into public.budgets (household_id, category_id, amount) values ($1,$2,$3) returning *', [hh, cat.Groceries, P(3000)])).rows[0];
    await t.as(B, `insert into public.budget_funds (household_id, budget_id, month, amount, date, user_id) values ($1,$2,'2026-12',$3,$4,$5)`, [hh, budget.id, P(1000), D, B]);
    await expect(t.as(C, `insert into public.budget_funds (household_id, budget_id, month, amount, date, user_id) values ($1,$2,'2026-12',$3,$4,$5)`, [hh, budget.id, P(1000), D, B])).rejects.toThrow(/row-level security/);
    const d = await loadAs(t.as, A);
    expect(totalFunds(d, 'goal')).toBe(P(750));
    expect(totalFunds(d, 'emergency')).toBe(0);
    expect(budgetStatus(d, budget, '2026-12')).toMatchObject({ setAside: P(1000), toSetAside: P(2000), spent: 0 });
    expect(budgetStatus(d, budget, '2027-01')).toMatchObject({ setAside: 0 });
    // Removing a budget also logs the records that went with it
    const n = (await log()).length;
    await t.as(A, 'delete from public.budgets where id = $1', [budget.id]);
    expect(await log()).toHaveLength(n + 2); // the budget, and the money set aside for it
    expect((await log()).some((x) => x.action === 'deleted' && x.label === 'Groceries (December 2026)')).toBe(true);

    // Someone who made an empty household by mistake can still join, with the log in place
    await t.rpc(C, 'create_household', 'Mistake');
    expect(await log(C)).toHaveLength(1); // only their own "joined" entry
  }, 60000);

  it('lets a user leave an empty household to join a partner', async () => {
    const t = await openDb();
    await t.signUp(A, 'Ana'); await t.signUp(B, 'Ben');
    await t.rpc(A, 'create_household', 'Home'); await t.rpc(B, 'create_household', 'Mistake');
    const invite = (await t.as(A, 'select * from public.create_invite()')).rows[0];
    await t.rpc(B, 'join_household', invite.code);
    expect((await t.as(A, `select label from public.audit_logs where entity = 'household_members' order by created_at`)).rows.map((r) => r.label)).toEqual(['Ana', 'Ben']);
  }, 60000);

  it('keeps the log locked, even for the database owner, and refuses double entries', async () => {
    const t = await openDb();
    await t.signUp(A, 'Ana');
    const hh = await t.rpc(A, 'create_household', 'Home');
    for (const sql of [`update public.audit_logs set label = 'x'`, 'delete from public.audit_logs', 'truncate public.audit_logs']) {
      await expect(t.db.query(sql)).rejects.toThrow('cannot be changed or deleted');
      await expect(t.as(null, sql, [], 'service_role')).rejects.toThrow(/permission denied|cannot be changed/);
    }
    const add = (amount = 500) => t.as(A, `insert into public.incomes (household_id, owner_id, amount, date, source) values ($1,$2,$3,$4,'Salary')`, [hh, A, amount, D]);
    const twice = await Promise.allSettled([add(), add()]);
    expect(twice.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    await add(600); // a different amount is fine
    const food = (await t.as(A, `select id from public.categories where name = 'Others'`)).rows[0].id;
    const spend = () => t.rpc(A, 'save_expense', { amount: 100, date: D, type: 'personal', category_id: food });
    await spend();
    await expect(spend()).rejects.toThrow('already saved');
    expect((await t.as(A, 'select * from public.expense_splits')).rows).toHaveLength(1);
    await t.db.query(`update public.expenses set created_at = now() - interval '1 minute'`).catch(() => {});
    await t.db.query('delete from public.households'); // the only way a log goes away
    expect((await t.db.query('select * from public.audit_logs')).rows).toHaveLength(0);
  }, 60000);
});
