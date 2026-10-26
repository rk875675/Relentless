-- Publish Dr. Pip's "The Power of Self-Talk" pack.
-- Program + all 3 lessons were loaded with production_ready = false (preview
-- gate). Content has been reviewed; flip the gate so non–is_dev users can see
-- the pack in catalog / enroll / play.

begin;

update public.programs
   set production_ready = true
 where id = 'c0be41c1-e30f-42f0-aa5e-fa1b08ef5091'
   and program_key = 'the-power-of-self-talk';

update public.lessons
   set production_ready = true
 where program_id = 'c0be41c1-e30f-42f0-aa5e-fa1b08ef5091';

commit;
