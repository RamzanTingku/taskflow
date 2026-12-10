"use client";
import type { UserDTO, AuthTokens } from "@taskflow/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { WakeGate } from "@/components/WakeGate";
import { api, json, session } from "@/lib/api";

type Mode = "login" | "register";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await api<AuthTokens & { user: UserDTO }>(path, { method: "POST", ...(body ? json(body) : {}) }, false);
      session.set(res);
      router.push("/");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    go(mode === "login" ? "/auth/login" : "/auth/register", f);
  }

  return (
    <WakeGate>
      <main className="login">
        <section className="login__poster">
          <div className="caps">Vol. 1 — Team dispatch ledger</div>
          <h1>
            Work,
            <br />
            in <em>order.</em>
          </h1>
          <div className="login__specs caps">
            <div>
              <div className="dim">Live</div>Socket.IO rooms
            </div>
            <div>
              <div className="dim">Roles</div>Owner → Viewer
            </div>
            <div>
              <div className="dim">Clients</div>Web + iOS/Android
            </div>
          </div>
        </section>

        <section className="login__form">
          <div className="demo-slip">
            <div className="serif" style={{ fontSize: 24 }}>Just looking around?</div>
            <div className="dim">
              Enter a seeded workspace as an admin. Open it in two tabs and drag a ticket to see real-time sync.
              Data resets nightly.
            </div>
            <div>
              <button className="btn btn--signal" disabled={busy} onClick={() => go("/auth/demo")}>
                Enter the demo →
              </button>
            </div>
          </div>

          <div className="tabs" role="tablist">
            {(["login", "register"] as Mode[]).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}>
                {m === "login" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          <form onSubmit={submit} style={{ display: "grid", gap: 18 }}>
            {mode === "register" && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <input className="input" id="name" name="name" required autoComplete="name" />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input className="input" id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                className="input"
                id="password"
                name="password"
                type="password"
                required
                minLength={mode === "register" ? 8 : 1}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
            </div>
            {error && <div className="err">✕ {error}</div>}
            <div>
              <button className="btn btn--ink" disabled={busy}>
                {mode === "login" ? "Sign in" : "Create account"} →
              </button>
            </div>
          </form>
        </section>
      </main>
    </WakeGate>
  );
}
