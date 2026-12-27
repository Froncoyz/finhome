import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../lib/store.jsx';
import { formatPeso } from '../lib/money.js';
import { addMonthsToMonth, formatMonth } from '../lib/dates.js';
import { monthTotals } from '../lib/finance.js';

export default function Trend({ month, userId }) {
  const { data } = useApp();
  const rows = Array.from({ length: 6 }, (_, i) => {
    const m = addMonthsToMonth(month, i - 5);
    const t = monthTotals(data, m, userId);
    return { month: formatMonth(m, 'short'), Income: t.income, 'Money out': t.expenses + t.loanPayments };
  });
  const short = (c) => (c >= 100000000 ? `₱${(c / 100000000).toFixed(1)}M` : c >= 100000 ? `₱${Math.round(c / 100000)}k` : `₱${Math.round(c / 100)}`);
  return (
    <figure>
      <div className="mb-2 flex gap-4 text-sm" aria-hidden><span className="flex items-center gap-1.5"><i className="size-3 rounded-sm bg-accent" />Income</span><span className="flex items-center gap-1.5"><i className="size-3 rounded-sm bg-brand" />Money out</span></div>
      <div className="h-52" aria-hidden><ResponsiveContainer width="100%" height="100%"><BarChart data={rows} margin={{ left: 0, right: 0, top: 4, bottom: 0 }} barGap={2} accessibilityLayer={false}>
        <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 13 }} /><YAxis width={46} tickLine={false} axisLine={false} tickFormatter={short} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
        <Tooltip formatter={(v) => formatPeso(v)} cursor={{ fill: 'var(--sunken)' }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, color: 'var(--ink)' }} itemStyle={{ color: 'var(--ink)' }} />
        <Bar dataKey="Income" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={22} /><Bar dataKey="Money out" fill="var(--brand)" radius={[4, 4, 0, 0]} maxBarSize={22} />
      </BarChart></ResponsiveContainer></div>
      <figcaption className="sr-only">{rows.map((r) => `${r.month}: income ${formatPeso(r.Income)}, money out ${formatPeso(r['Money out'])}.`).join(' ')}</figcaption>
    </figure>
  );
}
