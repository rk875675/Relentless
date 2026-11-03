-- Pack progress for the email sequences. email_seq_contexts also reports how
-- many lessons the person's current pack has, how many of them they've
-- finished, and the first one they haven't done (its title and length). The
-- sign-off becomes optional, because the 2 Nov 2026 copy has none.

create or replace function public.email_seq_contexts(p_user_ids uuid[])
 returns table(user_id uuid, ctx jsonb)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select u.id,
         jsonb_build_object(
           'email', lower(u.email),
           'email_confirmed', u.email_confirmed_at is not null,
           'signed_up_at', u.created_at,
           'display_name', p.display_name,
           'sport', p.sport,
           'competition_date', p.competition_date,
           'program_name', nullif(pack.title, ''),
           'coach_name', nullif(pack.coach_name, ''),
           'pack_photo_url', pack.photo_url,
           'pack_lessons_total', pack.lessons_total,
           'pack_lessons_done', pack.lessons_done,
           'next_lesson_title', pack.next_title,
           'next_lesson_seconds', pack.next_seconds,
           'product_id', e.product_id,
           'entitlement_status', e.status,
           'entitlement_source', e.source,
           'access_ends_at', e.expires_at,
           'auto_renew', e.auto_renew_status,
           'lessons_done', (select count(*) from public.user_lesson_completions c where c.user_id = u.id),
           'current_streak', (select max(s.current_streak) from public.user_streaks s where s.user_id = u.id),
           'paid_ever', coalesce(e.original_transaction_id is not null and exists (
             select 1 from public.apple_notification_log l
             where l.original_transaction_id = e.original_transaction_id
               and l.environment = 'Production'
               and (l.notification_type = 'DID_RENEW'
                    or (l.notification_type = 'SUBSCRIBED'
                        and l.offer_discount_type is distinct from 'FREE_TRIAL'))
           ), false),
           'started_with_free_trial', coalesce(e.original_transaction_id is not null and exists (
             select 1 from public.apple_notification_log l
             where l.original_transaction_id = e.original_transaction_id
               and l.environment = 'Production'
               and l.notification_type = 'SUBSCRIBED'
               and l.offer_discount_type = 'FREE_TRIAL'
           ), false),
           'program_count', (select count(*) from public.programs pr where pr.published and pr.production_ready),
           'coach_count', (select count(distinct pr.coach_id) from public.programs pr
                           where pr.published and pr.production_ready)
         )
  from auth.users u
  join public.profiles p on p.id = u.id
  left join lateral (
    select * from public.entitlements e1
    where e1.user_id = u.id
    order by e1.updated_at desc
    limit 1
  ) e on true
  left join lateral (
    select btrim(pr.title) as title, btrim(co.name) as coach_name, ph.photo_url,
           progress.lessons_total, progress.lessons_done,
           nxt.title as next_title, nxt.duration_seconds as next_seconds
    from public.programs pr
    left join public.coaches co on co.id = pr.coach_id
    left join public.email_sequence_coach_photos ph on ph.coach_id = pr.coach_id
    cross join lateral (
      select count(*) as lessons_total,
             count(*) filter (where exists (
               select 1 from public.user_lesson_completions c
               where c.user_id = u.id and c.lesson_id = l.id
             )) as lessons_done
      from public.lessons l
      where l.program_id = pr.id and l.published and l.production_ready
    ) progress
    left join lateral (
      select btrim(l.title) as title, l.duration_seconds
      from public.lessons l
      where l.program_id = pr.id and l.published and l.production_ready
        and not exists (
          select 1 from public.user_lesson_completions c
          where c.user_id = u.id and c.lesson_id = l.id
        )
      order by l.sequence nulls last, l.sort_order nulls last, l.created_at
      limit 1
    ) nxt on true
    where pr.id = p.active_program_id
      and pr.published
      and pr.production_ready
  ) pack on true
  where u.id = any (p_user_ids);
$function$;

-- Null means no sign-off.
alter table public.email_sequence_settings alter column signoff drop not null;
alter table public.email_sequence_settings drop constraint email_sequence_settings_signoff_check;
alter table public.email_sequence_settings add constraint email_sequence_settings_signoff_check
  check (signoff is null or char_length(signoff) between 1 and 80);
