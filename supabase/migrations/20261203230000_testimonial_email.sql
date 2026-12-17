-- One-time athlete testimonial email: who gets it, and a log so nobody gets it
-- twice. Sender: supabase/functions/testimonial-email. Nothing sends on its own.

create table public.testimonial_email_sends (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null unique check (email = lower(email)),
  -- claimed: being sent, or outcome unknown (never retried). sent: Resend
  -- accepted it. failed: Resend refused it (can be sent again).
  status text not null default 'claimed' check (status in ('claimed', 'sent', 'failed')),
  provider_message_id text,
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.testimonial_email_sends enable row level security;
revoke all on table public.testimonial_email_sends from anon, authenticated;

-- Paying subscribers who have completed at least one lesson and haven't had
-- this email yet. "Paying": the latest Apple charge isn't a free period, or it
-- is an annual plan bought before apple_notification_log began (Sep 11, 2026).
create or replace function public.testimonial_email_audience()
returns table (user_id uuid, email text, display_name text)
language sql
stable
security definer
set search_path to ''
as $$
  with latest_charge as (
    select distinct on (l.original_transaction_id)
           l.original_transaction_id, l.offer_discount_type
    from public.apple_notification_log l
    where l.environment = 'Production'
      and l.notification_type in ('SUBSCRIBED', 'DID_RENEW', 'OFFER_REDEEMED')
    order by l.original_transaction_id, l.signed_date desc
  )
  select distinct on (lower(u.email)) e.user_id, lower(u.email)::text, p.display_name::text
  from public.entitlements e
  join auth.users u on u.id = e.user_id
  join public.profiles p on p.id = e.user_id
  left join latest_charge c on c.original_transaction_id = e.original_transaction_id
  where e.source = 'apple'
    and e.status = 'active'
    and e.expires_at > now()
    and (
      (c.original_transaction_id is not null and c.offer_discount_type is distinct from 'FREE_TRIAL')
      or (c.original_transaction_id is null and e.product_id like 'com.relentless.annual%'
          and e.starts_at < timestamptz '2026-09-11' and e.expires_at > timestamptz '2027-01-01')
    )
    and coalesce(p.is_dev, false) = false
    and u.email_confirmed_at is not null
    and coalesce(u.email, '') <> ''
    and not exists (select 1 from public.retention_email_suppressions x where x.email = lower(u.email))
    and exists (select 1 from public.user_lesson_completions lc where lc.user_id = e.user_id)
    and not exists (
      select 1 from public.testimonial_email_sends s
      where (s.user_id = e.user_id or s.email = lower(u.email)) and s.status <> 'failed'
    )
  order by lower(u.email), e.user_id;
$$;

revoke all on function public.testimonial_email_audience() from public, anon, authenticated;
grant execute on function public.testimonial_email_audience() to service_role;
