-- Exclusive multi-account preview for an unreleased pack.
-- Empty array keeps the existing preview_user_id / is_dev gates unchanged.
-- A non-empty preview_user_ids list means ONLY those accounts can see the
-- pack and play its lessons, including against other is_dev accounts.

alter table public.programs
  add column if not exists preview_user_ids uuid[] not null default '{}';

comment on column public.programs.preview_user_ids is
  'When non-empty, only these accounts can see the program and its lessons. Empty keeps preview_user_id and the is_dev preview gate. Used for review packs that must stay hidden from everyone else.';

-- Zoe Goals review pack: visible only to the three named review accounts.
update public.programs
set
  preview_user_ids = coalesce((
    select array_agg(u.id order by u.email)
    from auth.users u
    where lower(u.email) in (
      'rkumar875675@gmail.com',
      'trentonsandler@gmail.com',
      'powitzky.gyp@gmail.com'
    )
  ), '{}'),
  production_ready = false,
  published = true,
  preview_user_id = null
where program_key = 'build-your-mental-edge-goals';

update public.lessons
set production_ready = false,
    published = true
where program_id in (
  select id from public.programs where program_key = 'build-your-mental-edge-goals'
);
