-- 011: activity log entries written by the profile guard showed an empty name, because the
-- generated column full_name is not yet computed inside a BEFORE trigger. Use first + last name.

create or replace function _pname(p profiles) returns text
language sql immutable set search_path = public as $$
  select coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), p.email)
$$;

create or replace function trg_profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_changed boolean;
begin
  v_changed := new.role is distinct from old.role or new.is_active is distinct from old.is_active;

  -- server (service key) and system triggers: account creation, seeding, coordinator removal
  if auth.uid() is null then
    if v_changed then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (null, new.id, 'account_updated', 'profile', new.id,
              format('Account of %s set to %s (%s)', _pname(new), replace(new.role::text, '_', ' '),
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
              format('Account of %s set to %s (%s)', _pname(new), replace(new.role::text, '_', ' '),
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
              format('%s: %s, %s, limit %s advisees', _pname(new),
                     case when new.is_active then 'account active' else 'account deactivated' end,
                     case when new.advising_active then 'accepting advisees' else 'not accepting advisees' end,
                     new.max_advisees));
    end if;
    if old.role = 'student' and new.program is distinct from old.program then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), new.id, 'program_changed', 'profile', new.id,
              format('%s moved from %s to %s', _pname(new), coalesce(old.program, 'none'), coalesce(new.program, 'none')));
    end if;
    if old.role = 'student' and new.class_coordinator is distinct from old.class_coordinator and new.program is not distinct from old.program then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), new.id, 'class_changed', 'profile', new.id,
              format('%s moved to %s', _pname(new),
                     coalesce('the class of ' || (select full_name from profiles where id = new.class_coordinator), 'all coordinators of ' || new.program)));
    end if;
    return new;
  end if;

  -- role changes made inside assign_coordinator (run by staff)
  if coalesce(current_setting('app.coord_handover', true), 'off') = 'on' then return new; end if;

  -- everyone else (own profile): only name, ID number and group members
  if old.completed_at is not null and coalesce(current_setting('app.group_status', true), 'off') <> 'on' then
    return old;   -- a completed group's record is frozen
  end if;
  new.role := old.role; new.is_active := old.is_active;
  new.advising_active := old.advising_active; new.max_advisees := old.max_advisees;
  if old.role = 'student' then
    new.program := old.program; new.class_coordinator := old.class_coordinator;   -- the access code decided these
  end if;
  return new;
end $$;
