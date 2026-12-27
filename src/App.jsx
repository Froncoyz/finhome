import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { BarChart3, CircleEllipsis, HandCoins, Home, Landmark, PiggyBank, Plus, ReceiptText, Scale, Settings as Gear, ShieldCheck, Target, WifiOff } from 'lucide-react';
import { AppProvider, useApp } from './lib/store.jsx';
import { configured } from './lib/supabase.js';
import { dueItems } from './lib/finance.js';
import { Button, Notice } from './components/ui.jsx';
import { FormHost } from './components/forms.jsx';
import { Auth, NewPassword, Onboarding } from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { Expenses, Income } from './pages/Transactions.jsx';
import { LoanPage, Loans } from './pages/Loans.jsx';
import { Emergency, GoalPage, Savings } from './pages/Funds.jsx';
import { Budgets, Reports, Settle } from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';

const NAV = [['/', 'Home', Home], ['/expenses', 'Expenses', ReceiptText], ['/income', 'Income', HandCoins], ['/loans', 'Loans', Landmark], ['/savings', 'Savings', PiggyBank],
  ['/emergency', 'Emergency Fund', ShieldCheck], ['/settle', 'Settle Up', Scale], ['/budgets', 'Budgets', Target], ['/reports', 'Reports', BarChart3], ['/settings', 'Settings', Gear]];
const MORE = NAV.filter(([to]) => !['/', '/expenses', '/loans'].includes(to));

function OverdueBadge() {
  const { data, today } = useApp();
  const n = dueItems(data, today, 0).length;
  return n ? <span className="grid min-w-5 place-items-center rounded-full bg-bad px-1.5 text-xs font-bold text-surface"><span className="sr-only">Payments due: </span>{n}</span> : null;
}
function MorePage() {
  return <div className="grid grid-cols-1 gap-4"><h1 className="text-2xl font-bold">More</h1><nav aria-label="More sections" className="card divide-y divide-line">{MORE.map(([to, label, Icon]) => <Link key={to} to={to} className="flex min-h-14 items-center gap-4 px-4 font-medium hover:bg-sunken"><Icon size={22} className="text-brand" aria-hidden />{label}</Link>)}</nav></div>;
}
function Shell() {
  const { open, online, partner } = useApp();
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const tab = (to, label, Icon, active) => (
    <Link to={to} aria-current={active ? 'page' : undefined} className={`relative grid min-h-16 flex-1 place-content-center justify-items-center gap-0.5 text-xs font-medium ${active ? 'text-brand' : 'text-muted'}`}>
      <Icon size={23} aria-hidden />{label}{to === '/' && <span className="absolute top-1 left-1/2 ml-2"><OverdueBadge /></span>}
    </Link>
  );
  return (
    <div className="lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-surface p-4 lg:flex">
        <p className="mb-3 flex items-center gap-2.5 px-2 text-lg font-bold"><img src="/icon.svg" alt="" className="size-8 rounded-lg" />FinHome</p>
        <Button className="mb-3" onClick={() => open('add')}><Plus size={20} aria-hidden />Add</Button>
        <nav aria-label="Main" className="grid gap-1">{NAV.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium ${isActive ? 'bg-sunken text-brand' : 'text-muted hover:bg-sunken'}`}><Icon size={20} aria-hidden />{label}{to === '/' && <OverdueBadge />}</NavLink>)}</nav>
      </aside>
      <main className="mx-auto w-full max-w-[84rem] min-w-0 px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-28 lg:px-8 lg:py-8">
        {pathname === '/' && <p className="mb-3 flex items-center gap-2 font-bold lg:hidden"><img src="/icon.svg" alt="" className="size-7 rounded-lg" />FinHome</p>}
        {!online && <div className="mb-4"><Notice><span className="flex items-center gap-2"><WifiOff size={18} aria-hidden />You are offline. What you see may be old, and changes cannot be saved.</span></Notice></div>}
        {!partner && pathname !== '/settings' && <div className="mb-4"><Notice tone="info">You are the only one here. <Link className="font-bold text-brand underline" to="/settings">Invite your partner</Link></Notice></div>}
        <Routes>
          <Route path="/" element={<Dashboard />} /><Route path="/expenses" element={<Expenses />} /><Route path="/income" element={<Income />} />
          <Route path="/loans" element={<Loans />} /><Route path="/loans/:id" element={<LoanPage />} /><Route path="/savings" element={<Savings />} /><Route path="/savings/:id" element={<GoalPage />} />
          <Route path="/emergency" element={<Emergency />} /><Route path="/settle" element={<Settle />} /><Route path="/budgets" element={<Budgets />} /><Route path="/reports" element={<Reports />} />
          <Route path="/settings" element={<Settings />} /><Route path="/more" element={<MorePage />} /><Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tab('/', 'Home', Home, pathname === '/')}{tab('/expenses', 'Expenses', ReceiptText, pathname === '/expenses')}
        <div className="flex flex-1 items-center justify-center"><button aria-label="Add" onClick={() => open('add')} className="grid size-13 place-items-center rounded-2xl bg-brand text-on-brand active:scale-95"><Plus size={28} /></button></div>
        {tab('/loans', 'Loans', Landmark, pathname.startsWith('/loans'))}{tab('/more', 'More', CircleEllipsis, pathname === '/more' || MORE.some(([to]) => pathname.startsWith(to)))}
      </nav>
      <FormHost />
    </div>
  );
}
const Center = ({ children }) => <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-6 text-center">{children}</main>;

function Gate() {
  const { session, recovery, status, message, household, refresh, toast, online } = useApp();
  let view;
  if (session === undefined) view = <Center><p role="status" className="text-muted">Loading…</p></Center>;
  else if (session && recovery) view = <NewPassword />;
  else if (!session) view = <Auth />;
  else if (status === 'loading' || status === 'error') {
    view = !online ? <Center><WifiOff size={36} className="text-muted" aria-hidden /><h1 className="text-xl font-bold">You are offline</h1><p className="max-w-xs text-muted">Your finances are not stored on this device. Connect to the internet to see them.</p><Button onClick={refresh}>Try again</Button></Center>
      : status === 'error' ? <Center><h1 className="text-xl font-bold">Your data could not be loaded</h1><p className="max-w-sm text-muted">{message}</p><Button onClick={refresh}>Try again</Button></Center>
        : <Center><img src="/icon.svg" alt="" className="size-14 rounded-2xl" /><p role="status" className="text-muted">Loading your finances…</p></Center>;
  } else view = household ? <Shell /> : <Onboarding />;
  return <>{view}<div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-20 grid justify-items-center px-4 lg:bottom-8">{toast && <p className="rounded-xl bg-ink px-4 py-3 font-medium text-page shadow-lg">{toast}</p>}</div></>;
}
export default function App() {
  if (!configured) return <Center><h1 className="text-xl font-bold">FinHome is not connected yet</h1><p className="max-w-md text-muted">Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your .env file or Netlify settings, then restart or deploy again.</p></Center>;
  return <AppProvider><Gate /></AppProvider>;
}
