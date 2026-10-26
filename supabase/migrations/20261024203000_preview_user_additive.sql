-- preview_user_id admits one extra account to a pack that is not live yet.
-- is_dev accounts still see that pack. Other accounts do not.
-- Clear the column when the pack is released.

comment on column public.programs.preview_user_id is
  'When set, this account can see the program and its lessons even if production_ready is false. is_dev accounts can still see it. Other accounts cannot. Clear this when the pack is released.';
