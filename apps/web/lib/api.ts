"use client";
import type { AuthTokens, UserDTO } from "@taskflow/shared";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const KEY = "taskflow.session";

export interface Session extends AuthTokens {
  user: UserDTO;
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
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

/** Exchanges the refresh token once, even if many requests hit 401 at the same time. */
async function refreshOnce(): Promise<boolean> {
  refreshing ??= (async () => {
    const s = session.get();
    if (!s) return false;
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: s.refreshToken }),
    });
    if (!res.ok) {
      session.clear();
      return false;
    }
    session.set({ ...s, ...(await res.json()) });
    return true;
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
  if (res.status === 401 && retry && s && (await refreshOnce())) return api<T>(path, init, false);
  if (res.status === 401) {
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
