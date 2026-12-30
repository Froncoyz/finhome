import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Inbox, X } from 'lucide-react';
import { useApp } from '../lib/store.jsx';
import { formatPeso } from '../lib/money.js';
import { addMonthsToMonth, formatDate, formatMonth } from '../lib/dates.js';

const cx = (...c) => c.filter(Boolean).join(' ');

export function Button({ variant = 'primary', className, ...props }) {
  const styles = {
    primary: 'bg-brand text-on-brand hover:opacity-90', secondary: 'border border-line bg-surface hover:bg-sunken',
    quiet: 'text-brand hover:bg-sunken', danger: 'bg-bad-soft text-bad hover:opacity-85',
  };
  return <button type="button" {...props} className={cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 font-semibold transition active:scale-[0.98] disabled:opacity-50', styles[variant], className)} />;
}
export const Card = ({ as: Tag = 'section', className, ...props }) => <Tag {...props} className={cx('card p-4 sm:p-5', className)} />;
export const Money = ({ cents, sign, className }) => <span className={cx('num whitespace-nowrap', className)}>{sign === 1 && '+'}{sign === -1 && '−'}{formatPeso(cents)}</span>;

export function Page({ title, action, children }) {
  useEffect(() => { document.title = `${title} · FinHome`; }, [title]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{action}</header>
      {children}
    </div>
  );
}
export const Heading = ({ children, action }) => <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-semibold">{children}</h2>{action}</div>;

export function Field({ label, hint, children }) {
  return <label className="grid grid-cols-1 gap-1.5"><span className="text-sm font-medium">{label}</span>{children}{hint && <span className="text-sm text-muted">{hint}</span>}</label>;
}
export function MoneyInput({ value, onChange, big, ...props }) {
  return (
    <span className="relative block">
      <span aria-hidden className={cx('absolute top-1/2 left-3 -translate-y-1/2 text-muted', big && 'text-2xl')}>₱</span>
      <input {...props} inputMode="decimal" autoComplete="off" placeholder="0.00" value={value} onChange={(e) => /^[\d,]*\.?\d{0,2}$/.test(e.target.value) && onChange(e.target.value)}
        className={cx('field num', big ? '!pl-10 !text-3xl font-bold !min-h-16' : '!pl-8')} />
    </span>
  );
}
export function Segmented({ label, options, value, onChange, disabled }) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="sr-only">{label}</legend>
      <div className="flex rounded-xl bg-sunken p-1">
        {options.map(([id, text]) => (
          <label key={id} className="flex-1">
            <input type="radio" name={name} className="peer sr-only" checked={value === id} onChange={() => onChange(id)} />
            <span className="flex min-h-10 items-center justify-center rounded-lg px-2 text-center text-sm font-medium text-muted peer-checked:bg-surface peer-checked:text-ink peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-brand peer-disabled:opacity-60">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function MonthPicker({ month, onChange }) {
  return (
    <div className="flex items-center rounded-xl border border-line bg-surface">
      <button aria-label="Previous month" className="grid size-11 place-items-center rounded-xl hover:bg-sunken" onClick={() => onChange(addMonthsToMonth(month, -1))}><ChevronLeft size={20} /></button>
      <span aria-live="polite" className="min-w-32 text-center font-semibold">{formatMonth(month)}</span>
      <button aria-label="Next month" className="grid size-11 place-items-center rounded-xl hover:bg-sunken" onClick={() => onChange(addMonthsToMonth(month, 1))}><ChevronRight size={20} /></button>
    </div>
  );
}
export function Progress({ percent, tone = 'bg-brand', label }) {
  return <div role="progressbar" aria-label={label} aria-valuenow={Math.min(100, percent)} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-sunken"><div className={cx('h-full rounded-full', tone)} style={{ width: `${Math.min(100, percent)}%` }} /></div>;
}
export function Person({ id, short, none = 'Joint fund' }) {
  const { person, userId } = useApp();
  const p = person(id);
  if (!p) return <span className="text-muted">{none}</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cx('grid size-5 shrink-0 place-items-center rounded-full text-[0.7rem] font-bold', p.slot === 1 ? 'bg-one-soft text-one' : 'bg-two-soft text-two')}>{p.name[0].toUpperCase()}</span>
      {!short && <span>{p.user_id === userId ? 'You' : p.name}</span>}
    </span>
  );
}
export function Empty({ title, children, action }) {
  return <div className="grid justify-items-center gap-2 px-4 py-10 text-center"><Inbox className="text-muted" aria-hidden /><p className="font-semibold">{title}</p>{children && <p className="max-w-sm text-muted">{children}</p>}{action && <div className="mt-2">{action}</div>}</div>;
}
export function Notice({ tone = 'warn', children }) {
  return <div role={tone === 'bad' ? 'alert' : 'status'} className={cx('rounded-xl px-4 py-3 text-sm font-medium', tone === 'bad' ? 'bg-bad-soft text-bad' : tone === 'warn' ? 'bg-warn-soft text-warn' : 'bg-sunken text-ink')}>{children}</div>;
}
export function Row({ title, sub, right, rightSub, onClick }) {
  const body = (
    <>
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{title}</span><span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">{sub}</span></span>
      <span className="shrink-0 text-right"><span className="block font-semibold">{right}</span>{rightSub && <span className="text-sm text-muted">{rightSub}</span>}</span>
    </>
  );
  const style = 'flex min-h-16 items-center gap-3 py-3 text-left';
  return <li className="border-t border-line first:border-0">{onClick ? <button onClick={onClick} className={cx(style, '-mx-2 w-[calc(100%+1rem)] rounded-xl px-2 hover:bg-sunken')}>{body}</button> : <div className={style}>{body}</div>}</li>;
}
// One figure in its own card. Used in rows so every column lines up.
export const Tile = ({ label, children, sub, className }) => <div className={cx('card flex min-w-0 flex-col p-4', className)}><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 truncate text-lg font-semibold">{children}</dd>{sub && <dd className="mt-auto pt-1 text-sm text-muted">{sub}</dd>}</div>;
export const Stat = ({ label, children, sub }) => <div><dt className="text-sm text-muted">{label}</dt><dd className="mt-0.5 text-lg font-semibold">{children}</dd>{sub && <dd className="text-sm text-muted">{sub}</dd>}</div>;

export function Sheet({ title, children }) {
  const { close } = useApp();
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  // Click or tap outside the form to close it. Both press and release must be outside,
  // so selecting text and letting go outside does not close it by accident.
  const pressed = useRef(false);
  const outside = (e) => {
    const r = ref.current.getBoundingClientRect();
    return e.target === ref.current && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }}
      onPointerDown={(e) => { pressed.current = outside(e); }} onClick={(e) => { if (pressed.current && outside(e)) close(); }}
      className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:inset-0 sm:m-auto sm:h-fit sm:max-w-lg sm:rounded-3xl">
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 mb-3 flex items-center justify-between gap-3 bg-surface px-5 py-3"><h2 className="text-xl font-bold">{title}</h2><button aria-label="Close" onClick={close} className="grid size-11 place-items-center rounded-full hover:bg-sunken"><X /></button></div>
      {children}
    </dialog>
  );
}
// A form that shows its own errors and blocks double taps while saving.
export function Form({ onSubmit, submit = 'Save', danger, children, disabled, fill }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [double, setDouble] = useState(''); // the warning about a record that looks the same
  const saving = useRef(false); // set at once, so a fast double tap cannot save twice
  const send = async (e) => {
    e.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true); setError('');
    try { await onSubmit(Boolean(double)); } catch (err) { if (err.double) setDouble(err.message); else setError(err.message); } finally { saving.current = false; setBusy(false); }
  };
  return (
    <form onSubmit={send} onChange={() => double && setDouble('')} className={fill ? 'flex flex-1 flex-col gap-4 [&>button:last-child]:mt-auto' : 'grid grid-cols-1 gap-4'}>
      {children}
      {double && <div ref={(el) => el?.nextElementSibling?.parentElement?.lastElementChild?.scrollIntoView({ block: 'nearest' })}><Notice>{double}</Notice></div>}
      {error && <Notice tone="bad">{error}</Notice>}
      <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy || disabled} className="min-h-12 w-full">{busy ? 'Saving…' : double ? 'Save anyway' : submit}</Button>
    </form>
  );
}
export const When = ({ date }) => <time dateTime={date}>{formatDate(date)}</time>;
export function Weave({ className }) {
  const id = useId();
  return (
    <svg aria-hidden className={className} width="100%" height="24">
      <defs><pattern id={id} width="24" height="24" patternUnits="userSpaceOnUse">
        <rect x="0.5" y="2" width="11" height="8" rx="1.5" fill="#f0efe0" /><rect x="12.5" y="14" width="11" height="8" rx="1.5" fill="#f0efe0" />
        <rect x="14" y="0.5" width="8" height="11" rx="1.5" fill="#83d7ea" /><rect x="2" y="12.5" width="8" height="11" rx="1.5" fill="#83d7ea" />
      </pattern></defs>
      <rect width="100%" height="24" fill={`url(#${id})`} />
    </svg>
  );
}
