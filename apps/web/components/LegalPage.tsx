import Link from "next/link";
import type { ReactNode } from "react";

/** Plain reading page in the ledger style, for the privacy policy and terms. */
export function LegalPage({ tag, title, updated, children }: { tag: string; title: string; updated: string; children: ReactNode }) {
  return (
    <main className="center legal">
      <article className="wake__box legal__box">
        <div className="caps dim">{tag}</div>
        <h1 className="title" style={{ fontSize: 48, margin: "4px 0 2px" }}>
          {title}
        </h1>
        <p className="caps dim" style={{ fontSize: 10, margin: 0 }}>
          Last updated {updated}
        </p>
        {children}
        <nav className="legal__nav caps">
          <Link href="/login">← Sign in</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </article>
    </main>
  );
}
