-- Adds Zoe Road tables. See docs/PRD_zoe_road.md section 9. Additive only.

-- Meets first: road_profiles.big_meet_id references this table.

create table public.road_meets (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  kind         text        not null default 'meet' check (kind in ('meet', 'time_trial')),
  name         text        check (name is null or char_length(name) between 1 and 80),
  meet_date    date        not null,
  result       text        check (result is null or result in ('great', 'not_my_best', 'bad')),
  went_well    text        check (went_well is null or char_length(went_well) <= 2000),
  was_hard     text        check (was_hard is null or char_length(was_hard) <= 2000),
  reflected_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index idx_road_meets_user_meet_date
  on public.road_meets (user_id, meet_date);

create trigger set_road_meets_updated_at
  before update on public.road_meets
  for each row
  execute function public.set_updated_at();

comment on table public.road_meets is
  'Meets and time trials for one Zoe Road user, including an optional post-race reflection.';

create table public.road_profiles (
  user_id            uuid        primary key references public.profiles (id) on delete cascade,
  status             text        not null check (status in ('active', 'declined')),
  source             text        check (source is null or source in ('onboarding', 'migrated', 'switched')),
  started_local_date date,
  event_group        text        check (event_group is null or event_group in ('cross_country', 'track_distance', 'marathon_beyond', 'for_the_love')),
  event              text        check (event is null or char_length(event) <= 40),
  level              text        check (level is null or level in ('high_school', 'college', 'adult')),
  health             text        check (health is null or health in ('healthy', 'injured')),
  transition         boolean,
  hard_days          smallint[]  check (hard_days is null or hard_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  struggle_area      text        check (struggle_area is null or struggle_area in ('before_races', 'during_races', 'believing', 'training_life')),
  struggles          text[]      not null default '{}' check (cardinality(struggles) <= 2),
  weak_topics        text[]      not null default '{}' check (cardinality(weak_topics) <= 2),
  big_meet_id        uuid        references public.road_meets (id) on delete set null,
  finish_setup_done  boolean     not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (status <> 'active' or (source is not null and started_local_date is not null))
);

create trigger set_road_profiles_updated_at
  before update on public.road_profiles
  for each row
  execute function public.set_updated_at();

comment on table public.road_profiles is
  'One Zoe Road row per user: status, setup answers, and the biggest meet.';

create table public.road_answers (
  id                    uuid        primary key default gen_random_uuid(),
  user_id               uuid        not null references public.profiles (id) on delete cascade,
  lesson_id             uuid        not null references public.lessons (id) on delete cascade,
  block_index           smallint    not null check (block_index between 0 and 99),
  block_type            text        not null check (char_length(block_type) <= 40),
  answer                text        not null check (char_length(answer) between 1 and 4000),
  completion_local_date date        not null,
  created_at            timestamptz not null default now(),
  unique (user_id, lesson_id, block_index, completion_local_date)
);

create index idx_road_answers_user_local_date
  on public.road_answers (user_id, completion_local_date);

comment on table public.road_answers is
  'Per-question answers from Zoe Road lessons, one row per user, lesson block, and local date.';

-- Service-role only. RLS with no client policies, and no grants to app roles
-- (same access shape as the email-sequence tables).
alter table public.road_meets    enable row level security;
alter table public.road_profiles enable row level security;
alter table public.road_answers  enable row level security;

revoke all on table
  public.road_meets,
  public.road_profiles,
  public.road_answers
from anon, authenticated;

-- Rollout switch. Off for everyone; metadata.tester_ids still see the road.
insert into public.feature_flags (key, enabled, metadata)
values (
  'zoe_road',
  false,
  jsonb_build_object(
    'tester_ids',
    coalesce(
      (select jsonb_agg(u.id) from auth.users u where lower(u.email) = 'rkumar875675@gmail.com'),
      '[]'::jsonb
    )
  )
)
on conflict (key) do nothing;
