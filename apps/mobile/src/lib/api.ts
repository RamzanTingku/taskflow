import type { AuthTokens, MeDTO } from "@taskflow/shared";
import { storage } from "./storage";

// A trailing slash would make every path "//auth/...", which the API answers with 404.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || "http://localhost:4000").trim().replace(/\/+$/, "");
const KEY = "taskflow.session";

export interface Session extends AuthTokens {
  user: MeDTO;
}

// In-memory copy so synchronous readers (socket auth) don't hit storage.
let current: Session | null = null;
const listeners = new Set<(s: Session | null) => void>();

export const session = {
  async load() {
    const raw = await storage.get(KEY);
    current = raw ? (JSON.parse(raw) as Session) : null;
    return current;
  },
  get: () => current,
  async set(s: Session | null) {
    current = s;
    if (s) await storage.set(KEY, JSON.stringify(s));
    else await storage.remove(KEY);
    listeners.forEach((l) => l(s));
  },
  /** Keeps tokens, replaces the cached profile. */
  async setUser(user: MeDTO) {
    if (current) await this.set({ ...current, user });
  },
  subscribe(fn: (s: Session | null) => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

/** Exchanges the refresh token once, however many requests or sockets ask at the same time. */
export function refreshSession(usedAccessToken: string | undefined): Promise<boolean> {
  refreshing ??= (async () => {
    const s = current;
    if (!s) return false;
    if (usedAccessToken && s.accessToken !== usedAccessToken) return true;
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: s.refreshToken }),
    }).catch(() => null);
    if (!res?.ok) {
      if (res?.status === 401) await session.set(null);
      return false;
    }
    await session.set({ ...s, ...(await res.json()) });
    return true;
  })().finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

/** Typed fetch with one silent token refresh on 401. */
export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const s = current;
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(s ? { Authorization: `Bearer ${s.accessToken}` } : {}),
      ...(init.headers as Record<string, string>),
    },
  });
  if (res.status === 401 && retry && s && (await refreshSession(s.accessToken))) return api<T>(path, init, false);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.message ?? `HTTP ${res.status}`);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const post = <T>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body) });

export const del = (path: string, body?: unknown) => api<void>(path, { method: "DELETE", ...(body !== undefined && { body: JSON.stringify(body) }) });

/** A picked file: a native `uri`, or on web the browser `File`. */
export type UploadFile = { uri: string; name: string; type: string; file?: Blob };

/** Multipart upload with progress (XHR reports upload progress on iOS, Android and web). */
export function upload<T>(path: string, f: UploadFile, onProgress?: (pct: number) => void, retry = true): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const s = current;
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${path}`);
    if (s) xhr.setRequestHeader("Authorization", `Bearer ${s.accessToken}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(new ApiError(0, "Network error"));
    xhr.onload = async () => {
      if (xhr.status === 401 && retry && s && (await refreshSession(s.accessToken))) return upload<T>(path, f, onProgress, false).then(resolve, reject);
      let body: { message?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiError(xhr.status, body.message ?? "Upload failed"));
    };
    const fd = new FormData();
    // React Native's FormData takes {uri, name, type}; the web needs the real Blob.
    if (f.file) fd.append("file", f.file, f.name);
    else fd.append("file", { uri: f.uri, name: f.name, type: f.type } as unknown as Blob);
    xhr.send(fd);
  });
}

export async function signOut() {
  const s = current;
  if (s) void fetch(`${API_URL}/auth/logout`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: s.refreshToken }) }).catch(() => {});
  await session.set(null);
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
