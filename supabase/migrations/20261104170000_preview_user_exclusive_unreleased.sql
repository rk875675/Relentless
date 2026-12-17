-- An unpublished pack with preview_user_id set is visible only to that
-- account. Other is_dev accounts do not see it. A live pack with
-- preview_user_id set is unchanged: hidden from other non-dev accounts,
-- still visible to is_dev. Null keeps the normal is_dev preview gate.

comment on column public.programs.preview_user_id is
  'When set on a pack that is not production_ready, only this account can see the program and its lessons. Other accounts, including other is_dev accounts, cannot. When set on a live pack, other non-dev accounts cannot see it and is_dev accounts still can. Null keeps the normal is_dev preview gate for production_ready = false. Clear this when the pack is released.';
