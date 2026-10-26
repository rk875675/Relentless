-- ============================================================================
-- 20261010230000_retention_emails.sql
--
-- Weekly retention emails, sent by the retention-emails edge function:
--   sunday    — subscribers still training (and every live promo grant)
--   wednesday — same audience, different letter
--   return    — Apple subscriptions that expired before the cutoff, with the
--               App Store win-back offer code
--
-- Additive only: nothing existing is altered. Everything ships OFF
-- (sending_enabled = false) and no cron job is scheduled here, so pushing this
-- migration sends nothing. Service-role only: RLS on, no client policies.
--
-- Suppressions here apply to these emails only. The trial-reminder email
-- (trial_reminder_emails) is a billing notice and is not affected.
-- ============================================================================

-- Single settings row. Every send re-reads it, so flipping a flag here takes
-- effect on the next hourly run without a deploy.
create table public.retention_email_settings (
  id                    boolean     primary key default true check (id),
  sending_enabled       boolean     not null default false,
  sunday_enabled        boolean     not null default false,
  wednesday_enabled     boolean     not null default false,
  return_enabled        boolean     not null default false,
  -- Apple subscribers get the weekly letters only if they finished a lesson
  -- within this many days of the send.
  activity_window_days  integer     not null default 10
                                    check (activity_window_days between 1 and 60),
  -- Return audience: Apple subscriptions that expired before this instant.
  -- Default is the end of July 31, 2026 in America/Chicago (CDT, UTC-5).
  return_expired_before timestamptz not null default '2026-08-01 05:00:00+00',
  -- App Store Connect custom offer code. The return letter never sends while
  -- this is null, so it can never go out with a missing code.
  return_code           text        check (return_code ~ '^[A-Za-z0-9]{1,64}$'),
  -- Where failure alerts go (empty bank, invalid copy, send errors). Null = no
  -- alert email; failures are still recorded in cron_run_log.
  alert_email           text,
  max_sends_per_run     integer     not null default 500
                                    check (max_sends_per_run between 1 and 5000),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

insert into public.retention_email_settings (id) values (true)
on conflict (id) do nothing;

-- Copy bank. Each campaign rotates through its active rows in position order,
-- one row per week, then loops. blocks is validated by the edge function
-- before anything is sent; an invalid row stops that send.
create table public.retention_email_copy (
  id         uuid        primary key default gen_random_uuid(),
  campaign   text        not null check (campaign in ('sunday', 'wednesday', 'return')),
  position   integer     not null,
  subject    text        not null check (char_length(subject) between 1 and 150),
  blocks     jsonb       not null,
  active     boolean     not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint retention_email_copy_campaign_position unique (campaign, position)
);

-- One row per person per campaign per send date. The unique constraint is the
-- double-send guard: a retry can never email the same person twice that day.
-- Only rows that Resend explicitly rejected (status = 'failed') are retried.
create table public.retention_email_sends (
  id                  uuid        primary key default gen_random_uuid(),
  user_id             uuid        not null references public.profiles (id) on delete cascade,
  campaign            text        not null check (campaign in ('sunday', 'wednesday', 'return')),
  -- America/Chicago calendar date of the scheduled slot.
  send_date           date        not null,
  copy_id             uuid        references public.retention_email_copy (id) on delete set null,
  status              text        not null default 'claimed'
                                  check (status in ('claimed', 'sent', 'failed')),
  attempts            integer     not null default 1,
  provider_message_id text,
  error               text,
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint retention_email_sends_once unique (user_id, campaign, send_date)
);

create index idx_retention_email_sends_campaign_date
  on public.retention_email_sends (campaign, send_date, status);

-- Unsubscribes (and later bounces / complaints). Keyed by lowercased email so
-- it holds even if the account is deleted and recreated.
create table public.retention_email_suppressions (
  email      text        primary key check (email = lower(email)),
  user_id    uuid        references public.profiles (id) on delete set null,
  reason     text        not null check (reason in ('unsubscribe', 'bounce', 'complaint', 'manual')),
  created_at timestamptz not null default now()
);

-- One alert email per key (e.g. "sunday:2026-10-11:empty_bank").
create table public.retention_email_alerts (
  alert_key  text        primary key,
  created_at timestamptz not null default now()
);

create trigger set_retention_email_settings_updated_at
  before update on public.retention_email_settings
  for each row execute function public.set_updated_at();

create trigger set_retention_email_copy_updated_at
  before update on public.retention_email_copy
  for each row execute function public.set_updated_at();

create trigger set_retention_email_sends_updated_at
  before update on public.retention_email_sends
  for each row execute function public.set_updated_at();

alter table public.retention_email_settings     enable row level security;
alter table public.retention_email_copy         enable row level security;
alter table public.retention_email_sends        enable row level security;
alter table public.retention_email_suppressions enable row level security;
alter table public.retention_email_alerts       enable row level security;

-- ============================================================================
-- Audience
--
-- sunday / wednesday:
--   live promo grant (lifetime or not yet expired), regardless of activity, or
--   paid Apple subscription (status 'active', not 'trial') still inside its
--   period — including auto-renew off — with a lesson completed within
--   activity_window_days. Re-evaluated on every send, so nobody is removed
--   permanently by going quiet.
-- return:
--   Apple subscription with status 'expired' whose expiry is before
--   return_expired_before. Promo grants are excluded: Apple rejects win-back
--   offer codes for accounts that never subscribed on Apple.
-- All: confirmed email, not suppressed.
-- ============================================================================

create or replace function public.retention_email_audience(
  p_campaign text,
  p_now      timestamptz default now()
)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id, lower(u.email)::text as email
  from public.entitlements e
  join auth.users u on u.id = e.user_id
  cross join public.retention_email_settings s
  where s.id
    and u.email is not null
    and u.email <> ''
    and u.email_confirmed_at is not null
    and not exists (
      select 1 from public.retention_email_suppressions x
      where x.email = lower(u.email)
    )
    and (
      (
        p_campaign in ('sunday', 'wednesday')
        and (
          (
            e.source = 'promo'
            and e.status = 'active'
            and (e.expires_at is null or e.expires_at > p_now)
          )
          or (
            e.source = 'apple'
            and e.status = 'active'
            and e.expires_at > p_now
            and exists (
              select 1 from public.user_lesson_completions c
              where c.user_id = e.user_id
                and c.completed_at >= p_now - make_interval(days => s.activity_window_days)
            )
          )
        )
      )
      or (
        p_campaign = 'return'
        and e.source = 'apple'
        and e.status = 'expired'
        and e.expires_at is not null
        and e.expires_at < s.return_expired_before
      )
    )
  order by e.user_id;
$$;

revoke all on function public.retention_email_audience(text, timestamptz) from public, anon, authenticated;
grant execute on function public.retention_email_audience(text, timestamptz) to service_role;
