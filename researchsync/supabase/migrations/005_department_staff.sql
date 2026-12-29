-- =====================================================================
-- Step 5 of 5 — Department Staff. Run after 004.
--   Research Office   : creates Department Staff accounts; logs; Settings.
--   Department Staff  : encodes everything for the college — adviser and
--                       group accounts, appoints the coordinator, adviser
--                       limits/availability, adviser assignments, titles.
--   College Coordinator: oversees the whole college (sees everything),
--                       decides change-of-adviser requests and can change
--                       a group's adviser (carry over). Also advises groups.
-- =====================================================================

-- ---------- Helpers ---------------------------------------------------
create or replace function is_dept_staff(p_dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'staff' and is_active and department_id = p_dept
                   from profiles where id = auth.uid()), false)
$$;

-- may run the adviser workflow of a college (assign, change, decide)
create or replace function is_college_manager(p_dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_dept_staff(p_dept) or is_coordinator_of(p_dept)
$$;

-- may SEE a college's records (Research Office oversight, staff, coordinator)
create or replace function is_staff_of(p_dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_research_office() or is_dept_staff(p_dept) or is_coordinator_of(p_dept)
$$;

-- ---------- Adviser workflow: staff or coordinator of the college -------
create or replace function respond_to_application(p_request uuid, p_accept boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_r adviser_requests; v_stu text; v_adv text;
begin
  select * into v_r from adviser_requests where id = p_request for update;
  if v_r.id is null or v_r.kind <> 'application' then raise exception 'Application not found'; end if;
  if v_r.status <> 'pending' then raise exception 'This application is already closed'; end if;
  if v_r.requested_adviser_id <> auth.uid() and not is_college_manager(v_r.department_id) then
    raise exception 'Only the requested adviser, the college staff or the coordinator can answer this';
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
  if not is_college_manager(v_r.department_id) then raise exception 'Only the college staff or coordinator can decide'; end if;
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
  if not is_college_manager(student_dept(p_student)) then raise exception 'Only the college staff or coordinator can do this'; end if;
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
  if not is_college_manager(student_dept(p_student)) then raise exception 'Only the college staff or coordinator can do this'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Please write the reason'; end if;
  select * into v_a from advisements where student_id = p_student and is_active for update;
  if v_a.id is null then raise exception 'Student has no adviser'; end if;
  update advisements set is_active = false, ended_at = now(), end_reason = p_reason where id = v_a.id;
  select full_name into v_adv from profiles where id = v_a.adviser_id;
  select full_name into v_stu from profiles where id = p_student;
  perform write_log('adviser_removed', 'advisement', v_a.id,
    format('%s is no longer the adviser of %s', v_adv, v_stu), p_student, jsonb_build_object('reason', p_reason));
end $$;

-- ---------- Staff appoints / changes the coordinator of their college ---
create or replace function assign_coordinator(p_dept uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_new profiles; v_old profiles; v_dept departments;
begin
  if not is_dept_staff(p_dept) then raise exception 'Only the department staff can appoint the coordinator'; end if;
  select * into v_dept from departments where id = p_dept;
  select * into v_new from profiles where id = p_user;
  if v_dept.id is null or v_new.id is null then raise exception 'College or user not found'; end if;
  if v_new.role not in ('adviser', 'coordinator') or not v_new.is_active then
    raise exception 'Choose an active adviser account';
  end if;
  if v_new.department_id is distinct from p_dept then raise exception '% is not from %', v_new.full_name, v_dept.name; end if;
  perform set_config('app.coord_handover', 'on', true);
  select * into v_old from profiles where department_id = p_dept and role = 'coordinator' and is_active and id <> p_user;
  if v_old.id is not null then
    update profiles set role = 'adviser' where id = v_old.id;  -- keeps advisees and titles
  end if;
  update profiles set role = 'coordinator' where id = p_user;
  perform set_config('app.coord_handover', 'off', true);
  perform write_log('coordinator_assigned', 'department', p_dept,
    case when v_old.id is null then format('%s appointed coordinator of %s', v_new.full_name, v_dept.code)
         else format('%s replaced %s as coordinator of %s; college records carried over', v_new.full_name, v_old.full_name, v_dept.code) end,
    null, jsonb_build_object('previous', v_old.id, 'new', p_user));
end $$;

-- ---------- Profile guard: who may change what ------------------------
create or replace function trg_profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_changed boolean;
begin
  v_changed := new.role is distinct from old.role or new.is_active is distinct from old.is_active;

  -- server (service key): account creation and seeding
  if auth.uid() is null then
    if v_changed then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (null, new.id, 'account_updated', 'profile', new.id,
              format('Account of %s set to %s (%s)', new.full_name, replace(new.role::text, '_', ' '),
                     case when new.is_active then 'active' else 'deactivated' end));
    end if;
    return new;
  end if;

  -- e-mail and college never change from the app
  new.email := old.email; new.department_id := old.department_id;

  -- Research Office manages Department Staff (and Research Office) accounts only
  if is_research_office() then
    if old.role not in ('staff', 'research_office') then
      raise exception 'Advisers, coordinators and student groups are managed by their department staff';
    end if;
    if old.id = auth.uid() then new.role := old.role; new.is_active := old.is_active; end if;
    if new.role not in ('staff', 'research_office') then new.role := old.role; end if;
    if v_changed and old.id <> auth.uid() then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), null, 'account_updated', 'profile', new.id,
              format('Account of %s set to %s (%s)', new.full_name, replace(new.role::text, '_', ' '),
                     case when new.is_active then 'active' else 'deactivated' end));
    end if;
    return new;
  end if;

  -- Department Staff manage the advisers, coordinator and groups of their college
  if old.id <> auth.uid() and is_dept_staff(old.department_id) and old.role in ('adviser', 'coordinator', 'student') then
    if coalesce(current_setting('app.coord_handover', true), 'off') <> 'on' then
      new.role := old.role;   -- coordinator changes only through assign_coordinator
    end if;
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

  -- role changes made inside assign_coordinator (run by staff)
  if coalesce(current_setting('app.coord_handover', true), 'off') = 'on' then return new; end if;

  -- everyone else (own profile): only name, ID number, program and group members
  new.role := old.role; new.is_active := old.is_active;
  new.advising_active := old.advising_active; new.max_advisees := old.max_advisees;
  return new;
end $$;

-- ---------- Row-Level Security --------------------------------------------
drop policy if exists prof_coord on profiles;
drop policy if exists prof_staff on profiles;
create policy prof_staff on profiles for update to authenticated
  using (is_dept_staff(department_id)) with check (is_dept_staff(department_id));

drop policy if exists log_read on activity_log;
create policy log_read on activity_log for select to authenticated
  using (is_research_office() or actor_id = auth.uid() or subject_id = auth.uid() or advises(subject_id)
         or (subject_id is not null and (is_coordinator_of(student_dept(subject_id)) or is_dept_staff(student_dept(subject_id))))
         or (actor_id is not null and (is_coordinator_of(student_dept(actor_id)) or is_dept_staff(student_dept(actor_id)))));

-- department staff keep their college's research titles
drop policy if exists repo_write on research_titles;
create policy repo_write on research_titles for all to authenticated
  using (is_dept_staff(department_id)) with check (is_dept_staff(department_id));

create or replace function import_titles(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; v_force uuid;
begin
  if my_role() = 'staff' then v_force := my_department();
  else raise exception 'Only department staff can import titles'; end if;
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

grant execute on all functions in schema public to authenticated, service_role;
revoke all on function _link_adviser(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function write_log(text, text, uuid, text, uuid, jsonb) from public, anon, authenticated;
