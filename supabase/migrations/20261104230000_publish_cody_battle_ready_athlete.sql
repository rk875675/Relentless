-- Publish Cody Rosenthal's "Battle Ready Athlete" pack.
-- Program + all 7 lessons were loaded with production_ready = false, and
-- preview_user_id let one account listen early. Content is ready; flip the
-- gate and clear that grant so every entitled user can see the pack.

begin;

update public.programs
   set production_ready = true,
       preview_user_id = null
 where id = '3c87de5f-461e-478c-9ae3-531bc5fff907'
   and program_key = 'battle-ready-athlete';

update public.lessons
   set production_ready = true
 where program_id = '3c87de5f-461e-478c-9ae3-531bc5fff907';

commit;
