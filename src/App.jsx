import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, BarChart3, HandCoins, History, Home, Landmark, LogOut, Menu, PiggyBank, Plus, ReceiptText, Scale, Settings as Gear, ShieldCheck, Target, WifiOff, X } from 'lucide-react';
import { AppProvider, useApp } from './lib/store.jsx';
import { configured, linkExpired } from './lib/supabase.js';
import { dueItems } from './lib/finance.js';
import { Button, Notice } from './components/ui.jsx';
import { FormHost } from './components/forms.jsx';
import { Popup } from './components/Popup.jsx';
import { Auth, NewPassword, Onboarding } from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { Expenses, Income } from './pages/Transactions.jsx';
import { LoanPage, Loans } from './pages/Loans.jsx';
import { Emergency, GoalPage, Savings } from './pages/Funds.jsx';
import { Budgets, Reports, Settle } from './pages/Reports.jsx';
import Audit from './pages/Audit.jsx';
import Settings from './pages/Settings.jsx';

const NAV = [['/', 'Home', Home], ['/expenses', 'Expenses', ReceiptText], ['/income', 'Income', HandCoins], ['/loans', 'Loans', Landmark], ['/savings', 'Savings', PiggyBank],
  ['/emergency', 'Emergency Fund', ShieldCheck], ['/settle', 'Settle Up', Scale], ['/budgets', 'Budgets', Target], ['/reports', 'Reports', BarChart3], ['/audit', 'Audit Logs', History], ['/settings', 'Settings', Gear]];

function NavList({ small, onPick }) {
  const { data, today, userId, open } = useApp();
  const due = dueItems(data, today, 0).filter((i) => !i.owner_id || i.owner_id === userId).length;
  return (
    <nav aria-label="Main" className="grid gap-1">{NAV.map(([to, label, Icon]) => (
      <NavLink key={to} to={to} end={to === '/'} onClick={onPick} title={small ? label : undefined} className={({ isActive }) => `relative flex min-h-11 items-center gap-3 rounded-xl font-medium ${small ? 'justify-center' : 'px-3'} ${isActive ? 'bg-sunken text-brand' : 'text-muted hover:bg-sunken'}`}>
        <Icon size={20} className="shrink-0" aria-hidden /><span className={small ? 'sr-only' : 'truncate'}>{label}</span>
        {to === '/' && due > 0 && <span className={`num grid min-w-5 place-items-center rounded-full bg-bad px-1.5 text-xs font-bold text-surface ${small ? 'absolute top-0.5 right-0.5' : ''}`}><span className="sr-only">Payments due: </span>{due}</span>}
      </NavLink>))}
      <button type="button" title={small ? 'Log out' : undefined} onClick={() => { onPick?.(); open('logOut'); }} className={`mt-2 flex min-h-11 items-center gap-3 rounded-xl border-t border-line font-medium text-muted hover:bg-sunken ${small ? 'justify-center' : 'px-3'}`}>
        <LogOut size={20} className="shrink-0" aria-hidden /><span className={small ? 'sr-only' : ''}>Log out</span>
      </button>
    </nav>
  );
}
const Brand = () => <span className="flex min-w-0 items-center gap-2.5 text-lg font-bold"><img src="/icon.svg" alt="" className="size-8 rounded-lg" />FinHome</span>;
const iconButton = 'grid size-11 shrink-0 place-items-center rounded-xl hover:bg-sunken';

function Drawer({ onClose }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  return (
    <dialog ref={ref} aria-label="Menu" onCancel={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} className="drawer fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-surface p-0">
      <div className="nav-scroll h-full overflow-y-auto p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mb-4 flex items-center justify-between"><Brand /><button type="button" aria-label="Close menu" onClick={onClose} className={iconButton}><X size={22} /></button></div>
        <NavList onPick={onClose} />
      </div>
    </dialog>
  );
}
// Sits above the Netlify badge, which uses the bottom right corner.
function ScrollUp() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const check = () => setShow(window.scrollY > 400);
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, []);
  if (!show) return null;
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return <button type="button" aria-label="Back to top" onClick={() => window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' })} className="fixed right-4 bottom-20 z-10 grid size-12 place-items-center rounded-full bg-brand text-on-brand shadow-lg hover:opacity-90 active:scale-95 lg:right-6"><ArrowUp size={22} /></button>;
}

function Shell() {
  const { open, online, partner } = useApp();
  const { pathname } = useLocation();
  const [small, setSmall] = useState(() => { try { return localStorage.getItem('menu') === 'small'; } catch { return false; } });
  const [drawer, setDrawer] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const toggle = () => { setSmall(!small); try { localStorage.setItem('menu', small ? 'full' : 'small'); } catch { /* private browsing */ } };
  return (
    <div className="min-h-dvh lg:flex">
      {/* The panel is as tall as the page, and its links stay in view while you scroll. */}
      <aside className={`hidden shrink-0 border-r border-line bg-surface lg:block ${small ? 'w-20' : 'w-60'}`}>
        <div className={`nav-scroll sticky top-0 max-h-dvh overflow-y-auto ${small ? 'px-3 py-4' : 'p-4'}`}>
          <div className={`mb-4 flex items-center gap-1 ${small ? 'justify-center' : '-ml-1.5'}`}><button type="button" aria-label={small ? 'Expand menu' : 'Collapse menu'} aria-expanded={!small} onClick={toggle} className={iconButton}><Menu size={22} /></button>{!small && <Brand />}</div>
          <Button className="mb-3 w-full !px-0" aria-label="Add" title={small ? 'Add' : undefined} onClick={() => open('add')}><Plus size={20} aria-hidden />{!small && 'Add'}</Button>
          <NavList small={small} />
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-surface px-2 pt-[env(safe-area-inset-top)] sm:px-4 lg:hidden">
          <button type="button" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)} className={`${iconButton} my-1.5`}><Menu size={24} /></button><Brand />
          <Button className="ml-auto !min-h-10 !px-3" onClick={() => open('add')}><Plus size={18} aria-hidden />Add</Button>
        </header>
        <main className="mx-auto w-full max-w-[84rem] px-4 pt-4 pb-28 sm:px-6 lg:px-8 lg:pt-8">
          {!online && <div className="mb-4"><Notice><span className="flex items-center gap-2"><WifiOff size={18} aria-hidden />You are offline. What you see may be old, and changes cannot be saved.</span></Notice></div>}
          {!partner && pathname !== '/settings' && <div className="mb-4"><Notice tone="info">You are the only one here. <Link className="font-bold text-brand underline" to="/settings">Invite your partner</Link></Notice></div>}
          <Routes>
            <Route path="/" element={<Dashboard />} /><Route path="/expenses" element={<Expenses />} /><Route path="/income" element={<Income />} />
            <Route path="/loans" element={<Loans />} /><Route path="/loans/:id" element={<LoanPage />} /><Route path="/savings" element={<Savings />} /><Route path="/savings/:id" element={<GoalPage />} />
            <Route path="/emergency" element={<Emergency />} /><Route path="/settle" element={<Settle />} /><Route path="/budgets" element={<Budgets />} /><Route path="/reports" element={<Reports />} />
            <Route path="/audit" element={<Audit />} /><Route path="/settings" element={<Settings />} /><Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      {drawer && <Drawer onClose={() => setDrawer(false)} />}
      <ScrollUp />
      <FormHost />
    </div>
  );
}
const Center = ({ children }) => <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-6 text-center">{children}</main>;

function Gate() {
  const { notify } = useApp();
  useEffect(() => {
    if (!linkExpired) return;
    notify('This email link has expired or was already used. Ask for a new one.');
    window.history.replaceState(null, '', window.location.pathname);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { session, recovery, status, message, household, refresh, online } = useApp();
  let view;
  if (session === undefined) view = <Center><p role="status" className="text-muted">Loading…</p></Center>;
  else if (session && recovery) view = <NewPassword />;
  else if (!session) view = <Auth />;
  else if (status === 'loading' || status === 'error') {
    view = !online ? <Center><WifiOff size={36} className="text-muted" aria-hidden /><h1 className="text-xl font-bold">You are offline</h1><p className="max-w-xs text-muted">Your finances are not stored on this device. Connect to the internet to see them.</p><Button onClick={refresh}>Try again</Button></Center>
      : status === 'error' ? <Center><h1 className="text-xl font-bold">Your data could not be loaded</h1><p className="max-w-sm text-muted">{message}</p><Button onClick={refresh}>Try again</Button></Center>
        : <Center><img src="/icon.svg" alt="" className="size-14 rounded-2xl" /><p role="status" className="text-muted">Loading your finances…</p></Center>;
  } else view = household ? <Shell /> : <Onboarding />;
  return <>{view}<Popup /></>;
}
export default function App() {
  if (!configured) return <Center><h1 className="text-xl font-bold">FinHome is not connected yet</h1><p className="max-w-md text-muted">Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your .env file or Netlify settings, then restart or deploy again.</p></Center>;
  return <AppProvider><Gate /></AppProvider>;
}
