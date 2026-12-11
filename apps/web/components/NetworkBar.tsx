"use client";
import { useEffect, useState } from "react";
import { onActivity } from "@/lib/api";

/**
 * A thin bar along the top while any API request is running (after a short delay, so quick
 * ones don't flicker), and a notice when the browser goes offline.
 */
export function NetworkBar() {
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = onActivity((n) => {
      clearTimeout(t);
      if (n > 0) t = setTimeout(() => setBusy(true), 250);
      else setBusy(false);
    });
    return () => {
      clearTimeout(t);
      stop();
    };
  }, []);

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

  return (
    <>
      <div className={`netbar${busy ? " netbar--on" : ""}`} role="progressbar" aria-hidden={!busy} aria-label="Loading" />
      {offline && (
        <div className="offline" role="alert">
          You&apos;re offline. Changes won&apos;t be saved until you reconnect.
        </div>
      )}
    </>
  );
}
