-- NEW projects only. Run this ONCE (SQL Editor > paste all > Run).
-- Already using FinHome? Run the update files instead.
-- If anything fails, nothing is saved.
begin;

-- FinHome 001: tables
-- All money columns are whole centavos (bigint). P1,234.50 is stored as 123450.

create schema if not exists private;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- default share of member 1 in basis points (5000 = 50%). Member 2 gets the rest.
  default_slot1_bp int not null default 5000 check (default_slot1_bp between 0 and 10000),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- slot can only be 1 or 2 and is unique per household: this caps a household at 2 members.
create table public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  slot smallint not null check (slot in (1, 2)),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (household_id, slot)
);

create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  code text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid,
  created_by uuid not null,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  essential boolean not null default false,
  archived boolean not null default false,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, household_id)
);
create unique index categories_name_idx on public.categories (household_id, lower(name));

create table public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  kind text not null check (kind in ('bill', 'income')),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  amount bigint not null check (amount > 0),
  type text not null check (type in ('shared', 'personal')),
  owner_id uuid,
  category_id uuid,
  source text check (source in ('Salary', 'Freelance', 'Business', 'Others')),
  slot1_bp int not null default 5000 check (slot1_bp between 0 and 10000),
  frequency text not null check (frequency in ('weekly', 'semimonthly', 'monthly')),
  anchor_date date not null,
  next_index int not null default 0 check (next_index >= 0),
  active boolean not null default true,
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id, owner_id) references public.household_members (household_id, user_id),
  foreign key (category_id, household_id) references public.categories (id, household_id),
  check ((type = 'personal') = (owner_id is not null)),
  check (kind <> 'income' or type = 'personal'),
  check (kind <> 'bill' or category_id is not null)
);

create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  fund_type text not null default 'goal' check (fund_type in ('goal', 'emergency')),
  ownership text not null check (ownership in ('individual', 'joint')),
  owner_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  purpose text,
  kept_in text not null default 'Bank' check (kept_in in ('Cash', 'Bank', 'E-wallet', 'Others')),
  starting_balance bigint not null default 0 check (starting_balance >= 0),
  target_mode text not null default 'fixed' check (target_mode in ('fixed', 'months')),
  target_amount bigint check (target_amount > 0),
  target_months int check (target_months between 1 and 12),
  essential_estimate bigint check (essential_estimate > 0),
  target_date date,
  refill_amount bigint check (refill_amount > 0),
  notes text,
  archived boolean not null default false,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id, owner_id) references public.household_members (household_id, user_id),
  check ((ownership = 'individual') = (owner_id is not null)),
  check (target_mode <> 'months' or (fund_type = 'emergency' and target_months is not null))
);
create unique index one_joint_emergency_fund on public.savings_goals (household_id)
  where fund_type = 'emergency' and ownership = 'joint' and not archived;
create unique index one_individual_emergency_fund on public.savings_goals (owner_id)
  where fund_type = 'emergency' and ownership = 'individual' and not archived;

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  category_id uuid not null,
  amount bigint not null check (amount > 0),
  date date not null,
  description text,
  type text not null check (type in ('shared', 'personal')),
  owner_id uuid,          -- whose personal expense it is
  paid_by uuid,           -- empty when a joint emergency fund paid
  fund_id uuid references public.savings_goals(id) on delete restrict,
  split_method text not null default 'equal' check (split_method in ('equal', 'percent', 'exact')),
  receipt_path text,
  recurring_item_id uuid references public.recurring_items(id) on delete set null,
  recurring_index int,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (category_id, household_id) references public.categories (id, household_id),
  foreign key (household_id, owner_id) references public.household_members (household_id, user_id),
  foreign key (household_id, paid_by) references public.household_members (household_id, user_id),
  check ((type = 'personal') = (owner_id is not null)),
  check (paid_by is not null or fund_id is not null),
  unique (recurring_item_id, recurring_index)
);

create table public.expense_splits (
  expense_id uuid not null references public.expenses(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null,
  amount bigint not null check (amount >= 0),
  created_at timestamptz not null default now(),
  primary key (expense_id, user_id),
  foreign key (household_id, user_id) references public.household_members (household_id, user_id)
);

create table public.incomes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null,
  amount bigint not null check (amount > 0),
  date date not null,
  source text not null check (source in ('Salary', 'Freelance', 'Business', 'Others')),
  notes text,
  recurring_item_id uuid references public.recurring_items(id) on delete set null,
  recurring_index int,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id, owner_id) references public.household_members (household_id, user_id),
  unique (recurring_item_id, recurring_index)
);

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  ownership text not null check (ownership in ('individual', 'joint')),
  owner_id uuid,
  lender text not null check (char_length(btrim(lender)) between 1 and 80),
  purpose text,
  principal bigint not null check (principal > 0),
  interest_fees bigint not null default 0 check (interest_fees >= 0),
  start_date date not null,
  num_payments int not null check (num_payments between 1 and 600),
  frequency text not null check (frequency in ('weekly', 'semimonthly', 'monthly')),
  first_due_date date not null,
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id, owner_id) references public.household_members (household_id, user_id),
  check ((ownership = 'individual') = (owner_id is not null))
);

create table public.loan_shares (
  loan_id uuid not null references public.loans(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null,
  bp int not null check (bp between 0 and 10000),
  created_at timestamptz not null default now(),
  primary key (loan_id, user_id),
  foreign key (household_id, user_id) references public.household_members (household_id, user_id)
);

create table public.loan_schedule (
  loan_id uuid not null references public.loans(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  seq int not null check (seq > 0),
  due_date date not null,
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  primary key (loan_id, seq)
);

create table public.loan_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  loan_id uuid not null references public.loans(id) on delete cascade,
  amount bigint not null check (amount > 0),
  date date not null,
  paid_by uuid not null,
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id, paid_by) references public.household_members (household_id, user_id)
);

create table public.savings_transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  goal_id uuid not null references public.savings_goals(id) on delete restrict,
  kind text not null check (kind in ('deposit', 'withdrawal', 'interest')),
  amount bigint not null check (amount > 0),
  date date not null,
  user_id uuid not null,
  reason text check (reason in ('Medical', 'Job/Income Loss', 'Urgent Repair', 'Family Emergency', 'Others')),
  notes text,
  expense_id uuid unique references public.expenses(id) on delete cascade,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id, user_id) references public.household_members (household_id, user_id)
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  from_user uuid not null,
  to_user uuid not null,
  amount bigint not null check (amount > 0),
  date date not null,
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (household_id, from_user) references public.household_members (household_id, user_id),
  foreign key (household_id, to_user) references public.household_members (household_id, user_id),
  check (from_user <> to_user)
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  category_id uuid not null unique,
  amount bigint not null check (amount > 0),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (category_id, household_id) references public.categories (id, household_id)
);

create table public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email_enabled boolean not null default true,
  advance_days int not null default 3 check (advance_days in (1, 3, 5, 7)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.notification_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_key text not null,              -- 'bill:<id>', 'loan:<id>:<seq>' or 'test:<id>'
  due_date date not null,
  reminder_type text not null check (reminder_type in ('advance', 'due', 'overdue', 'test')),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  attempts int not null default 1,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, item_key, due_date, reminder_type)
);

create index on public.household_invites (household_id);
create index on public.recurring_items (household_id);
create index on public.savings_goals (household_id);
create index on public.expenses (household_id, date);
create index on public.expenses (category_id);
create index on public.expenses (fund_id);
create index on public.expense_splits (household_id);
create index on public.incomes (household_id, date);
create index on public.loans (household_id);
create index on public.loan_shares (household_id);
create index on public.loan_schedule (household_id, due_date);
create index on public.loan_payments (household_id, date);
create index on public.loan_payments (loan_id);
create index on public.savings_transactions (household_id, date);
create index on public.savings_transactions (goal_id);
create index on public.settlements (household_id, date);
create index on public.budgets (household_id);

-- FinHome 002: functions and triggers

-- ---------- helpers ----------
-- Security definer avoids recursive RLS: policies call this instead of reading household_members.
create function private.my_household() returns uuid
language sql stable security definer set search_path = '' as $$
  select household_id from public.household_members where user_id = (select auth.uid())
$$;

create function private.require_household() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.my_household();
begin
  if v is null then raise exception 'Create or join a household first.'; end if;
  return v;
end $$;

create function private.is_housemate(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user = (select auth.uid()) or exists (
    select 1 from public.household_members
    where user_id = p_user and household_id = private.my_household())
$$;

create function private.fund_balance(p_goal uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select g.starting_balance + coalesce((
    select sum(case when t.kind = 'withdrawal' then -t.amount else t.amount end)
    from public.savings_transactions t where t.goal_id = g.id), 0)::bigint
  from public.savings_goals g where g.id = p_goal
$$;

create function private.assert_fund(p_goal uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.fund_balance(p_goal) < 0 then
    raise exception 'Not enough money in this fund.';
  end if;
end $$;

-- ---------- triggers ----------
create function private.touch_profile() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create function private.guard_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.household_id := old.household_id;
    new.updated_at := now();
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['categories','recurring_items','savings_goals','expenses','incomes',
    'loans','loan_payments','savings_transactions','settlements','budgets'] loop
    execute format('create trigger guard before insert or update on public.%I
      for each row execute function private.guard_row()', t);
  end loop;
  foreach t in array array['profiles','households','notification_preferences','notification_log'] loop
    execute format('create trigger touch before update on public.%I
      for each row execute function private.touch_profile()', t);
  end loop;
end $$;

create function private.guard_fund() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.fund_type <> old.fund_type or new.ownership <> old.ownership
     or new.owner_id is distinct from old.owner_id then
    raise exception 'The type and owner of a fund cannot be changed.';
  end if;
  perform private.assert_fund(new.id);
  if new.archived and not old.archived and private.fund_balance(new.id) <> 0 then
    raise exception 'Withdraw the remaining balance before archiving this fund.';
  end if;
  return null;
end $$;
create trigger guard_fund after update on public.savings_goals
  for each row execute function private.guard_fund();

-- Deleting the latest recorded bill or income makes that occurrence due again.
create function private.reopen_recurring() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.recurring_item_id is not null then
    update public.recurring_items set next_index = old.recurring_index
    where id = old.recurring_item_id and next_index = old.recurring_index + 1;
  end if;
  return null;
end $$;
create trigger reopen_recurring after delete on public.expenses
  for each row execute function private.reopen_recurring();
create trigger reopen_recurring after delete on public.incomes
  for each row execute function private.reopen_recurring();

-- New sign-ups get a profile and default reminder settings.
create function private.ensure_profile(p_user uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (p_user, left(coalesce(nullif(btrim(p_name), ''), 'Member'), 60)) on conflict (id) do nothing;
  insert into public.notification_preferences (user_id) values (p_user) on conflict do nothing;
end $$;

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.ensure_profile(new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end $$;
create trigger finhome_new_user after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------- household ----------
create function public.create_household(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'Please log in.'; end if;
  if private.my_household() is not null then raise exception 'You already belong to a household.'; end if;
  perform private.ensure_profile(v_uid, null);
  insert into public.households (name, created_by) values (btrim(p_name), v_uid) returning id into v_id;
  insert into public.household_members (household_id, user_id, slot) values (v_id, v_uid, 1);
  insert into public.categories (household_id, name, essential) values
    (v_id, 'Groceries', true), (v_id, 'Rent', true), (v_id, 'Electricity', true), (v_id, 'Water', true),
    (v_id, 'Internet/Load', true), (v_id, 'Transportation', true), (v_id, 'Food/Dining', false),
    (v_id, 'Health', true), (v_id, 'Family Support', false), (v_id, 'Others', false);
  return v_id;
end $$;

create function public.create_invite() returns table (code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_hh uuid := private.require_household(); v_code text;
begin
  if (select count(*) from public.household_members m where m.household_id = v_hh) >= 2 then
    raise exception 'Your household already has two members.';
  end if;
  delete from public.household_invites i where i.household_id = v_hh and i.used_at is null;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  return query insert into public.household_invites as i (household_id, code, expires_at, created_by)
    values (v_hh, v_code, now() + interval '48 hours', auth.uid()) returning i.code, i.expires_at;
end $$;

create function public.join_household(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_inv public.household_invites; v_old uuid := private.my_household();
begin
  if v_uid is null then raise exception 'Please log in.'; end if;
  select * into v_inv from public.household_invites
    where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) for update;
  if v_inv.id is null or v_inv.used_at is not null or v_inv.expires_at < now() then
    raise exception 'This invite code is invalid or expired. Ask your partner for a new one.';
  end if;
  if v_old = v_inv.household_id then raise exception 'You are already in this household.'; end if;
  -- Someone who created an empty household by mistake can still join their partner.
  if v_old is not null then
    if (select count(*) from public.household_members where household_id = v_old) > 1
      or exists (select 1 from public.expenses where household_id = v_old)
      or exists (select 1 from public.incomes where household_id = v_old)
      or exists (select 1 from public.loans where household_id = v_old)
      or exists (select 1 from public.savings_goals where household_id = v_old)
      or exists (select 1 from public.recurring_items where household_id = v_old) then
      raise exception 'You already belong to a household with records.';
    end if;
    delete from public.households where id = v_old;
  end if;
  if (select count(*) from public.household_members where household_id = v_inv.household_id) >= 2 then
    raise exception 'This household already has two members.';
  end if;
  perform private.ensure_profile(v_uid, null);
  insert into public.household_members (household_id, user_id, slot) values (v_inv.household_id, v_uid, 2);
  update public.household_invites set used_at = now(), used_by = v_uid where id = v_inv.id;
  return v_inv.household_id;
end $$;

-- ---------- expenses ----------
create function private.assert_can_edit_expense(e public.expenses) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if e.type = 'personal' and e.owner_id <> auth.uid() then
    raise exception 'Only the owner can change a personal expense.';
  end if;
  if exists (select 1 from public.savings_goals g where g.id = e.fund_id
             and g.ownership = 'individual' and g.owner_id <> auth.uid()) then
    raise exception 'Only the fund owner can change this expense.';
  end if;
end $$;

-- Saves an expense, its splits, any linked emergency fund withdrawal and any recurring bill, all or nothing.
create function public.save_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_hh uuid := private.require_household();
  v_id uuid := (p ->> 'id')::uuid;
  v_old public.expenses;
  v_fund public.savings_goals;
  v_item public.recurring_items;
  v_type text := p ->> 'type';
  v_amount bigint := (p ->> 'amount')::bigint;
  v_paid_by uuid := (p ->> 'paid_by')::uuid;
  v_fund_id uuid := (p ->> 'fund_id')::uuid;
begin
  if v_type not in ('shared', 'personal') or v_type is null then raise exception 'Choose Shared or Personal.'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter an amount above zero.'; end if;

  if v_id is not null then
    select * into v_old from public.expenses where id = v_id and household_id = v_hh for update;
    if v_old.id is null then raise exception 'Expense not found.'; end if;
    perform private.assert_can_edit_expense(v_old);
  end if;

  if v_type = 'personal' then v_paid_by := v_uid; end if;

  if v_fund_id is not null then
    select * into v_fund from public.savings_goals
      where id = v_fund_id and household_id = v_hh and fund_type = 'emergency' and not archived for update;
    if v_fund.id is null then raise exception 'Emergency fund not found.'; end if;
    if v_fund.ownership = 'individual' then
      if v_fund.owner_id <> v_uid then raise exception 'You can only use your own emergency fund or the joint fund.'; end if;
      v_paid_by := v_fund.owner_id;
    else
      v_paid_by := null;
    end if;
    if p ->> 'reason' is null then raise exception 'Choose a reason for using the emergency fund.'; end if;
  elsif v_paid_by is null then
    raise exception 'Choose who paid.';
  end if;

  if v_id is null and p ->> 'recurring_item_id' is not null then
    select * into v_item from public.recurring_items
      where id = (p ->> 'recurring_item_id')::uuid and household_id = v_hh and kind = 'bill' for update;
    if v_item.id is null then raise exception 'Bill not found.'; end if;
    if v_item.type = 'personal' and v_item.owner_id <> v_uid then raise exception 'Only the owner can pay a personal bill.'; end if;
    if v_item.type <> v_type then raise exception 'This expense must match the bill type.'; end if;
    if v_item.next_index is distinct from (p ->> 'recurring_index')::int then
      raise exception 'This bill was already marked paid.';
    end if;
    update public.recurring_items set next_index = next_index + 1 where id = v_item.id;
  end if;

  if v_id is null then
    insert into public.expenses (household_id, category_id, amount, date, description, type, owner_id, paid_by,
      fund_id, split_method, receipt_path, recurring_item_id, recurring_index)
    values (v_hh, (p ->> 'category_id')::uuid, v_amount, (p ->> 'date')::date, nullif(btrim(p ->> 'description'), ''),
      v_type, case when v_type = 'personal' then v_uid end, v_paid_by, v_fund_id,
      coalesce(p ->> 'split_method', 'equal'), p ->> 'receipt_path', v_item.id, v_item.next_index)
    returning id into v_id;
  else
    update public.expenses set category_id = (p ->> 'category_id')::uuid, amount = v_amount, date = (p ->> 'date')::date,
      description = nullif(btrim(p ->> 'description'), ''), type = v_type,
      owner_id = case when v_type = 'personal' then v_uid end, paid_by = v_paid_by, fund_id = v_fund_id,
      split_method = coalesce(p ->> 'split_method', 'equal'), receipt_path = p ->> 'receipt_path'
    where id = v_id;
    delete from public.expense_splits where expense_id = v_id;
    delete from public.savings_transactions where expense_id = v_id;
  end if;

  if v_type = 'personal' then
    insert into public.expense_splits (expense_id, household_id, user_id, amount) values (v_id, v_hh, v_uid, v_amount);
  else
    insert into public.expense_splits (expense_id, household_id, user_id, amount)
    select v_id, v_hh, (s ->> 'user_id')::uuid, (s ->> 'amount')::bigint
    from jsonb_array_elements(p -> 'splits') s;
    if (select count(*) from public.expense_splits where expense_id = v_id) <> 2
      or (select sum(amount) from public.expense_splits where expense_id = v_id) <> v_amount then
      raise exception 'The two shares must add up exactly to the total.';
    end if;
  end if;

  if v_fund_id is not null then
    insert into public.savings_transactions (household_id, goal_id, kind, amount, date, user_id, reason, notes, expense_id)
    values (v_hh, v_fund_id, 'withdrawal', v_amount, (p ->> 'date')::date, v_uid, p ->> 'reason',
      nullif(btrim(p ->> 'description'), ''), v_id);
    perform private.assert_fund(v_fund_id);
  end if;
  return v_id;
end $$;

create function public.delete_expense(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.expenses;
begin
  select * into v from public.expenses where id = p_id and household_id = private.require_household() for update;
  if v.id is null then raise exception 'Expense not found.'; end if;
  perform private.assert_can_edit_expense(v);
  delete from public.expenses where id = p_id;
end $$;

-- ---------- recurring ----------
create function public.confirm_recurring_income(p_id uuid, p_index int, p_amount bigint, p_date date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_hh uuid := private.require_household(); v public.recurring_items; v_id uuid;
begin
  select * into v from public.recurring_items
    where id = p_id and household_id = v_hh and kind = 'income' and owner_id = auth.uid() for update;
  if v.id is null then raise exception 'Income not found.'; end if;
  if v.next_index <> p_index then raise exception 'This income was already recorded.'; end if;
  insert into public.incomes (household_id, owner_id, amount, date, source, notes, recurring_item_id, recurring_index)
  values (v_hh, v.owner_id, p_amount, p_date, coalesce(v.source, 'Others'), v.name, v.id, v.next_index) returning id into v_id;
  update public.recurring_items set next_index = next_index + 1 where id = v.id;
  return v_id;
end $$;

create function public.skip_recurring(p_id uuid, p_index int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.recurring_items set next_index = next_index + 1
  where id = p_id and household_id = private.require_household() and next_index = p_index
    and (type = 'shared' or owner_id = auth.uid());
  if not found then raise exception 'This item changed. Please try again.'; end if;
end $$;

-- ---------- funds ----------
create function private.lock_fund(p_goal uuid) returns public.savings_goals
language plpgsql security definer set search_path = '' as $$
declare v public.savings_goals;
begin
  select * into v from public.savings_goals where id = p_goal and household_id = private.require_household() for update;
  if v.id is null then raise exception 'Fund not found.'; end if;
  if v.ownership = 'individual' and v.owner_id <> auth.uid() then
    raise exception 'Only the owner can change this fund.';
  end if;
  return v;
end $$;

create function public.save_fund_transaction(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_fund public.savings_goals := private.lock_fund((p ->> 'goal_id')::uuid);
  v_id uuid := (p ->> 'id')::uuid;
  v_kind text := p ->> 'kind';
  v_user uuid := coalesce(v_fund.owner_id, (p ->> 'user_id')::uuid, auth.uid());
begin
  if v_fund.archived then raise exception 'This fund is archived.'; end if;
  if v_fund.fund_type = 'emergency' and v_kind = 'withdrawal' and p ->> 'reason' is null then
    raise exception 'Choose a reason for using the emergency fund.';
  end if;
  if v_id is null then
    insert into public.savings_transactions (household_id, goal_id, kind, amount, date, user_id, reason, notes)
    values (v_fund.household_id, v_fund.id, v_kind, (p ->> 'amount')::bigint, (p ->> 'date')::date, v_user,
      p ->> 'reason', nullif(btrim(p ->> 'notes'), '')) returning id into v_id;
  else
    update public.savings_transactions set kind = v_kind, amount = (p ->> 'amount')::bigint, date = (p ->> 'date')::date,
      user_id = v_user, reason = p ->> 'reason', notes = nullif(btrim(p ->> 'notes'), '')
    where id = v_id and goal_id = v_fund.id and expense_id is null;
    if not found then raise exception 'Edit the linked expense instead.'; end if;
  end if;
  perform private.assert_fund(v_fund.id);
  return v_id;
end $$;

create function public.delete_fund_transaction(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.savings_transactions;
begin
  select * into v from public.savings_transactions where id = p_id and household_id = private.require_household();
  if v.id is null then raise exception 'Transaction not found.'; end if;
  if v.expense_id is not null then raise exception 'Delete the linked expense instead.'; end if;
  perform private.lock_fund(v.goal_id);
  delete from public.savings_transactions where id = p_id;
  perform private.assert_fund(v.goal_id);
end $$;

-- ---------- loans ----------
create function public.save_loan(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_hh uuid := private.require_household();
  v_id uuid := (p ->> 'id')::uuid;
  v_old public.loans;
  v_ownership text := p ->> 'ownership';
  v_owner uuid := case when p ->> 'ownership' = 'individual' then auth.uid() end;
begin
  if v_id is not null then
    select * into v_old from public.loans where id = v_id and household_id = v_hh for update;
    if v_old.id is null then raise exception 'Loan not found.'; end if;
    if v_old.ownership = 'individual' and v_old.owner_id <> v_uid then raise exception 'Only the owner can change this loan.'; end if;
    if v_old.ownership <> v_ownership and exists (select 1 from public.loan_payments where loan_id = v_id) then
      raise exception 'Ownership cannot change after payments are recorded.';
    end if;
    update public.loans set ownership = v_ownership, owner_id = v_owner, lender = btrim(p ->> 'lender'), purpose = nullif(btrim(p ->> 'purpose'), ''),
      principal = (p ->> 'principal')::bigint, interest_fees = (p ->> 'interest_fees')::bigint, start_date = (p ->> 'start_date')::date,
      num_payments = (p ->> 'num_payments')::int, frequency = p ->> 'frequency', first_due_date = (p ->> 'first_due_date')::date,
      notes = nullif(btrim(p ->> 'notes'), '') where id = v_id;
    delete from public.loan_shares where loan_id = v_id;
    delete from public.loan_schedule where loan_id = v_id;
  else
    insert into public.loans (household_id, ownership, owner_id, lender, purpose, principal, interest_fees, start_date,
      num_payments, frequency, first_due_date, notes)
    values (v_hh, v_ownership, v_owner, btrim(p ->> 'lender'), nullif(btrim(p ->> 'purpose'), ''), (p ->> 'principal')::bigint,
      (p ->> 'interest_fees')::bigint, (p ->> 'start_date')::date, (p ->> 'num_payments')::int, p ->> 'frequency',
      (p ->> 'first_due_date')::date, nullif(btrim(p ->> 'notes'), '')) returning id into v_id;
  end if;

  if v_ownership = 'individual' then
    insert into public.loan_shares (loan_id, household_id, user_id, bp) values (v_id, v_hh, v_uid, 10000);
  else
    insert into public.loan_shares (loan_id, household_id, user_id, bp)
      select v_id, v_hh, (s ->> 'user_id')::uuid, (s ->> 'bp')::int from jsonb_array_elements(p -> 'shares') s;
    if (select count(*) from public.loan_shares where loan_id = v_id) <> 2
      or (select sum(bp) from public.loan_shares where loan_id = v_id) <> 10000 then
      raise exception 'Loan shares must add up to 100%%.';
    end if;
  end if;

  insert into public.loan_schedule (loan_id, household_id, seq, due_date, amount)
    select v_id, v_hh, row_number() over (order by (s ->> 'due_date')::date, ord), (s ->> 'due_date')::date, (s ->> 'amount')::bigint
    from jsonb_array_elements(p -> 'schedule') with ordinality as x(s, ord);
  if (select count(*) from public.loan_schedule where loan_id = v_id) <> (p ->> 'num_payments')::int then
    raise exception 'The schedule must have one row per payment.';
  end if;
  if (select sum(amount) from public.loan_schedule where loan_id = v_id)
     < (select coalesce(sum(amount), 0) from public.loan_payments where loan_id = v_id) then
    raise exception 'The schedule total cannot be less than what was already paid.';
  end if;
  return v_id;
end $$;

create function public.save_loan_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_hh uuid := private.require_household();
  v_id uuid := (p ->> 'id')::uuid;
  v_loan public.loans; v_old public.loan_payments;
  v_paid_by uuid := (p ->> 'paid_by')::uuid;
begin
  select * into v_loan from public.loans where id = (p ->> 'loan_id')::uuid and household_id = v_hh for update;
  if v_loan.id is null then raise exception 'Loan not found.'; end if;
  if v_loan.ownership = 'individual' and v_loan.owner_id <> v_uid and v_paid_by is distinct from v_uid then
    raise exception 'You can only record your own payments on your partner''s loan.';
  end if;
  if v_id is null then
    insert into public.loan_payments (household_id, loan_id, amount, date, paid_by, notes)
    values (v_hh, v_loan.id, (p ->> 'amount')::bigint, (p ->> 'date')::date, v_paid_by, nullif(btrim(p ->> 'notes'), ''))
    returning id into v_id;
  else
    select * into v_old from public.loan_payments where id = v_id and loan_id = v_loan.id;
    if v_old.id is null then raise exception 'Payment not found.'; end if;
    if v_loan.ownership = 'individual' and v_loan.owner_id <> v_uid and v_old.created_by <> v_uid then
      raise exception 'Only the owner can change this payment.';
    end if;
    update public.loan_payments set amount = (p ->> 'amount')::bigint, date = (p ->> 'date')::date, paid_by = v_paid_by,
      notes = nullif(btrim(p ->> 'notes'), '') where id = v_id;
  end if;
  if (select sum(amount) from public.loan_payments where loan_id = v_loan.id)
     > (select sum(amount) from public.loan_schedule where loan_id = v_loan.id) then
    raise exception 'This payment is more than the remaining balance.';
  end if;
  return v_id;
end $$;

create function public.delete_loan_payment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.loan_payments p using public.loans l
  where p.id = p_id and l.id = p.loan_id and p.household_id = private.require_household()
    and (l.ownership = 'joint' or l.owner_id = auth.uid() or p.created_by = auth.uid());
  if not found then raise exception 'You cannot delete this payment.'; end if;
end $$;

-- FinHome 003: who can see and change what

-- Start from nothing, then grant only what the app needs.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','households','household_members','household_invites','categories','recurring_items',
    'savings_goals','expenses','expense_splits','incomes','loans','loan_shares','loan_schedule','loan_payments',
    'savings_transactions','settlements','budgets','notification_preferences','notification_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select on public.%I to service_role', t);
  end loop;
  -- Rows visible to both partners
  foreach t in array array['household_members','household_invites','categories','recurring_items','savings_goals','expenses',
    'expense_splits','incomes','loans','loan_shares','loan_schedule','loan_payments','savings_transactions','settlements','budgets'] loop
    execute format('create policy "household can read" on public.%I for select to authenticated
      using (household_id = (select private.my_household()))', t);
  end loop;
end $$;

grant usage on schema private to authenticated;
grant execute on function private.my_household(), private.is_housemate(uuid) to authenticated;
grant execute on function public.create_household(text), public.create_invite(), public.join_household(text),
  public.save_expense(jsonb), public.delete_expense(uuid), public.confirm_recurring_income(uuid, int, bigint, date),
  public.skip_recurring(uuid, int), public.save_fund_transaction(jsonb), public.delete_fund_transaction(uuid),
  public.save_loan(jsonb), public.save_loan_payment(jsonb), public.delete_loan_payment(uuid) to authenticated;

-- Profiles and household
create policy "read self and partner" on public.profiles for select to authenticated using (private.is_housemate(id));
create policy "update self" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant update (display_name) on public.profiles to authenticated;

create policy "read own household" on public.households for select to authenticated using (id = (select private.my_household()));
create policy "update own household" on public.households for update to authenticated
  using (id = (select private.my_household())) with check (id = (select private.my_household()));
grant update (name, default_slot1_bp) on public.households to authenticated;

-- Shared by both partners
create policy "household can add" on public.categories for insert to authenticated with check (household_id = (select private.my_household()));
create policy "household can edit" on public.categories for update to authenticated
  using (household_id = (select private.my_household())) with check (household_id = (select private.my_household()));
grant insert, update on public.categories to authenticated;

create policy "household can add" on public.budgets for insert to authenticated with check (household_id = (select private.my_household()));
create policy "household can edit" on public.budgets for update to authenticated
  using (household_id = (select private.my_household())) with check (household_id = (select private.my_household()));
create policy "household can delete" on public.budgets for delete to authenticated using (household_id = (select private.my_household()));
grant insert, update, delete on public.budgets to authenticated;

create policy "household can add" on public.settlements for insert to authenticated with check (household_id = (select private.my_household()));
create policy "household can edit" on public.settlements for update to authenticated
  using (household_id = (select private.my_household())) with check (household_id = (select private.my_household()));
create policy "household can delete" on public.settlements for delete to authenticated using (household_id = (select private.my_household()));
grant insert, update, delete on public.settlements to authenticated;

-- Income: owner only
create policy "owner can add" on public.incomes for insert to authenticated
  with check (household_id = (select private.my_household()) and owner_id = (select auth.uid()) and recurring_item_id is null);
create policy "owner can edit" on public.incomes for update to authenticated
  using (owner_id = (select auth.uid())) with check (household_id = (select private.my_household()) and owner_id = (select auth.uid()));
create policy "owner can delete" on public.incomes for delete to authenticated using (owner_id = (select auth.uid()));
grant insert, delete on public.incomes to authenticated;
grant update (amount, date, source, notes) on public.incomes to authenticated;

-- Shared bills: both. Personal bills and recurring income: owner only
create policy "add bills" on public.recurring_items for insert to authenticated
  with check (household_id = (select private.my_household()) and (type = 'shared' or owner_id = (select auth.uid())));
create policy "edit bills" on public.recurring_items for update to authenticated
  using (household_id = (select private.my_household()) and (type = 'shared' or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (type = 'shared' or owner_id = (select auth.uid())));
create policy "delete bills" on public.recurring_items for delete to authenticated
  using (household_id = (select private.my_household()) and (type = 'shared' or owner_id = (select auth.uid())));
grant insert, update, delete on public.recurring_items to authenticated;

-- Funds: joint by both, individual by owner
create policy "add funds" on public.savings_goals for insert to authenticated
  with check (household_id = (select private.my_household()) and (ownership = 'joint' or owner_id = (select auth.uid())));
create policy "edit funds" on public.savings_goals for update to authenticated
  using (household_id = (select private.my_household()) and (ownership = 'joint' or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (ownership = 'joint' or owner_id = (select auth.uid())));
create policy "delete funds" on public.savings_goals for delete to authenticated
  using (household_id = (select private.my_household()) and (ownership = 'joint' or owner_id = (select auth.uid())));
grant insert, update, delete on public.savings_goals to authenticated;

create policy "delete loans" on public.loans for delete to authenticated
  using (household_id = (select private.my_household()) and (ownership = 'joint' or owner_id = (select auth.uid())));
grant delete on public.loans to authenticated;

-- Reminder settings: only your own. The log is written by the server only.
create policy "own settings" on public.notification_preferences for select to authenticated using (user_id = (select auth.uid()));
create policy "edit own settings" on public.notification_preferences for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (email_enabled, advance_days) on public.notification_preferences to authenticated;
create policy "own log" on public.notification_log for select to authenticated using (user_id = (select auth.uid()));
grant insert, update, delete on public.notification_log to service_role;

-- Private receipt photos, stored as <household id>/<file>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
create policy "household reads receipts" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select private.my_household())::text);
create policy "household adds receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select private.my_household())::text);
create policy "household deletes receipts" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select private.my_household())::text);

-- Live updates between your two phones
alter publication supabase_realtime add table public.household_members, public.categories, public.recurring_items,
  public.savings_goals, public.expenses, public.incomes, public.loans, public.loan_payments,
  public.savings_transactions, public.settlements, public.budgets;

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
