-- A fifth sequence: people whose free month from an in-app code ended without
-- them ever starting a subscription. The first group is the people who used
-- TrentonYT, TrentonIG or TrentonTT in August 2026. Their free months ended in
-- September, before this sequence existed, so email_seq_backfill enrolls them
-- once. Anyone whose free month ends after the switch-on enters on their own.
-- Also adds promo_code and promo_redeemed_at to email_seq_contexts.

alter table public.email_sequences drop constraint email_sequences_entry_rule_check;
alter table public.email_sequences add constraint email_sequences_entry_rule_check
  check (entry_rule in ('signed_up_no_subscription', 'trial_canceled', 'paid_canceled', 'access_ended', 'promo_ended'));

create or replace function public.email_seq_candidates(
  p_rule text,
  p_since timestamptz,
  p_now timestamptz default now()
)
returns table (
  user_id uuid,
  trigger_key text,
  triggered_at timestamptz,
  access_ends_at timestamptz,
  context jsonb
)
language plpgsql
stable
security definer
set search_path to ''
as $$
#variable_conflict use_column
begin
  if p_rule = 'signed_up_no_subscription' then
    -- Made an account and has never had a trial, a purchase or a promo grant.
    -- Waits 30 minutes so a purchase that is still linking isn't mistaken for none.
    return query
    select u.id,
           'signup:' || u.id::text,
           u.created_at,
           null::timestamptz,
           jsonb_build_object('provider', u.raw_app_meta_data ->> 'provider')
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.created_at >= p_since
      and u.created_at <= p_now - interval '30 minutes'
      and coalesce(p.is_dev, false) = false
      and u.email is not null and u.email <> '' and u.email_confirmed_at is not null
      and not exists (
        select 1 from public.retention_email_suppressions x where x.email = lower(u.email)
      )
      and not exists (
        select 1 from public.entitlements e
        where e.user_id = u.id
          and (e.status <> 'none' or e.original_transaction_id is not null)
      );

  elsif p_rule in ('trial_canceled', 'paid_canceled') then
    -- Apple's "auto-renew turned off" notice, while access is still running.
    -- During a free period (intro trial or a free offer code month) it's a
    -- trial cancel; otherwise a paid cancel.
    return query
    select distinct on (l.notification_uuid)
           e.user_id,
           'cancel:' || l.notification_uuid,
           l.signed_date,
           e.expires_at,
           jsonb_build_object(
             'product_id', coalesce(l.product_id, e.product_id),
             'offer_type', l.offer_type,
             'offer_discount_type', l.offer_discount_type,
             'original_transaction_id', l.original_transaction_id
           )
    from public.apple_notification_log l
    join public.entitlements e on e.original_transaction_id = l.original_transaction_id
    join public.profiles p on p.id = e.user_id
    join auth.users u on u.id = e.user_id
    where l.environment = 'Production'
      and l.notification_type = 'DID_CHANGE_RENEWAL_STATUS'
      and l.subtype = 'AUTO_RENEW_DISABLED'
      and l.signed_date >= p_since
      and l.signed_date <= p_now
      and ((p_rule = 'trial_canceled') = (l.offer_discount_type is not distinct from 'FREE_TRIAL'))
      and e.source = 'apple'
      and e.auto_renew_status = 0
      and e.expires_at > p_now
      and coalesce(p.is_dev, false) = false
      and u.email is not null and u.email <> '' and u.email_confirmed_at is not null
      and not exists (
        select 1 from public.retention_email_suppressions x where x.email = lower(u.email)
      )
    order by l.notification_uuid, e.updated_at desc;

  elsif p_rule = 'access_ended' then
    -- An Apple subscription or trial that has run out and not come back.
    -- Promo-only access isn't included: the offer code can't apply to it.
    return query
    select e.user_id,
           'expired:' || coalesce(e.original_transaction_id, e.user_id::text) || ':'
             || floor(extract(epoch from e.expires_at))::bigint::text,
           e.expires_at,
           e.expires_at,
           jsonb_build_object(
             'product_id', e.product_id,
             'original_transaction_id', e.original_transaction_id
           )
    from public.entitlements e
    join public.profiles p on p.id = e.user_id
    join auth.users u on u.id = e.user_id
    where e.source = 'apple'
      and e.status = 'expired'
      and e.expires_at >= p_since
      and e.expires_at <= p_now
      and coalesce(p.is_dev, false) = false
      and u.email is not null and u.email <> '' and u.email_confirmed_at is not null
      and not exists (
        select 1 from public.retention_email_suppressions x where x.email = lower(u.email)
      );

  elsif p_rule = 'promo_ended' then
    -- A free month from an in-app code (promo_codes.type = 'months_free') ran
    -- out, and the person has never started an Apple subscription, so the
    -- regular free trial is still open to them. Lifetime comps aren't included.
    return query
    select distinct on (r.user_id)
           r.user_id,
           'promo:' || r.id::text,
           r.entitlement_expires_at,
           null::timestamptz,
           jsonb_build_object('promo_code', pc.code, 'redeemed_at', r.redeemed_at)
    from public.promo_code_redemptions r
    join public.promo_codes pc on pc.id = r.promo_code_id
    join public.profiles p on p.id = r.user_id
    join auth.users u on u.id = r.user_id
    where pc.type = 'months_free'
      and r.entitlement_expires_at >= p_since
      and r.entitlement_expires_at <= p_now
      and coalesce(p.is_dev, false) = false
      and u.email is not null and u.email <> '' and u.email_confirmed_at is not null
      and not exists (
        select 1 from public.retention_email_suppressions x where x.email = lower(u.email)
      )
      and not exists (
        select 1 from public.entitlements e
        where e.user_id = r.user_id
          and (e.source = 'apple' or e.original_transaction_id is not null
               or e.expires_at > p_now
               or (e.expires_at is null and e.status not in ('none', 'expired')))
      )
    order by r.user_id, r.entitlement_expires_at desc;

  else
    raise exception 'Unknown entry rule %', p_rule;
  end if;
end;
$$;

create or replace function public.email_seq_evaluate_exits(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_total integer := 0;
  v_count integer;
begin
  -- Signed up without subscribing: won once any trial, purchase or promo starts.
  update public.email_sequence_enrollments en
  set status = 'won', outcome = 'converted', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key and s.entry_rule = 'signed_up_no_subscription'
    and exists (
      select 1 from public.entitlements e
      where e.user_id = en.user_id
        and (e.status <> 'none' or e.original_transaction_id is not null)
    );
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- Canceled: won if renewal is back on, or the plan renewed past the old end.
  update public.email_sequence_enrollments en
  set status = 'won', outcome = 'renewed', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key and s.entry_rule in ('trial_canceled', 'paid_canceled')
    and exists (
      select 1 from public.entitlements e
      where e.user_id = en.user_id and e.source = 'apple'
        and (e.auto_renew_status = 1 or e.expires_at > en.access_ends_at + interval '1 hour')
    );
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- Canceled: over once access runs out. The access_ended sequence takes over.
  update public.email_sequence_enrollments en
  set status = 'ended', outcome = 'access_ended', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key and s.entry_rule in ('trial_canceled', 'paid_canceled')
    and en.access_ends_at <= p_now;
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- Access ended: won if they subscribe again.
  update public.email_sequence_enrollments en
  set status = 'won', outcome = 'resubscribed', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key and s.entry_rule = 'access_ended'
    and exists (
      select 1 from public.entitlements e
      where e.user_id = en.user_id and e.source = 'apple'
        and e.status in ('active', 'trial') and e.expires_at > p_now
    );
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- Access ended, then given promo access: no more emails, and not a win.
  update public.email_sequence_enrollments en
  set status = 'ended', outcome = 'promo_access', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key and s.entry_rule = 'access_ended'
    and exists (
      select 1 from public.entitlements e
      where e.user_id = en.user_id and e.source = 'promo' and e.status = 'active'
        and (e.expires_at is null or e.expires_at > p_now)
    );
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- Free month ended: won once they start a trial or subscribe.
  update public.email_sequence_enrollments en
  set status = 'won', outcome = 'converted', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key and s.entry_rule = 'promo_ended'
    and exists (
      select 1 from public.entitlements e
      where e.user_id = en.user_id
        and (e.source = 'apple' or e.original_transaction_id is not null)
    );
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- Free month ended, then given free access again: no more emails, and not a win.
  update public.email_sequence_enrollments en
  set status = 'ended', outcome = 'promo_access', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key and s.entry_rule = 'promo_ended'
    and exists (
      select 1 from public.entitlements e
      where e.user_id = en.user_id and e.source = 'promo'
        and (e.expires_at > p_now or (e.expires_at is null and e.status not in ('none', 'expired')))
    );
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- Unsubscribed, bounced or reported spam, from any system.
  update public.email_sequence_enrollments en
  set status = 'ended', outcome = 'unsubscribed', ended_at = p_now
  where en.status = 'active' and not en.is_test
    and exists (
      select 1 from auth.users u
      join public.retention_email_suppressions x on x.email = lower(u.email)
      where u.id = en.user_id
    );
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  -- The watch window is over without a win.
  update public.email_sequence_enrollments en
  set status = 'ended', outcome = 'window_closed', ended_at = p_now
  from public.email_sequences s
  where en.status = 'active' and not en.is_test
    and s.key = en.sequence_key
    and p_now >= (case s.outcome_window_anchor
                    when 'access_end' then coalesce(en.access_ends_at, en.triggered_at)
                    else en.triggered_at
                  end) + s.outcome_window_hours * interval '1 hour';
  get diagnostics v_count = row_count;
  v_total := v_total + v_count;

  return v_total;
end;
$$;

create or replace function public.email_seq_preview(p_since timestamptz, p_now timestamptz default now())
returns table (entry_rule text, candidates bigint)
language sql
stable
security definer
set search_path to ''
as $$
  select r.rule, (select count(*) from public.email_seq_candidates(r.rule, p_since, p_now))
  from unnest(array['signed_up_no_subscription', 'trial_canceled', 'paid_canceled', 'access_ended', 'promo_ended']) as r(rule);
$$;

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
           'promo_code', promo.code,
           'promo_redeemed_at', promo.redeemed_at,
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
  left join lateral (
    select pc.code, r.redeemed_at
    from public.promo_code_redemptions r
    join public.promo_codes pc on pc.id = r.promo_code_id
    where r.user_id = u.id and pc.type = 'months_free'
    order by r.redeemed_at desc
    limit 1
  ) promo on true
  where u.id = any (p_user_ids);
$function$;

-- Enrolls people whose event happened before the sequence was switched on, with
-- their emails starting now. Only ever run on purpose, once per group. Sends
-- still follow every rule: holdout, sending hours, spacing and unsubscribes.
create or replace function public.email_seq_backfill(
  p_sequence_key text,
  p_since timestamptz,
  p_now timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_seq public.email_sequences%rowtype;
  v_pct numeric;
  v_count integer;
begin
  select * into v_seq from public.email_sequences where key = p_sequence_key;
  if not found then
    raise exception 'No sequence %', p_sequence_key;
  end if;
  if not v_seq.enabled then
    raise exception 'Switch % on before backfilling it', p_sequence_key;
  end if;
  select coalesce(v_seq.holdout_percent, s.default_holdout_percent, 0) into v_pct
  from public.email_sequence_settings s where s.id;

  insert into public.email_sequence_enrollments
    (sequence_key, user_id, trigger_key, triggered_at, access_ends_at, holdout, context)
  select v_seq.key, c.user_id, c.trigger_key, p_now, c.access_ends_at,
         (random() * 100) < v_pct,
         c.context || jsonb_build_object('backfilled', true, 'event_at', c.triggered_at)
  from public.email_seq_candidates(v_seq.entry_rule, p_since, p_now) c
  where not exists (
    select 1
    from public.email_sequence_enrollments en
    join public.email_sequences os on os.key = en.sequence_key
    where en.user_id = c.user_id and en.status = 'active' and not en.is_test
      and os.priority >= v_seq.priority
  )
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.email_seq_backfill(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.email_seq_backfill(text, timestamptz, timestamptz) to service_role;

insert into public.email_sequences
  (key, name, description, entry_rule, priority, outcome_window_anchor, outcome_window_hours)
values
  ('promo_ended', 'Free month from a code ended',
   'A free month from an in-app code ran out, and they never started a subscription. Win: starts a trial or subscribes within 14 days.',
   'promo_ended', 5, 'trigger', 336);

insert into public.email_sequence_steps
  (sequence_key, position, label, anchor, offset_hours, skip_if_late_hours,
   subject, preheader, body, button_label, button_target)
values
  ('promo_ended', 1, $c$Free trial still available$c$, 'trigger', 0, 48,
   $c$You can still start your Relentless free trial$c$,
   $c$Your free month with {{promo_code}} didn't count as the trial.$c$,
   $c$# {{#first_name}}{{first_name}}, your{{/first_name}}{{^first_name}}Your{{/first_name}} free trial is still available

[pack]

{{#next_lesson}}{{#pack_lessons_done}}Your progress is saved, and your next lesson in {{program_short}} is **{{next_lesson}}**.{{/pack_lessons_done}}{{^pack_lessons_done}}Your program starts with **{{next_lesson}}**, which takes {{next_lesson_length}}.{{/pack_lessons_done}}{{/next_lesson}}

## What you get with the free trial

- **All {{program_count}} programs** That includes the three programs Dr. Pip added in October.
- **Cancel anytime** If you cancel in your Apple account before the trial ends, you won't be charged.

[button]$c$,
   $c$Start my free trial$c$, 'app'),
  ('promo_ended', 2, $c$Next lesson$c$, 'trigger', 96, 48,
   $c$Your {{^pack_lessons_done}}first{{/pack_lessons_done}}{{#pack_lessons_done}}next{{/pack_lessons_done}} Relentless lesson: {{next_lesson}}$c$,
   $c$It takes {{next_lesson_length}}.$c$,
   $c$# {{next_lesson}}

That's your {{^pack_lessons_done}}first{{/pack_lessons_done}}{{#pack_lessons_done}}next{{/pack_lessons_done}} lesson in {{program_short}}. It takes {{next_lesson_length}}, so you can do it before practice or the night before a {{competition_word}}.{{#race_when}} Your next {{competition_word}} is {{race_when}}, which leaves time for a few lessons before it.{{/race_when}}

[pack]

Start the free trial in the app to open it. If it isn't for you, cancel in your Apple account before the trial ends and you won't be charged.

[button]$c$,
   $c$Start my free trial$c$, 'app');
