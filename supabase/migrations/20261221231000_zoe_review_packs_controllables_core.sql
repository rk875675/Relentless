-- Internal review lock for Zoe's Controllables and Core Lessons packs.
-- Same three accounts as the Goals review pack. Other accounts stay unchanged.

update public.programs
set
  preview_user_ids = coalesce((
    select array_agg(u.id order by u.email)
    from auth.users u
    where lower(u.email) in (
      'rkumar875675@gmail.com',
      'powitzky.gyp@gmail.com',
      'tbsandler@gmail.com'
    )
  ), '{}'),
  production_ready = false,
  published = true,
  preview_user_id = null
where program_key in (
  'build-your-mental-edge-controllables',
  'mental-edge-core-lessons'
);

update public.lessons
set production_ready = false,
    published = true
where program_id in (
  select id
  from public.programs
  where program_key in (
    'build-your-mental-edge-controllables',
    'mental-edge-core-lessons'
  )
);

-- Loader upserts Zoe from the pack snapshot. Keep the live coach profile.
update public.coaches
set sport = 'Cross Country',
    avatar_url = 'coach/zoe-frank.png'
where coach_key = 'zoe-frank';
