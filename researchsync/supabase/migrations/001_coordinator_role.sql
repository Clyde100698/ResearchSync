-- Step 1 of 2 — run this alone first (Postgres needs the new role value committed
-- before other statements can use it).
alter type user_role add value if not exists 'coordinator';
