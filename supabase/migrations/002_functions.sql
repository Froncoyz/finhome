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
