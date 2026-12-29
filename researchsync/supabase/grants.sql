-- =====================================================================
-- ResearchSync: API access grants (run after schema.sql)
-- Newer Supabase projects do not expose new tables automatically.
-- Access is still limited row-by-row by the RLS policies in schema.sql.
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;

-- sign-up page (not signed in yet) only needs the college and program lists
grant select on departments, programs to anon;

-- keep the stricter rules from schema.sql
revoke all on function write_log(text, text, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke update on messages from authenticated;
grant update (read_at) on messages to authenticated;
revoke insert, update, delete on activity_log from authenticated;
revoke insert, update, delete on title_checks, proposals, proposal_versions, reviews from authenticated;
