-- Lesson counts for trial push copy.
-- PostgREST caps a plain select at 1000 rows, which would under-count a
-- long history and send "your first workout" to someone who has already
-- done several. This function aggregates per user instead.
-- Service role only: it reads every requested user's completions.

begin;

create or replace function public.push_reminder_trial_progress(p_user_ids uuid[])
returns table (
  user_id uuid,
  lesson_count integer,
  last_local_date date,
  nudged_before boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    ids.user_id,
    coalesce(c.lesson_count, 0)::integer as lesson_count,
    c.last_local_date,
    exists (
      select 1
      from public.push_notification_sends s
      where s.user_id = ids.user_id
        and s.sent_at is not null
    ) as nudged_before
  from unnest(p_user_ids) as ids(user_id)
  left join (
    select
      ulc.user_id,
      count(*)::integer as lesson_count,
      max(ulc.completion_local_date) as last_local_date
    from public.user_lesson_completions ulc
    join public.lessons l on l.id = ulc.lesson_id
    where ulc.user_id = any (p_user_ids)
      and l.lesson_type is distinct from 'onboarding-sample'
    group by ulc.user_id
  ) c on c.user_id = ids.user_id
  where ids.user_id is not null;
$$;

revoke all on function public.push_reminder_trial_progress(uuid[]) from public;
revoke all on function public.push_reminder_trial_progress(uuid[]) from anon;
revoke all on function public.push_reminder_trial_progress(uuid[]) from authenticated;
grant execute on function public.push_reminder_trial_progress(uuid[]) to service_role;

comment on function public.push_reminder_trial_progress(uuid[]) is
  'Service-role only. Counts completion rows for the trial evening push, excluding onboarding-sample lessons. nudged_before is true when a prior push has sent_at set.';

comment on column public.push_notification_sends.reminder_type is
  'evening_nudge | multi_day_miss | trial_progress. At most one of each per user per local day.';

commit;
