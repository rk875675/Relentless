-- Days a Zoe Road athlete has done, with the lesson the road showed that day. The road is re-planned
-- from Day 1 on every read, so a later change (Finish your road, a meet, a post-race answer, a new
-- engine) could otherwise re-plan a day that is already done. See docs/PRD_zoe_road.md section 4.
-- Additive only.

create table public.road_done_days (
  user_id       uuid        not null references public.road_profiles (user_id) on delete cascade,
  local_date    date        not null,
  lesson_number smallint    not null check (lesson_number between 1 and 100),
  kind          text        not null check (kind in ('first', 'race', 'weekly', 'rating', 'personal', 'subject', 'swap')),
  created_at    timestamptz not null default now(),
  primary key (user_id, local_date)
);

comment on table public.road_done_days is
  'One row per day a Zoe Road athlete completed that day''s lesson: the lesson and kind the road showed.';

-- Service-role only, like the other road tables.
alter table public.road_done_days enable row level security;

revoke all on table public.road_done_days from anon, authenticated;
