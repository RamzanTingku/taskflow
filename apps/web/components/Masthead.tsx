"use client";
import { useRouter } from "next/navigation";
import { API_URL, session } from "@/lib/api";

export function Masthead({ meta, right }: { meta?: React.ReactNode[]; right?: React.ReactNode }) {
  const router = useRouter();
  const s = session.get();
  async function logout() {
    const rt = session.get()?.refreshToken;
    session.clear();
    if (rt) {
      await fetch(`${API_URL}/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: rt }),
      }).catch(() => {});
    }
    router.push("/login");
  }
  return (
    <header className="masthead">
      <a href="/" className="wordmark">
        Task<b>/</b>flow
      </a>
      <div className="masthead__meta caps">{meta?.map((m, i) => <span key={i}>{m}</span>)}</div>
      <div className="masthead__right">
        {right}
        {s && (
          <button className="btn btn--ghost" onClick={logout} title={`Signed in as ${s.user.email}`}>
            <span className="stamp">{s.user.initials}</span> Sign out
          </button>
        )}
      </div>
    </header>
  );
}
