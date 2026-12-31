-- 009: class access codes.
-- A student group no longer picks its college and program at sign-up (it could pick the wrong
-- one, by accident or on purpose). Instead it enters the access code of its program, which the
-- Department Staff or the program's coordinators give to the class. The code decides the college
-- and program. Codes can be regenerated (the old one stops working) and turned off.

create table if not exists access_codes (
  program_id uuid primary key references programs(id) on delete cascade,
  code       text not null unique,
  active     boolean not null default true,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table access_codes enable row level security;

-- may hand out the code of a program: RDEC, the college's staff, the program's coordinators
create or replace function manages_access_code(p_program uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_research_office()
      or exists (select 1 from programs where id = p_program and is_dept_staff(department_id))
      or exists (select 1 from program_coordinators pc join profiles p on p.id = pc.user_id
                 where pc.program_id = p_program and pc.user_id = auth.uid() and p.is_active)
$$;

drop policy if exists ac_read on access_codes;
create policy ac_read on access_codes for select to authenticated using (manages_access_code(program_id));
-- no insert/update/delete policies: codes change only through the functions below

-- 8 characters without look-alikes (0/O, 1/I/L)
create or replace function _new_access_code() returns text
language plpgsql volatile set search_path = public as $$
declare v text; abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  loop
    select string_agg(substr(abc, 1 + floor(random() * length(abc))::int, 1), '') into v
    from generate_series(1, 8);
    exit when not exists (select 1 from access_codes where code = v);
  end loop;
  return v;
end $$;

create or replace function regenerate_access_code(p_program uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_prog programs; v_code text;
begin
  select * into v_prog from programs where id = p_program;
  if v_prog.id is null then raise exception 'Program not found'; end if;
  if is_research_office() or not manages_access_code(p_program) then
    raise exception 'Only the department staff or the program coordinators can change the access code';
  end if;
  v_code := _new_access_code();
  insert into access_codes(program_id, code, active, updated_by, updated_at)
  values (p_program, v_code, true, auth.uid(), now())
  on conflict (program_id) do update set code = excluded.code, active = true,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform write_log('access_code_changed', 'program', p_program,
    format('New access code made for %s; the old code no longer works', v_prog.code), null,
    jsonb_build_object('program', v_prog.code));
  return v_code;
end $$;

create or replace function set_access_code_active(p_program uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_prog programs;
begin
  select * into v_prog from programs where id = p_program;
  if v_prog.id is null then raise exception 'Program not found'; end if;
  if is_research_office() or not manages_access_code(p_program) then
    raise exception 'Only the department staff or the program coordinators can change the access code';
  end if;
  update access_codes set active = p_on, updated_by = auth.uid(), updated_at = now() where program_id = p_program;
  if not found then raise exception 'This program has no access code yet'; end if;
  perform write_log('access_code_changed', 'program', p_program,
    format('Access code of %s turned %s', v_prog.code, case when p_on then 'on' else 'off' end), null,
    jsonb_build_object('program', v_prog.code, 'active', p_on));
end $$;

-- used by the sign-up page (not signed in) to show which program a code belongs to
create or replace function check_access_code(p_code text)
returns table(program_code text, program_name text, college_code text, college_name text)
language sql stable security definer set search_path = public as $$
  select p.code, p.name, d.code, d.name
  from access_codes a join programs p on p.id = a.program_id join departments d on d.id = p.department_id
  where a.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) and a.active
$$;

-- every existing program gets a code
insert into access_codes(program_id, code)
select id, _new_access_code() from programs p
where not exists (select 1 from access_codes a where a.program_id = p.id);

-- new programs get a code automatically
create or replace function trg_program_access_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into access_codes(program_id, code) values (new.id, _new_access_code()) on conflict do nothing;
  return new;
end $$;
drop trigger if exists programs_access_code on programs;
create trigger programs_access_code after insert on programs
  for each row execute function trg_program_access_code();

-- Sign-up: a self-registered group must give a valid code; the code sets college and program.
-- Accounts made by staff (role in app_metadata) keep the college and program the staff chose.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first text; v_last text; v_full text; v_dept uuid; v_prog text; v_code text;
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
    select p.department_id, p.code into v_dept, v_prog
    from access_codes a join programs p on p.id = a.program_id
    where a.code = v_code and a.active;
    if v_prog is null then
      raise exception 'Invalid or inactive access code. Ask your department staff or program coordinator for your class code.';
    end if;
  else
    v_dept := nullif(new.raw_user_meta_data->>'department_id', '')::uuid;
    v_prog := nullif(new.raw_user_meta_data->>'program', '');
  end if;

  insert into profiles(id, first_name, last_name, email, role, department_id, id_number, program, group_members)
  values (
    new.id, v_first, v_last,
    coalesce(new.email, ''),
    coalesce((new.raw_app_meta_data->>'role')::user_role, 'student'),
    v_dept,
    nullif(new.raw_user_meta_data->>'id_number', ''),
    v_prog,
    coalesce((select array_agg(trim(m)) from jsonb_array_elements_text(
               case when jsonb_typeof(new.raw_user_meta_data->'group_members') = 'array'
                    then new.raw_user_meta_data->'group_members' else '[]'::jsonb end) m
              where trim(m) <> ''), '{}')
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- A group can no longer move itself to another program; only its department staff can.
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
    if old.role = 'student' and new.program is distinct from old.program then
      insert into activity_log(actor_id, subject_id, action, entity_type, entity_id, summary)
      values (auth.uid(), new.id, 'program_changed', 'profile', new.id,
              format('%s moved from %s to %s', new.full_name, coalesce(old.program, 'none'), coalesce(new.program, 'none')));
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
  if old.role = 'student' then new.program := old.program; end if;   -- the access code decided it
  return new;
end $$;

grant select on access_codes to authenticated;
grant all on access_codes to service_role;
revoke execute on function _new_access_code() from public, anon, authenticated;
grant execute on function check_access_code(text) to anon, authenticated;
grant execute on function manages_access_code(uuid), regenerate_access_code(uuid), set_access_code_active(uuid, boolean) to authenticated;
