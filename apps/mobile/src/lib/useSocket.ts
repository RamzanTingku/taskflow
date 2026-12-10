import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, session } from "./api";

export function useSocket(): Socket | null {
  const [socket, setSocket] = useState<Socket | null>(null);
  useEffect(() => {
    const s = io(API_URL, {
      transports: ["websocket"],
      auth: (cb) => cb({ token: session.get()?.accessToken }),
    });
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, []);
  return socket;
}
