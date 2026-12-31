-- 013: one code per coordinator, strictly.
-- Every access code belongs to one coordinator. A coordinator oversees ONLY the groups that
-- signed up with their code (their class). The program's general code is removed.
-- A group in no class (older groups, groups of a removed coordinator, groups the staff created)
-- is handled by the department staff, who can place it in a coordinator's class.

-- no more general codes
drop trigger if exists programs_access_code on programs;
drop function if exists trg_program_access_code();
delete from access_codes where coordinator_id is null;
alter table access_codes alter column coordinator_id set not null;

-- groups in no class: if their program has exactly one coordinator, put them in that class
update profiles s set class_coordinator = x.user_id
from (select pc.program_id, min(pc.user_id::text)::uuid as user_id
      from program_coordinators pc group by pc.program_id having count(*) = 1) x
join programs p on p.id = x.program_id
where s.role = 'student' and s.class_coordinator is null
  and s.department_id = p.department_id and s.program = p.code;

-- a coordinator oversees only the groups of their own class
create or replace function coordinates_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles s
    join programs pr on pr.department_id = s.department_id and pr.code = s.program
    join program_coordinators pc on pc.program_id = pr.id and pc.user_id = auth.uid()
    join profiles me on me.id = auth.uid() and me.is_active and me.role = 'coordinator'
    where s.id = p_student and s.class_coordinator = auth.uid())
$$;

-- staff only (codes now always belong to a coordinator)
create or replace function _code_label(p_code uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.code || ' (class of ' || coalesce((select full_name from profiles where id = a.coordinator_id), 'coordinator') || ')'
  from access_codes a join programs p on p.id = a.program_id where a.id = p_code
$$;
revoke execute on function _code_label(uuid) from public, anon, authenticated;
