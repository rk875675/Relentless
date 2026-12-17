-- Personalized workout reminders.
-- The server owns the send time (a time the person picked, otherwise the hour
-- about a day after their last session, otherwise 8am) and an 8pm last chance
-- when the day's session is still open. Copy is chosen in the edge function.
-- Service role only.

begin;

alter table public.profiles
  add column if not exists reminder_hour smallint,
  add column if not exists reminder_minute smallint;

alter table public.profiles drop constraint if exists profiles_reminder_hour_range;
alter table public.profiles
  add constraint profiles_reminder_hour_range
  check (reminder_hour is null or reminder_hour between 0 and 23);

alter table public.profiles drop constraint if exists profiles_reminder_minute_range;
alter table public.profiles
  add constraint profiles_reminder_minute_range
  check (reminder_minute is null or reminder_minute between 0 and 59);

alter table public.profiles drop constraint if exists profiles_reminder_time_pair;
alter table public.profiles
  add constraint profiles_reminder_time_pair
  check ((reminder_hour is null) = (reminder_minute is null));

comment on column public.profiles.reminder_hour is
  'Local hour (0-23) the person picked for the daily session reminder. Null uses the default schedule.';
comment on column public.profiles.reminder_minute is
  'Local minute paired with reminder_hour. The hourly job sends during that hour.';

-- Removing a reminder clears the time from the device. The off switch in
-- Profile keeps the time so turning reminders back on uses it again.
revoke update on public.profiles from authenticated;
grant update (
  onboarding_completed,
  competition_date,
  sport,
  is_track_athlete,
  display_name,
  push_reminders_enabled,
  reminder_hour,
  reminder_minute
) on public.profiles to authenticated;

comment on column public.push_notification_sends.reminder_type is
  'main | last_chance. Older rows may say evening_nudge, multi_day_miss, or trial_progress. At most one of each per user per local day.';

-- One row per requested user. Dates are text so the edge function does not
-- have to accept timestamptz shapes from PostgREST.
create or replace function public.push_reminder_context(p_user_ids uuid[])
returns table (
  user_id uuid,
  program_title text,
  program_day integer,
  lesson_id uuid,
  current_streak integer,
  last_activity_date text,
  freeze_used_on text,
  last_completed_at text,
  lesson_count integer,
  wod_completed_on text,
  reminder_hour integer,
  reminder_minute integer,
  last_main_key text,
  last_last_chance_key text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    ids.user_id,
    nullif(btrim(pr.title), ''),
    p.current_program_day,
    case
      when prog.program_id = 'b0000000-0000-0000-0000-000000000001'::uuid then (
        select s.lesson_id
        from public.program_schedule s
        where s.program_version = 'v1'
          and s.day_number = p.current_program_day
        limit 1
      )
      else (
        select l.id
        from public.lessons l
        where l.program_id = prog.program_id
          and l.sequence = p.current_program_day
          and l.published = true
        order by l.sort_order nulls last, l.created_at
        limit 1
      )
    end as lesson_id,
    coalesce(st.current_streak, 0),
    to_char(st.last_activity_date, 'YYYY-MM-DD'),
    to_char(p.streak_freeze_used_local_date, 'YYYY-MM-DD'),
    to_char(done.last_completed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    coalesce(done.lesson_count, 0),
    to_char(p.last_wod_completion_local_date, 'YYYY-MM-DD'),
    p.reminder_hour::integer,
    p.reminder_minute::integer,
    (
      select s.metadata->>'template_key'
      from public.push_notification_sends s
      where s.user_id = ids.user_id
        and s.sent_at is not null
        and s.reminder_type = 'main'
      order by s.created_at desc
      limit 1
    ),
    (
      select s.metadata->>'template_key'
      from public.push_notification_sends s
      where s.user_id = ids.user_id
        and s.sent_at is not null
        and s.reminder_type = 'last_chance'
      order by s.created_at desc
      limit 1
    )
  from unnest(p_user_ids) as ids(user_id)
  join public.profiles p on p.id = ids.user_id
  cross join lateral (
    select coalesce(p.active_program_id, 'b0000000-0000-0000-0000-000000000001'::uuid) as program_id
  ) prog
  left join public.programs pr on pr.id = prog.program_id
  left join public.user_streaks st on st.user_id = ids.user_id
  left join lateral (
    select
      count(*)::integer as lesson_count,
      max(ulc.completed_at) as last_completed_at
    from public.user_lesson_completions ulc
    join public.lessons l on l.id = ulc.lesson_id
    where ulc.user_id = ids.user_id
      and l.lesson_type is distinct from 'onboarding-sample'
  ) done on true
  where ids.user_id is not null;
$$;

revoke all on function public.push_reminder_context(uuid[]) from public;
revoke all on function public.push_reminder_context(uuid[]) from anon;
revoke all on function public.push_reminder_context(uuid[]) from authenticated;
grant execute on function public.push_reminder_context(uuid[]) to service_role;

comment on function public.push_reminder_context(uuid[]) is
  'Service-role only. Facts for the daily session reminder: pack day, lesson to open, streak, freeze, last real session, and the last copy sent.';

commit;
