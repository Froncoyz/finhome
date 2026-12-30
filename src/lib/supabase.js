import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
// Read before Supabase clears the address. These come from the links in emails.
export const linkExpired = /error_code=|error=access_denied/.test(window.location.hash);
export const linkRecovery = /type=recovery/.test(window.location.hash);
export const configured = Boolean(url && key);
export const supabase = configured ? createClient(url, key) : null;

export function friendly(error) {
  const text = error?.message ?? String(error);
  if (/fetch|network/i.test(text)) return 'No connection. Check your internet and try again.';
  if (/(share_amount|share_user_id|ownership.*incomes|owner_id.*budgets)/.test(text) && /not exist|could not find/i.test(text)) return 'The database needs an update. Run supabase/update-3.sql in the Supabase SQL Editor, then try again.';
  if (/one_joint_budget|one_individual_budget/.test(text)) return 'There is already a budget for this category.';
  if (/(sort_order|budget_funds|audit_logs|reorder_categories)/.test(text) && /not exist|could not find/i.test(text)) return 'The database needs an update. Run supabase/update-1.sql in the Supabase SQL Editor, then try again.';
  if (/invalid login/i.test(text)) return 'Wrong email or password. Use the password you made for FinHome, or choose Forgot password.';
  if (/security purposes|rate limit/i.test(text)) return 'An email was just sent. Wait a minute, then try again.';
  if (/not confirmed/i.test(text)) return 'Confirm your email first. Check your inbox for the link.';
  if (/not authorized/i.test(text)) return 'This email cannot receive messages yet. Set up SMTP in Supabase (see the README).';
  if (/one_joint_emergency_fund|one_individual_emergency_fund/.test(text)) return 'You already have this emergency fund.';
  if (/categories_name_idx/.test(text)) return 'You already have a category with this name.';
  if (/violates foreign key/.test(text)) return 'This record is still used by other records, so it cannot be deleted.';
  if (/row-level security|permission denied/i.test(text)) return 'You do not have permission to change this record.';
  if (/violates check|invalid input|out of range/i.test(text)) return 'Some details are missing or not valid. Check the form.';
  return text;
}
