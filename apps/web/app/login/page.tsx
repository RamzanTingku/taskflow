"use client";
import { PasswordInput } from "@/components/ui";
import Link from "next/link";
import type { AuthResponse } from "@taskflow/shared";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { WakeGate } from "@/components/WakeGate";
import { api, errorMessage, json, session } from "@/lib/api";

type Mode = "login" | "register";
type GoogleId = {
  accounts: {
    id: {
      initialize(o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    };
  };
};

export default function LoginPage() {
  return (
    <WakeGate>
      <Suspense>
        <Login />
      </Suspense>
    </WakeGate>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const invite = params.get("invite") ?? undefined;
  const next = params.get("next");
  const [mode, setMode] = useState<Mode>(params.get("tab") === "register" ? "register" : "login");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notice = params.get("ended")
    ? "You were signed out because this session was ended from another device or your password changed."
    : params.get("deleted")
      ? "Your account was deleted."
      : null;
  const [google, setGoogle] = useState<{ enabled: boolean; clientId: string | null } | null>(null);
  const gBtn = useRef<HTMLDivElement>(null);

  async function go(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await api<AuthResponse>(path, { method: "POST", ...(body ? json(body) : {}) }, false);
      session.set(res);
      router.replace(next && next.startsWith("/") ? next : "/");
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  // Google Identity Services: the official button returns an ID token the API verifies.
  useEffect(() => {
    api<{ google: boolean; googleWebClientId: string | null }>("/auth/providers")
      .then((p) => setGoogle({ enabled: p.google && !!p.googleWebClientId, clientId: p.googleWebClientId }))
      .catch(() => setGoogle({ enabled: false, clientId: null }));
  }, []);
  useEffect(() => {
    if (!google?.enabled || !google.clientId) return;
    const init = () => {
      const g = (window as unknown as { google?: GoogleId }).google;
      if (!g || !gBtn.current) return;
      g.accounts.id.initialize({ client_id: google.clientId!, callback: (r) => void go("/auth/google", { idToken: r.credential, inviteToken: invite }) });
      g.accounts.id.renderButton(gBtn.current, { theme: "outline", size: "large", shape: "rectangular", text: "continue_with", width: 340 });
    };
    if ((window as unknown as { google?: GoogleId }).google) return init();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = init;
    document.head.appendChild(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [google]);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (mode === "login") void go("/auth/login", { email: f.email, password: f.password });
    else void go("/auth/register", { name: f.name, email: f.email, password: f.password, orgName: f.orgName || undefined, inviteToken: invite });
  }

  return (
    <main className="login">
      <section className="login__poster">
        <div className="caps">Vol. 2 · Team dispatch ledger</div>
        <h1>
          Work,
          <br />
          in <em>order.</em>
        </h1>
        <div className="specs caps">
          <div>
            <div className="dim">Live</div>Boards sync in real time
          </div>
          <div>
            <div className="dim">Teams</div>Orgs, projects, roles
          </div>
          <div>
            <div className="dim">Anywhere</div>Web + iOS/Android, push
          </div>
        </div>
      </section>

      <section className="login__form">
        {invite ? (
          <div className="slip" data-tag="INVITATION">
            <span>
              You've been invited. {mode === "register" ? "Create an account" : "Sign in"} with <b>{email || "the invited email"}</b> to join.
            </span>
          </div>
        ) : (
          <div className="slip" data-tag="DEMO">
            <div className="serif" style={{ fontSize: 24 }}>
              Just looking around?
            </div>
            <span className="dim">Open the seeded Atlas Labs organisation as an admin. Resets nightly.</span>
            <button className="btn btn--ink" style={{ justifySelf: "start" }} disabled={busy} aria-busy={busy} onClick={() => void go("/auth/demo")}>
              Enter the demo →
            </button>
          </div>
        )}

        {notice && (
          <div className="slip" data-tag="SIGNED OUT" role="status">
            <span>{notice}</span>
          </div>
        )}

        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === "login"} onClick={() => setMode("login")}>
            Sign in
          </button>
          <button role="tab" aria-selected={mode === "register"} onClick={() => setMode("register")}>
            Create account
          </button>
        </div>

        {google?.enabled ? (
          <div ref={gBtn} style={{ minHeight: 44 }} aria-label="Continue with Google" />
        ) : (
          <button className="gbtn" disabled title="Set GOOGLE_CLIENT_IDS and GOOGLE_WEB_CLIENT_ID on the API (see docs/google-sign-in.md)" style={{ opacity: 0.55, cursor: "not-allowed" }}>
            <GoogleG /> Continue with Google
            <span className="caps dim" style={{ fontSize: 9 }}>
              not configured
            </span>
          </button>
        )}
        <div className="or">or with email</div>

        <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
          {mode === "register" && (
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" name="name" className="input" required autoComplete="name" />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" className="input" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password" style={{ display: "flex", justifyContent: "space-between" }}>
              Password
              {mode === "login" && (
                <a href="/forgot" style={{ textTransform: "none", letterSpacing: 0, fontSize: 11 }}>
                  Forgot?
                </a>
              )}
            </label>
            <PasswordInput
              id="password"
              name="password"
              required
              minLength={mode === "register" ? 8 : 1}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
          </div>
          {mode === "register" && !invite && (
            <div className="field">
              <label htmlFor="orgName">Organisation (optional)</label>
              <input id="orgName" name="orgName" className="input" placeholder="Leave empty if a teammate invited you" />
            </div>
          )}
          {error && (
            <div className="err" role="alert">
              {error}
            </div>
          )}
          <button className="btn btn--signal" disabled={busy} aria-busy={busy}>
            {busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
          {mode === "register" && !invite && (
            <p className="dim" style={{ margin: 0, fontSize: 11 }}>
              We&apos;ll email a link to confirm your address.
            </p>
          )}
        </form>
        <nav className="login__legal caps" aria-label="Legal">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </section>
    </main>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6C12.3 13.4 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.4 28.8c-.5-1.4-.8-3-.8-4.8s.3-3.3.8-4.8l-7.8-6C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.8-6z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.7-3.9-13.6-9.6l-7.8 6C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
