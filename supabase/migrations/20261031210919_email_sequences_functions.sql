-- Email sequences: the rules and the bookkeeping. The email-sequences edge
-- function calls these with the service role; nothing here is callable by the app.
--
-- A run (every 15 minutes, only while sending is on):
--   1. email_seq_maintain()    end enrollments that are finished, enroll new people
--   2. email_seq_plan_sends()  decide which email is due for whom (skips are recorded here)
--   3. the function renders, claims and sends each due email through Resend

-- ---------------------------------------------------------------------------
-- Secrets (Vault), readable by the service role only
-- ---------------------------------------------------------------------------

create or replace function public.email_sequences_secret(p_name text)
returns text
language sql
stable
security definer
set search_path to ''
as $$
  select ds.decrypted_secret
  from vault.decrypted_secrets ds
  where ds.name = p_name
    and p_name in ('email_sequences_cron_secret', 'email_sequences_link_secret', 'resend_webhook_secret')
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Entry rules: who qualifies for a sequence, for events since p_since
-- ---------------------------------------------------------------------------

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

  else
    raise exception 'Unknown entry rule %', p_rule;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Exits: decide which active enrollments are finished, and how
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Enrollment: add people who newly qualify for an enabled sequence
-- ---------------------------------------------------------------------------

create or replace function public.email_seq_enroll(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_seq record;
  v_default_pct numeric;
  v_pct numeric;
  v_count integer;
  v_total integer := 0;
begin
  select s.default_holdout_percent into v_default_pct
  from public.email_sequence_settings s where s.id;

  for v_seq in
    select * from public.email_sequences
    where enabled and enabled_at is not null
    order by priority desc, key
  loop
    v_pct := coalesce(v_seq.holdout_percent, v_default_pct, 0);

    -- Someone who now qualifies for this sequence leaves any lower-priority one.
    update public.email_sequence_enrollments en
    set status = 'ended', outcome = 'superseded', ended_at = p_now
    from public.email_sequences os,
         public.email_seq_candidates(v_seq.entry_rule, v_seq.enabled_at, p_now) c
    where os.key = en.sequence_key
      and en.user_id = c.user_id
      and en.status = 'active' and not en.is_test
      and os.priority < v_seq.priority
      and not exists (
        select 1 from public.email_sequence_enrollments x
        where x.sequence_key = v_seq.key and x.trigger_key = c.trigger_key
      );

    insert into public.email_sequence_enrollments
      (sequence_key, user_id, trigger_key, triggered_at, access_ends_at, holdout, context)
    select v_seq.key, c.user_id, c.trigger_key, c.triggered_at, c.access_ends_at,
           (random() * 100) < v_pct, c.context
    from public.email_seq_candidates(v_seq.entry_rule, v_seq.enabled_at, p_now) c
    where not exists (
      select 1
      from public.email_sequence_enrollments en
      join public.email_sequences os on os.key = en.sequence_key
      where en.user_id = c.user_id and en.status = 'active' and not en.is_test
        and os.priority >= v_seq.priority
    )
    on conflict do nothing;
    get diagnostics v_count = row_count;
    v_total := v_total + v_count;
  end loop;

  return v_total;
end;
$$;

create or replace function public.email_seq_maintain(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_disabled integer;
  v_exits integer;
  v_enrolled integer;
begin
  -- Switching a sequence off ends its enrollments, so switching it back on
  -- later never sends a pile of overdue emails.
  update public.email_sequence_enrollments en
  set status = 'ended', outcome = 'sequence_disabled', ended_at = p_now
  from public.email_sequences s
  where s.key = en.sequence_key and not s.enabled
    and en.status = 'active' and not en.is_test;
  get diagnostics v_disabled = row_count;

  v_exits := public.email_seq_evaluate_exits(p_now);
  v_enrolled := public.email_seq_enroll(p_now);

  return jsonb_build_object('ended_disabled', v_disabled, 'exits', v_exits, 'enrolled', v_enrolled);
end;
$$;

-- ---------------------------------------------------------------------------
-- Planning: the next email for each active enrollment, and whether it goes now
-- ---------------------------------------------------------------------------

create or replace function public.email_seq_plan_sends(
  p_now timestamptz default now(),
  p_limit integer default 100,
  p_only_test boolean default false,
  p_dry_run boolean default false
)
returns table (
  action text,
  reason text,
  enrollment_id uuid,
  step_id uuid,
  sequence_key text,
  step_position smallint,
  step_version integer,
  user_id uuid,
  due_at timestamptz,
  is_test boolean
)
language plpgsql
security definer
set search_path to ''
as $$
#variable_conflict use_column
declare
  v_settings public.email_sequence_settings%rowtype;
  v_local_hour integer;
  v_in_window boolean;
  v_has_offer boolean;
  v_sends integer := 0;
  v_last_contact timestamptz;
  r record;
begin
  select * into v_settings from public.email_sequence_settings s where s.id;
  v_local_hour := extract(hour from (p_now at time zone v_settings.send_time_zone))::integer;
  v_in_window := v_local_hour >= v_settings.send_window_start_hour
             and v_local_hour < v_settings.send_window_end_hour;
  v_has_offer := v_settings.offer_code_monthly is not null or v_settings.offer_code_annual is not null;

  for r in
    with active as (
      select en.*
      from public.email_sequence_enrollments en
      join public.email_sequences s on s.key = en.sequence_key
      where en.status = 'active' and not en.holdout
        and case when p_only_test then en.is_test else (not en.is_test and s.enabled) end
    ),
    last_pos as (
      select a.id, coalesce(max(sd.step_position), 0) as pos
      from active a
      left join public.email_sequence_sends sd on sd.enrollment_id = a.id
      group by a.id
    )
    select distinct on (a.id)
           a.id as enr_id, a.user_id as usr_id, a.sequence_key as seq_key, a.is_test as test,
           a.access_ends_at as access_end,
           st.id as stp_id, st.position as pos, st.version as ver, st.skip_if_late_hours as late_hours,
           st.must_send_before_access_end as before_end, st.requires_offer_code as needs_offer,
           (case st.anchor when 'trigger' then a.triggered_at else a.access_ends_at end)
             + st.offset_hours * interval '1 hour' as due
    from active a
    join last_pos lp on lp.id = a.id
    join public.email_sequence_steps st
      on st.sequence_key = a.sequence_key and st.active and st.position > lp.pos
    order by a.id, st.position
  loop
    action := null;
    reason := null;

    if r.due is null then
      action := 'skip'; reason := 'no_access_end';
    elsif r.due > p_now then
      continue;
    elsif r.before_end and r.access_end is not null and r.access_end <= p_now then
      action := 'skip'; reason := 'access_already_ended';
    elsif p_now > r.due + r.late_hours * interval '1 hour' then
      action := 'skip'; reason := 'late';
    elsif r.needs_offer and not v_has_offer then
      action := 'skip'; reason := 'offer_code_missing';
    elsif not r.test and not v_in_window then
      action := 'wait'; reason := 'outside_send_window';
    else
      v_last_contact := null;
      if not r.test then
        select greatest(
          (select max(x.sent_at) from public.email_sequence_sends x
            where x.user_id = r.usr_id and x.status = 'sent'),
          (select max(x.sent_at) from public.retention_email_sends x
            where x.user_id = r.usr_id and x.status = 'sent'),
          (select max(x.sent_at) from public.trial_reminder_emails x
            where x.user_id = r.usr_id)
        ) into v_last_contact;
      end if;

      if v_last_contact is not null
         and p_now < v_last_contact + v_settings.min_hours_between_emails * interval '1 hour' then
        action := 'wait'; reason := 'too_soon_after_last_email';
      elsif v_sends >= p_limit then
        action := 'wait'; reason := 'run_limit';
      else
        action := 'send';
        v_sends := v_sends + 1;
      end if;
    end if;

    if action = 'skip' and not p_dry_run then
      insert into public.email_sequence_sends
        (enrollment_id, step_id, step_position, step_version, user_id, status, skip_reason, due_at)
      values (r.enr_id, r.stp_id, r.pos, r.ver, r.usr_id, 'skipped', reason, r.due)
      on conflict on constraint email_sequence_sends_enrollment_id_step_id_key do nothing;
    end if;

    if action = 'send' or p_dry_run then
      enrollment_id := r.enr_id;
      step_id := r.stp_id;
      sequence_key := r.seq_key;
      step_position := r.pos;
      step_version := r.ver;
      user_id := r.usr_id;
      due_at := r.due;
      is_test := r.test;
      return next;
    end if;
  end loop;
end;
$$;

-- Sends to try again: refused by Resend (up to 3 attempts), or claimed by a run
-- that died before recording the outcome. Retries reuse the send id as Resend's
-- idempotency key, which Resend honors for 24 hours, so a claim that actually
-- went out is never delivered twice. Older unknown claims are given up on.
create or replace function public.email_seq_retry_candidates(
  p_now timestamptz default now(),
  p_limit integer default 50
)
returns setof public.email_sequence_sends
language plpgsql
security definer
set search_path to ''
as $$
begin
  update public.email_sequence_sends s
  set status = 'failed',
      attempts = greatest(s.attempts, 3),
      error = coalesce(s.error || '; ', '') || 'outcome unknown, not retried after 23 hours'
  where s.status = 'claimed' and s.created_at < p_now - interval '23 hours';

  return query
  select s.*
  from public.email_sequence_sends s
  join public.email_sequence_enrollments en on en.id = s.enrollment_id
  where en.status = 'active'
    and s.to_email is not null and s.html_body is not null
    and s.created_at > p_now - interval '23 hours'
    and not exists (
      select 1 from public.retention_email_suppressions x where x.email = lower(s.to_email)
    )
    and (
      (s.status = 'failed' and s.attempts < 3 and s.updated_at < p_now - interval '10 minutes')
      or (s.status = 'claimed' and s.updated_at < p_now - interval '20 minutes')
    )
  order by s.created_at
  limit p_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- Personalization: everything an email can say about a person
-- ---------------------------------------------------------------------------

create or replace function public.email_seq_contexts(p_user_ids uuid[])
returns table (user_id uuid, ctx jsonb)
language sql
stable
security definer
set search_path to ''
as $$
  select u.id,
         jsonb_build_object(
           'email', lower(u.email),
           'email_confirmed', u.email_confirmed_at is not null,
           'signed_up_at', u.created_at,
           'display_name', p.display_name,
           'sport', p.sport,
           'competition_date', p.competition_date,
           'program_name', (select btrim(pr.title) from public.programs pr where pr.id = p.active_program_id),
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
  where u.id = any (p_user_ids);
$$;

-- ---------------------------------------------------------------------------
-- Unsubscribe, one-tap answers, and Resend delivery events
-- ---------------------------------------------------------------------------

-- Returns 'unsubscribed', 'test' (a test email, nothing changed) or 'unknown'.
create or replace function public.email_seq_unsubscribe(p_send_id uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_email text;
  v_user uuid;
  v_test boolean;
begin
  select s.to_email, s.user_id, en.is_test
  into v_email, v_user, v_test
  from public.email_sequence_sends s
  join public.email_sequence_enrollments en on en.id = s.enrollment_id
  where s.id = p_send_id;

  if not found or v_email is null or v_email = '' then
    return 'unknown';
  end if;
  if v_test then
    return 'test';
  end if;

  insert into public.retention_email_suppressions (email, user_id, reason)
  values (lower(v_email), v_user, 'unsubscribe')
  on conflict (email) do nothing;

  update public.email_sequence_enrollments
  set status = 'ended', outcome = 'unsubscribed', ended_at = now()
  where user_id = v_user and status = 'active' and not is_test;

  return 'unsubscribed';
end;
$$;

-- Returns 'saved' or 'unknown'. An answer that is no longer one of the step's
-- options is still saved, without a label.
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
  v_options jsonb;
  v_label text;
begin
  select s.enrollment_id, s.user_id, st.feedback_options
  into v_enrollment, v_user, v_options
  from public.email_sequence_sends s
  join public.email_sequence_steps st on st.id = s.step_id
  where s.id = p_send_id;

  if not found or p_reason_key !~ '^[a-z][a-z0-9_]{1,31}$' then
    return 'unknown';
  end if;

  select o ->> 'label' into v_label
  from jsonb_array_elements(coalesce(v_options, '[]'::jsonb)) o
  where o ->> 'key' = p_reason_key
  limit 1;

  insert into public.email_sequence_feedback
    (enrollment_id, send_id, user_id, reason_key, reason_label, user_agent)
  values (v_enrollment, p_send_id, v_user, p_reason_key, v_label, left(p_user_agent, 300));

  return 'saved';
end;
$$;

-- Records one webhook event (deduplicated by Svix id). Returns 'recorded' or
-- 'duplicate'. Hard bounces and spam reports from any Relentless email go on
-- the shared unsubscribe list.
create or replace function public.email_seq_record_event(
  p_svix_id text,
  p_type text,
  p_message_id text,
  p_recipients text[],
  p_bounce_type text,
  p_detail jsonb
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_send uuid;
  v_status text;
  v_suppress text;
  v_email text;
begin
  select s.id into v_send
  from public.email_sequence_sends s
  where s.provider_message_id = p_message_id;

  v_suppress := case
    when p_type = 'email.complained' then 'complaint'
    when p_type = 'email.bounced'
      and coalesce(lower(p_bounce_type), '') not in ('transient', 'temporary', 'undetermined') then 'bounce'
    else null
  end;

  insert into public.email_sequence_events
    (svix_id, event_type, provider_message_id, send_id, recipient, detail)
  values (
    p_svix_id, p_type, p_message_id, v_send,
    case when v_suppress is not null then array_to_string(p_recipients, ',') end,
    case when v_send is not null then p_detail end
  )
  on conflict (svix_id) do nothing;

  if not found then
    return 'duplicate';
  end if;

  v_status := case p_type
    when 'email.delivered' then 'delivered'
    when 'email.delivery_delayed' then 'delayed'
    when 'email.failed' then 'failed'
    when 'email.bounced' then 'bounced'
    when 'email.complained' then 'complained'
    else null
  end;

  -- Never downgrade: complained > bounced > failed > delivered > delayed.
  if v_send is not null and v_status is not null then
    update public.email_sequence_sends s
    set delivery_status = v_status, delivery_status_at = now()
    where s.id = v_send
      and coalesce(array_position(array['delayed', 'delivered', 'failed', 'bounced', 'complained'], s.delivery_status), 0)
          <= array_position(array['delayed', 'delivered', 'failed', 'bounced', 'complained'], v_status);
  end if;

  if v_suppress is not null then
    foreach v_email in array coalesce(p_recipients, '{}'::text[]) loop
      v_email := lower(btrim(v_email));
      continue when v_email = '';
      -- Apple's relay bounces mail from domains not registered with it. That's
      -- a setup problem on our side, not a dead address, so nobody is removed.
      continue when v_suppress = 'bounce' and v_email like '%@privaterelay.appleid.com';
      insert into public.retention_email_suppressions (email, user_id, reason)
      values (
        v_email,
        (select p.id from public.profiles p join auth.users u on u.id = p.id
          where lower(u.email) = v_email limit 1),
        v_suppress
      )
      on conflict (email) do nothing;
    end loop;
  end if;

  return 'recorded';
end;
$$;

-- ---------------------------------------------------------------------------
-- Results
-- ---------------------------------------------------------------------------

-- Per sequence, emailed vs held back. win_rate is wins out of finished
-- enrollments (won or ended), so people still in progress don't dilute it.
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
         case when en.holdout then 'held_back' else 'emailed' end,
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
  group by en.sequence_key, en.holdout
  order by en.sequence_key, en.holdout;
$$;

-- Latest answer per person. Ignores bursts where something tapped three or
-- more different answers within two minutes (link scanners do that).
create or replace function public.email_sequence_feedback_report(p_since timestamptz default null)
returns table (sequence_key text, reason_key text, reason_label text, people bigint)
language sql
stable
security definer
set search_path to ''
as $$
  with fb as (
    select f.*, en.sequence_key as seq
    from public.email_sequence_feedback f
    join public.email_sequence_enrollments en on en.id = f.enrollment_id
    where not en.is_test and (p_since is null or f.created_at >= p_since)
  ),
  scanners as (
    select fb.enrollment_id
    from fb
    group by fb.enrollment_id
    having count(distinct fb.reason_key) >= 3
       and max(fb.created_at) - min(fb.created_at) <= interval '2 minutes'
  ),
  latest as (
    select distinct on (fb.enrollment_id) fb.seq, fb.reason_key, fb.reason_label
    from fb
    where fb.enrollment_id not in (select enrollment_id from scanners)
    order by fb.enrollment_id, fb.created_at desc
  )
  select latest.seq, latest.reason_key, max(latest.reason_label), count(*)
  from latest
  group by latest.seq, latest.reason_key
  order by latest.seq, count(*) desc;
$$;

-- How many people each rule would have enrolled since p_since. Read only.
create or replace function public.email_seq_preview(p_since timestamptz, p_now timestamptz default now())
returns table (entry_rule text, candidates bigint)
language sql
stable
security definer
set search_path to ''
as $$
  select r.rule, (select count(*) from public.email_seq_candidates(r.rule, p_since, p_now))
  from unnest(array['signed_up_no_subscription', 'trial_canceled', 'paid_canceled', 'access_ended']) as r(rule);
$$;

-- One-look status for whoever is managing the system.
create or replace function public.email_seq_status()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'sending_enabled', s.sending_enabled,
    'from', s.from_name || ' <' || s.from_email || '>',
    'send_window', s.send_window_start_hour || ':00-' || s.send_window_end_hour || ':00 ' || s.send_time_zone,
    'holdout_percent', s.default_holdout_percent,
    'offer_code_set', (s.offer_code_monthly is not null or s.offer_code_annual is not null),
    'alert_email', s.alert_email,
    'test_recipients', s.test_recipients,
    'secrets', jsonb_build_object(
      'cron', exists (select 1 from vault.secrets v where v.name = 'email_sequences_cron_secret'),
      'links', exists (select 1 from vault.secrets v where v.name = 'email_sequences_link_secret'),
      'resend_webhook', exists (select 1 from vault.secrets v where v.name = 'resend_webhook_secret')
    ),
    'sequences', (
      select jsonb_agg(jsonb_build_object(
        'key', q.key,
        'enabled', q.enabled,
        'enabled_at', q.enabled_at,
        'active_steps', (select count(*) from public.email_sequence_steps st
                         where st.sequence_key = q.key and st.active),
        'in_progress', (select count(*) from public.email_sequence_enrollments en
                        where en.sequence_key = q.key and en.status = 'active' and not en.is_test)
      ) order by q.priority desc, q.key)
      from public.email_sequences q
    ),
    'sent_last_7_days', (
      select count(*) from public.email_sequence_sends x
      where x.status = 'sent' and x.sent_at > now() - interval '7 days'
    ),
    'unsubscribed_total', (select count(*) from public.retention_email_suppressions)
  )
  from public.email_sequence_settings s
  where s.id;
$$;

-- ---------------------------------------------------------------------------
-- Testing helpers: a test enrollment runs the real pipeline but sends to
-- settings.test_recipients, ignores send windows and spacing, and never counts
-- in results.
-- ---------------------------------------------------------------------------

create or replace function public.email_seq_create_test_enrollment(
  p_sequence_key text,
  p_user_id uuid,
  p_triggered_at timestamptz default now(),
  p_access_ends_at timestamptz default null
)
returns uuid
language sql
volatile
security definer
set search_path to ''
as $$
  insert into public.email_sequence_enrollments
    (sequence_key, user_id, trigger_key, triggered_at, access_ends_at, is_test, context)
  values (p_sequence_key, p_user_id, 'test:' || gen_random_uuid()::text,
          p_triggered_at, p_access_ends_at, true, jsonb_build_object('test', true))
  returning id;
$$;

create or replace function public.email_seq_delete_test_data()
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_count integer;
begin
  delete from public.email_sequence_enrollments where is_test;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: service role only
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.email_sequences_secret(text)',
    'public.email_seq_candidates(text, timestamptz, timestamptz)',
    'public.email_seq_evaluate_exits(timestamptz)',
    'public.email_seq_enroll(timestamptz)',
    'public.email_seq_maintain(timestamptz)',
    'public.email_seq_plan_sends(timestamptz, integer, boolean, boolean)',
    'public.email_seq_retry_candidates(timestamptz, integer)',
    'public.email_seq_contexts(uuid[])',
    'public.email_seq_unsubscribe(uuid)',
    'public.email_seq_record_feedback(uuid, text, text)',
    'public.email_seq_record_event(text, text, text, text[], text, jsonb)',
    'public.email_sequence_report(timestamptz)',
    'public.email_sequence_feedback_report(timestamptz)',
    'public.email_seq_preview(timestamptz, timestamptz)',
    'public.email_seq_status()',
    'public.email_seq_create_test_enrollment(text, uuid, timestamptz, timestamptz)',
    'public.email_seq_delete_test_data()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
