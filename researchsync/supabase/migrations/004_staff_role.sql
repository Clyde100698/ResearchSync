-- Step 4 — Department Staff role. Run this ALONE first (new enum values
-- must be committed before they are used), then run 005.
alter type user_role add value if not exists 'staff';
