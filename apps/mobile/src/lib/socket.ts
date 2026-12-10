import { WS } from "@taskflow/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, refreshSession, session } from "./api";

/**
 * One authenticated Socket.IO connection for the whole app, shared by every screen.
 * The token is read on each (re)connect; a handshake rejected as `unauthorized`
 * refreshes the session and reconnects. Signing out closes it.
 */
let shared: Socket | null = null;
const subs = new Set<(s: Socket | null) => void>();

function connect() {
  if (shared || !session.get()) return shared;
  let used: string | undefined;
  const s = io(API_URL, {
    transports: ["websocket"],
    auth: (cb) => {
      used = session.get()?.accessToken;
      cb({ token: used });
    },
  });
  s.on("connect_error", async (err) => {
    if (err.message !== "unauthorized") return;
    if (await refreshSession(used)) s.connect();
    else router.replace("/login");
  });
  // Ended from another device, password changed or account deleted.
  s.on(WS.SESSION_ENDED, () => {
    void session.set(null);
    router.replace({ pathname: "/login", params: { ended: "1" } });
  });
  shared = s;
  subs.forEach((f) => f(s));
  return s;
}

session.subscribe((s) => {
  if (s && !shared) connect();
  if (!s && shared) {
    shared.disconnect();
    shared = null;
    subs.forEach((f) => f(null));
  }
});

export function useSocket(): Socket | null {
  const [s, setS] = useState<Socket | null>(() => connect());
  useEffect(() => {
    subs.add(setS);
    return () => {
      subs.delete(setS);
    };
  }, []);
  return s;
}
