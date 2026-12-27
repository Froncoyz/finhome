// Dates are plain 'YYYY-MM-DD' text, so no timezone can shift them by a day.
const pad = (n) => String(n).padStart(2, '0');
const toDate = (s) => new Date(`${s}T00:00:00Z`);
const fromDate = (d) => d.toISOString().slice(0, 10);

export function todayManila(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export const monthOf = (date) => date.slice(0, 7);
export function addDays(date, n) {
  const d = toDate(date);
  d.setUTCDate(d.getUTCDate() + n);
  return fromDate(d);
}
export const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 86400000);
export function addMonthsToMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + m - 1 + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}
export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
const dayInMonth = (month, day) => `${month}-${pad(Math.min(day, daysInMonth(month)))}`;
export const addMonths = (date, n) => dayInMonth(addMonthsToMonth(monthOf(date), n), Number(date.slice(8)));

// The nth due date. Always counted from the first date, so the 31st does not drift to the 28th.
export function occurrence(anchor, frequency, n) {
  if (frequency === 'weekly') return addDays(anchor, n * 7);
  if (frequency === 'monthly') return addMonths(anchor, n);
  const base = addMonths(anchor, Math.floor(n / 2));
  if (n % 2 === 0) return base;
  const day = Number(anchor.slice(8));
  return day <= 15 ? dayInMonth(monthOf(base), day + 15) : dayInMonth(addMonthsToMonth(monthOf(base), 1), day - 15);
}
export const formatDate = (date) => new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(toDate(date));
export const formatMonth = (month, style = 'long') => new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: style, ...(style === 'long' ? { year: 'numeric' } : {}) }).format(toDate(`${month}-01`));
