-- Email sequences: the four sequences and their first drafts.
-- Every sequence starts disabled. Copy changes after this are made in the
-- table directly; each change bumps the step's version and keeps the old one
-- in email_sequence_step_history.
--
-- Facts used in the copy (checked 31 Oct 2026): lessons usually run 2 to 5
-- minutes; Race Day Ready (Zoe Frank) is a two-week program about turning
-- race-day nerves into fuel; Race Ready (James Goodall) is for middle-distance
-- and distance runners; From Nerves to Power (Dr. Pip) is three lessons on
-- working with nerves. Program and coach counts are filled in live.
-- The offer emails assume the App Store offer is 20% off one period with no
-- end date. Change offer_discount_label and the copy if the offer differs.

insert into public.email_sequences
  (key, name, description, entry_rule, priority, reply_to, outcome_window_anchor, outcome_window_hours)
values
  ('signed_up_no_subscription',
   'Signed up, didn''t subscribe',
   'Made an account but never started a trial, bought, or got promo access. Win: starts a trial or subscribes within 14 days.',
   'signed_up_no_subscription', 10, null, 'trigger', 336),
  ('trial_canceled',
   'Canceled during the free trial',
   'Turned off renewal during a free trial or a free offer month, with access left. Win: turns renewal back on before access ends.',
   'trial_canceled', 30, 'admin@relentlesstough.com', 'access_end', 0),
  ('paid_canceled',
   'Canceled a paid plan',
   'Turned off renewal on a paid plan, with access left. Win: turns renewal back on before access ends.',
   'paid_canceled', 30, 'admin@relentlesstough.com', 'access_end', 0),
  ('access_ended',
   'After access ends',
   'An Apple free trial or plan ran out. Win: subscribes again within 30 days.',
   'access_ended', 40, null, 'trigger', 720);

insert into public.email_sequence_steps
  (sequence_key, position, label, anchor, offset_hours, skip_if_late_hours,
   must_send_before_access_end, requires_offer_code,
   subject, preheader, body, button_label, button_target, feedback_options)
values

-- ---------------------------------------------------------------------------
-- Signed up, didn't subscribe
-- ---------------------------------------------------------------------------

('signed_up_no_subscription', 1, 'Welcome, start the free trial', 'trigger', 1, 24, false, false,
 $s$Your Relentless account is ready$s$,
 $s$Here's what your free trial includes.$s$,
 $b$Hi {{first_name|there}},

Thanks for making a Relentless account. You haven't started your free trial yet, so here's a quick look at what it includes.

Relentless is mental training for athletes. Each lesson is short, usually 2 to 5 minutes. A coach talks you through an idea, and then you do an exercise with it, like box breathing or a body scan.

{{#is_runner}}Since you run, two good places to start are Race Day Ready from Zoe Frank and Race Ready from James Goodall. Both were made for runners getting ready to race.{{/is_runner}}{{^is_runner}}There are {{program_count}} programs in the app right now, and each one is built around a specific problem, like nerves before competition or negative self-talk.{{/is_runner}}

You can start the free trial in the app and cancel anytime in your Apple account before it ends.$b$,
 'Start my free trial', 'app', null),

('signed_up_no_subscription', 2, 'What a lesson is like', 'trigger', 48, 36, false, false,
 $s$What a Relentless lesson is like$s$,
 $s$A few minutes with a coach, then an exercise.$s$,
 $b$Hi {{first_name|there}},

Here's what Relentless looks like day to day. You open a lesson, listen to a short voiceover from a coach, and then do the exercise that goes with it. Most lessons take a few minutes, so they fit before practice or the night before a race or game.

{{#race_when}}You told us your next competition is {{race_when}}, which leaves time to get a few lessons in before it.{{/race_when}}

The programs come from mental performance coaches like Grant Chiasson and Dr. Pip, and the free trial gives you access to all of them.$b$,
 'Start my free trial', 'app', null),

('signed_up_no_subscription', 3, 'Low-pressure last nudge', 'trigger', 120, 48, false, false,
 $s$Not sure if Relentless is for you?$s$,
 $s$The free trial is the easiest way to find out.$s$,
 $b$Hi {{first_name|there}},

If you're not sure whether mental training is for you, the free trial is the easiest way to find out. Try a few lessons, and if it isn't helping, cancel in your Apple account before the trial ends and you won't be charged.

{{#is_runner}}Race Day Ready is a good place to start. It's a two-week program from Zoe Frank about turning race-day nerves into fuel and building a routine for before and after you race.{{/is_runner}}{{^is_runner}}From Nerves to Power is a good place to start. It's three lessons from Dr. Pip about working with nerves instead of against them.{{/is_runner}}$b$,
 'Start my free trial', 'app', null),

-- ---------------------------------------------------------------------------
-- Canceled during the free trial (replies go to admin@relentlesstough.com)
-- ---------------------------------------------------------------------------

('trial_canceled', 1, 'Still have access, and why did you cancel', 'trigger', 1, 24, true, false,
 $s$You still have Relentless until {{access_end_short}}$s$,
 $s$You won't be charged, and your access isn't over yet.$s$,
 $b$Hi {{first_name|there}},

Your free trial won't turn into a paid plan, so you won't be charged. You still have full access until {{access_end_date}}, so there's time to get more out of it.

{{#lessons_done}}You've done {{lessons_label}} so far{{#program_name}}, and the next one in {{program_name}} is ready for you{{/program_name}}.{{/lessons_done}}{{^lessons_done}}If you haven't tried a lesson yet, start with the first one in your program. It only takes a few minutes.{{/lessons_done}}

We'd also like to know why you canceled. Tap one answer below, or reply with a sentence if you want to tell us more.$b$,
 'Open Relentless', 'app',
 '[{"key": "just_trying", "label": "I only wanted to try it"},
   {"key": "price", "label": "It costs too much"},
   {"key": "no_time", "label": "I didn''t have time to use it"},
   {"key": "not_expected", "label": "It wasn''t what I expected"},
   {"key": "other", "label": "Something else"}]'::jsonb),

('trial_canceled', 2, 'Trial ends tomorrow', 'access_end', -24, 12, true, false,
 $s$Your Relentless trial ends {{access_end_relative}}$s$,
 $s$Turn renewal back on if you want to keep going.$s$,
 $b$Hi {{first_name|there}},

Your free trial ends {{access_end_relative}}. After that, your lessons and programs will be locked, but your account and progress stay saved.

If you want to keep going, you can turn renewal back on in your Apple subscriptions. Your {{#plan}}{{plan}} {{/plan}}plan would start on {{access_end_date}}, and you can still cancel anytime.$b$,
 'Turn renewal back on', 'manage_subscription', null),

-- ---------------------------------------------------------------------------
-- Canceled a paid plan (replies go to admin@relentlesstough.com)
-- ---------------------------------------------------------------------------

('paid_canceled', 1, 'Plan canceled, and why did you cancel', 'trigger', 1, 48, true, false,
 $s$Your Relentless plan won't renew$s$,
 $s$You still have full access until {{access_end_short}}.$s$,
 $b$Hi {{first_name|there}},

Your {{#plan}}{{plan}} {{/plan}}plan is canceled, so you won't be charged again. You still have full access until {{access_end_date}}.

{{#lessons_done}}You've finished {{lessons_label}} with Relentless, and we appreciate you putting in that work.{{/lessons_done}}

Could you tell us why you canceled? Tap one answer below, or reply with a sentence if you want to say more. Your answer helps us decide what to improve.$b$,
 null, null,
 '[{"key": "price", "label": "It costs too much"},
   {"key": "not_using", "label": "I wasn''t using it enough"},
   {"key": "not_helping", "label": "It wasn''t helping me"},
   {"key": "taking_break", "label": "I''m taking a break from my sport"},
   {"key": "other", "label": "Something else"}]'::jsonb),

('paid_canceled', 2, 'Access ends in 3 days', 'access_end', -72, 48, true, false,
 $s$Your Relentless plan ends {{access_end_relative}}$s$,
 $s$Turn renewal back on to keep your plan going.$s$,
 $b$Hi {{first_name|there}},

Your {{#plan}}{{plan}} {{/plan}}plan ends {{access_end_relative}}. After that, your lessons and programs will be locked, but your account and progress stay saved.

If you'd like to keep training with Relentless, you can turn renewal back on in your Apple subscriptions and your plan will continue from {{access_end_date}}.{{#program_name}} You'd pick up {{program_name}} right where you left off.{{/program_name}}$b$,
 'Turn renewal back on', 'manage_subscription', null),

-- ---------------------------------------------------------------------------
-- After access ends (the discount only appears here, never while access is left)
-- ---------------------------------------------------------------------------

('access_ended', 1, 'Access ended', 'trigger', 24, 72, false, false,
 $s$Your Relentless access has ended$s$,
 $s$Your account and progress are still saved.$s$,
 $b$Hi {{first_name|there}},

Your {{#trial_only}}free trial{{/trial_only}}{{^trial_only}}{{#plan}}{{plan}} {{/plan}}plan{{/trial_only}} ended on {{access_end_date}}, so your lessons are locked for now. Your account and progress are still saved{{#lessons_done}}, including the {{lessons_label}} you finished{{/lessons_done}}.

There are {{program_count}} programs in the app right now from {{coach_count}} coaches.{{#is_runner}} If you have a race coming up, Race Day Ready and Race Ready were both made for runners.{{/is_runner}}$b$,
 'Open Relentless', 'app', null),

('access_ended', 2, 'Come-back offer', 'trigger', 96, 72, false, true,
 $s${{offer_discount}} if you come back to Relentless$s$,
 $s$Use code {{offer_code}} on your first {{offer_period}} back.$s$,
 $b$Hi {{first_name|there}},

If you'd like to come back, here's {{offer_discount}} your first {{offer_period}} with the code {{offer_code}}.

Tap the button below and the App Store will open with the code already filled in. After the first {{offer_period}}, your plan renews at the regular price, and you can cancel anytime in your Apple account.$b$,
 'Redeem {{offer_discount}}', 'redeem_offer', null),

('access_ended', 3, 'Offer reminder', 'trigger', 240, 96, false, true,
 $s$Your {{offer_discount}} code still works$s$,
 $s$Code {{offer_code}} is good whenever you're ready.$s$,
 $b$Hi {{first_name|there}},

Your code {{offer_code}} still gets you {{offer_discount}} your first {{offer_period}} back, whenever you're ready to use it.

{{#is_runner}}If you have a race coming up, Race Day Ready from Zoe Frank is a two-week program about turning race-day nerves into fuel.{{/is_runner}}{{^is_runner}}If you have a big competition coming up, From Nerves to Power from Dr. Pip is three lessons about working with nerves instead of against them.{{/is_runner}}$b$,
 'Redeem {{offer_discount}}', 'redeem_offer', null);
