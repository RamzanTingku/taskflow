"use client";
import { useEffect, useState } from "react";
import { API_URL } from "./api";

/**
 * The demo API runs on a free tier that sleeps when idle. Poll /health and
 * report how long we've been waiting so the UI can explain the delay.
 */
export function useWakeUp() {
  const [ready, setReady] = useState(false);
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    let alive = true;
    const started = Date.now();
    const tick = setInterval(() => alive && setWaited(Math.round((Date.now() - started) / 1000)), 1000);
    (async () => {
      while (alive) {
        try {
          const r = await fetch(`${API_URL}/health`, { cache: "no-store" });
          if (r.ok) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 2500));
      }
      if (alive) setReady(true);
      clearInterval(tick);
    })();
    return () => {
      alive = false;
      clearInterval(tick);
    };
  }, []);
  return { ready, waited };
}
