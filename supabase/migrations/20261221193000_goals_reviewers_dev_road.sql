-- Internal review setup for Zoe's Goals pack.
-- tbsandler@gmail.com is Trenton's subscribed account; trentonsandler@gmail.com
-- is not. Review access, is_dev, and road tester status go to the three
-- accounts below. Other accounts stay unchanged.

-- Goals review pack: Rahul, powitzky, tbsandler.
update public.programs
set preview_user_ids = coalesce((
  select array_agg(u.id order by u.email)
  from auth.users u
  where lower(u.email) in (
    'rkumar875675@gmail.com',
    'powitzky.gyp@gmail.com',
    'tbsandler@gmail.com'
  )
), '{}')
where program_key = 'build-your-mental-edge-goals';

-- Road mock lessons were locked to Rahul only. Testers need the same lock list.
update public.programs
set preview_user_ids = coalesce((
  select array_agg(u.id order by u.email)
  from auth.users u
  where lower(u.email) in (
    'rkumar875675@gmail.com',
    'powitzky.gyp@gmail.com',
    'tbsandler@gmail.com'
  )
), '{}')
where program_key = 'zoe-road';

update public.profiles
set is_dev = true
where id in (
  select u.id
  from auth.users u
  where lower(u.email) in (
    'powitzky.gyp@gmail.com',
    'tbsandler@gmail.com'
  )
);

update public.feature_flags
set metadata = jsonb_set(
  coalesce(metadata, '{}'::jsonb),
  '{tester_ids}',
  coalesce((
    select jsonb_agg(u.id order by u.email)
    from auth.users u
    where lower(u.email) in (
      'rkumar875675@gmail.com',
      'powitzky.gyp@gmail.com',
      'tbsandler@gmail.com'
    )
  ), '[]'::jsonb)
)
where key = 'zoe_road';
