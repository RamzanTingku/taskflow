"use client";
import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, session } from "./api";

/** One Socket.IO connection per page, authenticated with the current access token. */
export function useSocket(): Socket | null {
  const [socket, setSocket] = useState<Socket | null>(null);
  useEffect(() => {
    const s = io(API_URL, {
      transports: ["websocket"],
      // Re-read the token on every (re)connect so refreshed tokens are used.
      auth: (cb) => cb({ token: session.get()?.accessToken }),
    });
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, []);
  return socket;
}
