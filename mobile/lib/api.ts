import { supabase } from './supabase';
import { getDeviceLocalCalendarYmd } from './device-calendar';

const BASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';

let _cachedToken: string | null = null;
let _tokenGen = 0;
let _inflightGen = 0;

export function setApiToken(token: string | null) {
  if (token === _cachedToken) return;
  _cachedToken = token;
  _tokenGen += 1;
  clearInflightGets();
}

type ApiResult<T> = {
  data: T | null;
  error: string | null;
  errorCode?: string | null;
  rawBody?: Record<string, unknown>;
};

const inflightGets = new Map<string, Promise<ApiResult<unknown>>>();

/** Drop tracked in-flight GETs so post-mutation/pull-refresh reads never reuse stale work. */
export function clearInflightGets(): void {
  _inflightGen += 1;
  inflightGets.clear();
}

function extraHeaderKey(headers?: Record<string, string>): string {
  if (!headers) return '';
  return Object.keys(headers)
    .sort()
    .map((key) => `${key}:${headers[key]}`)
    .join('|');
}

export function apiFetch<T = unknown>(
  path: string,
  options?: { method?: string; body?: unknown; headers?: Record<string, string> },
): Promise<ApiResult<T>> {
  const method = options?.method ?? 'GET';
  if (method !== 'GET') {
    clearInflightGets();
  }
  const dedupeKey =
    method === 'GET' && options?.body == null
      ? `${_tokenGen}\n${_inflightGen}\n${getDeviceLocalCalendarYmd()}\n${path}\n${extraHeaderKey(options?.headers)}`
      : null;
  if (dedupeKey) {
    const existing = inflightGets.get(dedupeKey);
    if (existing) return existing as Promise<ApiResult<T>>;
  }

  const promise = apiFetchInner<T>(path, options);
  if (dedupeKey) {
    inflightGets.set(dedupeKey, promise as Promise<ApiResult<unknown>>);
    void promise.finally(() => {
      if (inflightGets.get(dedupeKey) === promise) inflightGets.delete(dedupeKey);
    });
  }
  return promise;
}

async function apiFetchInner<T>(
  path: string,
  options?: { method?: string; body?: unknown; headers?: Record<string, string> },
): Promise<ApiResult<T>> {
  let token = _cachedToken;

  if (!token) {
    const { data: { session } } = await supabase.auth.getSession();
    token = session?.access_token ?? null;
  }

  if (!token) {
    return { data: null, error: 'Not authenticated', errorCode: null };
  }

  const method = options?.method ?? 'GET';
  const url = `${BASE_URL}/functions/v1${path}`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'X-Local-Date': getDeviceLocalCalendarYmd(),
    ...options?.headers,
  };

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: options?.body ? JSON.stringify(options.body) : undefined,
      cache: 'default',
    });
  } catch {
    return { data: null, error: 'Could not connect. Check your internet and try again.', errorCode: 'NETWORK_ERROR' };
  }

  let json: Record<string, unknown>;
  try {
    json = await res.json();
  } catch {
    return { data: null, error: 'Something went wrong. Please try again.', errorCode: 'SERVER_ERROR' };
  }

  if (!res.ok) {
    const code =
      typeof json?.error === 'object' && json.error !== null && 'code' in json.error
        ? String((json.error as { code?: unknown }).code)
        : res.status >= 500
          ? 'SERVER_ERROR'
          : null;
    const message =
      typeof json?.error === 'object' && json.error !== null && 'message' in json.error
        ? String((json.error as { message?: unknown }).message)
        : `Request failed (${res.status})`;
    return { data: null, error: message, errorCode: code };
  }

  return { data: json.data !== undefined ? (json.data as T) : (json as unknown as T), error: null, errorCode: null, rawBody: json };
}
