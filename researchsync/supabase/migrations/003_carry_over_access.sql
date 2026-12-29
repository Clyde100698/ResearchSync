-- =====================================================================
-- Step 3 — Carry over also moves access. After a change of adviser, the
-- titles belong to the new adviser only; the previous adviser no longer
-- sees them (their past feedback stays in the title's history).
-- Also: clearer message for a group that has no adviser yet.
-- =====================================================================
create or replace function can_view_proposal(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from proposals p
    where p.id = p_id
      and (p.student_id = auth.uid()
           or p.adviser_id = auth.uid()
           or is_staff_of(student_dept(p.student_id))))
$$;

create or replace function submit_proposal(p_title text, p_rationale text, p_top_score numeric,
                                           p_verdict text, p_check jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_adv advisements; v_pid uuid; v_vid uuid;
begin
  if my_role() <> 'student' then raise exception 'Only students can submit titles'; end if;
  if length(trim(coalesce(p_title, ''))) < 10 then raise exception 'Title is too short'; end if;
  select * into v_adv from advisements where student_id = auth.uid() and is_active limit 1;
  if v_adv.id is null then raise exception 'Your group has no adviser yet. Apply to one on the My Adviser page.'; end if;

  insert into proposals(student_id, adviser_id, advisement_id, current_title)
  values (auth.uid(), v_adv.adviser_id, v_adv.id, trim(p_title)) returning id into v_pid;
  insert into proposal_versions(proposal_id, version_no, title, rationale, top_score, verdict, check_result)
  values (v_pid, 1, trim(p_title), coalesce(p_rationale, ''), coalesce(p_top_score, 0), coalesce(p_verdict, ''), coalesce(p_check, '[]'))
  returning id into v_vid;

  perform write_log('proposal_submitted', 'proposal', v_pid,
    format('Submitted title "%s" to adviser', trim(p_title)), auth.uid(),
    jsonb_build_object('version_id', v_vid, 'top_score', p_top_score, 'verdict', p_verdict));
  return v_pid;
end $$;
