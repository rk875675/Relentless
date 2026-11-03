-- Pack card: an email can show the person's current pack (their active
-- program) the way the app does. Packs have no cover image of their own
-- (programs.cover_image is empty), and the app's pack card is the coach's
-- photo with the pack title, so the email card is the same.
--
-- The photos are JPEG copies of the website's coach portraits, hosted on
-- relentlesstough.com and made by Relentless/website/make_email_images.py.
-- Copy places the card with a paragraph that is just [pack]. A coach without
-- a row here gets the card without a photo.

create table public.email_sequence_coach_photos (
  coach_id uuid primary key references public.coaches (id) on delete cascade,
  -- Only relentlesstough.com, the domain the emails come from.
  photo_url text not null
    check (photo_url ~ '^https://relentlesstough\.com/[A-Za-z0-9._/-]+\.(jpg|jpeg|png)$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_email_sequence_coach_photos_updated_at
  before update on public.email_sequence_coach_photos
  for each row execute function public.set_updated_at();

alter table public.email_sequence_coach_photos enable row level security;
revoke all on table public.email_sequence_coach_photos from anon, authenticated;

insert into public.email_sequence_coach_photos (coach_id, photo_url)
select c.id, 'https://relentlesstough.com/assets/email/coach-' || c.coach_key || '.jpg'
from public.coaches c
where c.coach_key in ('grant-chiasson', 'zoe-frank', 'james-goodall', 'dr-pip', 'iaia-colella', 'brock-mccormack')
on conflict (coach_id) do nothing;

-- Same as before, plus coach_name and pack_photo_url. The pack fields
-- (program_name included) are only filled while the pack is live in the app.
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
           'program_name', nullif(pack.title, ''),
           'coach_name', nullif(pack.coach_name, ''),
           'pack_photo_url', pack.photo_url,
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
    select btrim(pr.title) as title, btrim(co.name) as coach_name, ph.photo_url
    from public.programs pr
    left join public.coaches co on co.id = pr.coach_id
    left join public.email_sequence_coach_photos ph on ph.coach_id = pr.coach_id
    where pr.id = p.active_program_id
      and pr.published
      and pr.production_ready
  ) pack on true
  where u.id = any (p_user_ids);
$$;
