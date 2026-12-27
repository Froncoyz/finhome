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
