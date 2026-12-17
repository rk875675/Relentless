-- Publish Mike Cila's "The building blocks of mental performance training
-- (The First Steps)" pack. Loaded with production_ready = false, and
-- preview_user_id let one account listen early. Content is ready; flip the
-- gate and clear that grant so every entitled user can see the pack.

begin;

update public.programs
   set production_ready = true,
       preview_user_id = null
 where id = '0cd454ec-645f-4685-90d3-cbaa31c1dfb9'
   and program_key = 'the-building-blocks-of-mental-performance-training-the-first-steps';

update public.lessons
   set production_ready = true
 where program_id = '0cd454ec-645f-4685-90d3-cbaa31c1dfb9';

commit;
