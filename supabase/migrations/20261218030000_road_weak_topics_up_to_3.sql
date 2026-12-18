-- Road onboarding: athletes can pick up to 3 weakest topics (was 2).

begin;

alter table public.road_profiles drop constraint road_profiles_weak_topics_check;
alter table public.road_profiles
  add constraint road_profiles_weak_topics_check check (cardinality(weak_topics) <= 3);

commit;
