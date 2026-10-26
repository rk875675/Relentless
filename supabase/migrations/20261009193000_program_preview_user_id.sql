-- Optional single-user preview lock. Null preserves the is_dev preview gate.
-- When set, only that user can see the program and its lessons (list, detail,
-- and select), including other is_dev accounts.

alter table public.programs
  add column if not exists preview_user_id uuid references public.profiles (id);

comment on column public.programs.preview_user_id is
  'When set, this program and its lessons are served only to this user. Null keeps the normal is_dev preview gate for production_ready = false. Clear this when the pack is released.';
