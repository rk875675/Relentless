-- One-tap answers only count when the answer is one of the email's options,
-- either now or in an earlier version of the step. Stops a hand-edited link
-- from saving made-up answers, while links in older emails keep working
-- after the options change.

create or replace function public.email_seq_record_feedback(
  p_send_id uuid,
  p_reason_key text,
  p_user_agent text default null
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_enrollment uuid;
  v_user uuid;
  v_step uuid;
  v_options jsonb;
  v_label text;
begin
  select s.enrollment_id, s.user_id, s.step_id, st.feedback_options
  into v_enrollment, v_user, v_step, v_options
  from public.email_sequence_sends s
  join public.email_sequence_steps st on st.id = s.step_id
  where s.id = p_send_id;

  if not found or p_reason_key !~ '^[a-z][a-z0-9_]{1,31}$' then
    return 'unknown';
  end if;

  select opt ->> 'label' into v_label
  from (
    select o as opt
    from jsonb_array_elements(case when jsonb_typeof(v_options) = 'array' then v_options else '[]'::jsonb end) o
    union all
    select o
    from public.email_sequence_step_history h,
         jsonb_array_elements(case when jsonb_typeof(h.snapshot -> 'feedback_options') = 'array'
                                   then h.snapshot -> 'feedback_options' else '[]'::jsonb end) o
    where h.step_id = v_step
  ) options
  where opt ->> 'key' = p_reason_key
  limit 1;

  if v_label is null then
    return 'unknown';
  end if;

  insert into public.email_sequence_feedback
    (enrollment_id, send_id, user_id, reason_key, reason_label, user_agent)
  values (v_enrollment, p_send_id, v_user, p_reason_key, v_label, left(p_user_agent, 300));

  return 'saved';
end;
$$;

revoke all on function public.email_seq_record_feedback(uuid, text, text) from public, anon, authenticated;
grant execute on function public.email_seq_record_feedback(uuid, text, text) to service_role;
