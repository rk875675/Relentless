-- Email sequences: emails triggered by what a person does (signs up without
-- subscribing, cancels during the trial, cancels a paid plan, loses access).
--
-- Separate from the retention_email_* tables (the weekly letters), but shares
-- retention_email_suppressions, so one unsubscribe stops both systems.
-- Trial reminders and auth emails are not touched by anything here.
--
-- Ships switched off: sending_enabled is false and every sequence is disabled.
-- Sender: supabase/functions/email-sequences. Schedule: the email-sequences
-- cron job (every 15 minutes), which does nothing while sending is off.

-- ---------------------------------------------------------------------------
-- Settings (one row)
-- ---------------------------------------------------------------------------

create table public.email_sequence_settings (
  id boolean primary key default true check (id),
  -- Master switch. Nothing is enrolled or sent while this is false.
  sending_enabled boolean not null default false,
  from_name text not null default 'Relentless'
    check (char_length(from_name) between 1 and 60),
  -- Only relentlesstough.com addresses. relentlessmentaltoughness.com is retired.
  from_email text not null default 'donotreply@contact.relentlesstough.com'
    check (from_email ~* '^[a-z0-9._%+-]+@([a-z0-9-]+\.)*relentlesstough\.com$'),
  send_time_zone text not null default 'America/Chicago',
  -- Emails only go out between these local hours (start inclusive, end exclusive).
  send_window_start_hour smallint not null default 8
    check (send_window_start_hour between 0 and 23),
  send_window_end_hour smallint not null default 21
    check (send_window_end_hour between 1 and 24),
  -- Gap between any two marketing emails to one person (these, the weekly
  -- letters, and trial reminders all count).
  min_hours_between_emails numeric not null default 20
    check (min_hours_between_emails between 0 and 168),
  -- Share of each sequence's entrants who get no emails, so results can be
  -- compared against them. A sequence can override it.
  default_holdout_percent numeric not null default 20
    check (default_holdout_percent between 0 and 90),
  max_sends_per_run integer not null default 100
    check (max_sends_per_run between 1 and 500),
  postal_address text not null
    default 'Relentless App LLC, 16100 Foster Street, Overland Park, KS 66085'
    check (char_length(postal_address) between 10 and 200),
  signoff text not null default 'The Relentless team'
    check (char_length(signoff) between 1 and 80),
  logo_url text not null default 'https://relentlesstough.com/assets/logo.png'
    check (logo_url ~ '^https://'),
  app_store_id text not null default '6762413686'
    check (app_store_id ~ '^[0-9]{6,12}$'),
  -- App Store Connect offer codes for people whose access ended. Steps that
  -- need one stay unsendable (and their sequence can't be enabled) until set.
  offer_code_monthly text check (offer_code_monthly ~ '^[A-Za-z0-9]{1,64}$'),
  offer_code_annual text check (offer_code_annual ~ '^[A-Za-z0-9]{1,64}$'),
  offer_discount_label text not null default '20% off'
    check (char_length(offer_discount_label) between 1 and 40),
  -- Base URL for unsubscribe and feedback links. Null means the function's own
  -- Supabase URL. Lets links move to a relentlesstough.com address later.
  public_base_url text check (public_base_url ~ '^https://[^\s]+[^/]$'),
  -- Gets one email per problem per day. Null turns alerts off.
  alert_email text check (alert_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Test sends can only go to these addresses.
  test_recipients text[] not null default array['admin@relentlesstough.com'],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (send_window_end_hour > send_window_start_hour)
);

insert into public.email_sequence_settings (id, alert_email)
values (true, 'admin@relentlesstough.com');

-- ---------------------------------------------------------------------------
-- Sequences
-- ---------------------------------------------------------------------------

create table public.email_sequences (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{2,47}$'),
  name text not null check (char_length(name) between 1 and 80),
  description text,
  -- Which built-in rule decides who enters. See email_seq_candidates().
  entry_rule text not null check (entry_rule in (
    'signed_up_no_subscription', 'trial_canceled', 'paid_canceled', 'access_ended'
  )),
  enabled boolean not null default false,
  -- Set every time the sequence is switched on. Only events after this moment
  -- enroll anyone, so switching on never emails a backlog.
  enabled_at timestamptz,
  -- When a person qualifies for a higher-priority sequence, their place in a
  -- lower-priority one ends. One active sequence per person.
  priority smallint not null default 0,
  holdout_percent numeric check (holdout_percent between 0 and 90),
  -- Where replies go. Null means replies aren't accepted.
  reply_to text
    check (reply_to ~* '^[a-z0-9._%+-]+@([a-z0-9-]+\.)*relentlesstough\.com$'),
  -- How long to keep watching each person for the result after they enter.
  outcome_window_anchor text not null default 'trigger'
    check (outcome_window_anchor in ('trigger', 'access_end')),
  outcome_window_hours numeric not null default 336
    check (outcome_window_hours between 0 and 8760),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index email_sequences_one_enabled_per_rule
  on public.email_sequences (entry_rule) where enabled;

-- ---------------------------------------------------------------------------
-- Steps (the emails)
-- ---------------------------------------------------------------------------

create table public.email_sequence_steps (
  id uuid primary key default gen_random_uuid(),
  sequence_key text not null references public.email_sequences (key) on update cascade,
  position smallint not null check (position between 1 and 50),
  label text not null check (char_length(label) between 1 and 80),
  -- Send time = anchor + offset_hours. 'trigger' is when the person entered
  -- (signed up, canceled, lost access); 'access_end' is when access ends.
  anchor text not null default 'trigger' check (anchor in ('trigger', 'access_end')),
  offset_hours numeric not null check (offset_hours between -8760 and 8760),
  -- Skipped instead of sent if it can't go out within this many hours of its time.
  skip_if_late_hours numeric not null default 36 check (skip_if_late_hours > 0),
  must_send_before_access_end boolean not null default false,
  requires_offer_code boolean not null default false,
  -- Copy. Template tags: {{field}}, {{field|fallback}}, {{#field}}...{{/field}},
  -- {{^field}}...{{/field}}. Paragraphs are separated by a blank line.
  subject text not null check (char_length(subject) between 1 and 150),
  preheader text check (char_length(preheader) <= 200),
  body text not null check (char_length(body) between 1 and 5000),
  button_label text check (char_length(button_label) between 1 and 40),
  button_target text check (button_target in ('app', 'manage_subscription', 'redeem_offer')),
  -- One-tap answers shown under the body: [{"key": "price", "label": "..."}].
  feedback_options jsonb check (
    feedback_options is null
    or (jsonb_typeof(feedback_options) = 'array' and jsonb_array_length(feedback_options) between 2 and 8)
  ),
  active boolean not null default true,
  -- Bumped automatically whenever the copy or timing changes. Every send
  -- records the version it used; old versions are kept in step_history.
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sequence_key, position),
  check ((button_label is null) = (button_target is null))
);

create table public.email_sequence_step_history (
  id bigint generated always as identity primary key,
  step_id uuid not null,
  version integer not null,
  snapshot jsonb not null,
  replaced_at timestamptz not null default now()
);

create index email_sequence_step_history_step on public.email_sequence_step_history (step_id, version);

-- ---------------------------------------------------------------------------
-- Enrollments (one row each time a person enters a sequence)
-- ---------------------------------------------------------------------------

create table public.email_sequence_enrollments (
  id uuid primary key default gen_random_uuid(),
  sequence_key text not null references public.email_sequences (key) on update cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Identifies the event that caused the entry, so the same event never
  -- enrolls twice: signup:<user>, cancel:<apple notification>, expired:<txn>:<epoch>.
  trigger_key text not null,
  triggered_at timestamptz not null,
  access_ends_at timestamptz,
  -- Held-back people get no emails but are tracked the same way.
  holdout boolean not null default false,
  -- Test enrollments send to settings.test_recipients and are ignored by results.
  is_test boolean not null default false,
  status text not null default 'active' check (status in ('active', 'won', 'ended')),
  outcome text check (outcome in (
    'converted', 'renewed', 'resubscribed',
    'window_closed', 'access_ended', 'unsubscribed', 'no_email', 'superseded',
    'sequence_disabled', 'promo_access', 'test_cleanup'
  )),
  ended_at timestamptz,
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sequence_key, trigger_key),
  check ((status = 'active') = (outcome is null)),
  check ((status = 'active') = (ended_at is null)),
  check (status <> 'won' or outcome in ('converted', 'renewed', 'resubscribed'))
);

create unique index email_sequence_enrollments_one_active_per_user
  on public.email_sequence_enrollments (user_id)
  where status = 'active' and not is_test;
create index email_sequence_enrollments_active
  on public.email_sequence_enrollments (sequence_key) where status = 'active';
create index email_sequence_enrollments_user on public.email_sequence_enrollments (user_id);

-- ---------------------------------------------------------------------------
-- Sends (one row per email per person, including skips)
-- ---------------------------------------------------------------------------

create table public.email_sequence_sends (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.email_sequence_enrollments (id) on delete cascade,
  -- No cascade: deactivate a step instead of deleting it once it has sends.
  step_id uuid not null references public.email_sequence_steps (id),
  step_position smallint not null,
  step_version integer not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- claimed: being sent now. sent: Resend accepted it. failed: Resend refused
  -- it (retried up to 3 attempts). skipped: deliberately not sent (skip_reason).
  status text not null check (status in ('claimed', 'sent', 'failed', 'skipped')),
  skip_reason text,
  due_at timestamptz,
  -- Exactly what was sent, so a retry resends the identical email and anyone
  -- can see later what a person received.
  to_email text,
  from_header text,
  reply_to text,
  subject text,
  html_body text,
  text_body text,
  attempts integer not null default 0,
  provider_message_id text,
  error text,
  sent_at timestamptz,
  delivery_status text check (delivery_status in ('delivered', 'delayed', 'bounced', 'complained', 'failed')),
  delivery_status_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (enrollment_id, step_id),
  check (status <> 'skipped' or skip_reason is not null)
);

create unique index email_sequence_sends_provider_id
  on public.email_sequence_sends (provider_message_id) where provider_message_id is not null;
create index email_sequence_sends_user_sent
  on public.email_sequence_sends (user_id, sent_at desc) where status = 'sent';
create index email_sequence_sends_retry
  on public.email_sequence_sends (status, updated_at) where status in ('claimed', 'failed');
create index email_sequence_sends_enrollment on public.email_sequence_sends (enrollment_id);

-- ---------------------------------------------------------------------------
-- Delivery events from Resend's webhook
-- ---------------------------------------------------------------------------

create table public.email_sequence_events (
  id bigint generated always as identity primary key,
  svix_id text not null unique,
  event_type text not null,
  provider_message_id text,
  send_id uuid references public.email_sequence_sends (id) on delete set null,
  -- Only kept for bounces and spam reports, which change the unsubscribe list.
  recipient text,
  detail jsonb,
  received_at timestamptz not null default now()
);

create index email_sequence_events_send on public.email_sequence_events (send_id);

-- ---------------------------------------------------------------------------
-- One-tap answers ("why did you cancel?")
-- ---------------------------------------------------------------------------

create table public.email_sequence_feedback (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.email_sequence_enrollments (id) on delete cascade,
  send_id uuid references public.email_sequence_sends (id) on delete set null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reason_key text not null check (reason_key ~ '^[a-z][a-z0-9_]{1,31}$'),
  reason_label text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index email_sequence_feedback_enrollment on public.email_sequence_feedback (enrollment_id, created_at);

-- ---------------------------------------------------------------------------
-- Alerts: one email per problem per day
-- ---------------------------------------------------------------------------

create table public.email_sequence_alerts (
  alert_key text primary key,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger set_email_sequence_settings_updated_at
  before update on public.email_sequence_settings
  for each row execute function public.set_updated_at();

create trigger set_email_sequence_enrollments_updated_at
  before update on public.email_sequence_enrollments
  for each row execute function public.set_updated_at();

create trigger set_email_sequence_sends_updated_at
  before update on public.email_sequence_sends
  for each row execute function public.set_updated_at();

-- Switching a sequence on stamps enabled_at, and refuses if the sequence has
-- no active steps or needs an offer code that hasn't been set.
create or replace function public.email_sequences_before_update()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  new.updated_at := now();
  if new.enabled and not coalesce(old.enabled, false) then
    new.enabled_at := now();
    if not exists (
      select 1 from public.email_sequence_steps st
      where st.sequence_key = new.key and st.active
    ) then
      raise exception 'Sequence % has no active steps', new.key;
    end if;
    if exists (
      select 1 from public.email_sequence_steps st
      where st.sequence_key = new.key and st.active and st.requires_offer_code
    ) and not exists (
      select 1 from public.email_sequence_settings s
      where s.id and (s.offer_code_monthly is not null or s.offer_code_annual is not null)
    ) then
      raise exception 'Sequence % needs an offer code in email_sequence_settings before it can be enabled', new.key;
    end if;
  end if;
  return new;
end;
$$;

create trigger email_sequences_before_update
  before update on public.email_sequences
  for each row execute function public.email_sequences_before_update();

-- Copy or timing changes bump the version and keep the old one in history.
create or replace function public.email_sequence_steps_before_update()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  new.updated_at := now();
  if (new.subject, new.preheader, new.body, new.button_label, new.button_target,
      new.feedback_options, new.anchor, new.offset_hours, new.skip_if_late_hours,
      new.must_send_before_access_end, new.requires_offer_code, new.label)
     is distinct from
     (old.subject, old.preheader, old.body, old.button_label, old.button_target,
      old.feedback_options, old.anchor, old.offset_hours, old.skip_if_late_hours,
      old.must_send_before_access_end, old.requires_offer_code, old.label)
  then
    insert into public.email_sequence_step_history (step_id, version, snapshot)
    values (old.id, old.version, to_jsonb(old));
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

create trigger email_sequence_steps_before_update
  before update on public.email_sequence_steps
  for each row execute function public.email_sequence_steps_before_update();

-- ---------------------------------------------------------------------------
-- Access: server only. RLS on with no policies, and no grants to app roles.
-- ---------------------------------------------------------------------------

alter table public.email_sequence_settings enable row level security;
alter table public.email_sequences enable row level security;
alter table public.email_sequence_steps enable row level security;
alter table public.email_sequence_step_history enable row level security;
alter table public.email_sequence_enrollments enable row level security;
alter table public.email_sequence_sends enable row level security;
alter table public.email_sequence_events enable row level security;
alter table public.email_sequence_feedback enable row level security;
alter table public.email_sequence_alerts enable row level security;

revoke all on table
  public.email_sequence_settings,
  public.email_sequences,
  public.email_sequence_steps,
  public.email_sequence_step_history,
  public.email_sequence_enrollments,
  public.email_sequence_sends,
  public.email_sequence_events,
  public.email_sequence_feedback,
  public.email_sequence_alerts
from anon, authenticated;

revoke all on function public.email_sequences_before_update() from public, anon, authenticated;
revoke all on function public.email_sequence_steps_before_update() from public, anon, authenticated;
