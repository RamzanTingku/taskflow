"use client";
import Link from "next/link";
import { useEffect } from "react";

/** Shown if a page crashes while rendering, instead of a blank screen. */
export default function PageCrashed({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="center">
      <div className="wake__box error-box" role="alert">
        <div className="caps dim">Error / page</div>
        <h1 className="title" style={{ fontSize: 40, margin: 0 }}>
          This page broke
        </h1>
        <p style={{ margin: 0 }}>Something went wrong while showing it. Your work is saved on the server; trying again usually fixes it.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn--ink" onClick={reset}>
            Try again
          </button>
          <Link className="btn btn--ghost" href="/">
            Back to your projects
          </Link>
        </div>
      </div>
    </div>
  );
}
