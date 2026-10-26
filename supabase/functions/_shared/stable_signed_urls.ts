import type { createServiceClient } from "./supabase.ts";

const SIGNED_URL_TTL_SEC = 3600;

/**
 * Signed URLs for storage paths, reused from `audio_url_cache` while they
 * still have `minRemainingSec` of life. Reuse keeps URLs stable across
 * requests so device image caches and the Storage CDN actually hit.
 * Misses are signed in one batch call and written back. Never throws: on any
 * cache failure it falls back to fresh signing; unsignable paths are omitted.
 */
export async function getStableSignedUrls(
  supabase: ReturnType<typeof createServiceClient>,
  bucket: string,
  paths: string[],
  minRemainingSec: number,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return out;

  try {
    const cutoff = new Date(Date.now() + minRemainingSec * 1000).toISOString();
    const { data, error } = await supabase
      .from("audio_url_cache")
      .select("path, signed_url")
      .in("path", unique)
      .gt("expires_at", cutoff);
    if (!error) {
      for (const row of (data ?? []) as Array<{ path: string; signed_url: string }>) {
        out.set(row.path, row.signed_url);
      }
    }
  } catch (e) {
    console.error("[stable_signed_urls] cache read threw:", e);
  }

  const misses = unique.filter((p) => !out.has(p));
  if (misses.length === 0) return out;

  const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_SEC * 1000).toISOString();
  const { data: signed, error: signErr } = await supabase.storage
    .from(bucket)
    .createSignedUrls(misses, SIGNED_URL_TTL_SEC);
  if (signErr) {
    console.error("[stable_signed_urls] batch sign failed:", signErr);
    return out;
  }

  const rows: Array<{ path: string; signed_url: string; expires_at: string }> = [];
  for (const s of signed ?? []) {
    if (s.path && s.signedUrl && !s.error) {
      out.set(s.path, s.signedUrl);
      rows.push({ path: s.path, signed_url: s.signedUrl, expires_at: expiresAt });
    }
  }
  if (rows.length > 0) {
    try {
      const { error } = await supabase.from("audio_url_cache").upsert(rows, { onConflict: "path" });
      if (error) console.error("[stable_signed_urls] cache upsert failed:", error);
    } catch (e) {
      console.error("[stable_signed_urls] cache upsert threw:", e);
    }
  }
  return out;
}
