-- Mock Zoe Road lessons: one MAC tag each, rotating mindfulness, acceptance,
-- commitment by sequence, instead of all three. With all three tags the plan
-- screen's projected R Score reached 100 within about 9 days, which real lessons
-- (usually one tag) never would. Mock data only; real lessons replace these rows.

begin;

delete from public.lesson_categories c
using public.lessons l
where l.id = c.lesson_id
  and l.program_id = '54a672c5-8b06-532a-bb6b-dd4c0efcf302';

insert into public.lesson_categories (lesson_id, category)
select l.id, (array['commitment', 'mindfulness', 'acceptance'])[(l.sequence % 3) + 1]
from public.lessons l
where l.program_id = '54a672c5-8b06-532a-bb6b-dd4c0efcf302';

commit;
