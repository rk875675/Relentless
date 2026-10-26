import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkRateLimit, type RateLimitClass } from "./ratelimit.ts";
import { requireEntitlement } from "./entitlement.ts";

export type GuardResult =
  | { ok: true }
  | { ok: false; response: Response };

/**
 * Rate limit + entitlement for an authenticated request, run concurrently
 * (they are independent) to save a round trip. Same outcome precedence as
 * running them in sequence: a rate-limit rejection wins over an entitlement
 * one.
 */
export async function guardRequest(
  supabase: SupabaseClient,
  userId: string,
  requestId: string,
  limitClass: RateLimitClass,
): Promise<GuardResult> {
  const [rl, entitlement] = await Promise.all([
    checkRateLimit(userId, requestId, limitClass),
    requireEntitlement(supabase, userId, requestId),
  ]);
  if (!rl.ok) return rl;
  if (!entitlement.ok) return entitlement;
  return { ok: true };
}
