import { router } from "expo-router";
import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, refreshSession, session } from "./api";

/** Authenticated Socket.IO connection that refreshes its token and reconnects when rejected. */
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
      if (err.message !== "unauthorized") return;
      if (await refreshSession(used)) s.connect();
      else router.replace("/login");
    });
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, []);
  return socket;
}
