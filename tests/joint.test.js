// Joint and individual income and budgets, added to a database that already has records.
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadAs, openDb } from './db.js';
import { A, B, C, P } from './fixtures.js';
import { incomeShare, monthTotals, netOwed } from '../src/lib/finance.js';

const D = '2026-12-10';
it('update-3 keeps old records and adds joint income and budgets', async () => {
  const t = await openDb({ upTo: '005_z' });
  await t.signUp(A, 'Ana'); await t.signUp(B, 'Ben'); await t.signUp(C, 'Carl');
  const hh = await t.rpc(A, 'create_household', 'Home');
  await t.rpc(B, 'join_household', (await t.as(A, 'select * from public.create_invite()')).rows[0].code);
  const cat = (await t.as(A, `select id from public.categories where name = 'Groceries'`)).rows[0].id;
  await t.as(A, `insert into public.incomes (household_id, owner_id, amount, date, source) values ($1,$2,$3,$4,'Salary')`, [hh, A, P(20000), D]);
  const old = (await t.as(A, 'insert into public.budgets (household_id, category_id, amount) values ($1,$2,400000) returning id', [hh, cat])).rows[0].id;
  await t.as(B, `insert into public.budget_funds (household_id, budget_id, month, amount, date, user_id) values ($1,$2,'2026-12',100000,$3,$4)`, [hh, old, D, B]);

  const sql = readFileSync('supabase/update-3.sql', 'utf8');
  await t.db.exec(sql);
  await expect(t.db.exec(sql)).rejects.toThrow('already installed');
  await t.db.exec('rollback');
  let d = await loadAs(t.as, B);
  expect(d.incomes[0]).toMatchObject({ ownership: 'individual', owner_id: A, amount: P(20000) });
  expect(d.budgets[0]).toMatchObject({ id: old, owner_id: null });
  expect(d.budget_funds).toHaveLength(1);

  // Joint income: either partner can add, edit and delete it, and each share counts for its owner
  const joint = (u, amount, share) => t.as(u, `insert into public.incomes (household_id, ownership, share_user_id, share_amount, amount, date, source) values ($1,'joint',$2,$3,$4,$5,'Business') returning id`, [hh, A, share, amount, D]);
  const id = (await joint(B, P(10000), P(6000))).rows[0].id;
  d = await loadAs(t.as, A);
  expect([null, A, B].map((u) => monthTotals(d, '2026-12', u).income)).toEqual([P(30000), P(26000), P(4000)]);
  expect(netOwed(d, A, B)).toBe(0);
  expect((await t.as(A, 'update public.incomes set share_amount = $1 where id = $2', [P(5000), id])).affectedRows).toBe(1);
  await expect(joint(A, P(100), P(101))).rejects.toThrow(/incomes_ownership/);
  await expect(joint(C, P(100), P(50))).rejects.toThrow(/row-level security/);
  await expect(t.as(A, `insert into public.incomes (household_id, owner_id, amount, date, source) values ($1,$2,100,$3,'Salary')`, [hh, B, D])).rejects.toThrow(/row-level security/);
  expect((await t.as(B, 'update public.incomes set amount = 1 where owner_id = $1', [A])).affectedRows).toBe(0);

  // Recurring joint income: either partner confirms it, once
  const item = (await t.as(A, `insert into public.recurring_items (household_id, kind, name, amount, type, source, slot1_bp, frequency, anchor_date) values ($1,'income','Rent received',10001,'shared','Business',5000,'monthly',$2) returning id`, [hh, D])).rows[0].id;
  await t.rpc(B, 'confirm_recurring_income', item, 0, 10001, D);
  await expect(t.rpc(A, 'confirm_recurring_income', item, 0, 10001, D)).rejects.toThrow('already recorded');
  const rent = (await loadAs(t.as, A)).incomes.find((i) => i.notes === 'Rent received');
  expect([incomeShare(rent, A), incomeShare(rent, B)]).toEqual([5001, 5000]);

  // Budgets: one joint, plus one for each person, for the same category
  const budget = (u, owner) => t.as(u, 'insert into public.budgets (household_id, category_id, amount, owner_id) values ($1,$2,50000,$3) returning id', [hh, cat, owner]);
  const mine = (await budget(A, A)).rows[0].id;
  await budget(B, B);
  await expect(budget(A, null)).rejects.toThrow(/one_joint_budget/);
  await expect(budget(A, A)).rejects.toThrow(/one_individual_budget/);
  await expect(budget(A, B)).rejects.toThrow(/row-level security/);
  expect((await t.as(B, 'update public.budgets set amount = 1 where id = $1', [mine])).affectedRows).toBe(0);
  const aside = (u, b) => t.as(u, `insert into public.budget_funds (household_id, budget_id, month, amount, date, user_id) values ($1,$2,'2026-12',500,$3,$4)`, [hh, b, D, u]);
  await aside(A, mine); await aside(A, old);
  await expect(aside(B, mine)).rejects.toThrow(/row-level security/);

  const log = (await t.as(A, 'select action, entity, label, changes from public.audit_logs')).rows;
  expect(log.some((x) => x.label === 'Groceries (individual)')).toBe(true);
  expect(log.find((x) => x.entity === 'incomes' && x.action === 'edited').changes).toEqual([{ field: 'share_amount', from: P(6000), to: P(5000) }]);
}, 60000);
