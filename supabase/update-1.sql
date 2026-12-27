-- For a FinHome database that is ALREADY in use. Run this ONCE (SQL Editor > paste all > Run).
-- It only adds new features. Your records stay as they are.
-- If anything fails, nothing is saved.
begin;

do $$ begin
  if to_regclass('public.expenses') is null then raise exception 'This is a new project. Run setup.sql instead.'; end if;
  if to_regclass('public.audit_logs') is not null then raise exception 'This update is already installed. You can skip this step.'; end if;
end $$;

-- FinHome 004: audit log, savings accounts, money set aside for budgets, category order.
-- Only adds things. Existing records are not changed or removed.

-- ---------- Savings accounts (GCash, debit card, bank) ----------
alter table public.savings_goals drop constraint if exists savings_goals_fund_type_check;
alter table public.savings_goals add constraint savings_goals_fund_type_check check (fund_type in ('goal', 'emergency', 'account'));
alter table public.savings_goals drop constraint if exists savings_goals_kept_in_check;
alter table public.savings_goals add constraint savings_goals_kept_in_check check (kept_in in ('Cash', 'Bank', 'Debit card', 'E-wallet', 'Others'));

-- ---------- Category order ----------
alter table public.categories add column sort_order int not null default 9999;

create function public.reorder_categories(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_hh uuid := private.require_household();
begin
  if (select count(distinct c.id) from public.categories c where c.household_id = v_hh and c.id = any (p_ids)) <> cardinality(p_ids) then
    raise exception 'Your categories changed. Please try again.';
  end if;
  update public.categories c set sort_order = x.ord
  from unnest(p_ids) with ordinality as x(id, ord) where c.id = x.id and c.household_id = v_hh;
end $$;

-- ---------- Money set aside for a budget ----------
alter table public.budgets add constraint budgets_id_household_key unique (id, household_id);

create table public.budget_funds (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  budget_id uuid not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount bigint not null check (amount > 0),
  date date not null,
  user_id uuid not null,
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (budget_id, household_id) references public.budgets (id, household_id) on delete cascade,
  foreign key (household_id, user_id) references public.household_members (household_id, user_id)
);
create index on public.budget_funds (household_id, month);
create index on public.budget_funds (budget_id);
create trigger guard before insert or update on public.budget_funds for each row execute function private.guard_row();

-- ---------- Audit log ----------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  actor_id uuid not null,
  action text not null check (action in ('added', 'edited', 'deleted')),
  entity text not null,
  record_id uuid,
  label text,
  amount bigint,
  changes jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index on public.audit_logs (household_id, created_at desc, id);

-- The name shown for a record in the log
create function private.audit_label(p_entity text, r jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select left(case p_entity
    when 'expenses' then coalesce(r ->> 'description', (select name from public.categories where id = (r ->> 'category_id')::uuid))
    when 'incomes' then coalesce(r ->> 'notes', r ->> 'source')
    when 'loans' then r ->> 'lender'
    when 'loan_payments' then (select lender from public.loans where id = (r ->> 'loan_id')::uuid)
    when 'savings_transactions' then (select name from public.savings_goals where id = (r ->> 'goal_id')::uuid)
    when 'budgets' then (select name from public.categories where id = (r ->> 'category_id')::uuid)
    when 'budget_funds' then (select c.name from public.budgets b join public.categories c on c.id = b.category_id where b.id = (r ->> 'budget_id')::uuid)
    when 'household_members' then (select display_name from public.profiles where id = (r ->> 'user_id')::uuid)
    when 'settlements' then 'Settlement'
    else r ->> 'name' end, 200)
$$;

create function private.audit() returns trigger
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
  -- Rows removed together with their loan or budget are covered by that entry.
  if tg_op = 'DELETE' and tg_table_name = 'loan_payments' and not exists (select 1 from public.loans where id = (r ->> 'loan_id')::uuid) then return null; end if;
  if tg_op = 'DELETE' and tg_table_name = 'budget_funds' and not exists (select 1 from public.budgets where id = (r ->> 'budget_id')::uuid) then return null; end if;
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
    tg_table_name, (r ->> 'id')::uuid, private.audit_label(tg_table_name, r),
    coalesce(r ->> 'amount', r ->> 'principal')::bigint, v_changes);
  return null;
end $$;

-- Copy what was already recorded into the log, then start watching for changes.
do $$
declare t text;
begin
  foreach t in array array['recurring_items','savings_goals','expenses','incomes','loans','loan_payments','savings_transactions','settlements','budgets'] loop
    execute format($q$insert into public.audit_logs (household_id, actor_id, action, entity, record_id, label, amount, created_at)
      select x.household_id, x.created_by, 'added', %L, x.id, private.audit_label(%L, to_jsonb(x)),
        coalesce(to_jsonb(x) ->> 'amount', to_jsonb(x) ->> 'principal')::bigint, x.created_at
      from public.%I x where to_jsonb(x) ->> 'expense_id' is null$q$, t, t, t);
  end loop;
  insert into public.audit_logs (household_id, actor_id, action, entity, record_id, label, created_at)
    select c.household_id, c.created_by, 'added', 'categories', c.id, c.name, c.created_at
    from public.categories c join public.households h on h.id = c.household_id where c.created_at > h.created_at;

  foreach t in array array['categories','recurring_items','savings_goals','expenses','incomes','loans','loan_payments',
    'savings_transactions','settlements','budgets','budget_funds'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
  end loop;
  create trigger audit after update on public.households for each row execute function private.audit();
  create trigger audit after insert on public.household_members for each row execute function private.audit();
end $$;

-- ---------- Security ----------
revoke all on public.budget_funds, public.audit_logs from anon, authenticated;
alter table public.budget_funds enable row level security;
alter table public.audit_logs enable row level security;

create policy "household can read" on public.budget_funds for select to authenticated using (household_id = (select private.my_household()));
create policy "household can add" on public.budget_funds for insert to authenticated with check (household_id = (select private.my_household()));
create policy "household can edit" on public.budget_funds for update to authenticated
  using (household_id = (select private.my_household())) with check (household_id = (select private.my_household()));
create policy "household can delete" on public.budget_funds for delete to authenticated using (household_id = (select private.my_household()));
grant select, insert, update, delete on public.budget_funds to authenticated;

-- The log can only be read. Nobody can edit or delete an entry from the app.
create policy "household can read" on public.audit_logs for select to authenticated using (household_id = (select private.my_household()));
grant select on public.audit_logs to authenticated;

revoke execute on function public.reorder_categories(uuid[]) from public, anon;
grant execute on function public.reorder_categories(uuid[]) to authenticated;
revoke execute on function private.audit(), private.audit_label(text, jsonb) from public, anon, authenticated;

alter publication supabase_realtime add table public.budget_funds;

commit;
