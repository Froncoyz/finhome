import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CalendarClock, HandCoins, ShieldAlert, Target } from 'lucide-react';
import { useApp } from '../lib/store.jsx';
import { formatPeso } from '../lib/money.js';
import { formatDate, monthOf, occurrence } from '../lib/dates.js';
import { budgetStatus, dueItems, emergencyStatus } from '../lib/finance.js';

function useNotifications() {
  const { data, today, userId, prefs, fundName } = useApp();
  const list = [];
  for (const i of dueItems(data, today, prefs?.advance_days ?? 3)) {
    if (i.owner_id && i.owner_id !== userId) continue;
    list.push({ key: `${i.key}:${i.due_date}:${i.status}`, Icon: CalendarClock, tone: i.days < 0 ? 'text-bad' : 'text-warn', title: i.days < 0 ? `${i.name} is overdue` : i.days === 0 ? `${i.name} is due today` : `${i.name} is due soon`,
      text: `${formatPeso(i.amount)}, ${formatDate(i.due_date)}`, to: i.type === 'loan' ? `/loans/${i.id}` : '/expenses?tab=bills' });
  }
  for (const r of data.recurring_items) {
    if (r.kind !== 'income' || !r.active || (r.owner_id && r.owner_id !== userId)) continue;
    const date = occurrence(r.anchor_date, r.frequency, r.next_index);
    if (date <= today) list.push({ key: `income:${r.id}:${date}`, Icon: HandCoins, tone: 'text-good', title: `Did you receive ${r.name}?`, text: `Expected ${formatDate(date)}. Confirm it in Income.`, to: '/income' });
  }
  const month = monthOf(today);
  for (const b of data.budgets) {
    if (b.owner_id && b.owner_id !== userId) continue;
    const s = budgetStatus(data, b, month);
    if (s.level !== 'ok') list.push({ key: `budget:${b.id}:${month}:${s.level}`, Icon: Target, tone: s.level === 'over' ? 'text-bad' : 'text-warn', title: `${data.categories.find((c) => c.id === b.category_id)?.name} ${b.owner_id ? 'individual' : 'joint'} budget: ${s.percent}% used`, text: `${formatPeso(s.spent)} of ${formatPeso(b.amount)}`, to: '/budgets' });
  }
  for (const g of data.savings_goals) {
    if (g.fund_type !== 'emergency' || g.archived || (g.owner_id && g.owner_id !== userId)) continue;
    const s = emergencyStatus(data, g, today);
    if (s.low) list.push({ key: `fund:${g.id}:${month}`, Icon: ShieldAlert, tone: 'text-warn', title: `${fundName(g)} is low`, text: `Add ${formatPeso(s.monthlyCost - s.balance)} to cover 1 month.`, to: '/emergency' });
  }
  return list;
}

export function Notifications() {
  const { userId } = useApp();
  const items = useNotifications();
  const store = `seen-${userId}`;
  const [seen, setSeen] = useState(() => { try { return JSON.parse(localStorage.getItem(store)) ?? []; } catch { return []; } });
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const unread = items.filter((i) => !seen.includes(i.key)).length;
  const toggle = () => {
    setOpen(!open);
    const keys = items.map((i) => i.key);
    if (!open && unread) { setSeen(keys); try { localStorage.setItem(store, JSON.stringify(keys)); } catch { /* private browsing */ } }
  };
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (e.key === 'Escape' || (e.type === 'pointerdown' && !box.current?.contains(e.target))) setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', away);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', away); };
  }, [open]);
  return (
    <div ref={box} className="sm:relative">
      <button type="button" aria-expanded={open} aria-label={`Notifications${unread ? `, ${unread} new` : ''}`} onClick={toggle} className="relative grid size-[2.875rem] place-items-center rounded-xl border border-line bg-surface hover:bg-sunken">
        <Bell size={20} aria-hidden />
        {unread > 0 && <span aria-hidden className="num absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-bad px-1.5 text-xs font-bold text-surface">{unread}</span>}
      </button>
      {open && (
        <section aria-label="Notifications" className="card absolute inset-x-4 z-20 mt-2 max-h-[60dvh] overflow-y-auto p-2 shadow-xl sm:inset-x-auto sm:right-0 sm:w-88">
          <h2 className="px-3 py-2 font-semibold">Notifications</h2>
          {items.length ? <ul>{items.map(({ key, Icon, tone, title, text, to }) => (
            <li key={key}><Link to={to} className="flex gap-3 rounded-xl px-3 py-2.5 hover:bg-sunken"><Icon size={20} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden /><span className="min-w-0"><span className="block font-medium break-words">{title}</span><span className="text-sm text-muted">{text}</span></span></Link></li>
          ))}</ul> : <p className="px-3 pt-1 pb-3 text-muted">You are all caught up.</p>}
        </section>
      )}
    </div>
  );
}
