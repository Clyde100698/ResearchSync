-- 010: access codes per coordinator (a program can have two or more coordinators, each with a class).
-- Each coordinator of a program gets their own code. A group that signs up with it joins that
-- coordinator's class: only that coordinator oversees it (sees it, decides its requests).
-- Each program also keeps one general code from the department staff: groups that use it, and
-- groups whose coordinator was removed, are overseen by all coordinators of the program
-- (or by the staff when the program has none). Staff can move a group to another coordinator.

-- ---------- the group's class ----------
alter table profiles add column if not exists class_coordinator uuid references profiles(id) on delete set null;
create index if not exists profiles_class_coordinator_idx on profiles(class_coordinator);

-- ---------- codes: one general code per program + one per coordinator ----------
alter table access_codes drop constraint if exists access_codes_pkey;
alter table access_codes add column if not exists id uuid not null default gen_random_uuid();
alter table access_codes add primary key (id);
alter table access_codes add column if not exists coordinator_id uuid;
alter table access_codes drop constraint if exists access_codes_coordinator_fk;
alter table access_codes add constraint access_codes_coordinator_fk
  foreign key (program_id, coordinator_id) references program_coordinators(program_id, user_id) on delete cascade;
create unique index if not exists access_codes_one_per_owner
  on access_codes(program_id, coalesce(coordinator_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- every current coordinator gets a code
insert into access_codes(program_id, coordinator_id, code)
select pc.program_id, pc.user_id, _new_access_code() from program_coordinators pc
where not exists (select 1 from access_codes a where a.program_id = pc.program_id and a.coordinator_id = pc.user_id);

-- new coordinator → new code; removed coordinator → code deleted (FK) and their groups become general
create or replace function trg_coordinator_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into access_codes(program_id, coordinator_id, code) values (new.program_id, new.user_id, _new_access_code())
    on conflict do nothing;
    return new;
  end if;
  update profiles s set class_coordinator = null
  from programs p
  where p.id = old.program_id and s.role = 'student' and s.class_coordinator = old.user_id
    and s.department_id = p.department_id and s.program = p.code;
  return old;
end $$;
drop trigger if exists program_coordinators_code on program_coordinators;
create trigger program_coordinators_code after insert or delete on program_coordinators
  for each row execute function trg_coordinator_code();

-- ---------- who oversees a group ----------
-- caller is an active coordinator of the group's program AND the group is in their class,
-- or the group is not in any current coordinator's class
create or replace function coordinates_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles s
    join programs pr on pr.department_id = s.department_id and pr.code = s.program
    join program_coordinators pc on pc.program_id = pr.id and pc.user_id = auth.uid()
    join profiles me on me.id = auth.uid() and me.is_active and me.role = 'coordinator'
    where s.id = p_student
      and (s.class_coordinator = auth.uid()
           or s.class_coordinator is null
           or not exists (select 1 from program_coordinators x where x.program_id = pr.id and x.user_id = s.class_coordinator)))
$$;

-- groups the signed-in coordinator oversees (used by the pages)
create or replace function my_coordinated_students() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from profiles s
  where s.role = 'student' and s.department_id = (select department_id from profiles where id = auth.uid())
    and coordinates_student(s.id)
$$;

-- a group's class must be a coordinator of its program; moving to another program drops it
create or replace function trg_student_class() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.role = 'student' and new.class_coordinator is not null and (
       tg_op = 'INSERT' or new.class_coordinator is distinct from old.class_coordinator
       or new.program is distinct from old.program or new.department_id is distinct from old.department_id) then
    if not exists (select 1 from program_coordinators pc join programs p on p.id = pc.program_id
                   where p.department_id = new.department_id and p.code = new.program and pc.user_id = new.class_coordinator) then
      if tg_op = 'UPDATE' and new.class_coordinator is not distinct from old.class_coordinator then
        new.class_coordinator := null;
      else
        raise exception 'Choose a coordinator of the group''s program';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_student_class on profiles;
create trigger profiles_student_class before insert or update on profiles
  for each row execute function trg_student_class();

-- ---------- code permissions ----------
create or replace function can_manage_code(p_code uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from access_codes a join programs p on p.id = a.program_id
    where a.id = p_code
      and (is_dept_staff(p.department_id)
           or (a.coordinator_id = auth.uid()
               and exists (select 1 from profiles me where me.id = auth.uid() and me.is_active))))
$$;

drop policy if exists ac_read on access_codes;
create policy ac_read on access_codes for select to authenticated using (
  coordinator_id = auth.uid()
  or exists (select 1 from programs p where p.id = program_id and is_dept_staff(p.department_id)));

drop function if exists regenerate_access_code(uuid);
drop function if exists set_access_code_active(uuid, boolean);
drop function if exists manages_access_code(uuid);

create or replace function _code_label(p_code uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.code || case when a.coordinator_id is null then ' (general code)'
                        else ' (class of ' || coalesce((select full_name from profiles where id = a.coordinator_id), 'coordinator') || ')' end
  from access_codes a join programs p on p.id = a.program_id where a.id = p_code
$$;

create or replace function regenerate_access_code(p_code uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text; v_prog uuid;
begin
  if not can_manage_code(p_code) then
    raise exception 'Only the department staff or the coordinator who owns the code can change it';
  end if;
  v_code := _new_access_code();
  update access_codes set code = v_code, active = true, updated_by = auth.uid(), updated_at = now()
  where id = p_code returning program_id into v_prog;
  perform write_log('access_code_changed', 'program', v_prog,
    format('New access code made for %s; the old code no longer works', _code_label(p_code)), null, '{}');
  return v_code;
end $$;

create or replace function set_access_code_active(p_code uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_prog uuid;
begin
  if not can_manage_code(p_code) then
    raise exception 'Only the department staff or the coordinator who owns the code can change it';
  end if;
  update access_codes set active = p_on, updated_by = auth.uid(), updated_at = now()
  where id = p_code returning program_id into v_prog;
  perform write_log('access_code_changed', 'program', v_prog,
    format('Access code of %s turned %s', _code_label(p_code), case when p_on then 'on' else 'off' end), null, '{}');
end $$;

drop function if exists check_access_code(text);
create or replace function check_access_code(p_code text)
returns table(program_code text, program_name text, college_code text, college_name text, coordinator_name text)
language sql stable security definer set search_path = public as $$
  select p.code, p.name, d.code, d.name, c.full_name
  from access_codes a
  join programs p on p.id = a.program_id
  join departments d on d.id = p.department_id
  left join profiles c on c.id = a.coordinator_id
  where a.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) and a.active
$$;

-- ---------- sign-up: the code also sets the coordinator's class ----------
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first text; v_last text; v_full text; v_dept uuid; v_prog text; v_code text; v_coord uuid;
begin
  v_first := trim(coalesce(new.raw_user_meta_data->>'first_name', ''));
  v_last  := trim(coalesce(new.raw_user_meta_data->>'last_name', ''));
  if v_first = '' and v_last = '' then   -- older clients that still send full_name
    v_full := trim(coalesce(new.raw_user_meta_data->>'full_name', ''));
    v_first := case when v_full ~ '\s' then regexp_replace(v_full, '\s+\S+$', '') else v_full end;
    v_last  := case when v_full ~ '\s' then regexp_replace(v_full, '^.*\s', '') else '' end;
  end if;

  if new.raw_app_meta_data->>'role' is null then
    v_code := upper(regexp_replace(coalesce(new.raw_user_meta_data->>'access_code', ''), '[^A-Za-z0-9]', '', 'g'));
    select p.department_id, p.code, a.coordinator_id into v_dept, v_prog, v_coord
    from access_codes a join programs p on p.id = a.program_id
    where a.code = v_code and a.active;
    if v_prog is null then
      raise exception 'Invalid or inactive access code. Ask your program coordinator or department staff for your class code.';
    end if;
  else
    v_dept := nullif(new.raw_user_meta_data->>'department_id', '')::uuid;
    v_prog := nullif(new.raw_user_meta_data->>'program', '');
    v_coord := nullif(new.raw_user_meta_data->>'class_coordinator', '')::uuid;
  end if;

  insert into profiles(id, first_name, last_name, email, role, department_id, id_number, program, class_coordinator, group_members)
  values (
    new.id, v_first, v_last,
    coalesce(new.email, ''),
    coalesce((new.raw_app_meta_data->>'role')::user_role, 'student'),
    v_dept,
    nullif(new.raw_user_meta_data->>'id_number', ''),
    v_prog,
    v_coord,
    coalesce((select array_agg(trim(m)) from jsonb_array_elements_text(
               case when jsonb_typeof(new.raw_user_meta_data->'group_members') = 'array'
                    then new.raw_user_meta_data->'group_members' else '[]'::jsonb end) m
              where trim(m) <> ''), '{}')
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- ---------- profile guard: groups cannot change their own class; staff moves are logged ----------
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
    if old.role = 'student' and new.program is distinct from old.program then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), new.id, 'program_changed', 'profile', new.id,
              format('%s moved from %s to %s', new.full_name, coalesce(old.program, 'none'), coalesce(new.program, 'none')));
    end if;
    if old.role = 'student' and new.class_coordinator is distinct from old.class_coordinator and new.program is not distinct from old.program then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), new.id, 'class_changed', 'profile', new.id,
              format('%s moved to %s', new.full_name,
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

revoke execute on function _new_access_code() from public, anon, authenticated;
revoke execute on function _code_label(uuid) from public, anon, authenticated;
grant execute on function check_access_code(text) to anon, authenticated;
grant execute on function can_manage_code(uuid), regenerate_access_code(uuid), set_access_code_active(uuid, boolean),
  my_coordinated_students(), coordinates_student(uuid) to authenticated;
