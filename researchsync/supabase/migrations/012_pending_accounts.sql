-- 012: fix "Database error creating new user" for accounts made by the department staff or the RDEC.
-- Supabase saves app_metadata (the role) only after the sign-up trigger has run, so the trigger
-- saw a staff-made account as a self-registration without an access code and refused it.
-- The server now records the account here first; only the server (service key) can write here.

create table if not exists pending_accounts (
  email             text primary key,
  role              user_role not null,
  department_id     uuid references departments(id) on delete cascade,
  program           text,
  class_coordinator uuid references profiles(id) on delete set null,
  created_at        timestamptz not null default now()
);
alter table pending_accounts enable row level security;   -- no policies: users cannot read or write it
grant all on pending_accounts to service_role;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first text; v_last text; v_full text; v_dept uuid; v_prog text; v_code text; v_coord uuid;
        v_role user_role; v_pend pending_accounts;
begin
  v_first := trim(coalesce(new.raw_user_meta_data->>'first_name', ''));
  v_last  := trim(coalesce(new.raw_user_meta_data->>'last_name', ''));
  if v_first = '' and v_last = '' then   -- older clients that still send full_name
    v_full := trim(coalesce(new.raw_user_meta_data->>'full_name', ''));
    v_first := case when v_full ~ '\s' then regexp_replace(v_full, '\s+\S+$', '') else v_full end;
    v_last  := case when v_full ~ '\s' then regexp_replace(v_full, '^.*\s', '') else '' end;
  end if;

  -- account made by the department staff or the RDEC (recorded by the server just before)
  select * into v_pend from pending_accounts where lower(email) = lower(coalesce(new.email, ''));
  if v_pend.email is not null then
    v_role := v_pend.role; v_dept := v_pend.department_id; v_prog := v_pend.program; v_coord := v_pend.class_coordinator;
    delete from pending_accounts where email = v_pend.email;
  elsif new.raw_app_meta_data->>'role' is not null then
    v_role := (new.raw_app_meta_data->>'role')::user_role;
    v_dept := nullif(new.raw_user_meta_data->>'department_id', '')::uuid;
    v_prog := nullif(new.raw_user_meta_data->>'program', '');
    v_coord := nullif(new.raw_user_meta_data->>'class_coordinator', '')::uuid;
  else
    -- self-registration: a valid access code decides the college, program and class
    v_role := 'student';
    v_code := upper(regexp_replace(coalesce(new.raw_user_meta_data->>'access_code', ''), '[^A-Za-z0-9]', '', 'g'));
    select p.department_id, p.code, a.coordinator_id into v_dept, v_prog, v_coord
    from access_codes a join programs p on p.id = a.program_id
    where a.code = v_code and a.active;
    if v_prog is null then
      raise exception 'Invalid or inactive access code. Ask your program coordinator or department staff for your class code.';
    end if;
  end if;

  insert into profiles(id, first_name, last_name, email, role, department_id, id_number, program, class_coordinator, group_members)
  values (
    new.id, v_first, v_last,
    coalesce(new.email, ''),
    v_role,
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
