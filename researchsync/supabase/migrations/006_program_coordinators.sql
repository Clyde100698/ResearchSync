-- =====================================================================
-- Step 6 — Names as first + last name, and coordinators per PROGRAM.
-- Run after 005.
--  * profiles.first_name / last_name; full_name becomes automatic.
--  * A coordinator is linked to one or more programs, and a program can
--    have one or more coordinators (e.g. CAS: one per program, or one
--    person for all three; a big program can have two). The department
--    staff assigns them. Programs without a coordinator are handled by
--    the staff. A coordinator oversees only the groups of their programs.
-- =====================================================================

-- ---------- First name + last name ------------------------------------
alter table profiles add column if not exists first_name text not null default '';
alter table profiles add column if not exists last_name  text not null default '';
do $$ begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'profiles'
               and column_name = 'full_name' and is_generated = 'NEVER') then
    -- best effort split of existing names: last word = last name (edit afterwards if needed)
    update profiles set
      first_name = case when trim(full_name) ~ '\s' then regexp_replace(trim(full_name), '\s+\S+$', '') else trim(full_name) end,
      last_name  = case when trim(full_name) ~ '\s' then regexp_replace(trim(full_name), '^.*\s', '') else '' end
    where first_name = '' and last_name = '';
    alter table profiles drop column full_name;
    alter table profiles add column full_name text generated always as (trim(first_name || ' ' || last_name)) stored;
  end if;
end $$;
-- test account with a two-word last name
update profiles set first_name = 'Juan', last_name = 'Dela Cruz' where email = 'student@researchsync.test';

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first text; v_last text; v_full text;
begin
  v_first := trim(coalesce(new.raw_user_meta_data->>'first_name', ''));
  v_last  := trim(coalesce(new.raw_user_meta_data->>'last_name', ''));
  if v_first = '' and v_last = '' then   -- older clients that still send full_name
    v_full := trim(coalesce(new.raw_user_meta_data->>'full_name', ''));
    v_first := case when v_full ~ '\s' then regexp_replace(v_full, '\s+\S+$', '') else v_full end;
    v_last  := case when v_full ~ '\s' then regexp_replace(v_full, '^.*\s', '') else '' end;
  end if;
  insert into profiles(id, first_name, last_name, email, role, department_id, id_number, program, group_members)
  values (
    new.id, v_first, v_last,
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

-- ---------- Program coordinators ---------------------------------------
drop index if exists one_coordinator_per_college;

create table if not exists program_coordinators (
  program_id   uuid not null references programs(id) on delete cascade,
  user_id      uuid not null references profiles(id) on delete cascade,
  assigned_by  uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (program_id, user_id)
);
alter table program_coordinators enable row level security;
drop policy if exists pc_read on program_coordinators;
create policy pc_read on program_coordinators for select to authenticated using (true);

-- existing college coordinators keep covering every program of their college
insert into program_coordinators(program_id, user_id)
select pr.id, p.id from profiles p join programs pr on pr.department_id = p.department_id
where p.role = 'coordinator'
on conflict do nothing;

create or replace function student_program(p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select pr.id from profiles p
  join programs pr on pr.department_id = p.department_id and pr.code = p.program
  where p.id = p_student
$$;

-- caller is an active coordinator of the group's program
create or replace function coordinates_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from program_coordinators pc
    join profiles me on me.id = pc.user_id
    where pc.user_id = auth.uid() and me.is_active and me.role = 'coordinator'
      and pc.program_id = student_program(p_student))
$$;

-- may run the adviser workflow for this group
create or replace function manages_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_dept_staff(student_dept(p_student)) or coordinates_student(p_student)
$$;

-- may see this group's records
create or replace function oversees_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_research_office() or manages_student(p_student)
$$;

-- staff adds / removes a coordinator of a program
create or replace function set_program_coordinator(p_program uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_prog programs; v_user profiles; v_left int;
begin
  select * into v_prog from programs where id = p_program;
  if v_prog.id is null then raise exception 'Program not found'; end if;
  if not is_dept_staff(v_prog.department_id) then
    raise exception 'Only the department staff can assign program coordinators';
  end if;
  select * into v_user from profiles where id = p_user;
  if v_user.id is null or v_user.role not in ('adviser', 'coordinator') or not v_user.is_active
     or v_user.department_id is distinct from v_prog.department_id then
    raise exception 'Choose an active adviser of this college';
  end if;
  perform set_config('app.coord_handover', 'on', true);
  if p_on then
    insert into program_coordinators(program_id, user_id, assigned_by) values (p_program, p_user, auth.uid())
    on conflict do nothing;
    if v_user.role <> 'coordinator' then update profiles set role = 'coordinator' where id = p_user; end if;
    perform write_log('coordinator_assigned', 'program', p_program,
      format('%s is now a coordinator of %s', v_user.full_name, v_prog.code), null,
      jsonb_build_object('user', p_user, 'program', v_prog.code));
  else
    delete from program_coordinators where program_id = p_program and user_id = p_user;
    select count(*) into v_left from program_coordinators where user_id = p_user;
    if v_left = 0 and v_user.role = 'coordinator' then
      update profiles set role = 'adviser' where id = p_user;   -- keeps their own advisees
    end if;
    perform write_log('coordinator_removed', 'program', p_program,
      format('%s is no longer a coordinator of %s; the program''s records stay with the program', v_user.full_name, v_prog.code), null,
      jsonb_build_object('user', p_user, 'program', v_prog.code));
  end if;
  perform set_config('app.coord_handover', 'off', true);
end $$;

drop function if exists assign_coordinator(uuid, uuid);

-- ---------- Adviser workflow: staff, or the group's program coordinator ---
create or replace function respond_to_application(p_request uuid, p_accept boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_r adviser_requests; v_stu text; v_adv text;
begin
  select * into v_r from adviser_requests where id = p_request for update;
  if v_r.id is null or v_r.kind <> 'application' then raise exception 'Application not found'; end if;
  if v_r.status <> 'pending' then raise exception 'This application is already closed'; end if;
  if v_r.requested_adviser_id <> auth.uid() and not manages_student(v_r.student_id) then
    raise exception 'Only the requested adviser, the department staff or the program coordinator can answer this';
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

create or replace function decide_adviser_change(p_request uuid, p_approve boolean, p_new_adviser uuid default null,
                                                 p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_r adviser_requests; v_target uuid; v_stu text;
begin
  select * into v_r from adviser_requests where id = p_request for update;
  if v_r.id is null or v_r.kind <> 'change' then raise exception 'Request not found'; end if;
  if v_r.status <> 'pending' then raise exception 'This request is already closed'; end if;
  if not manages_student(v_r.student_id) then raise exception 'Only the department staff or the group''s program coordinator can decide'; end if;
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

create or replace function change_adviser(p_student uuid, p_new_adviser uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not manages_student(p_student) then raise exception 'Only the department staff or the group''s program coordinator can do this'; end if;
  if exists (select 1 from advisements where student_id = p_student and is_active)
     and length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Please write the reason for changing the adviser';
  end if;
  v_id := _link_adviser(p_student, p_new_adviser, coalesce(nullif(trim(p_reason), ''), 'Assigned by the college'), 'college');
  update adviser_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(),
    decision_note = 'Closed: adviser set directly by the college'
  where student_id = p_student and status = 'pending';
  return v_id;
end $$;

create or replace function remove_adviser(p_student uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_a advisements; v_adv text; v_stu text;
begin
  if not manages_student(p_student) then raise exception 'Only the department staff or the group''s program coordinator can do this'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Please write the reason'; end if;
  select * into v_a from advisements where student_id = p_student and is_active for update;
  if v_a.id is null then raise exception 'Student has no adviser'; end if;
  update advisements set is_active = false, ended_at = now(), end_reason = p_reason where id = v_a.id;
  select full_name into v_adv from profiles where id = v_a.adviser_id;
  select full_name into v_stu from profiles where id = p_student;
  perform write_log('adviser_removed', 'advisement', v_a.id,
    format('%s is no longer the adviser of %s', v_adv, v_stu), p_student, jsonb_build_object('reason', p_reason));
end $$;

-- ---------- Read access: coordinators see only their programs' groups ----
create or replace function can_view_proposal(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from proposals p
    where p.id = p_id
      and (p.student_id = auth.uid() or p.adviser_id = auth.uid() or oversees_student(p.student_id)))
$$;

drop policy if exists adv_read on advisements;
create policy adv_read on advisements for select to authenticated
  using (student_id = auth.uid() or adviser_id = auth.uid() or oversees_student(student_id));

drop policy if exists req_read on adviser_requests;
create policy req_read on adviser_requests for select to authenticated
  using (student_id = auth.uid() or requested_adviser_id = auth.uid() or current_adviser_id = auth.uid()
         or new_adviser_id = auth.uid() or oversees_student(student_id));

drop policy if exists chk_read on title_checks;
create policy chk_read on title_checks for select to authenticated
  using (user_id = auth.uid() or advises(user_id) or oversees_student(user_id));

drop policy if exists log_read on activity_log;
create policy log_read on activity_log for select to authenticated
  using (is_research_office() or actor_id = auth.uid() or subject_id = auth.uid() or advises(subject_id)
         or (subject_id is not null and oversees_student(subject_id))
         or (actor_id is not null and is_dept_staff(student_dept(actor_id))));

-- ---------- Realtime + grants ---------------------------------------------
do $$ begin
  alter publication supabase_realtime add table program_coordinators;
exception when others then null; end $$;
grant select on program_coordinators to authenticated;
grant all on program_coordinators to service_role;
grant execute on all functions in schema public to authenticated, service_role;
revoke all on function _link_adviser(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function write_log(text, text, uuid, text, uuid, jsonb) from public, anon, authenticated;
