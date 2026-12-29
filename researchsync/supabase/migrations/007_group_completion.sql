-- =====================================================================
-- Step 7 — Completing a group's research. Run after 006.
-- No school-year cycle: a group stays active as long as its study takes
-- (e.g. 3rd to 4th year). When the study is finished, the adviser (or the
-- department staff / program coordinator) marks the group COMPLETED:
--   * the approved title + final abstract go into the Research Repository,
--     so future groups are checked against it;
--   * the adviser link ends, freeing the adviser's slot;
--   * open titles and requests are closed;
--   * the group account becomes read-only (history stays visible).
-- The staff or coordinator can reopen a group marked by mistake.
-- =====================================================================

alter table profiles add column if not exists completed_at timestamptz;
alter table profiles add column if not exists completed_by uuid references profiles(id) on delete set null;
alter table research_titles add column if not exists source_proposal_id uuid references proposals(id) on delete set null;
create unique index if not exists research_titles_source_proposal on research_titles(source_proposal_id) where source_proposal_id is not null;

-- ---------- Mark a group's research as completed ------------------------
create or replace function complete_group(p_student uuid, p_proposal uuid, p_abstract text,
                                          p_keywords text[] default '{}', p_embedding text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_stu profiles; v_p proposals; v_title uuid; v_closed int;
begin
  if not (advises(p_student) or manages_student(p_student)) then
    raise exception 'Only the group''s adviser, the department staff or the program coordinator can do this';
  end if;
  select * into v_stu from profiles where id = p_student for update;
  if v_stu.id is null or v_stu.role <> 'student' then raise exception 'Group not found'; end if;
  if v_stu.completed_at is not null then raise exception 'This group is already completed'; end if;
  select * into v_p from proposals where id = p_proposal;
  if v_p.id is null or v_p.student_id <> p_student or v_p.status <> 'approved' then
    raise exception 'Choose the group''s approved title';
  end if;
  if length(trim(coalesce(p_abstract, ''))) < 50 then
    raise exception 'Please enter the final abstract (at least 50 characters)';
  end if;

  -- 1. the finished study goes into the repository (feeds the AI title checker)
  select id into v_title from research_titles where lower(title) = lower(v_p.current_title) limit 1;
  if v_title is null then
    insert into research_titles(title, abstract, authors, year, department_id, program, keywords, embedding, created_by, source_proposal_id)
    values (v_p.current_title, trim(p_abstract),
            array_to_string(array[v_stu.full_name] || coalesce(v_stu.group_members, '{}'), '; '),
            extract(year from now())::int, v_stu.department_id, v_stu.program,
            coalesce(p_keywords, '{}'),
            case when p_embedding is not null then p_embedding::vector end,
            auth.uid(), v_p.id)
    returning id into v_title;
  end if;

  -- 2. end the adviser link (frees the slot; the conversation becomes read-only)
  update advisements set is_active = false, ended_at = now(), end_reason = 'Research completed'
  where student_id = p_student and is_active;

  -- 3. close what is still open
  update proposals set status = 'withdrawn', updated_at = now()
  where student_id = p_student and status in ('pending', 'needs_revision');
  get diagnostics v_closed = row_count;
  update adviser_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(),
    decision_note = 'Closed: research completed'
  where student_id = p_student and status = 'pending';

  -- 4. the group becomes read-only
  perform set_config('app.group_status', 'on', true);
  update profiles set completed_at = now(), completed_by = auth.uid() where id = p_student;
  perform set_config('app.group_status', 'off', true);

  perform write_log('group_completed', 'profile', p_student,
    format('Research of %s completed: "%s" added to the repository%s', v_stu.full_name, v_p.current_title,
           case when v_closed > 0 then format('; %s open title(s) closed', v_closed) else '' end),
    p_student, jsonb_build_object('proposal', v_p.id, 'research_title', v_title));
  return v_title;
end $$;

-- ---------- Undo a completion made by mistake ---------------------------
create or replace function reopen_group(p_student uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_stu profiles;
begin
  if not manages_student(p_student) then raise exception 'Only the department staff or the program coordinator can reopen a group'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Please write the reason'; end if;
  select * into v_stu from profiles where id = p_student;
  if v_stu.completed_at is null then raise exception 'This group is not completed'; end if;
  perform set_config('app.group_status', 'on', true);
  update profiles set completed_at = null, completed_by = null where id = p_student;
  perform set_config('app.group_status', 'off', true);
  perform write_log('group_reopened', 'profile', p_student,
    format('%s was reopened. The group can apply to an adviser again.', v_stu.full_name), p_student,
    jsonb_build_object('reason', trim(p_reason)));
end $$;

-- ---------- A completed group is read-only ------------------------------
create or replace function _link_adviser(p_student uuid, p_adviser uuid, p_reason text, p_via text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_stu profiles; v_adv profiles; v_old advisements; v_old_name text;
  v_load int; v_new uuid; v_moved int := 0;
begin
  select * into v_stu from profiles where id = p_student;
  if v_stu.id is null or v_stu.role <> 'student' then raise exception 'Student not found'; end if;
  if v_stu.completed_at is not null then raise exception 'This group has completed its research. Reopen it first.'; end if;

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

create or replace function apply_to_adviser(p_adviser uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_me profiles; v_adv profiles; v_load int; v_id uuid;
begin
  select * into v_me from profiles where id = auth.uid();
  if v_me.role is distinct from 'student' then raise exception 'Only students can apply to an adviser'; end if;
  if v_me.completed_at is not null then raise exception 'Your group has completed its research. This account is now read-only.'; end if;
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

create or replace function revise_proposal(p_proposal uuid, p_title text, p_rationale text,
                                           p_top_score numeric, p_verdict text, p_check jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_p proposals; v_vid uuid; v_no int;
begin
  select * into v_p from proposals where id = p_proposal for update;
  if v_p.id is null or v_p.student_id <> auth.uid() then raise exception 'Proposal not found'; end if;
  if exists (select 1 from profiles where id = auth.uid() and completed_at is not null) then
    raise exception 'Your group has completed its research. This account is now read-only.';
  end if;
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

  -- completion is set only through complete_group / reopen_group
  if coalesce(current_setting('app.group_status', true), 'off') <> 'on' then
    new.completed_at := old.completed_at; new.completed_by := old.completed_by;
  end if;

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
  if old.completed_at is not null and coalesce(current_setting('app.group_status', true), 'off') <> 'on' then
    return old;   -- a completed group's record is frozen
  end if;
  new.role := old.role; new.is_active := old.is_active;
  new.advising_active := old.advising_active; new.max_advisees := old.max_advisees;
  return new;
end $$;

grant execute on all functions in schema public to authenticated, service_role;
revoke all on function _link_adviser(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function write_log(text, text, uuid, text, uuid, jsonb) from public, anon, authenticated;
