-- 3-day annual (com.relentless.annual.c) can be sold beside annual.b.
-- A subscriber on that SKU needs their own signed promotional offer.
-- Invitee offer codes stay on annual.b (live_products.annual is unchanged)
-- until a TEAMMATE20_ANNUAL_C code pool is loaded.

update public.feature_flags
   set metadata = jsonb_set(
         coalesce(metadata, '{}'::jsonb),
         '{sharer_offers,com.relentless.annual.c}',
         '"SHARER20_ANNUAL_C"'::jsonb,
         true
       )
 where key = 'referral_offer_enabled'
   and coalesce(metadata -> 'sharer_offers' ->> 'com.relentless.annual.c', '')
       is distinct from 'SHARER20_ANNUAL_C';
