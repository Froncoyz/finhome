import { describe, expect, it } from 'vitest';
import { formatPeso, parsePesos, splitAmount } from '../src/lib/money.js';
import { occurrence, todayManila } from '../src/lib/dates.js';
import { budgetStatus, essentialMonthlyCost, generateSchedule, loanStatus, monthlyNeeded } from '../src/lib/finance.js';
import { runReminders } from '../src/lib/reminders.js';
import { A, B, P, emptyData } from './fixtures.js';

describe('money', () => {
  it('parses and formats without rounding', () => {
    expect(parsePesos('₱1,234.5')).toBe(123450);
    expect(parsePesos('0.07')).toBe(7);
    expect(parsePesos('1.999')).toBeNull();
    expect(parsePesos('abc')).toBeNull();
    expect(formatPeso(123456789)).toBe('₱1,234,567.89');
    expect(formatPeso(-5)).toBe('-₱0.05');
  });
  it('gives the extra centavo to the payer', () => {
    const half = [{ user_id: A, bp: 5000 }, { user_id: B, bp: 5000 }];
    expect(splitAmount(101, half, B)).toEqual({ [A]: 50, [B]: 51 });
    expect(splitAmount(101, half, A)).toEqual({ [A]: 51, [B]: 50 });
  });
});

describe('dates', () => {
  it('keeps month-end and twice-a-month dates steady', () => {
    expect([0, 1, 2].map((n) => occurrence('2027-01-31', 'monthly', n))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect([0, 1, 2, 3, 4].map((n) => occurrence('2027-01-15', 'semimonthly', n))).toEqual(['2027-01-15', '2027-01-30', '2027-02-15', '2027-02-28', '2027-03-15']);
    expect([0, 1, 2].map((n) => occurrence('2026-12-30', 'semimonthly', n))).toEqual(['2026-12-30', '2027-01-15', '2027-01-30']);
  });
  it('uses the Manila date', () => expect(todayManila(new Date('2026-12-26T16:30:00Z'))).toBe('2026-12-27'));
});

describe('loans, budgets and essentials', () => {
  it('Test 5: loan schedule', () => {
    const rows = generateSchedule({ principal: P(12000), interest_fees: P(1200), num_payments: 12, frequency: 'monthly', first_due_date: '2027-01-15' });
    expect(rows).toHaveLength(12);
    expect(rows.every((r) => r.amount === P(1100))).toBe(true);
    const uneven = generateSchedule({ principal: 1000, interest_fees: 0, num_payments: 3, frequency: 'weekly', first_due_date: '2027-01-01' });
    expect(uneven.map((r) => r.amount)).toEqual([333, 333, 334]);
  });
  it('applies partial and advance payments to the oldest installment', () => {
    const data = { ...emptyData(), loan_schedule: [1, 2, 3].map((seq) => ({ loan_id: 'l', seq, due_date: `2026-12-0${seq}`, amount: 100 })), loan_payments: [{ loan_id: 'l', amount: 150 }] };
    expect(loanStatus(data, { id: 'l' }, '2026-12-03')).toMatchObject({ remaining: 150, percent: 50, overdue: 50, next: { seq: 2, remaining: 50 } });
  });
  it('averages essentials without emergency spending', () => {
    const data = { ...emptyData(), categories: [{ id: 'e', essential: true }, { id: 'n', essential: false }] };
    const e = (date, amount, category_id = 'e', fund_id = null) => data.expenses.push({ id: date + amount, date, amount, category_id, fund_id });
    e('2026-10-05', P(100)); e('2026-11-05', P(300)); e('2026-11-06', P(999), 'n'); e('2026-11-07', P(5000), 'e', 'f'); e('2026-12-05', P(700));
    expect(essentialMonthlyCost(data, '2026-12-27')).toEqual({ months: 2, expenses: P(200), loans: 0 });
  });
  it('budget levels and monthly saving', () => {
    const data = { ...emptyData(), expenses: [{ category_id: 'c', date: '2026-12-01', amount: 80, type: 'shared' }, { category_id: 'c', date: '2026-12-01', amount: 30, type: 'personal', owner_id: A }] };
    expect(budgetStatus(data, { category_id: 'c', amount: 100 }, '2026-12').level).toBe('warning');
    expect(budgetStatus(data, { category_id: 'c', amount: 80 }, '2026-12').level).toBe('over');
    // Each expense counts in one budget only
    expect(budgetStatus(data, { category_id: 'c', amount: 100, owner_id: A }, '2026-12').spent).toBe(30);
    expect(budgetStatus(data, { category_id: 'c', amount: 100, owner_id: B }, '2026-12').spent).toBe(0);
    expect(monthlyNeeded(1000, '2027-03-31', '2026-12-27')).toBe(334);
  });
});

describe('Test 6: reminders', () => {
  const bill = (id, anchor_date, owner_id = null, next_index = 0) => ({ id, kind: 'bill', active: true, name: id, amount: P(500), frequency: 'monthly', anchor_date, owner_id, next_index });
  function setup() {
    const log = new Map(); const sent = [];
    const data = { ...emptyData(),
      recurring_items: [bill('Rent', '2026-12-27'), bill('Ana phone', '2026-12-30', A), bill('Paid bill', '2026-12-27', null, 1), bill('Late', '2026-12-26'), bill('Far', '2027-01-15')],
      loans: [{ id: 'l1', lender: 'Ben', owner_id: B }],
      loan_schedule: [{ loan_id: 'l1', seq: 1, due_date: '2026-12-27', amount: P(1000) }],
      loan_payments: [{ loan_id: 'l1', amount: P(400) }] };
    const store = {
      loadHouseholds: async () => [{ data, members: [A, B].map((user_id) => ({ user_id, display_name: user_id === A ? 'Ana' : 'Ben', email_enabled: true, advance_days: 3 })) }],
      claim: async (u, i) => { const k = [u, i.key, i.due_date, i.reminder].join('|'); if (log.has(k) && log.get(k) !== 'failed') return null; log.set(k, 'sending'); return k; },
      finish: async (ids, status) => ids.forEach((k) => log.set(k, status)),
      emailFor: async (u) => (u === A ? 'ana@example.com' : 'ben@example.com'),
    };
    return { sent, store, run: (sendMail) => runReminders({ store, appUrl: 'https://x.test', now: new Date('2026-12-27T00:00:00Z'), sendMail: sendMail ?? (async (m) => sent.push(m)) }) };
  }
  it('sends one combined email each, once, to the right person', async () => {
    const { sent, run } = setup();
    await run(); await run();
    expect(sent.map((m) => m.to)).toEqual(['ana@example.com', 'ben@example.com']);
    const [ana, ben] = sent.map((m) => m.text);
    for (const text of [ana, ben]) { expect(text).toContain('Rent'); expect(text).toContain('Late'); expect(text).not.toContain('Paid bill'); expect(text).not.toContain('Far'); }
    expect(ana).toContain('Ana phone'); expect(ana).not.toContain('Ben loan');
    expect(ben).not.toContain('Ana phone'); expect(ben).toContain('Ben loan: ₱600.00');
  });
  it('a failed email does not stop the others and is retried', async () => {
    const { sent, run } = setup();
    expect(await run(async (m) => { if (m.to.startsWith('ana')) throw new Error('down'); sent.push(m); })).toEqual({ sent: 1, failed: 1 });
    await run();
    expect(sent.map((m) => m.to)).toEqual(['ben@example.com', 'ana@example.com']);
  });
});
