"use client";
import { useEffect, useState } from "react";
import { useWakeUp } from "@/lib/useWakeUp";
import { Spinner } from "./ui";

/** A cold start takes up to about a minute; past this, something else is wrong. */
const SLOW_S = 90;

/**
 * Holds the UI until the API answers /health, explaining free-tier cold starts. It keeps
 * trying, but says so when the browser is offline or the wait is longer than a cold start.
 */
export function WakeGate({ children }: { children: React.ReactNode }) {
  const { ready, waited } = useWakeUp();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (ready) return <>{children}</>;
  if (waited < 2 && !offline) return null;
  const slow = waited >= SLOW_S;
  return (
    <div className="center">
      <div className="wake__box" role="status">
        <div className="caps dim">{offline ? "Dispatch / no connection" : slow ? "Dispatch / no answer" : "Dispatch / cold start"}</div>
        <div className="wake__count tabnum">
          {String(waited).padStart(2, "0")}
          <span className="dim">s</span>
        </div>
        {offline ? (
          <p>You&apos;re offline. TaskFlow will load as soon as your connection is back.</p>
        ) : slow ? (
          <p>
            The server should have woken up by now. It may be restarting after an update, or be down for a moment. Still trying every few seconds; you can
            also reload the page later.
          </p>
        ) : (
          <p>
            Waking the server. The demo API runs on a free tier that sleeps after 15 minutes idle, so the first visit takes 30–60 seconds. Everything after
            that is instant.
          </p>
        )}
        <Spinner />
      </div>
    </div>
  );
}
