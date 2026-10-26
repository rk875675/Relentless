-- Publish Dr. Pip's "Don't Think About Elephants!" pack.
-- Program + all 4 lessons were loaded with production_ready = false, and
-- preview_user_id let one account listen early. Content is ready; flip the
-- gate and clear that grant so every entitled user can see the pack.

begin;

update public.programs
   set production_ready = true,
       preview_user_id = null
 where id = '981d3542-247d-43aa-b849-985d7f06302a'
   and program_key = 'don-t-think-about-elephants';

update public.lessons
   set production_ready = true
 where program_id = '981d3542-247d-43aa-b849-985d7f06302a';

commit;
