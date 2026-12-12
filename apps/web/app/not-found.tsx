import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found · TaskFlow" };

export default function NotFound() {
  return (
    <div className="center">
      <div className="wake__box error-box">
        <div className="caps dim">404 / not on file</div>
        <h1 className="title" style={{ fontSize: 40, margin: 0 }}>
          No such page
        </h1>
        <p style={{ margin: 0 }}>The address may be mistyped, or the page has moved.</p>
        <Link className="btn btn--ink" href="/" style={{ justifySelf: "start" }}>
          Back to your projects
        </Link>
      </div>
    </div>
  );
}
