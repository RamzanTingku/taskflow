"use client";
import { useEffect, useState } from "react";
import { WS } from "@taskflow/shared";
import { io, type Socket } from "socket.io-client";
import { API_URL, refreshSession, session } from "./api";

/**
 * One authenticated Socket.IO connection per page. The token is read on every
 * (re)connect, and a handshake rejected as `unauthorized` (expired access token)
 * triggers a token refresh and a fresh connect instead of silently going dead.
 */
export function useSocket(): Socket | null {
  const [socket, setSocket] = useState<Socket | null>(null);
  useEffect(() => {
    let used: string | undefined;
    const s = io(API_URL, {
      transports: ["websocket"],
      auth: (cb) => {
        used = session.get()?.accessToken;
        cb({ token: used });
      },
    });
    s.on("connect_error", async (err) => {
      if (err.message !== "unauthorized") return; // network errors: socket.io retries by itself
      if (await refreshSession(used)) s.connect();
      else location.href = "/login";
    });
    // Signed out from another device, password changed or account deleted: leave now.
    s.on(WS.SESSION_ENDED, () => {
      session.clear();
      location.href = "/login?ended=1";
    });
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, []);
  return socket;
}
