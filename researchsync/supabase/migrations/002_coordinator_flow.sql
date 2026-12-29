-- =====================================================================
-- Step 2 of 2 — College Coordinators, adviser applications, change
-- requests, advisee limits and carry over. Run after 001.
-- =====================================================================

-- ---------- Adviser settings managed by the coordinator --------------
alter table profiles add column if not exists advising_active boolean not null default true;
alter table profiles add column if not exists max_advisees int not null default 5;
do $$ begin
  alter table profiles add constraint max_advisees_range check (max_advisees between 0 and 50);
exception when duplicate_object then null; end $$;

-- ---------- One student account = one research group ----------------
-- The account holder is the group's project manager; the other members are
-- listed here so the adviser can see who belongs to the group.
alter table profiles add column if not exists group_members text[] not null default '{}';
do $$ begin
  alter table profiles add constraint group_members_max check (coalesce(array_length(group_members, 1), 0) <= 10);
exception when duplicate_object then null; end $$;

-- self sign-up also saves the group members typed on the form
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, full_name, email, role, department_id, id_number, program, group_members)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.email, ''),
    coalesce((new.raw_app_meta_data->>'role')::user_role, 'student'),
    nullif(new.raw_user_meta_data->>'department_id', '')::uuid,
    nullif(new.raw_user_meta_data->>'id_number', ''),
    nullif(new.raw_user_meta_data->>'program', ''),
    coalesce((select array_agg(trim(m)) from jsonb_array_elements_text(
               case when jsonb_typeof(new.raw_user_meta_data->'group_members') = 'array'
                    then new.raw_user_meta_data->'group_members' else '[]'::jsonb end) m
              where trim(m) <> ''), '{}')
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- one active coordinator per college
create unique index if not exists one_coordinator_per_college
  on profiles(department_id) where role = 'coordinator' and is_active;

alter table advisements add column if not exists ended_at   timestamptz;
alter table advisements add column if not exists end_reason text;
alter table advisements add column if not exists assigned_by uuid references profiles(id) on delete set null;

-- ---------- Student → adviser applications and change requests ------
create table if not exists adviser_requests (
  id                    uuid primary key default gen_random_uuid(),
  kind                  text not null check (kind in ('application', 'change')),
  student_id            uuid not null references profiles(id) on delete cascade,
  department_id         uuid references departments(id) on delete set null,
  current_adviser_id    uuid references profiles(id) on delete set null,
  requested_adviser_id  uuid references profiles(id) on delete set null,
  reason                text not null default '',
  status                text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  decided_by            uuid references profiles(id) on delete set null,
  decision_note         text not null default '',
  new_adviser_id        uuid references profiles(id) on delete set null,
  created_at            timestamptz not null default now(),
  decided_at            timestamptz
);
create unique index if not exists one_pending_request_per_student
  on adviser_requests(student_id) where status = 'pending';
create index if not exists adviser_requests_dept_idx on adviser_requests(department_id, status);
alter table adviser_requests enable row level security;

-- ---------- Helpers ---------------------------------------------------
create or replace function my_department() returns uuid
language sql stable security definer set search_path = public as $$
  select department_id from profiles where id = auth.uid()
$$;

create or replace function student_dept(p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select department_id from profiles where id = p_student
$$;

create or replace function is_coordinator_of(p_dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'coordinator' and is_active and department_id = p_dept
                   from profiles where id = auth.uid()), false)
$$;

create or replace function is_staff_of(p_dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_research_office() or is_coordinator_of(p_dept)
$$;

-- only the CURRENT adviser follows a student's activity
create or replace function advises(student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from advisements a
                 where a.student_id = student and a.adviser_id = auth.uid() and a.is_active)
$$;

create or replace function can_view_proposal(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from proposals p
    where p.id = p_id
      and (p.student_id = auth.uid()
           or p.adviser_id = auth.uid()
           or is_staff_of(student_dept(p.student_id))))
$$;

-- Advisers of a college with their load (students use this to pick an adviser)
create or replace function adviser_directory(p_dept uuid default null)
returns table (id uuid, full_name text, email text, program text, role user_role, department_id uuid,
               is_active boolean, advising_active boolean, max_advisees int, advisee_count int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.email, p.program, p.role, p.department_id, p.is_active,
         p.advising_active, p.max_advisees,
         (select count(*)::int from advisements a where a.adviser_id = p.id and a.is_active)
  from profiles p
  where auth.uid() is not null
    and p.role in ('adviser', 'coordinator')
    and p.department_id = case when is_research_office() then coalesce(p_dept, my_department())
                               else my_department() end
  order by p.full_name
$$;

-- ---------- Core: link a student to an adviser (with carry over) -----
create or replace function _link_adviser(p_student uuid, p_adviser uuid, p_reason text, p_via text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_stu profiles; v_adv profiles; v_old advisements; v_old_name text;
  v_load int; v_new uuid; v_moved int := 0;
begin
  select * into v_stu from profiles where id = p_student;
  if v_stu.id is null or v_stu.role <> 'student' then raise exception 'Student not found'; end if;

  select * into v_adv from profiles where id = p_adviser for update;  -- lock: no over-booking
  if v_adv.id is null or v_adv.role not in ('adviser', 'coordinator') or not v_adv.is_active then
    raise exception 'Adviser not found or account inactive';
  end if;
  if v_adv.department_id is distinct from v_stu.department_id then
    raise exception 'The adviser must be from the student''s college';
  end if;
  if not v_adv.advising_active then
    raise exception '% is not accepting advisees right now', v_adv.full_name;
  end if;
  select count(*) into v_load from advisements where adviser_id = p_adviser and is_active;
  if v_load >= v_adv.max_advisees then
    raise exception '% already has % of % advisees (limit reached)', v_adv.full_name, v_load, v_adv.max_advisees;
  end if;

  select * into v_old from advisements where student_id = p_student and is_active for update;
  if v_old.adviser_id = p_adviser then raise exception 'This is already the student''s adviser'; end if;
  if v_old.id is not null then
    update advisements set is_active = false, ended_at = now(), end_reason = p_reason where id = v_old.id;
    select full_name into v_old_name from profiles where id = v_old.adviser_id;
  end if;

  insert into advisements(student_id, adviser_id, assigned_by) values (p_student, p_adviser, auth.uid())
  returning id into v_new;

  -- CARRY OVER: every title of the student follows the student to the new adviser
  update proposals set adviser_id = p_adviser, advisement_id = v_new, updated_at = now()
  where student_id = p_student and status <> 'withdrawn' and adviser_id <> p_adviser;
  get diagnostics v_moved = row_count;

  if v_old.id is not null then
    perform write_log('adviser_changed', 'advisement', v_new,
      format('Adviser of %s changed from %s to %s; %s title(s) carried over', v_stu.full_name, v_old_name, v_adv.full_name, v_moved),
      p_student, jsonb_build_object('reason', p_reason, 'via', p_via, 'from', v_old.adviser_id, 'to', p_adviser, 'carried_over', v_moved));
  else
    perform write_log('adviser_assigned', 'advisement', v_new,
      format('%s is now the adviser of %s', v_adv.full_name, v_stu.full_name),
      p_student, jsonb_build_object('via', p_via, 'reason', p_reason, 'carried_over', v_moved));
  end if;
  return v_new;
end $$;

-- the advisement insert trigger is replaced by explicit log entries above
drop trigger if exists advisement_log on advisements;

-- ---------- Student actions ------------------------------------------
create or replace function apply_to_adviser(p_adviser uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_me profiles; v_adv profiles; v_load int; v_id uuid;
begin
  select * into v_me from profiles where id = auth.uid();
  if v_me.role is distinct from 'student' then raise exception 'Only students can apply to an adviser'; end if;
  if exists (select 1 from advisements where student_id = auth.uid() and is_active) then
    raise exception 'You already have an adviser. Use "Request change of adviser" instead.';
  end if;
  if exists (select 1 from adviser_requests where student_id = auth.uid() and status = 'pending') then
    raise exception 'You already have a pending request. Cancel it first to apply to someone else.';
  end if;
  select * into v_adv from profiles where id = p_adviser;
  if v_adv.id is null or v_adv.role not in ('adviser', 'coordinator') or not v_adv.is_active
     or v_adv.department_id is distinct from v_me.department_id then
    raise exception 'Adviser not available for your college';
  end if;
  if not v_adv.advising_active then raise exception '% is not accepting advisees right now', v_adv.full_name; end if;
  select count(*) into v_load from advisements where adviser_id = p_adviser and is_active;
  if v_load >= v_adv.max_advisees then raise exception '% has no open slots', v_adv.full_name; end if;

  insert into adviser_requests(kind, student_id, department_id, requested_adviser_id, reason)
  values ('application', auth.uid(), v_me.department_id, p_adviser, coalesce(trim(p_reason), ''))
  returning id into v_id;
  perform write_log('adviser_application_sent', 'adviser_request', v_id,
    format('%s applied to %s as research adviser', v_me.full_name, v_adv.full_name), auth.uid());
  return v_id;
end $$;

create or replace function request_adviser_change(p_reason text, p_preferred uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_me profiles; v_cur advisements; v_pref profiles; v_id uuid;
begin
  select * into v_me from profiles where id = auth.uid();
  if v_me.role is distinct from 'student' then raise exception 'Only students can request a change of adviser'; end if;
  select * into v_cur from advisements where student_id = auth.uid() and is_active;
  if v_cur.id is null then raise exception 'You do not have an adviser yet. Apply to one instead.'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Please explain the reason (at least 10 characters).'; end if;
  if exists (select 1 from adviser_requests where student_id = auth.uid() and status = 'pending') then
    raise exception 'You already have a pending request.';
  end if;
  if p_preferred is not null then
    select * into v_pref from profiles where id = p_preferred;
    if v_pref.id is null or v_pref.role not in ('adviser', 'coordinator')
       or v_pref.department_id is distinct from v_me.department_id or p_preferred = v_cur.adviser_id then
      raise exception 'Preferred adviser is not valid';
    end if;
  end if;
  insert into adviser_requests(kind, student_id, department_id, current_adviser_id, requested_adviser_id, reason)
  values ('change', auth.uid(), v_me.department_id, v_cur.adviser_id, p_preferred, trim(p_reason))
  returning id into v_id;
  perform write_log('adviser_change_requested', 'adviser_request', v_id,
    format('%s requested a change of adviser', v_me.full_name), auth.uid(),
    jsonb_build_object('reason', trim(p_reason), 'preferred', p_preferred));
  return v_id;
end $$;

create or replace function cancel_adviser_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_r adviser_requests;
begin
  select * into v_r from adviser_requests where id = p_request for update;
  if v_r.id is null or v_r.student_id <> auth.uid() then raise exception 'Request not found'; end if;
  if v_r.status <> 'pending' then raise exception 'This request is already closed'; end if;
  update adviser_requests set status = 'cancelled', decided_at = now(), decided_by = auth.uid() where id = p_request;
  perform write_log('adviser_request_cancelled', 'adviser_request', p_request,
    case when v_r.kind = 'application' then 'Cancelled adviser application' else 'Cancelled change-of-adviser request' end,
    auth.uid());
end $$;

-- ---------- Adviser (or coordinator) answers an application -----------
create or replace function respond_to_application(p_request uuid, p_accept boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_r adviser_requests; v_stu text; v_adv text;
begin
  select * into v_r from adviser_requests where id = p_request for update;
  if v_r.id is null or v_r.kind <> 'application' then raise exception 'Application not found'; end if;
  if v_r.status <> 'pending' then raise exception 'This application is already closed'; end if;
  if v_r.requested_adviser_id <> auth.uid() and not is_staff_of(v_r.department_id) then
    raise exception 'Only the requested adviser or the college coordinator can answer this';
  end if;
  select full_name into v_stu from profiles where id = v_r.student_id;
  select full_name into v_adv from profiles where id = v_r.requested_adviser_id;
  if p_accept then
    perform _link_adviser(v_r.student_id, v_r.requested_adviser_id, 'Application accepted', 'application');
    update adviser_requests set status = 'accepted', decided_by = auth.uid(), decided_at = now(),
      decision_note = coalesce(p_note, ''), new_adviser_id = v_r.requested_adviser_id where id = p_request;
    perform write_log('adviser_application_accepted', 'adviser_request', p_request,
      format('%s accepted %s as advisee', v_adv, v_stu), v_r.student_id, jsonb_build_object('comment', p_note));
  else
    update adviser_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(),
      decision_note = coalesce(p_note, '') where id = p_request;
    perform write_log('adviser_application_declined', 'adviser_request', p_request,
      format('Application of %s to %s was declined', v_stu, v_adv), v_r.student_id, jsonb_build_object('comment', p_note));
  end if;
end $$;

-- ---------- Coordinator / Research Office actions -----------------------
create or replace function decide_adviser_change(p_request uuid, p_approve boolean, p_new_adviser uuid default null,
                                                 p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_r adviser_requests; v_target uuid; v_stu text;
begin
  select * into v_r from adviser_requests where id = p_request for update;
  if v_r.id is null or v_r.kind <> 'change' then raise exception 'Request not found'; end if;
  if v_r.status <> 'pending' then raise exception 'This request is already closed'; end if;
  if not is_staff_of(v_r.department_id) then raise exception 'Only the college coordinator or Research Office can decide'; end if;
  select full_name into v_stu from profiles where id = v_r.student_id;
  if p_approve then
    v_target := coalesce(p_new_adviser, v_r.requested_adviser_id);
    if v_target is null then raise exception 'Choose the new adviser'; end if;
    perform _link_adviser(v_r.student_id, v_target, coalesce(nullif(trim(p_note), ''), v_r.reason), 'change_request');
    update adviser_requests set status = 'accepted', decided_by = auth.uid(), decided_at = now(),
      decision_note = coalesce(p_note, ''), new_adviser_id = v_target where id = p_request;
    perform write_log('adviser_change_approved', 'adviser_request', p_request,
      format('Change of adviser for %s approved', v_stu), v_r.student_id, jsonb_build_object('comment', p_note));
  else
    if length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Please give the student a reason'; end if;
    update adviser_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(),
      decision_note = p_note where id = p_request;
    perform write_log('adviser_change_declined', 'adviser_request', p_request,
      format('Change of adviser for %s declined', v_stu), v_r.student_id, jsonb_build_object('comment', p_note));
  end if;
end $$;

-- direct assignment or change by the coordinator (also carries over)
create or replace function change_adviser(p_student uuid, p_new_adviser uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_staff_of(student_dept(p_student)) then raise exception 'Only the college coordinator or Research Office can do this'; end if;
  if exists (select 1 from advisements where student_id = p_student and is_active)
     and length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Please write the reason for changing the adviser';
  end if;
  v_id := _link_adviser(p_student, p_new_adviser, coalesce(nullif(trim(p_reason), ''), 'Assigned by coordinator'), 'coordinator');
  update adviser_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(),
    decision_note = 'Closed: adviser set directly by the coordinator'
  where student_id = p_student and status = 'pending';
  return v_id;
end $$;

create or replace function remove_adviser(p_student uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_a advisements; v_adv text; v_stu text;
begin
  if not is_staff_of(student_dept(p_student)) then raise exception 'Only the college coordinator or Research Office can do this'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Please write the reason'; end if;
  select * into v_a from advisements where student_id = p_student and is_active for update;
  if v_a.id is null then raise exception 'Student has no adviser'; end if;
  update advisements set is_active = false, ended_at = now(), end_reason = p_reason where id = v_a.id;
  select full_name into v_adv from profiles where id = v_a.adviser_id;
  select full_name into v_stu from profiles where id = p_student;
  perform write_log('adviser_removed', 'advisement', v_a.id,
    format('%s is no longer the adviser of %s', v_adv, v_stu), p_student, jsonb_build_object('reason', p_reason));
end $$;

-- Research Office appoints / changes the coordinator of a college.
-- College records stay with the college, so they carry over automatically.
create or replace function assign_coordinator(p_dept uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_new profiles; v_old profiles; v_dept departments;
begin
  if not is_research_office() then raise exception 'Only the Research Office can appoint coordinators'; end if;
  select * into v_dept from departments where id = p_dept;
  select * into v_new from profiles where id = p_user;
  if v_dept.id is null or v_new.id is null then raise exception 'College or user not found'; end if;
  if v_new.role not in ('adviser', 'coordinator') or not v_new.is_active then
    raise exception 'Choose an active adviser account';
  end if;
  if v_new.department_id is distinct from p_dept then raise exception '% is not from %', v_new.full_name, v_dept.name; end if;
  select * into v_old from profiles where department_id = p_dept and role = 'coordinator' and is_active and id <> p_user;
  if v_old.id is not null then
    update profiles set role = 'adviser' where id = v_old.id;  -- keeps advisees and titles
  end if;
  update profiles set role = 'coordinator' where id = p_user;
  perform write_log('coordinator_assigned', 'department', p_dept,
    case when v_old.id is null then format('%s appointed coordinator of %s', v_new.full_name, v_dept.code)
         else format('%s replaced %s as coordinator of %s; college records carried over', v_new.full_name, v_old.full_name, v_dept.code) end,
    null, jsonb_build_object('previous', v_old.id, 'new', p_user));
end $$;

-- ---------- Profile guard: who may change what ------------------------
create or replace function trg_profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_research_office() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), new.id, 'account_updated', 'profile', new.id,
              format('Account of %s set to %s (%s)', new.full_name, replace(new.role::text, '_', ' '),
                     case when new.is_active then 'active' else 'deactivated' end));
    end if;
    return new;
  end if;

  -- nobody else may change role, e-mail or college
  new.role := old.role; new.email := old.email; new.department_id := old.department_id;

  if old.id <> auth.uid() and is_coordinator_of(old.department_id) and old.role in ('adviser', 'student') then
    if new.is_active is distinct from old.is_active
       or new.advising_active is distinct from old.advising_active
       or new.max_advisees is distinct from old.max_advisees then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), case when old.role = 'student' then new.id end, 'advising_updated', 'profile', new.id,
              format('%s: %s, %s, limit %s advisees', new.full_name,
                     case when new.is_active then 'account active' else 'account deactivated' end,
                     case when new.advising_active then 'accepting advisees' else 'not accepting advisees' end,
                     new.max_advisees));
    end if;
    return new;
  end if;

  if old.id = auth.uid() and old.role = 'coordinator' then
    new.is_active := old.is_active;   -- coordinator may set own advising availability / limit
    return new;
  end if;

  -- everyone else: only name, ID number, program and group members
  new.is_active := old.is_active; new.advising_active := old.advising_active; new.max_advisees := old.max_advisees;
  return new;
end $$;

-- ---------- Row-Level Security updates ---------------------------------
drop policy if exists prof_coord on profiles;
create policy prof_coord on profiles for update to authenticated
  using (is_coordinator_of(department_id)) with check (is_coordinator_of(department_id));

drop policy if exists adv_read on advisements;
create policy adv_read on advisements for select to authenticated
  using (student_id = auth.uid() or adviser_id = auth.uid() or is_staff_of(student_dept(student_id)));
drop policy if exists adv_write on advisements;   -- all changes go through the functions above

drop policy if exists req_read on adviser_requests;
create policy req_read on adviser_requests for select to authenticated
  using (student_id = auth.uid() or requested_adviser_id = auth.uid() or current_adviser_id = auth.uid()
         or new_adviser_id = auth.uid() or is_staff_of(department_id));

drop policy if exists prop_read on proposals;
create policy prop_read on proposals for select to authenticated using (can_view_proposal(id));
drop policy if exists ver_read on proposal_versions;
create policy ver_read on proposal_versions for select to authenticated using (can_view_proposal(proposal_id));
drop policy if exists rev_read on reviews;
create policy rev_read on reviews for select to authenticated using (can_view_proposal(proposal_id));

drop policy if exists chk_read on title_checks;
create policy chk_read on title_checks for select to authenticated
  using (user_id = auth.uid() or advises(user_id) or is_staff_of(student_dept(user_id)));

drop policy if exists log_read on activity_log;
create policy log_read on activity_log for select to authenticated
  using (is_research_office() or actor_id = auth.uid() or subject_id = auth.uid() or advises(subject_id)
         or (subject_id is not null and is_coordinator_of(student_dept(subject_id))));

-- coordinators manage the repository entries of their own college
drop policy if exists repo_write on research_titles;
create policy repo_write on research_titles for all to authenticated
  using (is_research_office() or is_coordinator_of(department_id))
  with check (is_research_office() or is_coordinator_of(department_id));

create or replace function import_titles(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; v_force uuid;
begin
  if is_research_office() then v_force := null;
  elsif my_role() = 'coordinator' then v_force := my_department();
  else raise exception 'Only the Research Office or a college coordinator can import titles'; end if;
  perform set_config('app.bulk_import', 'on', true);
  insert into research_titles(title, abstract, authors, year, department_id, program, keywords, embedding, created_by)
  select trim(r->>'title'), coalesce(r->>'abstract', ''), coalesce(r->>'authors', ''),
         nullif(r->>'year', '')::int,
         coalesce(v_force, (select d.id from departments d
                            where d.code = upper(trim(r->>'department')) or d.name ilike trim(r->>'department') limit 1)),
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

-- ---------- Realtime + grants -------------------------------------------
do $$ begin
  alter publication supabase_realtime add table adviser_requests;
exception when others then null; end $$;

grant select on adviser_requests to authenticated, service_role;
grant all on adviser_requests to service_role;
grant execute on all functions in schema public to authenticated, service_role;
revoke all on function _link_adviser(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function write_log(text, text, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke insert, update, delete on advisements from authenticated;
