// Builds the files you can paste into the Supabase SQL Editor.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = 'supabase/migrations/';
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const read = (list) => list.map((f) => readFileSync(dir + f, 'utf8')).join('\n');
writeFileSync('supabase/setup.sql', `-- NEW projects only. Run this ONCE (SQL Editor > paste all > Run).
-- Already using FinHome? Run the update files instead.
-- If anything fails, nothing is saved.
begin;

${read(files)}
commit;
`);
writeFileSync('supabase/update-1.sql', `-- For a FinHome database that is ALREADY in use. Run this ONCE (SQL Editor > paste all > Run).
-- It only adds new features. Your records stay as they are.
-- If anything fails, nothing is saved.
begin;

do $$ begin
  if to_regclass('public.expenses') is null then raise exception 'This is a new project. Run setup.sql instead.'; end if;
  if to_regclass('public.audit_logs') is not null then raise exception 'This update is already installed. You can skip this step.'; end if;
end $$;

${read(files.filter((f) => f.startsWith('004')))}
commit;
`);
writeFileSync('supabase/update-2.sql', `-- For a FinHome database that already has update-1. Run this ONCE (SQL Editor > paste all > Run).
-- Your records stay as they are. If anything fails, nothing is saved.
begin;

do $$ begin
  if to_regclass('public.audit_logs') is null then raise exception 'Run update-1.sql first, then run this file.'; end if;
  if to_regprocedure('private.lock_audit()') is not null then raise exception 'This update is already installed. You can skip this step.'; end if;
end $$;

${read(files.filter((f) => f.startsWith('005')))}
commit;
`);
writeFileSync('supabase/update-3.sql', `-- For a FinHome database that already has update-1 and update-2. Run this ONCE (SQL Editor > paste all > Run).
-- Your records stay as they are. If anything fails, nothing is saved.
begin;

do $$ begin
  if to_regprocedure('private.lock_audit()') is null then raise exception 'Run update-2.sql first, then run this file.'; end if;
  if to_regprocedure('private.can_use_budget(uuid)') is not null then raise exception 'This update is already installed. You can skip this step.'; end if;
end $$;

${read(files.filter((f) => f.startsWith('006')))}
commit;
`);
