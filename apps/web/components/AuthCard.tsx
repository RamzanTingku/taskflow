"use client";
import Link from "next/link";
import type { ReactNode } from "react";

/** Small centred card for one-step account pages: verify, forgot, reset. */
export function AuthCard({ tag, title, children }: { tag: string; title: ReactNode; children: ReactNode }) {
  return (
    <div className="center">
      <div className="wake__box auth-card">
        <div className="caps dim">{tag}</div>
        <h1 className="title" style={{ fontSize: 44 }}>
          {title}
        </h1>
        {children}
        <Link href="/login" className="caps dim" style={{ fontSize: 10, textDecoration: "none" }}>
          ← Back to sign in
        </Link>
      </div>
    </div>
  );
}
