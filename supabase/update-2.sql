-- For a FinHome database that already has update-1. Run this ONCE (SQL Editor > paste all > Run).
-- Your records stay as they are. If anything fails, nothing is saved.
begin;

do $$ begin
  if to_regclass('public.audit_logs') is null then raise exception 'Run update-1.sql first, then run this file.'; end if;
  if to_regprocedure('private.lock_audit()') is not null then raise exception 'This update is already installed. You can skip this step.'; end if;
end $$;

-- FinHome 005: a log that nobody can change, and protection from double entries.
-- Existing records are not changed or removed.

-- ---------- Audit log cannot be edited or deleted ----------
-- The app could never change it. This also stops edits made with the secret key or in the Supabase dashboard.
create function private.lock_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Only removing the whole household removes its log.
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.households where id = old.household_id) then return old; end if;
  end if;
  raise exception 'Audit log entries cannot be changed or deleted.';
end $$;
create trigger lock_rows before update or delete on public.audit_logs for each row execute function private.lock_audit();
create trigger lock_table before truncate on public.audit_logs for each statement execute function private.lock_audit();
revoke insert, update, delete, truncate on public.audit_logs from anon, authenticated, service_role;

-- Entries for money set aside now name the month. Records removed with their loan or budget are logged too.
create or replace function private.audit_label(p_entity text, r jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select left(case p_entity
    when 'expenses' then coalesce(r ->> 'description', (select name from public.categories where id = (r ->> 'category_id')::uuid))
    when 'incomes' then coalesce(r ->> 'notes', r ->> 'source')
    when 'loans' then r ->> 'lender'
    when 'loan_payments' then (select lender from public.loans where id = (r ->> 'loan_id')::uuid)
    when 'savings_transactions' then (select name from public.savings_goals where id = (r ->> 'goal_id')::uuid)
    when 'budgets' then (select name from public.categories where id = (r ->> 'category_id')::uuid)
    when 'budget_funds' then (select c.name || ' (' || to_char(to_date(r ->> 'month', 'YYYY-MM'), 'FMMonth YYYY') || ')' from public.budgets b join public.categories c on c.id = b.category_id where b.id = (r ->> 'budget_id')::uuid)
    when 'household_members' then (select display_name from public.profiles where id = (r ->> 'user_id')::uuid)
    when 'settlements' then 'Settlement'
    else r ->> 'name' end, 200)
$$;

create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_hh uuid := (case when tg_table_name = 'households' then r ->> 'id' else r ->> 'household_id' end)::uuid;
  v_changes jsonb := '[]';
  f text;
begin
  -- A deleted household takes its log with it.
  if tg_op = 'DELETE' and not exists (select 1 from public.households where id = v_hh) then return null; end if;
  -- The expense already has its own entry.
  if tg_table_name = 'savings_transactions' and r ->> 'expense_id' is not null then return null; end if;
  -- The starter categories are not something you added.
  if tg_op = 'INSERT' and tg_table_name = 'categories' and exists (select 1 from public.households where id = v_hh and created_at = now()) then return null; end if;

  if tg_op = 'UPDATE' then
    foreach f in array array['name','amount','date','description','type','category_id','paid_by','owner_id','fund_id','split_method','receipt_path',
      'source','notes','lender','purpose','principal','interest_fees','num_payments','frequency','start_date','first_due_date','anchor_date','ownership',
      'kept_in','starting_balance','target_mode','target_amount','target_months','target_date','essential_estimate','refill_amount','archived','essential',
      'from_user','to_user','user_id','reason','kind','month','slot1_bp','default_slot1_bp'] loop
      if (o -> f) is distinct from (n -> f) then
        v_changes := v_changes || jsonb_build_array(jsonb_build_object('field', f, 'from', o -> f, 'to', n -> f));
      end if;
    end loop;
    -- Shares and loan schedules live in their own tables, so an expense or loan edit is always logged.
    if v_changes = '[]' and (tg_table_name not in ('expenses', 'loans')
      or (o -> 'recurring_item_id') is distinct from (n -> 'recurring_item_id')) then return null; end if;
  end if;

  insert into public.audit_logs (household_id, actor_id, action, entity, record_id, label, amount, changes)
  values (v_hh, coalesce(auth.uid(), (r ->> 'created_by')::uuid, (r ->> 'user_id')::uuid),
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'edited' else 'deleted' end,
    tg_table_name, (r ->> 'id')::uuid,
    -- When a loan or budget is removed, its records go too. Reuse the name they were logged with.
    coalesce(private.audit_label(tg_table_name, r), (select a.label from public.audit_logs a where a.record_id = (r ->> 'id')::uuid and a.label is not null order by a.created_at desc limit 1)),
    coalesce(r ->> 'amount', r ->> 'principal')::bigint, v_changes);
  return null;
end $$;

-- ---------- No double entries ----------
-- A double tap or a repeated request sends the same record twice within seconds. The second one is refused.
create function private.no_double() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_found boolean; v_skip text[] := array['id', 'created_at', 'updated_at'];
begin
  -- Requests that arrive together wait for each other here.
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || new.household_id::text, 0));
  execute format('select exists (select 1 from public.%I x where x.household_id = $1 and x.created_at > clock_timestamp() - interval ''5 seconds''
    and to_jsonb(x) - $2 = $3)', tg_table_name) into v_found using new.household_id, v_skip, to_jsonb(new) - v_skip;
  if v_found then raise exception 'This was already saved, so it was not added twice.'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['recurring_items','savings_goals','expenses','incomes','loans','loan_payments','savings_transactions','settlements','budget_funds'] loop
    execute format('create trigger no_double before insert on public.%I for each row execute function private.no_double()', t);
  end loop;
end $$;
revoke execute on function private.lock_audit(), private.no_double() from public, anon, authenticated;

commit;
