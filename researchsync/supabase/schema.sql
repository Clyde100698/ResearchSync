-- =====================================================================
-- ResearchSync: AI-Assisted Centralized Research Title Checking and
-- Adviser Communication System — full database setup (Supabase/Postgres)
-- Run once in the Supabase SQL Editor on a fresh project.
-- =====================================================================

create extension if not exists vector;
create extension if not exists pg_trgm;

-- ---------- Enums ----------------------------------------------------
do $$ begin
  create type user_role as enum ('student', 'adviser', 'research_office');
exception when duplicate_object then null; end $$;

do $$ begin
  create type proposal_status as enum ('pending', 'needs_revision', 'approved', 'rejected', 'withdrawn');
exception when duplicate_object then null; end $$;

-- ---------- Core tables ----------------------------------------------
create table if not exists departments (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  created_at  timestamptz not null default now()
);

create table if not exists profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text not null default '',
  email          text not null default '',
  role           user_role not null default 'student',
  department_id  uuid references departments(id) on delete set null,
  id_number      text,
  program        text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);

-- Adviser ↔ advisee pairing (one active adviser per student)
create table if not exists advisements (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references profiles(id) on delete cascade,
  adviser_id  uuid not null references profiles(id) on delete cascade,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists advisements_one_active_per_student
  on advisements(student_id) where is_active;

-- Repository of existing / previous research (abstract only — no full text)
create table if not exists research_titles (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  abstract       text not null default '',
  authors        text not null default '',
  year           int,
  department_id  uuid references departments(id) on delete set null,
  program        text,
  keywords       text[] not null default '{}',
  embedding      vector(384),
  created_by     uuid references profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists research_titles_title_trgm on research_titles using gin (title gin_trgm_ops);
create index if not exists research_titles_embedding_hnsw on research_titles using hnsw (embedding vector_cosine_ops);

-- Every AI title check a user runs
create table if not exists title_checks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  title       text not null,
  top_score   numeric(5,4) not null default 0,
  verdict     text not null,
  results     jsonb not null default '[]',
  created_at  timestamptz not null default now()
);

-- Proposed titles submitted to an adviser
create table if not exists proposals (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references profiles(id) on delete cascade,
  adviser_id     uuid not null references profiles(id) on delete restrict,
  advisement_id  uuid references advisements(id) on delete set null,
  current_title  text not null,
  status         proposal_status not null default 'pending',
  version_count  int not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists proposal_versions (
  id           uuid primary key default gen_random_uuid(),
  proposal_id  uuid not null references proposals(id) on delete cascade,
  version_no   int not null,
  title        text not null,
  rationale    text not null default '',
  top_score    numeric(5,4) not null default 0,
  verdict      text not null default '',
  check_result jsonb not null default '[]',
  created_at   timestamptz not null default now(),
  unique (proposal_id, version_no)
);

-- Adviser feedback / decisions on a version
create table if not exists reviews (
  id           uuid primary key default gen_random_uuid(),
  proposal_id  uuid not null references proposals(id) on delete cascade,
  version_id   uuid not null references proposal_versions(id) on delete cascade,
  adviser_id   uuid not null references profiles(id) on delete cascade,
  decision     proposal_status not null,
  comment      text not null default '',
  created_at   timestamptz not null default now()
);

-- Adviser ↔ advisee conversation
create table if not exists messages (
  id               uuid primary key default gen_random_uuid(),
  advisement_id    uuid not null references advisements(id) on delete cascade,
  sender_id        uuid not null references profiles(id) on delete cascade,
  body             text not null default '',
  attachment_path  text,
  attachment_name  text,
  read_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists messages_advisement_idx on messages(advisement_id, created_at);

-- Append-only activity log
create table if not exists activity_log (
  id           bigint generated always as identity primary key,
  actor_id     uuid references profiles(id) on delete set null,
  subject_id   uuid references profiles(id) on delete set null, -- the student the action concerns
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  summary      text not null,
  meta         jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index if not exists activity_log_subject_idx on activity_log(subject_id, created_at desc);
create index if not exists activity_log_created_idx on activity_log(created_at desc);

-- Tunable similarity thresholds (single row)
create table if not exists settings (
  id                   int primary key default 1 check (id = 1),
  duplicate_threshold  numeric(4,3) not null default 0.850,
  similar_threshold    numeric(4,3) not null default 0.700,
  related_threshold    numeric(4,3) not null default 0.500
);
insert into settings(id) values (1) on conflict do nothing;

-- ---------- Helper functions -----------------------------------------
create or replace function my_role() returns user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

create or replace function is_research_office() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'research_office' and is_active from profiles where id = auth.uid()), false)
$$;

create or replace function in_advisement(a_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from advisements a
                 where a.id = a_id and (a.student_id = auth.uid() or a.adviser_id = auth.uid()))
$$;

create or replace function advises(student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from advisements a
                 where a.student_id = student and a.adviser_id = auth.uid())
$$;

create or replace function write_log(p_action text, p_entity_type text, p_entity_id uuid,
                                     p_summary text, p_subject uuid default null, p_meta jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary, meta)
  values (auth.uid(), p_subject, p_action, p_entity_type, p_entity_id, p_summary, coalesce(p_meta, '{}'));
$$;
revoke all on function write_log(text, text, uuid, text, uuid, jsonb) from public, anon, authenticated;

-- New auth user → profile (students self-register; role is never taken from the client)
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, full_name, email, role, department_id, id_number, program)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.email, ''),
    coalesce((new.raw_app_meta_data->>'role')::user_role, 'student'),
    nullif(new.raw_user_meta_data->>'department_id', '')::uuid,
    nullif(new.raw_user_meta_data->>'id_number', ''),
    nullif(new.raw_user_meta_data->>'program', '')
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ---------- AI similarity search -------------------------------------
-- Hybrid: Sentence-BERT cosine similarity (semantic) + trigram similarity (wording).
create or replace function match_titles(query_embedding vector(384), query_text text,
                                        match_count int default 8, exclude_id uuid default null)
returns table (id uuid, title text, abstract text, authors text, year int, program text,
               department text, semantic real, lexical real, score real)
language sql stable security definer set search_path = public as $$
  with sem as (
    select r.id, (1 - (r.embedding <=> query_embedding))::real as semantic
    from research_titles r
    where r.embedding is not null and (exclude_id is null or r.id <> exclude_id)
    order by r.embedding <=> query_embedding
    limit greatest(match_count * 4, 32)
  ), lex as (
    select r.id, similarity(lower(r.title), lower(query_text))::real as lexical
    from research_titles r
    where lower(r.title) % lower(query_text) and (exclude_id is null or r.id <> exclude_id)
    order by similarity(lower(r.title), lower(query_text)) desc
    limit 32
  ), cand as (
    select coalesce(s.id, l.id) as id, coalesce(s.semantic, 0) as semantic, coalesce(l.lexical, 0) as lexical
    from sem s full outer join lex l on l.id = s.id
  )
  select r.id, r.title, r.abstract, r.authors, r.year, r.program, d.name,
         c.semantic, c.lexical,
         greatest(c.semantic, c.lexical)::real as score
  from cand c
  join research_titles r on r.id = c.id
  left join departments d on d.id = r.department_id
  where auth.uid() is not null
  order by greatest(c.semantic, c.lexical) desc
  limit match_count;
$$;

-- Log a title check (results computed by the AI module)
create or replace function record_title_check(p_title text, p_top_score numeric, p_verdict text, p_results jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into title_checks(user_id, title, top_score, verdict, results)
  values (auth.uid(), p_title, p_top_score, p_verdict, coalesce(p_results, '[]'))
  returning id into v_id;
  perform write_log('title_checked', 'title_check', v_id,
    format('Checked title "%s" — %s (%s%%)', p_title, p_verdict, round(p_top_score * 100)),
    case when my_role() = 'student' then auth.uid() end,
    jsonb_build_object('top_score', p_top_score, 'verdict', p_verdict));
  return v_id;
end $$;

-- ---------- Proposal workflow (all changes go through these) --------
create or replace function submit_proposal(p_title text, p_rationale text, p_top_score numeric,
                                           p_verdict text, p_check jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_adv advisements; v_pid uuid; v_vid uuid;
begin
  if my_role() <> 'student' then raise exception 'Only students can submit titles'; end if;
  if length(trim(coalesce(p_title, ''))) < 10 then raise exception 'Title is too short'; end if;
  select * into v_adv from advisements where student_id = auth.uid() and is_active limit 1;
  if v_adv.id is null then raise exception 'Your group has no adviser yet. Apply to one on the My Adviser page.'; end if;

  insert into proposals(student_id, adviser_id, advisement_id, current_title)
  values (auth.uid(), v_adv.adviser_id, v_adv.id, trim(p_title)) returning id into v_pid;
  insert into proposal_versions(proposal_id, version_no, title, rationale, top_score, verdict, check_result)
  values (v_pid, 1, trim(p_title), coalesce(p_rationale, ''), coalesce(p_top_score, 0), coalesce(p_verdict, ''), coalesce(p_check, '[]'))
  returning id into v_vid;

  perform write_log('proposal_submitted', 'proposal', v_pid,
    format('Submitted title "%s" to adviser', trim(p_title)), auth.uid(),
    jsonb_build_object('version_id', v_vid, 'top_score', p_top_score, 'verdict', p_verdict));
  return v_pid;
end $$;

create or replace function revise_proposal(p_proposal uuid, p_title text, p_rationale text,
                                           p_top_score numeric, p_verdict text, p_check jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_p proposals; v_vid uuid; v_no int;
begin
  select * into v_p from proposals where id = p_proposal for update;
  if v_p.id is null or v_p.student_id <> auth.uid() then raise exception 'Proposal not found'; end if;
  if v_p.status in ('approved', 'rejected', 'withdrawn') then raise exception 'This proposal is already closed'; end if;
  if length(trim(coalesce(p_title, ''))) < 10 then raise exception 'Title is too short'; end if;
  v_no := v_p.version_count + 1;
  insert into proposal_versions(proposal_id, version_no, title, rationale, top_score, verdict, check_result)
  values (p_proposal, v_no, trim(p_title), coalesce(p_rationale, ''), coalesce(p_top_score, 0), coalesce(p_verdict, ''), coalesce(p_check, '[]'))
  returning id into v_vid;
  update proposals set current_title = trim(p_title), version_count = v_no, status = 'pending', updated_at = now()
  where id = p_proposal;
  perform write_log('proposal_revised', 'proposal', p_proposal,
    format('Revised title to version %s: "%s"', v_no, trim(p_title)), auth.uid(),
    jsonb_build_object('version_id', v_vid, 'version_no', v_no, 'previous_title', v_p.current_title));
  return v_vid;
end $$;

create or replace function review_proposal(p_proposal uuid, p_decision proposal_status, p_comment text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_p proposals; v_vid uuid; v_rid uuid;
begin
  select * into v_p from proposals where id = p_proposal for update;
  if v_p.id is null or v_p.adviser_id <> auth.uid() then raise exception 'Only the assigned adviser can review this title'; end if;
  if p_decision not in ('needs_revision', 'approved', 'rejected') then raise exception 'Invalid decision'; end if;
  if v_p.status in ('approved', 'rejected', 'withdrawn') then raise exception 'This proposal is already closed'; end if;
  if p_decision <> 'approved' and length(trim(coalesce(p_comment, ''))) = 0 then
    raise exception 'Please write feedback for the student';
  end if;
  select id into v_vid from proposal_versions where proposal_id = p_proposal order by version_no desc limit 1;
  insert into reviews(proposal_id, version_id, adviser_id, decision, comment)
  values (p_proposal, v_vid, auth.uid(), p_decision, coalesce(p_comment, '')) returning id into v_rid;
  update proposals set status = p_decision, updated_at = now() where id = p_proposal;
  perform write_log('proposal_' || p_decision::text, 'proposal', p_proposal,
    format('Adviser marked "%s" as %s', v_p.current_title, replace(p_decision::text, '_', ' ')),
    v_p.student_id, jsonb_build_object('review_id', v_rid, 'comment', p_comment, 'version_id', v_vid));
  return v_rid;
end $$;

create or replace function withdraw_proposal(p_proposal uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_p proposals;
begin
  select * into v_p from proposals where id = p_proposal for update;
  if v_p.id is null or v_p.student_id <> auth.uid() then raise exception 'Proposal not found'; end if;
  if v_p.status in ('approved', 'rejected', 'withdrawn') then raise exception 'This proposal is already closed'; end if;
  update proposals set status = 'withdrawn', updated_at = now() where id = p_proposal;
  perform write_log('proposal_withdrawn', 'proposal', p_proposal,
    format('Withdrew title "%s"', v_p.current_title), auth.uid());
end $$;

-- Abstract views are logged
create or replace function log_abstract_view(p_title uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_t text;
begin
  select title into v_t from research_titles where id = p_title;
  if v_t is null or auth.uid() is null then return; end if;
  perform write_log('abstract_viewed', 'research_title', p_title,
    format('Viewed abstract of "%s"', v_t),
    case when my_role() = 'student' then auth.uid() end);
end $$;

-- Bulk import of previous research (Research Office) — one log entry per batch
create or replace function import_titles(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not is_research_office() then raise exception 'Only the Research Office can import titles'; end if;
  perform set_config('app.bulk_import', 'on', true);
  insert into research_titles(title, abstract, authors, year, department_id, program, keywords, embedding, created_by)
  select trim(r->>'title'), coalesce(r->>'abstract', ''), coalesce(r->>'authors', ''),
         nullif(r->>'year', '')::int,
         (select d.id from departments d where d.code = upper(trim(r->>'department')) or d.name ilike trim(r->>'department') limit 1),
         nullif(r->>'program', ''),
         coalesce(array(select jsonb_array_elements_text(r->'keywords')), '{}'),
         case when r ? 'embedding' then (r->>'embedding')::vector end,
         auth.uid()
  from jsonb_array_elements(p_rows) r
  where length(trim(coalesce(r->>'title', ''))) > 0
    and not exists (select 1 from research_titles x where lower(x.title) = lower(trim(r->>'title')));
  get diagnostics v_n = row_count;
  perform set_config('app.bulk_import', 'off', true);
  perform write_log('repository_imported', 'research_title', null, format('Imported %s research titles', v_n));
  return v_n;
end $$;

-- ---------- Triggers that write the activity log ---------------------
create or replace function trg_message_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_a advisements; v_sender text;
begin
  select * into v_a from advisements where id = new.advisement_id;
  select full_name into v_sender from profiles where id = new.sender_id;
  insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary, meta)
  values (new.sender_id, v_a.student_id, 'message_sent', 'message', new.id,
          format('%s sent a message%s', coalesce(nullif(v_sender, ''), 'User'),
                 case when new.attachment_name is not null then ' with file "' || new.attachment_name || '"' else '' end),
          jsonb_build_object('preview', left(new.body, 140)));
  return new;
end $$;
drop trigger if exists message_log on messages;
create trigger message_log after insert on messages for each row execute function trg_message_log();

create or replace function trg_advisement_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_s text; v_a text;
begin
  select full_name into v_s from profiles where id = new.student_id;
  select full_name into v_a from profiles where id = new.adviser_id;
  insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
  values (auth.uid(), new.student_id,
          case when tg_op = 'INSERT' then 'adviser_assigned' else 'adviser_updated' end,
          'advisement', new.id,
          case when new.is_active then format('%s assigned as adviser of %s', v_a, v_s)
               else format('%s removed as adviser of %s', v_a, v_s) end);
  return new;
end $$;
drop trigger if exists advisement_log on advisements;
create trigger advisement_log after insert or update on advisements for each row execute function trg_advisement_log();

create or replace function trg_repo_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' and current_setting('app.bulk_import', true) = 'on' then
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    insert into activity_log(actor_id, action, entity_type, entity_id, summary)
    values (auth.uid(), 'repository_deleted', 'research_title', old.id, format('Removed "%s" from repository', old.title));
    return old;
  elsif tg_op = 'INSERT' then
    insert into activity_log(actor_id, action, entity_type, entity_id, summary)
    values (auth.uid(), 'repository_added', 'research_title', new.id, format('Added "%s" to repository', new.title));
  elsif new.title is distinct from old.title or new.abstract is distinct from old.abstract then
    insert into activity_log(actor_id, action, entity_type, entity_id, summary)
    values (auth.uid(), 'repository_updated', 'research_title', new.id, format('Updated "%s"', new.title));
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists repo_log_ins on research_titles;
drop trigger if exists repo_log_upd on research_titles;
drop trigger if exists repo_log_del on research_titles;
create trigger repo_log_ins after insert on research_titles for each row execute function trg_repo_log();
create trigger repo_log_upd before update on research_titles for each row execute function trg_repo_log();
create trigger repo_log_del after delete on research_titles for each row execute function trg_repo_log();

-- ---------- Row-Level Security ---------------------------------------
alter table departments       enable row level security;
alter table profiles          enable row level security;
alter table advisements       enable row level security;
alter table research_titles   enable row level security;
alter table title_checks      enable row level security;
alter table proposals         enable row level security;
alter table proposal_versions enable row level security;
alter table reviews           enable row level security;
alter table messages          enable row level security;
alter table activity_log      enable row level security;
alter table settings          enable row level security;

-- departments: everyone can read (also anon, for sign-up form); RO writes
drop policy if exists dep_read on departments;
create policy dep_read on departments for select using (true);
drop policy if exists dep_write on departments;
create policy dep_write on departments for all to authenticated using (is_research_office()) with check (is_research_office());

-- profiles: signed-in users can read; users update own name/ID; RO manages all
drop policy if exists prof_read on profiles;
create policy prof_read on profiles for select to authenticated using (true);
drop policy if exists prof_self on profiles;
create policy prof_self on profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Only the Research Office may change role, active flag or e-mail
create or replace function trg_profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() is null in the SQL Editor / service role: those are trusted
  if auth.uid() is not null and not is_research_office() then
    new.role := old.role; new.is_active := old.is_active; new.email := old.email;
  elsif new.role is distinct from old.role or new.is_active is distinct from old.is_active then
    insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
    values (auth.uid(), new.id, 'account_updated', 'profile', new.id,
            format('Account of %s set to %s (%s)', new.full_name, replace(new.role::text, '_', ' '),
                   case when new.is_active then 'active' else 'deactivated' end));
  end if;
  return new;
end $$;
drop trigger if exists profile_guard on profiles;
create trigger profile_guard before update on profiles for each row execute function trg_profile_guard();
drop policy if exists prof_ro on profiles;
create policy prof_ro on profiles for update to authenticated using (is_research_office()) with check (is_research_office());

-- advisements
drop policy if exists adv_read on advisements;
create policy adv_read on advisements for select to authenticated
  using (student_id = auth.uid() or adviser_id = auth.uid() or is_research_office());
drop policy if exists adv_write on advisements;
create policy adv_write on advisements for all to authenticated using (is_research_office()) with check (is_research_office());

-- repository: all signed-in users read; RO writes
drop policy if exists repo_read on research_titles;
create policy repo_read on research_titles for select to authenticated using (true);
drop policy if exists repo_write on research_titles;
create policy repo_write on research_titles for all to authenticated using (is_research_office()) with check (is_research_office());

-- title checks
drop policy if exists chk_read on title_checks;
create policy chk_read on title_checks for select to authenticated
  using (user_id = auth.uid() or advises(user_id) or is_research_office());

-- proposals / versions / reviews (writes only through functions above)
drop policy if exists prop_read on proposals;
create policy prop_read on proposals for select to authenticated
  using (student_id = auth.uid() or adviser_id = auth.uid() or is_research_office());
drop policy if exists ver_read on proposal_versions;
create policy ver_read on proposal_versions for select to authenticated
  using (exists (select 1 from proposals p where p.id = proposal_id
                 and (p.student_id = auth.uid() or p.adviser_id = auth.uid() or is_research_office())));
drop policy if exists rev_read on reviews;
create policy rev_read on reviews for select to authenticated
  using (exists (select 1 from proposals p where p.id = proposal_id
                 and (p.student_id = auth.uid() or p.adviser_id = auth.uid() or is_research_office())));

-- messages: only the two people in the advisement
drop policy if exists msg_read on messages;
create policy msg_read on messages for select to authenticated using (in_advisement(advisement_id) or is_research_office());
drop policy if exists msg_insert on messages;
create policy msg_insert on messages for insert to authenticated
  with check (sender_id = auth.uid() and in_advisement(advisement_id)
              and exists (select 1 from advisements a where a.id = advisement_id and a.is_active));
drop policy if exists msg_read_mark on messages;
create policy msg_read_mark on messages for update to authenticated
  using (in_advisement(advisement_id) and sender_id <> auth.uid())
  with check (in_advisement(advisement_id) and sender_id <> auth.uid());

-- activity log: read-only (writes happen in security-definer functions/triggers)
drop policy if exists log_read on activity_log;
create policy log_read on activity_log for select to authenticated
  using (is_research_office() or actor_id = auth.uid() or subject_id = auth.uid() or advises(subject_id));

-- settings
drop policy if exists set_read on settings;
create policy set_read on settings for select to authenticated using (true);
drop policy if exists set_write on settings;
create policy set_write on settings for update to authenticated using (is_research_office()) with check (is_research_office());

-- Only allow students to mark messages read (no editing body)
revoke update on messages from authenticated;
grant update (read_at) on messages to authenticated;

-- ---------- Realtime -------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table messages;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table proposals;
exception when others then null; end $$;

-- ---------- Storage for message attachments --------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 10485760)
on conflict (id) do nothing;

drop policy if exists att_read on storage.objects;
create policy att_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (in_advisement(((storage.foldername(name))[1])::uuid) or is_research_office()));
drop policy if exists att_write on storage.objects;
create policy att_write on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and in_advisement(((storage.foldername(name))[1])::uuid));

-- ---------- Programs offered per college --------------------------
create table if not exists programs (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references departments(id) on delete cascade,
  code           text not null,
  name           text not null,
  unique (department_id, code)
);
alter table programs enable row level security;
drop policy if exists prog_read on programs;
create policy prog_read on programs for select using (true);
drop policy if exists prog_write on programs;
create policy prog_write on programs for all to authenticated using (is_research_office()) with check (is_research_office());

-- ---------- Starter data: CPSU Main Campus colleges and programs ----
insert into departments(code, name) values
  ('CAF',   'College of Agriculture and Forestry'),
  ('COTED', 'College of Teacher Education'),
  ('COE',   'College of Engineering'),
  ('CAS',   'College of Arts and Sciences'),
  ('CCS',   'College of Computer Studies'),
  ('CHM',   'College of Hospitality Management'),
  ('CCJE',  'College of Criminal Justice Education')
on conflict (code) do update set name = excluded.name;

insert into programs(department_id, code, name)
select d.id, v.code, v.name
from (values
  ('CAF',   'BSA',        'Bachelor of Science in Agriculture'),
  ('CAF',   'BSAS',       'Bachelor of Science in Animal Science'),
  ('CAF',   'BSAB',       'Bachelor of Science in Agribusiness'),
  ('CAF',   'BSF',        'Bachelor of Science in Forestry'),
  ('CAF',   'BSST',       'Bachelor of Science in Sugar Technology'),
  ('COTED', 'BEEd',       'Bachelor of Elementary Education'),
  ('COTED', 'BPEd',       'Bachelor of Physical Education'),
  ('COTED', 'BECEd',      'Bachelor of Early Childhood Education'),
  ('COTED', 'BSEd-Eng',   'Bachelor of Secondary Education major in English'),
  ('COTED', 'BSEd-Fil',   'Bachelor of Secondary Education major in Filipino'),
  ('COTED', 'BSEd-Math',  'Bachelor of Secondary Education major in Mathematics'),
  ('COTED', 'BSEd-Sci',   'Bachelor of Secondary Education major in Science'),
  ('COE',   'BSABE',      'Bachelor of Science in Agricultural and Biosystems Engineering'),
  ('COE',   'BSME',       'Bachelor of Science in Mechanical Engineering'),
  ('COE',   'BSEE',       'Bachelor of Science in Electrical Engineering'),
  ('CAS',   'AB-Eng',     'Bachelor of Arts in English'),
  ('CAS',   'AB-SocSci',  'Bachelor of Arts in Social Science'),
  ('CAS',   'BS-Stat',    'Bachelor of Science in Statistics'),
  ('CCS',   'BSIT',       'Bachelor of Science in Information Technology'),
  ('CHM',   'BSHM',       'Bachelor of Science in Hospitality Management'),
  ('CCJE',  'BSCrim',     'Bachelor of Science in Criminology')
) as v(dept, code, name)
join departments d on d.code = v.dept
on conflict (department_id, code) do update set name = excluded.name;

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
