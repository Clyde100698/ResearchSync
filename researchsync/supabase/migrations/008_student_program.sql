-- 008: every student group must belong to a program of its own college.
-- Without a valid program, no program coordinator would oversee the group.
-- (Advisers already see and apply only within their college: adviser_directory,
--  apply_to_adviser, request_adviser_change and _link_adviser all check the college.)
--
-- Accounts made by department staff now carry their real role in app_metadata
-- (handle_new_user reads it), so adviser accounts are never briefly "students".

-- Show student groups that would break the rule (fix these first, if any):
--   select p.email, p.program, d.code from profiles p left join departments d on d.id = p.department_id
--   where p.role = 'student' and not exists
--     (select 1 from programs pr where pr.department_id = p.department_id and pr.code = p.program);

create or replace function trg_student_program() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.role = 'student' and (
       tg_op = 'INSERT'
       or new.role is distinct from old.role
       or new.program is distinct from old.program
       or new.department_id is distinct from old.department_id) then
    if new.department_id is null or not exists (
         select 1 from programs where department_id = new.department_id and code = new.program) then
      raise exception 'A student group must belong to a program of its college (got "%")', coalesce(new.program, 'none');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_student_program on profiles;
create trigger profiles_student_program
  before insert or update on profiles
  for each row execute function trg_student_program();

-- A program that still has student groups cannot be deleted or renamed away from them.
create or replace function trg_program_in_use() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'DELETE' or new.code is distinct from old.code or new.department_id is distinct from old.department_id)
     and exists (select 1 from profiles where role = 'student' and department_id = old.department_id and program = old.code) then
    raise exception 'Program % still has student groups. Move them to another program first.', old.code;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists programs_in_use on programs;
create trigger programs_in_use
  before update or delete on programs
  for each row execute function trg_program_in_use();
