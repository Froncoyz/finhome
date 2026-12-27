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
