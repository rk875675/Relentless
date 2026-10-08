-- A lifetime promo.relentless code may replace a live Apple (or dated promo)
-- grant on the same account. Paying ambassadors keep their lessons and journal.
-- months_free stays blocked while access is live. A second lifetime grant is
-- also blocked. original_transaction_id is still cleared so Apple webhooks
-- matched by that id cannot flip the row back.

create or replace function public.redeem_promo_code(p_code text, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code            public.promo_codes%rowtype;
  v_creator         public.creators%rowtype;
  v_existing        public.promo_code_redemptions%rowtype;
  v_ent_status      text;
  v_ent_source      text;
  v_ent_expires_at  timestamptz;
  v_new_expires_at  timestamptz;
begin
  select * into v_code
  from public.promo_codes
  where lower(code) = lower(trim(p_code))
  for update;

  if not found then
    return jsonb_build_object('result', 'invalid');
  end if;

  select * into v_creator from public.creators where id = v_code.creator_id;

  if not v_code.active
     or not coalesce(v_creator.active, false)
     or (v_code.expires_at is not null and v_code.expires_at < now()) then
    return jsonb_build_object('result', 'invalid');
  end if;

  -- Idempotent replay: this user already redeemed this code.
  select * into v_existing
  from public.promo_code_redemptions
  where promo_code_id = v_code.id and user_id = p_user_id;

  if found then
    return jsonb_build_object(
      'result', 'already_redeemed',
      'code', v_code.code,
      'type', v_code.type,
      'months', v_code.months,
      'creator_name', v_creator.name,
      'creator_slug', v_creator.slug,
      'expires_at', v_existing.entitlement_expires_at
    );
  end if;

  -- Deletion-proof cap: redemption_count is read from the row locked above, so
  -- a deleted account's redemption still occupies its slot forever.
  if v_code.max_redemptions is not null
     and v_code.redemption_count >= v_code.max_redemptions then
    return jsonb_build_object('result', 'fully_redeemed');
  end if;

  select status, source, expires_at
    into v_ent_status, v_ent_source, v_ent_expires_at
  from public.entitlements
  where user_id = p_user_id
  for update;

  -- Live access still blocks months_free, and blocks another lifetime code
  -- once this account already holds a lifetime promo grant.
  if v_ent_status in ('trial', 'active')
     and (v_ent_expires_at is null or v_ent_expires_at > now())
     and (
       v_code.type is distinct from 'lifetime'
       or (
         v_ent_source = 'promo'
         and v_ent_status = 'active'
         and v_ent_expires_at is null
       )
     ) then
    return jsonb_build_object('result', 'already_entitled');
  end if;

  if v_code.type = 'months_free' then
    v_new_expires_at := now() + make_interval(months => v_code.months);
  else
    v_new_expires_at := null; -- lifetime
  end if;

  insert into public.promo_code_redemptions (promo_code_id, user_id, entitlement_expires_at)
  values (v_code.id, p_user_id, v_new_expires_at);

  -- Counted even for uncapped codes so the admin total reflects real lifetime
  -- usage rather than currently-live accounts.
  update public.promo_codes
  set redemption_count = redemption_count + 1
  where id = v_code.id;

  -- original_transaction_id is cleared so the Apple webhook (matched by that
  -- id) can never flip a promo grant based on an old Apple subscription.
  insert into public.entitlements
    (user_id, status, source, product_id, original_transaction_id, starts_at, expires_at, updated_at)
  values
    (p_user_id, 'active', 'promo', null, null, now(), v_new_expires_at, now())
  on conflict (user_id) do update set
    status = excluded.status,
    source = excluded.source,
    product_id = excluded.product_id,
    original_transaction_id = excluded.original_transaction_id,
    starts_at = excluded.starts_at,
    expires_at = excluded.expires_at,
    updated_at = excluded.updated_at;

  insert into public.entitlement_events (user_id, event_type, metadata)
  values (
    p_user_id,
    'promo_redeemed',
    jsonb_build_object(
      'promo_code', v_code.code,
      'promo_code_id', v_code.id,
      'promo_code_type', v_code.type,
      'months', v_code.months,
      'creator_slug', v_creator.slug,
      'expires_at', v_new_expires_at,
      'previous_status', v_ent_status,
      'previous_source', v_ent_source
    )
  );

  return jsonb_build_object(
    'result', 'redeemed',
    'code', v_code.code,
    'type', v_code.type,
    'months', v_code.months,
    'creator_name', v_creator.name,
    'creator_slug', v_creator.slug,
    'expires_at', v_new_expires_at
  );
end;
$$;

revoke execute on function public.redeem_promo_code(text, uuid) from public;
revoke execute on function public.redeem_promo_code(text, uuid) from anon;
revoke execute on function public.redeem_promo_code(text, uuid) from authenticated;
grant execute on function public.redeem_promo_code(text, uuid) to service_role;

-- Apple entitlement writes (restore and App Store Server Notifications) go
-- through this function so a lifetime promo cannot be overwritten. The row
-- lock makes the check and the write one step: a redeem that commits first
-- wins, and a later Apple result returns kept_lifetime instead of flipping
-- the account back to a subscription that will expire.
--
-- Returns: updated | inserted | kept_lifetime

create or replace function public.apply_apple_entitlement(
  p_user_id uuid,
  p_status text,
  p_product_id text,
  p_write_product_id boolean,
  p_original_transaction_id text,
  p_set_original_transaction_id boolean,
  p_expires_at timestamptz,
  p_reset_starts_at boolean,
  p_set_renewal boolean,
  p_auto_renew_status smallint,
  p_renewal_product_id text,
  p_renewal_offer_identifier text,
  p_renewal_offer_type smallint
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text;
  v_status text;
  v_expires timestamptz;
begin
  select source, status, expires_at
    into v_source, v_status, v_expires
  from public.entitlements
  where user_id = p_user_id
  for update;

  if found
     and v_source = 'promo'
     and v_status = 'active'
     and v_expires is null then
    return 'kept_lifetime';
  end if;

  if not found then
    insert into public.entitlements (
      user_id, status, source, product_id, original_transaction_id,
      starts_at, expires_at, updated_at,
      auto_renew_status, renewal_product_id,
      renewal_offer_identifier, renewal_offer_type
    ) values (
      p_user_id,
      p_status,
      'apple',
      case when p_write_product_id then p_product_id else null end,
      case when p_set_original_transaction_id then p_original_transaction_id else null end,
      case when p_reset_starts_at then now() else null end,
      p_expires_at,
      now(),
      case when p_set_renewal then p_auto_renew_status else null end,
      case when p_set_renewal then p_renewal_product_id else null end,
      case when p_set_renewal then p_renewal_offer_identifier else null end,
      case when p_set_renewal then p_renewal_offer_type else null end
    );
    return 'inserted';
  end if;

  update public.entitlements set
    status = p_status,
    source = 'apple',
    product_id = case when p_write_product_id then p_product_id else product_id end,
    original_transaction_id = case
      when p_set_original_transaction_id then p_original_transaction_id
      else original_transaction_id
    end,
    starts_at = case when p_reset_starts_at then now() else starts_at end,
    expires_at = p_expires_at,
    updated_at = now(),
    auto_renew_status = case when p_set_renewal then p_auto_renew_status else auto_renew_status end,
    renewal_product_id = case when p_set_renewal then p_renewal_product_id else renewal_product_id end,
    renewal_offer_identifier = case
      when p_set_renewal then p_renewal_offer_identifier
      else renewal_offer_identifier
    end,
    renewal_offer_type = case when p_set_renewal then p_renewal_offer_type else renewal_offer_type end
  where user_id = p_user_id;

  return 'updated';
end;
$$;

revoke execute on function public.apply_apple_entitlement(uuid, text, text, boolean, text, boolean, timestamptz, boolean, boolean, smallint, text, text, smallint) from public;
revoke execute on function public.apply_apple_entitlement(uuid, text, text, boolean, text, boolean, timestamptz, boolean, boolean, smallint, text, text, smallint) from anon;
revoke execute on function public.apply_apple_entitlement(uuid, text, text, boolean, text, boolean, timestamptz, boolean, boolean, smallint, text, text, smallint) from authenticated;
grant execute on function public.apply_apple_entitlement(uuid, text, text, boolean, text, boolean, timestamptz, boolean, boolean, smallint, text, text, smallint) to service_role;
