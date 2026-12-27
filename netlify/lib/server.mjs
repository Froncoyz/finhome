// Server-only helpers. Nothing here is ever sent to the browser.
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export const adminClient = () => createClient(env('VITE_SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});
export const appUrl = () => env('APP_URL');

export function mailer() {
  const port = Number(env('SMTP_PORT'));
  const transport = nodemailer.createTransport({
    host: env('SMTP_HOST'), port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS').replace(/\s/g, '') },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
  });
  const from = env('EMAIL_FROM');
  return (message) => transport.sendMail({ from, ...message });
}

export async function readAll(db, table, order) {
  const rows = [];
  for (let start = 0; ; start += 1000) {
    let query = db.from(table).select('*');
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(start, start + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

export function reminderStore(db) {
  const tables = { recurring_items: ['id'], loans: ['id'], loan_schedule: ['loan_id', 'seq'], loan_payments: ['id'] };
  return {
    async loadHouseholds() {
      const names = Object.keys(tables);
      const [members, profiles, prefs, ...lists] = await Promise.all([
        readAll(db, 'household_members', ['household_id', 'user_id']), readAll(db, 'profiles', ['id']),
        readAll(db, 'notification_preferences', ['user_id']), ...names.map((t) => readAll(db, t, tables[t])),
      ]);
      return [...new Set(members.map((m) => m.household_id))].map((id) => ({
        members: members.filter((m) => m.household_id === id).map((m) => ({
          user_id: m.user_id,
          display_name: profiles.find((p) => p.id === m.user_id)?.display_name ?? 'there',
          ...(prefs.find((p) => p.user_id === m.user_id) ?? { email_enabled: true, advance_days: 3 }),
        })),
        data: Object.fromEntries(names.map((t, i) => [t, lists[i].filter((r) => r.household_id === id)])),
      }));
    },
    async claim(userId, item) {
      const key = { user_id: userId, item_key: item.key, due_date: item.due_date, reminder_type: item.reminder };
      const { data, error } = await db.from('notification_log').insert(key).select('id').single();
      if (!error) return data.id;
      if (error.code !== '23505') throw new Error(error.message);
      const { data: old, error: readError } = await db.from('notification_log').select('*').match(key).single();
      if (readError) throw new Error(readError.message);
      const stale = old.status === 'sending' && Date.now() - new Date(old.updated_at) > 15 * 60 * 1000;
      if (old.status !== 'failed' && !stale) return null;
      const { data: retry, error: retryError } = await db.from('notification_log')
        .update({ status: 'sending', attempts: old.attempts + 1, error: null })
        .eq('id', old.id).eq('status', old.status).eq('attempts', old.attempts).select('id');
      if (retryError) throw new Error(retryError.message);
      return retry[0]?.id ?? null;
    },
    async finish(ids, status, error) {
      if (!ids.length) return;
      const { error: failed } = await db.from('notification_log').update({ status, error }).in('id', ids);
      if (failed) throw new Error(failed.message);
    },
    async emailFor(userId) {
      const { data, error } = await db.auth.admin.getUserById(userId);
      if (error) throw new Error(error.message);
      return data.user.email;
    },
  };
}
