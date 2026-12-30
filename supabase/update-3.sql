-- For a FinHome database that already has update-1 and update-2. Run this ONCE (SQL Editor > paste all > Run).
-- Your records stay as they are. If anything fails, nothing is saved.
begin;

do $$ begin
  if to_regprocedure('private.lock_audit()') is null then raise exception 'Run update-2.sql first, then run this file.'; end if;
  if to_regprocedure('private.can_use_budget(uuid)') is not null then raise exception 'This update is already installed. You can skip this step.'; end if;
end $$;

-- FinHome 006: joint or individual income and budgets.
-- Existing income stays individual. Existing budgets become joint.

-- ---------- Income ----------
-- Joint income has no single owner. One member's share is stored, and the other member gets the rest.
alter table public.incomes add column ownership text not null default 'individual' check (ownership in ('individual', 'joint'));
alter table public.incomes add column share_user_id uuid;
alter table public.incomes add column share_amount bigint;
alter table public.incomes alter column owner_id drop not null;
alter table public.incomes add constraint incomes_share_member foreign key (household_id, share_user_id) references public.household_members (household_id, user_id);
alter table public.incomes add constraint incomes_ownership check (
  (ownership = 'individual' and owner_id is not null and share_user_id is null and share_amount is null)
  or (ownership = 'joint' and owner_id is null and share_user_id is not null and share_amount is not null and share_amount between 0 and amount));

-- Recurring income can be joint too.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.recurring_items'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%income%' and pg_get_constraintdef(oid) like '%personal%' loop
    execute format('alter table public.recurring_items drop constraint %I', c);
  end loop;
end $$;

create or replace function public.confirm_recurring_income(p_id uuid, p_index int, p_amount bigint, p_date date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_hh uuid := private.require_household(); v public.recurring_items; v_id uuid; v_first uuid;
begin
  select * into v from public.recurring_items
    where id = p_id and household_id = v_hh and kind = 'income' and (type = 'shared' or owner_id = auth.uid()) for update;
  if v.id is null then raise exception 'Income not found.'; end if;
  if v.next_index <> p_index then raise exception 'This income was already recorded.'; end if;
  if v.type = 'shared' then select user_id into v_first from public.household_members where household_id = v_hh and slot = 1; end if;
  insert into public.incomes (household_id, ownership, owner_id, share_user_id, share_amount, amount, date, source, notes, recurring_item_id, recurring_index)
  values (v_hh, case when v.type = 'shared' then 'joint' else 'individual' end, v.owner_id, v_first,
    -- An odd centavo goes to the household creator.
    case when v.type = 'shared' then p_amount - (p_amount * (10000 - v.slot1_bp)) / 10000 end,
    p_amount, p_date, coalesce(v.source, 'Others'), v.name, v.id, v.next_index) returning id into v_id;
  update public.recurring_items set next_index = next_index + 1 where id = v.id;
  return v_id;
end $$;

-- ---------- Budgets ----------
-- No owner means joint. Each person can also have their own budget for the same category.
alter table public.budgets add column owner_id uuid;
alter table public.budgets add constraint budgets_owner_member foreign key (household_id, owner_id) references public.household_members (household_id, user_id);
alter table public.budgets drop constraint if exists budgets_category_id_key;
create unique index one_joint_budget on public.budgets (category_id) where owner_id is null;
create unique index one_individual_budget on public.budgets (category_id, owner_id) where owner_id is not null;

-- ---------- Who can change what ----------
-- Joint: both partners. Individual: only the owner. Both can still see everything.
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public'
    and tablename in ('incomes', 'budgets', 'budget_funds') and cmd <> 'SELECT' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

create policy "add income" on public.incomes for insert to authenticated
  with check (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())) and recurring_item_id is null);
create policy "edit income" on public.incomes for update to authenticated
  using (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())));
create policy "delete income" on public.incomes for delete to authenticated
  using (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())));
grant update (ownership, owner_id, share_user_id, share_amount) on public.incomes to authenticated;

create policy "add budgets" on public.budgets for insert to authenticated
  with check (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())));
create policy "edit budgets" on public.budgets for update to authenticated
  using (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())));
create policy "delete budgets" on public.budgets for delete to authenticated
  using (household_id = (select private.my_household()) and (owner_id is null or owner_id = (select auth.uid())));

create function private.can_use_budget(p_budget uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.budgets where id = p_budget and household_id = private.my_household()
    and (owner_id is null or owner_id = (select auth.uid())))
$$;
revoke execute on function private.can_use_budget(uuid) from public, anon;
grant execute on function private.can_use_budget(uuid) to authenticated;
create policy "add set aside" on public.budget_funds for insert to authenticated
  with check (household_id = (select private.my_household()) and private.can_use_budget(budget_id));
create policy "edit set aside" on public.budget_funds for update to authenticated
  using (private.can_use_budget(budget_id)) with check (household_id = (select private.my_household()) and private.can_use_budget(budget_id));
create policy "delete set aside" on public.budget_funds for delete to authenticated using (private.can_use_budget(budget_id));

-- ---------- Audit log: name joint and individual budgets, and record share changes ----------
create or replace function private.audit_label(p_entity text, r jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select left(case p_entity
    when 'expenses' then coalesce(r ->> 'description', (select name from public.categories where id = (r ->> 'category_id')::uuid))
    when 'incomes' then coalesce(r ->> 'notes', r ->> 'source')
    when 'loans' then r ->> 'lender'
    when 'loan_payments' then (select lender from public.loans where id = (r ->> 'loan_id')::uuid)
    when 'savings_transactions' then (select name from public.savings_goals where id = (r ->> 'goal_id')::uuid)
    when 'budgets' then (select name || case when r ->> 'owner_id' is null then ' (joint)' else ' (individual)' end from public.categories where id = (r ->> 'category_id')::uuid)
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
      'from_user','to_user','user_id','reason','kind','month','slot1_bp','default_slot1_bp','share_amount'] loop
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

commit;
