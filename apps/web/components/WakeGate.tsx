"use client";
import { useWakeUp } from "@/lib/useWakeUp";

/** Holds the UI until the API answers /health, explaining free-tier cold starts. */
export function WakeGate({ children }: { children: React.ReactNode }) {
  const { ready, waited } = useWakeUp();
  if (ready) return <>{children}</>;
  if (waited < 2) return null;
  return (
    <div className="wake">
      <div className="wake__box">
        <div className="caps dim">Dispatch / cold start</div>
        <div className="wake__count tabnum">
          {String(waited).padStart(2, "0")}
          <span className="ticker">s</span>
        </div>
        <p>
          Waking the server. The demo API runs on a free tier that sleeps after 15 minutes idle, so the
          first visit takes 30–60 seconds. Everything after that is instant.
        </p>
      </div>
    </div>
  );
}
