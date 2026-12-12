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

export interface FieldIssue {
  path: string;
  message: string;
}

/**
 * A failed request, with a message that's safe to show as is.
 * status 0 means the request never got an answer (offline, server unreachable, timed out).
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public issues: FieldIssue[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
  /** No answer from the server, as opposed to an answer that says no. Worth retrying. */
  get network() {
    return this.status === 0;
  }
}

/** How long a request may take. Long enough for a slow upload response, short enough to not hang. */
const TIMEOUT_MS = 30_000;

const OFFLINE = "Can't reach the TaskFlow server. Check your connection, then try again.";
const TIMED_OUT = "The server is taking too long to answer. Try again in a moment.";

const fieldName = (path: string) => {
  const last = path.split(".").pop() ?? "";
  const words = last.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : "";
};

/** Turns an error response into one sentence a person can act on. */
export function messageFor(status: number, body: { message?: unknown; issues?: FieldIssue[] }): string {
  const server = Array.isArray(body.message) ? body.message.join(". ") : typeof body.message === "string" ? body.message : "";
  // Nest's built-in texts ("Not Found", "Cannot GET /x", "Internal server error") aren't for people.
  const generic = !server || /^(cannot \w+ |not found$|forbidden( resource)?$|bad request$|unauthorized$|internal server error$|validation failed$|too many requests|throttlerexception)/i.test(server);
  if (status === 400 && body.issues?.length) {
    const i = body.issues[0]!;
    const f = fieldName(i.path);
    return f ? `${f}: ${i.message}` : i.message;
  }
  if (status === 429) return "Too many attempts. Wait a minute, then try again.";
  if (status === 413) return "That file is too large.";
  if (status === 502 || status === 503 || status === 504) return "The server is restarting or waking up. Try again in a moment.";
  if (status >= 500) return "Something went wrong on the server. Try again in a moment.";
  if (!generic) return server;
  if (status === 401) return "Your session has ended. Sign in again.";
  if (status === 403) return "You don't have permission to do that.";
  if (status === 404) return "Not found. It may have been deleted, or you no longer have access.";
  if (status === 409) return "That conflicts with a change someone else just made. Reload and try again.";
  return "That didn't work. Check what you entered and try again.";
}

/** The message to show for anything caught from an API call. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) return TIMED_OUT;
  if (e instanceof TypeError) return OFFLINE; // fetch's "Failed to fetch"
  return e instanceof Error && e.message ? e.message : "Something went wrong. Try again.";
}

// ---- Requests in flight, for the progress bar ----
let inFlight = 0;
const listeners = new Set<(n: number) => void>();
const setInFlight = (d: number) => {
  inFlight = Math.max(0, inFlight + d);
  listeners.forEach((l) => l(inFlight));
};
export function onActivity(l: (n: number) => void) {
  listeners.add(l);
  l(inFlight);
  return () => void listeners.delete(l);
}

/** fetch with a timeout, counted for the progress bar, and with network failures as ApiError. */
async function send(url: string, init: RequestInit = {}): Promise<Response> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const signal = init.signal && "any" in AbortSignal ? AbortSignal.any([init.signal, timeout]) : (init.signal ?? timeout);
  setInFlight(1);
  try {
    return await fetch(url, { ...init, signal });
  } catch (e) {
    if (init.signal?.aborted) throw e; // the caller cancelled: not an error to show
    throw new ApiError(0, timeout.aborted ? TIMED_OUT : OFFLINE);
  } finally {
    setInFlight(-1);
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
      const res = await send(`${API_URL}/auth/refresh`, {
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
  const res = await send(`${API_URL}${path}`, {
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
    // Proxies answer 502/503 with HTML, so the body may not be JSON.
    const body = (await res.json().catch(() => ({}))) as { message?: unknown; issues?: FieldIssue[] };
    throw new ApiError(res.status, messageFor(res.status, body), body.issues ?? []);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

/** A file from the API as a Blob (attachment previews), with the same auth and refresh as `api()`. */
export async function apiBlob(path: string, retry = true): Promise<Blob> {
  const s = session.get();
  const res = await send(`${API_URL}${path}`, { headers: s ? { Authorization: `Bearer ${s.accessToken}` } : {} });
  if (res.status === 401 && retry && s && (await refreshSession(s.accessToken))) return apiBlob(path, false);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: unknown };
    throw new ApiError(res.status, messageFor(res.status, body));
  }
  return res.blob();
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
    xhr.timeout = 120_000; // uploads get longer than ordinary requests
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    setInFlight(1);
    xhr.onloadend = () => setInFlight(-1);
    xhr.onerror = () => reject(new ApiError(0, OFFLINE));
    xhr.ontimeout = () => reject(new ApiError(0, "The upload took too long. Try a smaller file or a faster connection."));
    xhr.onload = async () => {
      if (xhr.status === 401 && retry && s && (await refreshSession(s.accessToken))) {
        return upload<T>(path, file, name, onProgress, false).then(resolve, reject);
      }
      let body: { message?: unknown; issues?: FieldIssue[] } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiError(xhr.status, messageFor(xhr.status, body), body.issues ?? []));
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
