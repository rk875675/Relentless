-- Releasing a held-back group once its comparison is over. Held-back rows stay
-- as they are, so email_sequence_report still shows the comparison. Anyone in
-- the group who still qualifies (no subscription since, not unsubscribed, not
-- in another sequence) is enrolled again to be emailed, starting at once. The
-- new rows are marked released_from_holdout, and the report shows them as their
-- own group ('released_late') so they don't blur the emailed vs held-back read.
-- First used for promo_ended on 17 Nov 2026, through a one-time pg_cron job.

create or replace function public.email_seq_release_holdout(
  p_sequence_key text,
  p_now timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_seq public.email_sequences%rowtype;
  v_count integer;
begin
  select * into v_seq from public.email_sequences where key = p_sequence_key;
  if not found then
    raise exception 'No sequence %', p_sequence_key;
  end if;
  if not v_seq.enabled then
    raise exception 'Sequence % is switched off', p_sequence_key;
  end if;

  -- Held-back rows still running end here, so the comparison stops at this moment.
  update public.email_sequence_enrollments en
  set status = 'ended', outcome = 'window_closed', ended_at = p_now
  where en.sequence_key = p_sequence_key and en.holdout and en.status = 'active' and not en.is_test;

  insert into public.email_sequence_enrollments
    (sequence_key, user_id, trigger_key, triggered_at, access_ends_at, holdout, context)
  select en.sequence_key, en.user_id, en.trigger_key || ':released', p_now, en.access_ends_at, false,
         en.context || jsonb_build_object('released_from_holdout', true)
  from public.email_sequence_enrollments en
  where en.sequence_key = p_sequence_key and en.holdout and not en.is_test
    and en.outcome = 'window_closed'
    and en.user_id in (
      select c.user_id from public.email_seq_candidates(v_seq.entry_rule, '-infinity'::timestamptz, p_now) c
    )
    and not exists (
      select 1 from public.email_sequence_enrollments a
      where a.user_id = en.user_id and a.status = 'active' and not a.is_test
    )
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.email_seq_release_holdout(text, timestamptz) from public, anon, authenticated;
grant execute on function public.email_seq_release_holdout(text, timestamptz) to service_role;

-- Per sequence, emailed vs held back, with released groups apart. win_rate is
-- wins out of finished enrollments (won or ended), so people still in progress
-- don't dilute it.
create or replace function public.email_sequence_report(p_since timestamptz default null)
returns table (
  sequence_key text,
  grp text,
  enrolled bigint,
  in_progress bigint,
  won bigint,
  win_rate_pct numeric,
  lost bigint,
  unsubscribed bigint,
  emails_sent bigint,
  delivered bigint,
  bounced bigint,
  spam_reports bigint
)
language sql
stable
security definer
set search_path to ''
as $$
  with en as (
    select e.*
    from public.email_sequence_enrollments e
    where not e.is_test
      and coalesce(e.outcome, '') not in ('sequence_disabled', 'test_cleanup')
      and (p_since is null or e.created_at >= p_since)
  ),
  sd as (
    select s.enrollment_id,
           count(*) filter (where s.status = 'sent') as sent,
           count(*) filter (where s.delivery_status = 'delivered') as delivered,
           count(*) filter (where s.delivery_status = 'bounced') as bounced,
           count(*) filter (where s.delivery_status = 'complained') as complained
    from public.email_sequence_sends s
    where s.enrollment_id in (select id from en)
    group by s.enrollment_id
  )
  select en.sequence_key,
         case when en.holdout then 'held_back'
              when en.context ? 'released_from_holdout' then 'released_late'
              else 'emailed' end,
         count(*),
         count(*) filter (where en.status = 'active'),
         count(*) filter (where en.status = 'won'),
         round(100.0 * count(*) filter (where en.status = 'won')
               / nullif(count(*) filter (where en.status <> 'active'), 0), 1),
         count(*) filter (where en.status = 'ended' and en.outcome <> 'unsubscribed'),
         count(*) filter (where en.outcome = 'unsubscribed'),
         coalesce(sum(sd.sent), 0)::bigint,
         coalesce(sum(sd.delivered), 0)::bigint,
         coalesce(sum(sd.bounced), 0)::bigint,
         coalesce(sum(sd.complained), 0)::bigint
  from en
  left join sd on sd.enrollment_id = en.id
  group by 1, 2
  order by 1, 2;
$$;
