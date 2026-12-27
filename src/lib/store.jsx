import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { friendly, linkRecovery, supabase } from './supabase.js';
import { todayManila } from './dates.js';

const TABLES = {
  categories: ['sort_order', 'name', 'id'], recurring_items: ['id'], savings_goals: ['created_at', 'id'], expenses: ['id'], expense_splits: ['expense_id', 'user_id'],
  incomes: ['id'], loans: ['created_at', 'id'], loan_shares: ['loan_id', 'user_id'], loan_schedule: ['loan_id', 'seq'], loan_payments: ['id'],
  savings_transactions: ['id'], settlements: ['id'], budgets: ['id'], budget_funds: ['id'],
};
const Context = createContext(null);
export const useApp = () => useContext(Context);

async function query(q) {
  const { data, error } = await q;
  if (error) throw error;
  return data;
}
async function fetchTable(table, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select('*');
    for (const column of order) q = q.order(column);
    const page = await query(q.range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

export function AppProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [recovery, setRecovery] = useState(linkRecovery);
  const [state, setState] = useState({ status: 'loading' });
  const [online, setOnline] = useState(navigator.onLine);
  const [today, setToday] = useState(todayManila());
  const [toast, setToast] = useState(null);
  const [form, setForm] = useState(null);
  const request = useRef(0);
  const userId = session?.user?.id;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(next);
    });
    const net = () => setOnline(navigator.onLine);
    const awake = () => setToday(todayManila());
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    document.addEventListener('visibilitychange', awake);
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener('online', net);
      window.removeEventListener('offline', net);
      document.removeEventListener('visibilitychange', awake);
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const ticket = ++request.current;
    try {
      const [members, profiles, households, prefs] = await Promise.all([
        query(supabase.from('household_members').select('*').order('slot')), query(supabase.from('profiles').select('*')),
        query(supabase.from('households').select('*')), query(supabase.from('notification_preferences').select('*')),
      ]);
      let data = null;
      if (households.length) {
        const names = Object.keys(TABLES);
        const lists = await Promise.all(names.map((t) => fetchTable(t, TABLES[t])));
        data = Object.fromEntries(names.map((t, i) => [t, lists[i]]));
      }
      if (ticket !== request.current) return; // a newer refresh is on its way
      const people = members.map((m) => ({ ...m, name: profiles.find((p) => p.id === m.user_id)?.display_name ?? 'Partner' }));
      setState({ status: 'ready', userId, household: households[0] ?? null, members: people, profile: profiles.find((p) => p.id === userId), prefs: prefs[0], data });
    } catch (error) {
      if (ticket !== request.current) return;
      setState((s) => (s.data ? s : { status: 'error', message: friendly(error) }));
      // Never leave old numbers on the screen without saying so.
      if (navigator.onLine) setTimeout(() => setToast((x) => (x?.ok ? { ...x, ok: false, text: `${x.text}, but the page could not update. Refresh to see it.` } : x ?? { text: 'The page could not update. Refresh to see the latest records.', key: Date.now() })), 50);
    }
  }, [userId]);

  useEffect(() => {
    request.current += 1;
    setState({ status: 'loading' });
    refresh();
  }, [refresh]);

  const householdId = state.household?.id;
  useEffect(() => {
    if (!householdId) return undefined;
    let timer;
    const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 400); };
    const channel = supabase.channel(`household-${householdId}`).on('postgres_changes', { event: '*', schema: 'public' }, soon).subscribe();
    const visible = () => document.visibilityState === 'visible' && soon();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', soon);
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', soon);
    };
  }, [householdId, refresh]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.ok ? 2600 : 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const value = useMemo(() => {
    const me = state.members?.find((m) => m.user_id === userId);
    const partner = state.members?.find((m) => m.user_id !== userId);
    return {
      ...state, status: userId && state.userId && state.userId !== userId ? 'loading' : state.status,
      session, userId, recovery, setRecovery, online, today, toast, me, partner, form, refresh,
      person: (id) => state.members?.find((m) => m.user_id === id),
      // An emergency fund is called "My emergency fund" only by its owner.
      fundName: (fund) => (fund.fund_type !== 'emergency' || fund.ownership === 'joint' || fund.owner_id === userId ? fund.name
        : `${state.members?.find((m) => m.user_id === fund.owner_id)?.name ?? 'Partner'}'s emergency fund`),
      notify: (text, ok = false) => setToast({ text, ok, key: Date.now() }),
      dismiss: () => setToast(null),
      open: (name, props = {}) => setForm({ name, props, key: Date.now() }),
      close: () => setForm(null),
      // Saves something, reloads the data, then shows a message. Throws a readable error for forms.
      act: async (job, message) => {
        let result;
        try { result = await query(job); } catch (error) { refresh(); throw new Error(friendly(error)); }
        await refresh();
        if (message) setToast({ text: message, ok: true, key: Date.now() });
        return result;
      },
    };
  }, [state, session, userId, recovery, online, today, toast, form, refresh]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
