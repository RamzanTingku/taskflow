"use client";
import { api, json } from "./api";

export type PushState = "unsupported" | "unavailable" | "denied" | "on" | "off";

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function registerWorker() {
  if (!supported()) return null;
  return navigator.serviceWorker.register("/sw.js");
}

/** Where browser push stands for this device. "unavailable" = the server has no VAPID keys. */
export async function pushState(): Promise<PushState> {
  if (!supported()) return "unsupported";
  const { publicKey } = await api<{ publicKey: string | null }>("/push/vapid-key");
  if (!publicKey) return "unavailable";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? "on" : "off";
}

export async function enablePush(): Promise<PushState> {
  const { publicKey } = await api<{ publicKey: string | null }>("/push/vapid-key");
  if (!publicKey) return "unavailable";
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const reg = (await registerWorker())!;
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  await api("/push/web", { method: "POST", ...json(sub.toJSON()) });
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await api("/push/web/unsubscribe", { method: "POST", ...json({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe();
  }
  return "off";
}

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
