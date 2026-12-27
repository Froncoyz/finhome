// Joins the migrations into one file you can paste into the Supabase SQL Editor.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = 'supabase/migrations/';
const parts = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(dir + f, 'utf8'));
writeFileSync('supabase/setup.sql', `-- Run this ONCE in a new Supabase project (SQL Editor > paste all > Run).\n-- If anything fails, nothing is saved.\nbegin;\n\n${parts.join('\n')}\ncommit;\n`);
