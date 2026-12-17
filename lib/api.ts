"use client";
// Thin fetch wrapper: JSON in/out, cookies, one silent refresh on 401, readable errors.

export class ApiClientError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  refreshing ??= fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => { refreshing = null; }, 0));
  return refreshing;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal; noRefresh?: boolean; keepalive?: boolean } = {}): Promise<T> {
  const doFetch = () => fetch(path, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
    signal: opts.signal,
    keepalive: opts.keepalive,
    cache: "no-store",
  });
  let res = await doFetch();
  if (res.status === 401 && !opts.noRefresh && !path.startsWith("/api/auth/")) {
    if (await tryRefresh()) res = await doFetch();
    else {
      if (typeof window !== "undefined" && !location.pathname.startsWith("/login") && !location.pathname.startsWith("/register")) {
        location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
      }
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiClientError(res.status, data?.error || `Lỗi ${res.status}`, data?.code);
  return data as T;
}

export const shelfApi = (shelfId: string) => `/api/shelves/${shelfId}`;
