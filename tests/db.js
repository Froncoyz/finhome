// A real PostgreSQL engine in memory, with small stand-ins for the parts Supabase provides.
import { PGlite, types } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

export async function openDb({ upTo = '999' } = {}) {
  const db = new PGlite({ parsers: { [types.INT8]: Number, [types.DATE]: (v) => v } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated;
    grant select, insert, delete on storage.objects to authenticated;
    create publication supabase_realtime;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  for (const f of readdirSync('supabase/migrations').sort().filter((x) => x <= upTo)) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  // Runs SQL exactly as a logged-in user would, with all security rules on.
  const as = (uid, sql, params = [], role = 'authenticated') => db.transaction(async (tx) => {
    await tx.query(`select set_config('app.uid', $1, true)`, [uid ?? '']);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
  const rpc = async (uid, fn, ...args) => (await as(uid, `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')}) as r`, args)).rows[0]?.r;
  const signUp = (id, name) => db.query(`insert into auth.users values ($1, $2, $3)`, [id, `${name.toLowerCase()}@example.com`, { display_name: name }]);
  return { db, as, rpc, signUp };
}

export const TABLES = ['categories', 'recurring_items', 'savings_goals', 'expenses', 'expense_splits', 'incomes', 'loans', 'loan_shares',
  'loan_schedule', 'loan_payments', 'savings_transactions', 'settlements', 'budgets', 'budget_funds'];
export async function loadAs(as, uid) {
  const out = {};
  for (const t of TABLES) out[t] = (await as(uid, `select * from public.${t}`)).rows;
  return out;
}
