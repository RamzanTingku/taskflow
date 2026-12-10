"use client";
import type { AuthTokens, MeDTO } from "@taskflow/shared";

// A trailing slash would make every path "//auth/...", which the API answers with 404.
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").trim().replace(/\/+$/, "");
const KEY = "taskflow.session";

export interface Session extends AuthTokens {
  user: MeDTO;
}

export const session = {
  get(): Session | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  },
  set(s: Session) {
    localStorage.setItem(KEY, JSON.stringify(s));
  },
  clear() {
    localStorage.removeItem(KEY);
  },
  /** Keeps tokens, replaces the cached profile (after /auth/me, a rename, verification). */
  setUser(user: MeDTO) {
    const s = this.get();
    if (s) this.set({ ...s, user });
  },
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

/**
 * Exchanges the refresh token. Safe under concurrency:
 * - one in-flight refresh per tab (shared promise);
 * - across tabs, a Web Lock serialises refreshes, and a tab that finds a newer
 *   token already in localStorage (another tab refreshed) just uses it.
 * `usedAccessToken` is the token that just failed, so we can tell whether a refresh is still needed.
 */
export function refreshSession(usedAccessToken: string | undefined): Promise<boolean> {
  refreshing ??= (async () => {
    const run = async () => {
      const s = session.get();
      if (!s) return false;
      if (usedAccessToken && s.accessToken !== usedAccessToken) return true;
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: s.refreshToken }),
      }).catch(() => null);
      if (res?.ok) {
        session.set({ ...s, ...(await res.json()) });
        return true;
      }
      // Lost a race with another tab? Its fresh session is already stored.
      const now = session.get();
      if (now && now.refreshToken !== s.refreshToken) return true;
      if (res && res.status === 401) session.clear();
      return false;
    };
    return typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request("taskflow-refresh", run)
      : run();
  })().finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

/** Typed fetch against the TaskFlow API with automatic access-token refresh. */
export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const s = session.get();
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(s ? { Authorization: `Bearer ${s.accessToken}` } : {}),
      ...init.headers,
    },
  });
  if (res.status === 401 && retry && s && (await refreshSession(s.accessToken))) return api<T>(path, init, false);
  if (res.status === 401 && !path.startsWith("/auth/")) {
    session.clear();
    if (typeof window !== "undefined" && !location.pathname.startsWith("/login")) location.href = "/login";
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.message ?? res.statusText);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

/**
 * Multipart upload with progress (fetch can't report upload progress, XHR can).
 * Retries once after a token refresh, like `api()`.
 */
export function upload<T>(path: string, file: Blob, name: string, onProgress?: (pct: number) => void, retry = true): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const s = session.get();
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${path}`);
    if (s) xhr.setRequestHeader("Authorization", `Bearer ${s.accessToken}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(new ApiError(0, "Network error"));
    xhr.onload = async () => {
      if (xhr.status === 401 && retry && s && (await refreshSession(s.accessToken))) {
        return upload<T>(path, file, name, onProgress, false).then(resolve, reject);
      }
      let body: { message?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiError(xhr.status, body.message ?? "Upload failed"));
    };
    const fd = new FormData();
    fd.append("file", file, name);
    xhr.send(fd);
  });
}

export function signOut() {
  const s = session.get();
  if (s) void fetch(`${API_URL}/auth/logout`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: s.refreshToken }) }).catch(() => {});
  session.clear();
  location.href = "/login";
}

export interface Providers {
  google: boolean;
  googleWebClientId: string | null;
  /** The server can send email (verification, resets, invites). */
  email: boolean;
}
let providers: Promise<Providers> | null = null;
/** What the server supports; fetched once per page load. */
export function getProviders(): Promise<Providers> {
  providers ??= api<Providers>("/auth/providers", {}, false).catch(() => ({ google: false, googleWebClientId: null, email: false }));
  return providers;
}
